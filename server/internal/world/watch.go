package world

import (
	"context"
	"log/slog"
	"slices"
	"strings"
	"sync"
	"time"

	corev1 "k8s.io/api/core/v1"
	netv1 "k8s.io/api/networking/v1"
	"k8s.io/apimachinery/pkg/api/meta"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/fields"
	"k8s.io/apimachinery/pkg/labels"
	"k8s.io/client-go/informers"
	"k8s.io/client-go/kubernetes"
	"k8s.io/client-go/tools/cache"
	metrics "k8s.io/metrics/pkg/client/clientset/versioned"
)

const (
	settle       = 400 * time.Millisecond // collects bursts, such as a rollout, into one update
	pollInterval = 15 * time.Second
	syncTimeout  = 20 * time.Second
)

// Watcher keeps a Source up to date with informers and hands a fresh State to
// publish whenever something changed.
type Watcher struct {
	Client  kubernetes.Interface
	Metrics metrics.Interface // may be nil
	Name    string
	Hidden  map[string]bool
	Actions map[string]bool // namespaces in which players may act
	Publish func(State)
	Ready   func()
	Ports   Ports
	Watched func() bool // whether anybody plays; sites are only checked then

	mu      sync.Mutex
	cluster Cluster
	nodeUse map[string]Usage
	podUse  map[string]Usage
}

// Run blocks until ctx ends.
func (w *Watcher) Run(ctx context.Context) {
	slim := informers.WithTransform(func(o any) (any, error) {
		if m, err := meta.Accessor(o); err == nil {
			m.SetManagedFields(nil)
			m.SetAnnotations(nil)
		}
		return o, nil
	})
	f := informers.NewSharedInformerFactoryWithOptions(w.Client, 0, slim)
	warnings := informers.NewSharedInformerFactoryWithOptions(w.Client, 0, slim, informers.WithTweakListOptions(func(o *metav1.ListOptions) {
		o.FieldSelector = fields.OneTermEqualSelector("type", corev1.EventTypeWarning).String()
	}))

	core, apps, batch := f.Core().V1(), f.Apps().V1(), f.Batch().V1()
	ing := f.Networking().V1().Ingresses()
	events := warnings.Core().V1().Events()
	all := []cache.SharedIndexInformer{
		core.Nodes().Informer(), core.Namespaces().Informer(), core.Pods().Informer(), core.Services().Informer(),
		core.PersistentVolumeClaims().Informer(), apps.Deployments().Informer(), apps.ReplicaSets().Informer(),
		apps.StatefulSets().Informer(), apps.DaemonSets().Informer(), batch.Jobs().Informer(), batch.CronJobs().Informer(),
		ing.Informer(), events.Informer(),
	}

	dirty := make(chan struct{}, 1)
	mark := func() {
		select {
		case dirty <- struct{}{}:
		default:
		}
	}
	synced := make([]cache.InformerSynced, len(all))
	for i, inf := range all {
		_, _ = inf.AddEventHandler(cache.ResourceEventHandlerFuncs{
			AddFunc: func(any) { mark() }, UpdateFunc: func(any, any) { mark() }, DeleteFunc: func(any) { mark() },
		})
		synced[i] = inf.HasSynced
	}
	f.Start(ctx.Done())
	warnings.Start(ctx.Done())

	// A cluster may forbid one of the resources. The game then runs without it
	// instead of waiting for ever.
	limit, cancel := context.WithTimeout(ctx, syncTimeout)
	if !cache.WaitForCacheSync(limit.Done(), synced...) && ctx.Err() == nil {
		slog.Warn("some resources could not be read; continuing without them")
	}
	cancel()

	sites := checker{sites: map[string]Site{}, seen: map[string]sighting{}}
	build := func() State {
		all := labels.Everything()
		s := Source{Hidden: w.Hidden, Actions: w.Actions, Now: time.Now(), Ports: w.Ports, Sites: sites.all()}
		s.Nodes, _ = core.Nodes().Lister().List(all)
		s.Namespaces, _ = core.Namespaces().Lister().List(all)
		s.Pods, _ = core.Pods().Lister().List(all)
		s.Services, _ = core.Services().Lister().List(all)
		s.Claims, _ = core.PersistentVolumeClaims().Lister().List(all)
		s.Deployments, _ = apps.Deployments().Lister().List(all)
		s.ReplicaSets, _ = apps.ReplicaSets().Lister().List(all)
		s.StatefulSets, _ = apps.StatefulSets().Lister().List(all)
		s.DaemonSets, _ = apps.DaemonSets().Lister().List(all)
		s.Jobs, _ = batch.Jobs().Lister().List(all)
		s.CronJobs, _ = batch.CronJobs().Lister().List(all)
		s.Ingresses, _ = ing.Lister().List(all)
		s.Events, _ = events.Lister().List(all)
		w.mu.Lock()
		s.Cluster, s.NodeUsage, s.PodUsage = w.cluster, w.nodeUse, w.podUse
		w.mu.Unlock()
		return Build(s)
	}

	w.poll(ctx)
	w.Publish(build())
	w.Ready()

	go func() {
		t := time.NewTicker(pollInterval)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				w.poll(ctx)
				mark()
			}
		}
	}()
	go func() {
		service := func(ns, name string) *corev1.Service {
			s, _ := core.Services().Lister().Services(ns).Get(name)
			return s
		}
		t := time.NewTicker(siteLook)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				if !w.Watched() {
					continue
				}
				list, _ := ing.Lister().List(labels.Everything())
				list = slices.DeleteFunc(slices.Clone(list), func(i *netv1.Ingress) bool { return w.Hidden[i.Namespace] })
				if sites.check(ctx, list, service) {
					mark()
				}
			}
		}
	}()
	for {
		select {
		case <-ctx.Done():
			return
		case <-dirty:
			select {
			case <-ctx.Done():
				return
			case <-time.After(settle):
			}
			// Changes that arrived while settling are part of this build.
			select {
			case <-dirty:
			default:
			}
			w.Publish(build())
		}
	}
}

// poll reads what cannot be watched: the API server's own health and usage.
func (w *Watcher) poll(ctx context.Context) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	c := Cluster{Name: w.Name}
	if v, err := w.Client.Discovery().ServerVersion(); err == nil {
		c.Version = v.GitVersion
	}
	code := 0
	res := w.Client.Discovery().RESTClient().Get().AbsPath("/readyz").Param("verbose", "true").Do(ctx).StatusCode(&code)
	body, err := res.Raw()
	c.APIReady = err == nil && code == 200
	c.Checks = parseChecks(string(body))

	nodes, pods := map[string]Usage{}, map[string]Usage{}
	if w.Metrics != nil {
		if l, err := w.Metrics.MetricsV1beta1().NodeMetricses().List(ctx, metav1.ListOptions{}); err == nil {
			c.Metrics = true
			for _, n := range l.Items {
				nodes[n.Name] = Usage{n.Usage.Cpu().MilliValue(), n.Usage.Memory().Value()}
			}
		}
		if l, err := w.Metrics.MetricsV1beta1().PodMetricses("").List(ctx, metav1.ListOptions{}); err == nil {
			for _, p := range l.Items {
				var u Usage
				for _, ct := range p.Containers {
					u.CPU += ct.Usage.Cpu().MilliValue()
					u.Mem += ct.Usage.Memory().Value()
				}
				pods[key(p.Namespace, p.Name)] = u
			}
		}
	}
	w.mu.Lock()
	w.cluster, w.nodeUse, w.podUse = c, nodes, pods
	w.mu.Unlock()
}

// parseChecks keeps the checks a player cares about. The full report has about
// forty start-up hooks, so those are left out unless they fail.
func parseChecks(body string) []Check {
	var out []Check
	for _, line := range strings.Split(body, "\n") {
		if len(line) < 4 || line[0] != '[' {
			continue
		}
		ok := line[1] == '+'
		name, _, _ := strings.Cut(line[3:], " ")
		if ok && strings.HasPrefix(name, "poststarthook/") {
			continue
		}
		out = append(out, Check{Name: name, OK: ok})
	}
	return out
}
