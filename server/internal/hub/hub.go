// Package hub sends the world to browsers with server-sent events: a full
// picture first, then only what changed. Plain HTTP passes through
// `kubectl port-forward` and every ingress controller without extra set-up.
package hub

import (
	"bytes"
	"compress/gzip"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/toamto94/k83ds/server/internal/world"
)

type raw = map[string]map[string]json.RawMessage

// Patch is one message. With Full set, the receiver drops what it had.
type Patch struct {
	Full bool                `json:"full,omitempty"`
	Set  raw                 `json:"set,omitempty"`
	Del  map[string][]string `json:"del,omitempty"`
}

type Hub struct {
	mu      sync.Mutex
	state   raw
	clients map[chan []byte]struct{}
}

func New() *Hub { return &Hub{clients: map[chan []byte]struct{}{}} }

// Publish compares the new state with the last one and sends the difference.
func (h *Hub) Publish(s world.State) {
	next := raw{}
	for kind, objs := range s {
		next[kind] = make(map[string]json.RawMessage, len(objs))
		for id, o := range objs {
			b, err := json.Marshal(o)
			if err != nil {
				continue
			}
			next[kind][id] = b
		}
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	p := diff(h.state, next)
	h.state = next
	if len(p.Set) == 0 && len(p.Del) == 0 {
		return
	}
	b, _ := json.Marshal(p)
	for c := range h.clients {
		select {
		case c <- b:
		default:
			// Too slow to keep up. Closing makes the browser reconnect and
			// start again from a full picture.
			delete(h.clients, c)
			close(c)
		}
	}
}

func diff(old, next raw) Patch {
	p := Patch{Set: raw{}, Del: map[string][]string{}}
	for kind, objs := range next {
		for id, b := range objs {
			if !bytes.Equal(old[kind][id], b) {
				if p.Set[kind] == nil {
					p.Set[kind] = map[string]json.RawMessage{}
				}
				p.Set[kind][id] = b
			}
		}
	}
	for kind, objs := range old {
		for id := range objs {
			if _, ok := next[kind][id]; !ok {
				p.Del[kind] = append(p.Del[kind], id)
			}
		}
	}
	return p
}

// Watched reports whether any browser is connected.
func (h *Hub) Watched() bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	return len(h.clients) > 0
}

func (h *Hub) subscribe() (chan []byte, []byte) {
	h.mu.Lock()
	defer h.mu.Unlock()
	c := make(chan []byte, 32)
	h.clients[c] = struct{}{}
	b, _ := json.Marshal(Patch{Full: true, Set: h.state})
	return c, b
}

func (h *Hub) unsubscribe(c chan []byte) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if _, ok := h.clients[c]; ok {
		delete(h.clients, c)
		close(c)
	}
}

// ServeHTTP is the event stream.
func (h *Hub) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	fl, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "streaming is not supported", http.StatusInternalServerError)
		return
	}
	hd := w.Header()
	hd.Set("Content-Type", "text/event-stream")
	hd.Set("Cache-Control", "no-store")
	hd.Set("X-Accel-Buffering", "no") // nginx would hold events back
	hd.Set("Vary", "Accept-Encoding")

	send := func(b []byte) error {
		_, err := fmt.Fprintf(w, "data: %s\n\n", b)
		fl.Flush()
		return err
	}
	if strings.Contains(r.Header.Get("Accept-Encoding"), "gzip") {
		hd.Set("Content-Encoding", "gzip")
		z := gzip.NewWriter(w)
		defer z.Close()
		send = func(b []byte) error {
			if _, err := fmt.Fprintf(z, "data: %s\n\n", b); err != nil {
				return err
			}
			if err := z.Flush(); err != nil {
				return err
			}
			fl.Flush()
			return nil
		}
	}

	c, first := h.subscribe()
	defer h.unsubscribe(c)
	if send(first) != nil {
		return
	}
	beat := time.NewTicker(20 * time.Second)
	defer beat.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case b, ok := <-c:
			if !ok || send(b) != nil {
				return
			}
		case <-beat.C:
			if send([]byte("{}")) != nil {
				return
			}
		}
	}
}
