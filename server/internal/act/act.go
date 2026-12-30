// Package act lets a player change the cluster, in three small ways: replace a
// pod, add one pod to a workload and remove one. It is off unless the
// installation names the namespaces in which it may happen.
package act

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"sync"
	"time"

	autoscalingv1 "k8s.io/api/autoscaling/v1"
	policyv1 "k8s.io/api/policy/v1"
	apierrors "k8s.io/apimachinery/pkg/api/errors"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
	"k8s.io/client-go/kubernetes"
)

const (
	timeout  = 10 * time.Second
	maxBody  = 4 << 10
	mistrust = time.Second // between two guesses at the code
)

// Request is one action. A player adds or removes one pod at a time, and names
// the number of pods it was decided on.
type Request struct {
	Do   string `json:"do"`   // "replace", "add" or "remove"
	Kind string `json:"kind"` // of the workload, for "add" and "remove"
	NS   string `json:"ns"`
	Name string `json:"name"`
	From int32  `json:"from"`
}

// Refusal is an answer that the player can read.
type Refusal struct {
	Status int
	Text   string
}

func (r Refusal) Error() string { return r.Text }

func refuse(status int, format string, a ...any) error {
	return Refusal{status, fmt.Sprintf(format, a...)}
}

type Handler struct {
	Client     kubernetes.Interface
	Namespaces map[string]bool
	Max        int32 // most pods that "add" leads to
	Code       string

	guess sync.Mutex
	wait  time.Duration // after a wrong code
}

// New makes a handler. Without a code it invents one.
func New(client kubernetes.Interface, namespaces map[string]bool, most int32, code string) *Handler {
	if code == "" {
		code = rand.Text()[:10]
	}
	return &Handler{Client: client, Namespaces: namespaces, Max: most, Code: code, wait: mistrust}
}

func (h *Handler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	err := h.serve(w, r)
	if err == nil {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	var no Refusal
	if !errors.As(err, &no) {
		slog.Error("an action failed", "error", err)
		no = Refusal{http.StatusBadGateway, "The cluster did not carry this out. The log of the game says why."}
	}
	http.Error(w, no.Text, no.Status)
}

func (h *Handler) serve(w http.ResponseWriter, r *http.Request) error {
	// Browsers send only plain letters in headers, so the game escapes the code.
	code, err := url.PathUnescape(r.Header.Get("X-Action-Code"))
	if err != nil || !h.knows(code) {
		return refuse(http.StatusUnauthorized, "The access code is missing or wrong. Press Esc and enter it in the menu.")
	}
	var q Request
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxBody))
	d.DisallowUnknownFields()
	if d.Decode(&q) != nil || q.Name == "" {
		return refuse(http.StatusBadRequest, "The game sent something that the server does not understand. Reload the page.")
	}
	if !h.Namespaces[q.NS] {
		return refuse(http.StatusForbidden, "Actions are not allowed in this namespace.")
	}
	ctx, cancel := context.WithTimeout(r.Context(), timeout)
	defer cancel()
	switch q.Do {
	case "replace":
		err = h.replace(ctx, q)
	case "add", "remove":
		err = h.scale(ctx, q)
	default:
		return refuse(http.StatusBadRequest, "The server does not know this action.")
	}
	slog.Info("action", "do", q.Do, "kind", q.Kind, "namespace", q.NS, "name", q.Name, "from", q.From, "client", r.RemoteAddr, "error", err)
	return explain(err)
}

// knows checks the code. Guesses wait in one line, so trying many takes long.
func (h *Handler) knows(code string) bool {
	h.guess.Lock()
	defer h.guess.Unlock()
	if subtle.ConstantTimeCompare([]byte(code), []byte(h.Code)) == 1 {
		return true
	}
	if code != "" {
		time.Sleep(h.wait)
	}
	return false
}

// replace evicts a pod. Unlike deleting it, this respects disruption budgets.
func (h *Handler) replace(ctx context.Context, q Request) error {
	p, err := h.Client.CoreV1().Pods(q.NS).Get(ctx, q.Name, metav1.GetOptions{})
	if err != nil {
		return err
	}
	if p.DeletionTimestamp != nil {
		return refuse(http.StatusConflict, "This pod is already shutting down.")
	}
	o := metav1.GetControllerOf(p)
	if o == nil || (o.Kind != "ReplicaSet" && o.Kind != "StatefulSet" && o.Kind != "DaemonSet") {
		return refuse(http.StatusConflict, "Nothing would start this pod again, so the game leaves it alone.")
	}
	return h.Client.CoreV1().Pods(q.NS).EvictV1(ctx, &policyv1.Eviction{
		ObjectMeta:    metav1.ObjectMeta{Namespace: q.NS, Name: q.Name},
		DeleteOptions: &metav1.DeleteOptions{Preconditions: &metav1.Preconditions{UID: &p.UID}},
	})
}

func (h *Handler) scale(ctx context.Context, q Request) error {
	var get func(context.Context, string, metav1.GetOptions) (*autoscalingv1.Scale, error)
	var put func(context.Context, string, *autoscalingv1.Scale, metav1.UpdateOptions) (*autoscalingv1.Scale, error)
	switch q.Kind {
	case "Deployment":
		c := h.Client.AppsV1().Deployments(q.NS)
		get, put = c.GetScale, c.UpdateScale
	case "StatefulSet":
		c := h.Client.AppsV1().StatefulSets(q.NS)
		get, put = c.GetScale, c.UpdateScale
	default:
		return refuse(http.StatusBadRequest, "Only deployments and stateful sets can change their number of pods.")
	}
	s, err := get(ctx, q.Name, metav1.GetOptions{})
	if err != nil {
		return err
	}
	if s.Spec.Replicas != q.From {
		return refuse(http.StatusConflict, "The number of pods has changed in the meantime. Look again.")
	}
	switch {
	case q.Do == "add" && q.From >= h.Max:
		return refuse(http.StatusConflict, "The game adds no more than %d pods to a workload.", h.Max)
	case q.Do == "add":
		s.Spec.Replicas++
	case q.From <= 1:
		return refuse(http.StatusConflict, "This is the last pod. The game does not switch a workload off.")
	default:
		s.Spec.Replicas--
	}
	// The scale carries its resource version, so a change in between is a conflict.
	_, err = put(ctx, q.Name, s, metav1.UpdateOptions{})
	return err
}

func explain(err error) error {
	switch {
	case err == nil:
		return nil
	case apierrors.IsNotFound(err):
		return refuse(http.StatusNotFound, "It no longer exists.")
	case apierrors.IsConflict(err):
		return refuse(http.StatusConflict, "Somebody else changed it at the same moment. Look again.")
	case apierrors.IsTooManyRequests(err):
		return refuse(http.StatusConflict, "A disruption budget protects this pod right now.")
	case apierrors.IsForbidden(err):
		return refuse(http.StatusForbidden, "The cluster does not allow the game to do this.")
	}
	return err
}
