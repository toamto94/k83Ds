package world

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	appsv1 "k8s.io/api/apps/v1"
	batchv1 "k8s.io/api/batch/v1"
	corev1 "k8s.io/api/core/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
)

func owned(kind, name string) []metav1.OwnerReference {
	yes := true
	return []metav1.OwnerReference{{Kind: kind, Name: name, Controller: &yes}}
}

func running(ready bool) corev1.PodStatus {
	return corev1.PodStatus{Phase: corev1.PodRunning, ContainerStatuses: []corev1.ContainerStatus{{Name: "app", Ready: ready, State: corev1.ContainerState{Running: &corev1.ContainerStateRunning{}}}}}
}

func waiting(reason string, phase corev1.PodPhase) corev1.PodStatus {
	return corev1.PodStatus{Phase: phase, ContainerStatuses: []corev1.ContainerStatus{{Name: "app", RestartCount: 3, State: corev1.ContainerState{Waiting: &corev1.ContainerStateWaiting{Reason: reason}}}}}
}

func TestPodStatus(t *testing.T) {
	now := metav1.Now()
	initFailed := corev1.PodStatus{Phase: corev1.PodPending, InitContainerStatuses: []corev1.ContainerStatus{{Name: "i", State: corev1.ContainerState{Waiting: &corev1.ContainerStateWaiting{Reason: "CrashLoopBackOff"}}}}}
	initRuns := corev1.PodStatus{Phase: corev1.PodPending, InitContainerStatuses: []corev1.ContainerStatus{{Name: "i", State: corev1.ContainerState{Running: &corev1.ContainerStateRunning{}}}}}
	noRoom := corev1.PodStatus{Phase: corev1.PodPending, Conditions: []corev1.PodCondition{{Type: corev1.PodScheduled, Status: corev1.ConditionFalse, Reason: corev1.PodReasonUnschedulable}}}
	crashed := corev1.PodStatus{Phase: corev1.PodRunning, ContainerStatuses: []corev1.ContainerStatus{{Name: "app", State: corev1.ContainerState{Terminated: &corev1.ContainerStateTerminated{ExitCode: 137, Reason: "OOMKilled"}}}}}
	for name, c := range map[string]struct {
		pod    corev1.Pod
		status string
		health Health
	}{
		"running":     {corev1.Pod{Status: running(true)}, "Running", Healthy},
		"not ready":   {corev1.Pod{Status: running(false)}, "Running", Degraded},
		"crash loop":  {corev1.Pod{Status: waiting("CrashLoopBackOff", corev1.PodRunning)}, "CrashLoopBackOff", Failing},
		"bad image":   {corev1.Pod{Status: waiting("ImagePullBackOff", corev1.PodPending)}, "ImagePullBackOff", Failing},
		"creating":    {corev1.Pod{Status: waiting("ContainerCreating", corev1.PodPending)}, "ContainerCreating", Starting},
		"out of mem":  {corev1.Pod{Status: crashed}, "OOMKilled", Failing},
		"no room":     {corev1.Pod{Status: noRoom}, "Unschedulable", Degraded},
		"done":        {corev1.Pod{Status: corev1.PodStatus{Phase: corev1.PodSucceeded}}, "Completed", Done},
		"evicted":     {corev1.Pod{Status: corev1.PodStatus{Phase: corev1.PodFailed, Reason: "Evicted"}}, "Evicted", Failing},
		"init failed": {corev1.Pod{Status: initFailed}, "Init:CrashLoopBackOff", Failing},
		"init runs":   {corev1.Pod{Spec: corev1.PodSpec{InitContainers: []corev1.Container{{Name: "i"}}}, Status: initRuns}, "Init:0/1", Starting},
		"deleted":     {corev1.Pod{ObjectMeta: metav1.ObjectMeta{DeletionTimestamp: &now}, Status: running(true)}, "Terminating", Terminating},
	} {
		if s, h := podStatus(&c.pod); s != c.status || h != c.health {
			t.Errorf("%s: got %s/%s, want %s/%s", name, s, h, c.status, c.health)
		}
	}
}

func TestBuild(t *testing.T) {
	meta := func(ns, name string, owner []metav1.OwnerReference) metav1.ObjectMeta {
		return metav1.ObjectMeta{Namespace: ns, Name: name, OwnerReferences: owner, Labels: map[string]string{"app": "web"}}
	}
	secretEnv := corev1.Container{Name: "app", Env: []corev1.EnvVar{
		{Name: "TOKEN", Value: "plain-text-password"},
		{Name: "KEY", ValueFrom: &corev1.EnvVarSource{SecretKeyRef: &corev1.SecretKeySelector{LocalObjectReference: corev1.LocalObjectReference{Name: "creds"}}}},
	}}
	st := Build(Source{
		Now:         time.Now(),
		Hidden:      map[string]bool{"hidden": true},
		Namespaces:  []*corev1.Namespace{{ObjectMeta: metav1.ObjectMeta{Name: "shop"}}, {ObjectMeta: metav1.ObjectMeta{Name: "hidden"}}},
		Deployments: []*appsv1.Deployment{{ObjectMeta: meta("shop", "web", nil)}},
		ReplicaSets: []*appsv1.ReplicaSet{{ObjectMeta: meta("shop", "web-1", owned("Deployment", "web"))}},
		CronJobs:    []*batchv1.CronJob{{ObjectMeta: meta("shop", "backup", nil)}},
		Jobs:        []*batchv1.Job{{ObjectMeta: meta("shop", "backup-1", owned("CronJob", "backup"))}},
		Pods: []*corev1.Pod{
			{ObjectMeta: meta("shop", "web-1-a", owned("ReplicaSet", "web-1")), Spec: corev1.PodSpec{NodeName: "n1", Containers: []corev1.Container{secretEnv}}, Status: running(true)},
			{ObjectMeta: meta("shop", "backup-1-a", owned("Job", "backup-1")), Status: corev1.PodStatus{Phase: corev1.PodSucceeded}},
			{ObjectMeta: meta("shop", "etcd-n1", owned("Node", "n1")), Status: running(true)},
			{ObjectMeta: meta("hidden", "x", nil), Spec: corev1.PodSpec{NodeName: "n1"}, Status: running(true)},
		},
		Nodes:    []*corev1.Node{{ObjectMeta: metav1.ObjectMeta{Name: "n1", Labels: map[string]string{"node-role.kubernetes.io/control-plane": ""}}}},
		Services: []*corev1.Service{{ObjectMeta: meta("shop", "web", nil), Spec: corev1.ServiceSpec{Selector: map[string]string{"app": "web"}}}},
	})

	for pod, want := range map[string]string{"shop/web-1-a": "Deployment/shop/web", "shop/backup-1-a": "CronJob/shop/backup", "shop/etcd-n1": ""} {
		if got := st["pods"][pod].(Pod).Workload; got != want {
			t.Errorf("%s belongs to %q, want %q", pod, got, want)
		}
	}
	if len(st["namespaces"]) != 1 || len(st["pods"]) != 3 {
		t.Errorf("a hidden namespace leaked: %d namespaces, %d pods", len(st["namespaces"]), len(st["pods"]))
	}
	if n := st["nodes"]["n1"].(Node); n.Pods != 2 || !n.ControlPlane {
		t.Errorf("node = %+v, want 2 pods (hidden ones still use the node) and the control plane role", n)
	}
	if s := st["services"]["shop/web"].(Service); len(s.Pods) != 2 {
		t.Errorf("service has pods %v, want the two that still run", s.Pods)
	}
	b, _ := json.Marshal(st)
	if !strings.Contains(string(b), `"secrets":["creds"]`) || strings.Contains(string(b), "plain-text-password") {
		t.Error("the model should name secrets and never carry environment values")
	}
}

func TestParseChecks(t *testing.T) {
	got := parseChecks("[+]ping ok\n[+]etcd ok\n[+]poststarthook/a ok\n[-]poststarthook/b failed: reason withheld\nreadyz check failed\n")
	want := []Check{{"ping", true}, {"etcd", true}, {"poststarthook/b", false}}
	if len(got) != len(want) {
		t.Fatalf("got %v", got)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("got %v, want %v", got[i], want[i])
		}
	}
}
