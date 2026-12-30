package act

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	autoscalingv1 "k8s.io/api/autoscaling/v1"
	corev1 "k8s.io/api/core/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/apimachinery/pkg/runtime"
	"k8s.io/client-go/kubernetes/fake"
	k8stesting "k8s.io/client-go/testing"
)

func pod(name, owner string) *corev1.Pod {
	p := &corev1.Pod{ObjectMeta: metav1.ObjectMeta{Namespace: "shop", Name: name}}
	if owner != "" {
		yes := true
		p.OwnerReferences = []metav1.OwnerReference{{Kind: owner, Name: "o", Controller: &yes}}
	}
	return p
}

func TestActions(t *testing.T) {
	now := metav1.Now()
	leaving := pod("leaving", "ReplicaSet")
	leaving.DeletionTimestamp, leaving.Finalizers = &now, []string{"x/y"}

	for name, c := range map[string]struct {
		code, body string
		status     int
		did        string // the write that reached the cluster
	}{
		"replace":               {"open", `{"do":"replace","ns":"shop","name":"web"}`, 204, "evict web"},
		"replace a lone pod":    {"open", `{"do":"replace","ns":"shop","name":"lone"}`, 409, ""},
		"replace a job's pod":   {"open", `{"do":"replace","ns":"shop","name":"job"}`, 409, ""},
		"replace a leaving pod": {"open", `{"do":"replace","ns":"shop","name":"leaving"}`, 409, ""},
		"replace nothing":       {"open", `{"do":"replace","ns":"shop","name":"none"}`, 404, ""},
		"add":                   {"open", `{"do":"add","kind":"Deployment","ns":"shop","name":"web","from":3}`, 204, "scale 4"},
		"remove":                {"open", `{"do":"remove","kind":"StatefulSet","ns":"shop","name":"web","from":3}`, 204, "scale 2"},
		"add on old numbers":    {"open", `{"do":"add","kind":"Deployment","ns":"shop","name":"web","from":2}`, 409, ""},
		"add above the limit":   {"open", `{"do":"add","kind":"Deployment","ns":"shop","name":"full","from":5}`, 409, ""},
		"remove the last":       {"open", `{"do":"remove","kind":"Deployment","ns":"shop","name":"one","from":1}`, 409, ""},
		"scale a daemon set":    {"open", `{"do":"add","kind":"DaemonSet","ns":"shop","name":"web","from":3}`, 400, ""},
		"other namespace":       {"open", `{"do":"add","kind":"Deployment","ns":"kube-system","name":"web","from":3}`, 403, ""},
		"no code":               {"", `{"do":"replace","ns":"shop","name":"web"}`, 401, ""},
		"wrong code":            {"shut", `{"do":"replace","ns":"shop","name":"web"}`, 401, ""},
		"unknown action":        {"open", `{"do":"delete","ns":"shop","name":"web"}`, 400, ""},
		"nonsense":              {"open", `{"do":`, 400, ""},
	} {
		t.Run(name, func(t *testing.T) {
			client := fake.NewClientset(pod("web", "ReplicaSet"), pod("lone", ""), pod("job", "Job"), leaving)
			did := ""
			client.PrependReactor("create", "pods", func(a k8stesting.Action) (bool, runtime.Object, error) {
				if a.GetSubresource() == "eviction" {
					did = "evict " + a.(k8stesting.CreateAction).GetObject().(metav1.Object).GetName()
				}
				return true, nil, nil
			})
			client.PrependReactor("get", "*", func(a k8stesting.Action) (bool, runtime.Object, error) {
				if a.GetSubresource() != "scale" {
					return false, nil, nil
				}
				n := map[string]int32{"web": 3, "full": 5, "one": 1}[a.(k8stesting.GetAction).GetName()]
				return true, &autoscalingv1.Scale{Spec: autoscalingv1.ScaleSpec{Replicas: n}}, nil
			})
			client.PrependReactor("update", "*", func(a k8stesting.Action) (bool, runtime.Object, error) {
				s := a.(k8stesting.UpdateAction).GetObject().(*autoscalingv1.Scale)
				did = "scale " + string('0'+s.Spec.Replicas)
				return true, s, nil
			})
			h := New(client, map[string]bool{"shop": true}, 5, "öffne dich")
			h.wait = 0
			r := httptest.NewRequest(http.MethodPost, "/api/actions", strings.NewReader(c.body))
			code := c.code
			if code == "open" {
				code = "%C3%B6ffne%20dich"
			}
			r.Header.Set("X-Action-Code", code)
			w := httptest.NewRecorder()
			h.ServeHTTP(w, r)
			if w.Code != c.status || did != c.did {
				t.Errorf("got %d %q and %q, want %d and %q", w.Code, w.Body, did, c.status, c.did)
			}
		})
	}
}

func TestInventedCode(t *testing.T) {
	a, b := New(nil, nil, 5, ""), New(nil, nil, 5, "")
	if len(a.Code) != 10 || a.Code == b.Code {
		t.Errorf("codes %q and %q should be long and different", a.Code, b.Code)
	}
	if a.knows("") || !a.knows(a.Code) {
		t.Error("only the code itself should be accepted")
	}
}
