package hub

import (
	"bufio"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/toamto94/k83ds/server/internal/world"
)

func TestStream(t *testing.T) {
	h := New()
	h.Publish(world.State{"pods": {"a": 1, "b": 1}})
	srv := httptest.NewServer(h)
	defer srv.Close()
	res, err := http.Get(srv.URL) // the client unpacks gzip by itself
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	in := bufio.NewReader(res.Body)
	next := func() (p Patch) {
		line, err := in.ReadString('\n')
		if err != nil {
			t.Fatal(err)
		}
		_, _ = in.ReadString('\n')
		if err := json.Unmarshal([]byte(strings.TrimPrefix(line, "data: ")), &p); err != nil {
			t.Fatal(err)
		}
		return p
	}

	if p := next(); !p.Full || len(p.Set["pods"]) != 2 {
		t.Fatalf("first message = %+v, want the full state", p)
	}
	h.Publish(world.State{"pods": {"a": 1, "b": 1}}) // unchanged, so nothing is sent
	h.Publish(world.State{"pods": {"a": 2, "c": 1}})
	p := next()
	if p.Full || len(p.Set["pods"]) != 2 || string(p.Set["pods"]["a"]) != "2" || len(p.Del["pods"]) != 1 || p.Del["pods"][0] != "b" {
		t.Fatalf("second message = %+v, want a and c set and b deleted", p)
	}
}
