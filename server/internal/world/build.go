package world

import (
	"fmt"
	"sort"
	"strings"
	"time"

	appsv1 "k8s.io/api/apps/v1"
	batchv1 "k8s.io/api/batch/v1"
	corev1 "k8s.io/api/core/v1"
	netv1 "k8s.io/api/networking/v1"
	"k8s.io/apimachinery/pkg/api/resource"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/labels"
)

// Usage is live consumption from metrics-server, when the cluster has one.
type Usage struct{ CPU, Mem int64 }

// Source is everything Build needs. It is plain data so that it can be tested
// without a cluster.
type Source struct {
	Cluster      Cluster
	Nodes        []*corev1.Node
	Namespaces   []*corev1.Namespace
	Pods         []*corev1.Pod
	Services     []*corev1.Service
	Claims       []*corev1.PersistentVolumeClaim
	Events       []*corev1.Event
	Deployments  []*appsv1.Deployment
	ReplicaSets  []*appsv1.ReplicaSet
	StatefulSets []*appsv1.StatefulSet
	DaemonSets   []*appsv1.DaemonSet
	Jobs         []*batchv1.Job
	CronJobs     []*batchv1.CronJob
	Ingresses    []*netv1.Ingress
	NodeUsage    map[string]Usage
	PodUsage     map[string]Usage
	Sites        map[string]Site // by ingress
	Ports        Ports
	Hidden       map[string]bool // namespaces that get no room
	Actions      map[string]bool // namespaces in which players may act
	Now          time.Time
}

const (
	eventWindow = 15 * time.Minute
	maxEvents   = 60
	maxMessage  = 300
)

func key(ns, name string) string        { return ns + "/" + name }
func wkey(kind, ns, name string) string { return kind + "/" + ns + "/" + name }

// Build produces the full model.
func Build(s Source) State {
	st := State{
		"cluster": {"cluster": s.Cluster}, "nodes": {}, "namespaces": {}, "workloads": {}, "pods": {},
		"services": {}, "ingresses": {}, "claims": {}, "events": {},
	}

	for _, n := range s.Namespaces {
		if s.Hidden[n.Name] {
			continue
		}
		st["namespaces"][n.Name] = Namespace{Name: n.Name, Terminating: n.Status.Phase == corev1.NamespaceTerminating, Actions: s.Actions[n.Name], Created: n.CreationTimestamp.Unix()}
	}

	add := func(w Workload) {
		if !s.Hidden[w.Namespace] {
			st["workloads"][wkey(w.Kind, w.Namespace, w.Name)] = w
		}
	}
	for _, d := range s.Deployments {
		add(Workload{Kind: "Deployment", Namespace: d.Namespace, Name: d.Name, Desired: deref(d.Spec.Replicas, 1), Ready: d.Status.ReadyReplicas, Created: d.CreationTimestamp.Unix()})
	}
	for _, d := range s.StatefulSets {
		add(Workload{Kind: "StatefulSet", Namespace: d.Namespace, Name: d.Name, Desired: deref(d.Spec.Replicas, 1), Ready: d.Status.ReadyReplicas, Created: d.CreationTimestamp.Unix()})
	}
	for _, d := range s.DaemonSets {
		add(Workload{Kind: "DaemonSet", Namespace: d.Namespace, Name: d.Name, Desired: d.Status.DesiredNumberScheduled, Ready: d.Status.NumberReady, Created: d.CreationTimestamp.Unix()})
	}
	for _, c := range s.CronJobs {
		add(Workload{Kind: "CronJob", Namespace: c.Namespace, Name: c.Name, Schedule: c.Spec.Schedule, Suspended: deref(c.Spec.Suspend, false), Created: c.CreationTimestamp.Unix()})
	}
	parent := map[string]string{} // ReplicaSet or Job -> id of what the player should see
	for _, r := range s.ReplicaSets {
		if o := metav1.GetControllerOf(r); o != nil && o.Kind == "Deployment" {
			parent[wkey("ReplicaSet", r.Namespace, r.Name)] = wkey(o.Kind, r.Namespace, o.Name)
		} else if deref(r.Spec.Replicas, 1) > 0 {
			add(Workload{Kind: "ReplicaSet", Namespace: r.Namespace, Name: r.Name, Desired: deref(r.Spec.Replicas, 1), Ready: r.Status.ReadyReplicas, Created: r.CreationTimestamp.Unix()})
		}
	}
	for _, j := range s.Jobs {
		if o := metav1.GetControllerOf(j); o != nil && o.Kind == "CronJob" {
			parent[wkey("Job", j.Namespace, j.Name)] = wkey(o.Kind, j.Namespace, o.Name)
		} else {
			add(Workload{Kind: "Job", Namespace: j.Namespace, Name: j.Name, Ready: j.Status.Succeeded, Created: j.CreationTimestamp.Unix()})
		}
	}

	type load struct {
		cpu, mem int64
		pods     int
	}
	nodeLoad := map[string]*load{}
	byNS := map[string][]*corev1.Pod{}
	for _, p := range s.Pods {
		cpu, mem := podRequests(p)
		if p.Spec.NodeName != "" && p.Status.Phase != corev1.PodSucceeded && p.Status.Phase != corev1.PodFailed {
			l := nodeLoad[p.Spec.NodeName]
			if l == nil {
				l = &load{}
				nodeLoad[p.Spec.NodeName] = l
			}
			l.cpu, l.mem, l.pods = l.cpu+cpu, l.mem+mem, l.pods+1
		}
		if s.Hidden[p.Namespace] {
			continue
		}
		byNS[p.Namespace] = append(byNS[p.Namespace], p)

		owner := ""
		if o := metav1.GetControllerOf(p); o != nil {
			owner = wkey(o.Kind, p.Namespace, o.Name)
			if up, ok := parent[owner]; ok {
				owner = up
			}
			if _, known := st["workloads"][owner]; !known {
				owner = ""
			}
		}
		status, health := podStatus(p)
		use := s.PodUsage[key(p.Namespace, p.Name)]
		out := Pod{
			Namespace: p.Namespace, Name: p.Name, Node: p.Spec.NodeName, Workload: owner, Status: status, Health: health,
			CPUReq: cpu, MemReq: mem, CPUUse: use.CPU, MemUse: use.Mem, IP: p.Status.PodIP, Created: p.CreationTimestamp.Unix(),
		}
		out.Containers, out.Restarts = containers(p)
		out.Claims, out.ConfigMaps, out.Secrets = references(p)
		st["pods"][key(p.Namespace, p.Name)] = out
	}

	for _, n := range s.Nodes {
		l := nodeLoad[n.Name]
		if l == nil {
			l = &load{}
		}
		use := s.NodeUsage[n.Name]
		out := Node{
			Name: n.Name, Cordoned: n.Spec.Unschedulable,
			CPU: n.Status.Allocatable.Cpu().MilliValue(), Mem: n.Status.Allocatable.Memory().Value(), MaxPods: n.Status.Allocatable.Pods().Value(),
			CPUReq: l.cpu, MemReq: l.mem, Pods: l.pods, CPUUse: use.CPU, MemUse: use.Mem,
			Version: n.Status.NodeInfo.KubeletVersion, OS: n.Status.NodeInfo.OSImage, Arch: n.Status.NodeInfo.Architecture,
			Zone: n.Labels["topology.kubernetes.io/zone"], Created: n.CreationTimestamp.Unix(),
		}
		_, cp := n.Labels["node-role.kubernetes.io/control-plane"]
		_, master := n.Labels["node-role.kubernetes.io/master"]
		out.ControlPlane = cp || master
		for _, c := range n.Status.Conditions {
			switch {
			case c.Type == corev1.NodeReady:
				out.Ready = c.Status == corev1.ConditionTrue
			case c.Status == corev1.ConditionTrue:
				out.Pressure = append(out.Pressure, string(c.Type))
			}
		}
		st["nodes"][n.Name] = out
	}

	for _, v := range s.Services {
		if s.Hidden[v.Namespace] {
			continue
		}
		out := Service{Namespace: v.Namespace, Name: v.Name, Type: string(v.Spec.Type), ClusterIP: v.Spec.ClusterIP, Pods: []string{}, Ports: []string{}, Created: v.CreationTimestamp.Unix()}
		for _, p := range v.Spec.Ports {
			t := fmt.Sprintf("%d/%s", p.Port, p.Protocol)
			if p.NodePort != 0 {
				t = fmt.Sprintf("%d:%d/%s", p.Port, p.NodePort, p.Protocol)
			}
			out.Ports = append(out.Ports, t)
		}
		for _, i := range v.Status.LoadBalancer.Ingress {
			if i.Hostname != "" {
				out.External = append(out.External, i.Hostname)
			} else if i.IP != "" {
				out.External = append(out.External, i.IP)
			}
		}
		if len(v.Spec.Selector) > 0 {
			sel := labels.SelectorFromSet(v.Spec.Selector)
			for _, p := range byNS[v.Namespace] {
				if p.Status.Phase != corev1.PodSucceeded && p.Status.Phase != corev1.PodFailed && sel.Matches(labels.Set(p.Labels)) {
					out.Pods = append(out.Pods, key(p.Namespace, p.Name))
				}
			}
			sort.Strings(out.Pods)
		}
		st["services"][key(v.Namespace, v.Name)] = out
	}

	for _, i := range s.Ingresses {
		if s.Hidden[i.Namespace] {
			continue
		}
		hosts, svcs := map[string]bool{}, map[string]bool{}
		if b := i.Spec.DefaultBackend; b != nil && b.Service != nil {
			svcs[key(i.Namespace, b.Service.Name)] = true
		}
		for _, r := range i.Spec.Rules {
			if r.Host != "" {
				hosts[r.Host] = true
			}
			if r.HTTP == nil {
				continue
			}
			for _, p := range r.HTTP.Paths {
				if p.Backend.Service != nil {
					svcs[key(i.Namespace, p.Backend.Service.Name)] = true
				}
			}
		}
		site := s.Sites[key(i.Namespace, i.Name)]
		st["ingresses"][key(i.Namespace, i.Name)] = Ingress{Namespace: i.Namespace, Name: i.Name, Hosts: sorted(hosts), Services: sorted(svcs), TLS: len(i.Spec.TLS) > 0, URL: frontOf(i, s.Ports).url, Code: site.Code, Frame: site.Frame, Created: i.CreationTimestamp.Unix()}
	}

	for _, c := range s.Claims {
		if s.Hidden[c.Namespace] {
			continue
		}
		size := c.Status.Capacity[corev1.ResourceStorage]
		if size.IsZero() {
			size = c.Spec.Resources.Requests[corev1.ResourceStorage]
		}
		st["claims"][key(c.Namespace, c.Name)] = Claim{Namespace: c.Namespace, Name: c.Name, Phase: string(c.Status.Phase), Class: deref(c.Spec.StorageClassName, ""), Bytes: size.Value(), Created: c.CreationTimestamp.Unix()}
	}

	addEvents(st, s)
	return st
}

func addEvents(st State, s Source) {
	var out []Event
	for _, e := range s.Events {
		last := eventTime(e)
		if e.Type != corev1.EventTypeWarning || s.Hidden[e.Namespace] || s.Now.Sub(last) > eventWindow {
			continue
		}
		msg := e.Message
		if r := []rune(msg); len(r) > maxMessage {
			msg = string(r[:maxMessage]) + "…"
		}
		count := e.Count
		if e.Series != nil {
			count = e.Series.Count
		}
		out = append(out, Event{Namespace: e.Namespace, Kind: e.InvolvedObject.Kind, Object: e.InvolvedObject.Name, Reason: e.Reason, Message: msg, Count: max(count, 1), Last: last.Unix()})
	}
	sort.Slice(out, func(a, b int) bool {
		if out[a].Last != out[b].Last {
			return out[a].Last > out[b].Last
		}
		return out[a].Object+out[a].Reason < out[b].Object+out[b].Reason
	})
	for _, e := range out {
		if len(st["events"]) >= maxEvents {
			break
		}
		id := wkey(e.Kind, e.Namespace, e.Object) + "/" + e.Reason
		if _, dup := st["events"][id]; !dup {
			st["events"][id] = e
		}
	}
}

func eventTime(e *corev1.Event) time.Time {
	switch {
	case e.Series != nil && !e.Series.LastObservedTime.IsZero():
		return e.Series.LastObservedTime.Time
	case !e.LastTimestamp.IsZero():
		return e.LastTimestamp.Time
	case !e.EventTime.IsZero():
		return e.EventTime.Time
	}
	return e.CreationTimestamp.Time
}

// podStatus follows the rules kubectl uses for its STATUS column, and adds the
// health the game animates.
func podStatus(p *corev1.Pod) (string, Health) {
	status := string(p.Status.Phase)
	if p.Status.Reason != "" {
		status = p.Status.Reason
	}
	bad := false
	for i, c := range p.Status.InitContainerStatuses {
		if c.State.Terminated != nil && c.State.Terminated.ExitCode == 0 {
			continue
		}
		if c.Started != nil && *c.Started && isSidecar(p, c.Name) {
			continue
		}
		switch {
		case c.State.Terminated != nil:
			status, bad = "Init:"+orElse(c.State.Terminated.Reason, "Error"), true
		case c.State.Waiting != nil && c.State.Waiting.Reason != "" && c.State.Waiting.Reason != "PodInitializing":
			status, bad = "Init:"+c.State.Waiting.Reason, isBadReason(c.State.Waiting.Reason)
		default:
			status = fmt.Sprintf("Init:%d/%d", i, len(p.Spec.InitContainers))
		}
		break
	}
	ready, running := true, false
	if !strings.HasPrefix(status, "Init:") {
		for _, c := range p.Status.ContainerStatuses {
			ready = ready && c.Ready
			switch {
			case c.State.Waiting != nil && c.State.Waiting.Reason != "":
				if !bad {
					status = c.State.Waiting.Reason
				}
				bad = bad || isBadReason(c.State.Waiting.Reason)
			case c.State.Terminated != nil && c.State.Terminated.ExitCode != 0:
				status, bad = orElse(c.State.Terminated.Reason, "Error"), true
			case c.State.Terminated != nil && p.Status.Phase == corev1.PodSucceeded:
				status = orElse(c.State.Terminated.Reason, "Completed")
			case c.State.Running != nil:
				running = true
			}
		}
	}

	switch {
	case p.DeletionTimestamp != nil:
		return "Terminating", Terminating
	case p.Status.Phase == corev1.PodSucceeded:
		return "Completed", Done
	case bad || p.Status.Phase == corev1.PodFailed:
		return status, Failing
	case p.Status.Phase == corev1.PodPending:
		for _, c := range p.Status.Conditions {
			if c.Type == corev1.PodScheduled && c.Reason == corev1.PodReasonUnschedulable {
				return "Unschedulable", Degraded
			}
		}
		return status, Starting
	case p.Status.Phase == corev1.PodUnknown:
		return status, Degraded
	case running && !ready:
		return status, Degraded
	case !running:
		return status, Starting
	}
	return status, Healthy
}

func isBadReason(r string) bool {
	return r != "ContainerCreating" && r != "PodInitializing"
}

func isSidecar(p *corev1.Pod, name string) bool {
	for _, c := range p.Spec.InitContainers {
		if c.Name == name {
			return c.RestartPolicy != nil && *c.RestartPolicy == corev1.ContainerRestartPolicyAlways
		}
	}
	return false
}

func containers(p *corev1.Pod) (out []Container, restarts int32) {
	seen := map[string]corev1.ContainerStatus{}
	for _, c := range p.Status.ContainerStatuses {
		seen[c.Name] = c
	}
	for _, c := range p.Spec.Containers {
		cs, ok := seen[c.Name]
		state := "waiting"
		if ok {
			switch {
			case cs.State.Running != nil:
				state = "running"
			case cs.State.Terminated != nil:
				state = "terminated: " + orElse(cs.State.Terminated.Reason, fmt.Sprintf("exit %d", cs.State.Terminated.ExitCode))
			case cs.State.Waiting != nil:
				state = "waiting: " + orElse(cs.State.Waiting.Reason, "unknown")
			}
		}
		restarts += cs.RestartCount
		out = append(out, Container{Name: c.Name, Image: c.Image, Ready: cs.Ready, State: state, Restarts: cs.RestartCount})
	}
	return out, restarts
}

// references lists what a pod mounts or reads. Names come from the pod spec, so
// the game needs no permission to read ConfigMaps or Secrets.
func references(p *corev1.Pod) (claims, configs, secrets []string) {
	c, m, s := map[string]bool{}, map[string]bool{}, map[string]bool{}
	for _, v := range p.Spec.Volumes {
		switch {
		case v.PersistentVolumeClaim != nil:
			c[key(p.Namespace, v.PersistentVolumeClaim.ClaimName)] = true
		case v.ConfigMap != nil:
			m[v.ConfigMap.Name] = true
		case v.Secret != nil:
			s[v.Secret.SecretName] = true
		}
	}
	for _, ct := range p.Spec.Containers {
		for _, e := range ct.EnvFrom {
			if e.ConfigMapRef != nil {
				m[e.ConfigMapRef.Name] = true
			}
			if e.SecretRef != nil {
				s[e.SecretRef.Name] = true
			}
		}
		for _, e := range ct.Env {
			if e.ValueFrom == nil {
				continue
			}
			if r := e.ValueFrom.ConfigMapKeyRef; r != nil {
				m[r.Name] = true
			}
			if r := e.ValueFrom.SecretKeyRef; r != nil {
				s[r.Name] = true
			}
		}
	}
	return sorted(c), sorted(m), sorted(s)
}

func podRequests(p *corev1.Pod) (cpu, mem int64) {
	for _, c := range p.Spec.Containers {
		cpu += quantity(c.Resources.Requests, corev1.ResourceCPU).MilliValue()
		mem += quantity(c.Resources.Requests, corev1.ResourceMemory).Value()
	}
	return cpu, mem
}

func quantity(l corev1.ResourceList, n corev1.ResourceName) *resource.Quantity {
	q := l[n]
	return &q
}

func deref[T any](p *T, def T) T {
	if p == nil {
		return def
	}
	return *p
}

func orElse(s, def string) string {
	if s == "" {
		return def
	}
	return s
}

func sorted(m map[string]bool) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}
