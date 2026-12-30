package world

import (
	"context"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"

	corev1 "k8s.io/api/core/v1"
	netv1 "k8s.io/api/networking/v1"
	metav1 "k8s.io/apimachinery/pkg/apis/meta/v1"
)

func ingress(host, address string, tls bool, paths ...string) *netv1.Ingress {
	i := &netv1.Ingress{ObjectMeta: metav1.ObjectMeta{Namespace: "shop", Name: "web"}}
	r := netv1.IngressRule{Host: host}
	r.HTTP = &netv1.HTTPIngressRuleValue{}
	for _, p := range paths {
		r.HTTP.Paths = append(r.HTTP.Paths, netv1.HTTPIngressPath{Path: p, Backend: netv1.IngressBackend{Service: &netv1.IngressServiceBackend{Name: "svc" + strings.ReplaceAll(plainPath(p), "/", "-"), Port: netv1.ServiceBackendPort{Number: 80}}}})
	}
	i.Spec.Rules = []netv1.IngressRule{r}
	if tls {
		i.Spec.TLS = []netv1.IngressTLS{{Hosts: []string{host}}}
	}
	if address != "" {
		i.Status.LoadBalancer.Ingress = []netv1.IngressLoadBalancerIngress{{Hostname: address}}
	}
	return i
}

func TestFrontOf(t *testing.T) {
	for name, c := range map[string]struct {
		in      *netv1.Ingress
		ports   Ports
		url     string
		service string
	}{
		"plain":        {ingress("a.test", "", false, "/"), Ports{80, 443}, "http://a.test/", "svc-"},
		"shortest":     {ingress("a.test", "", false, "/api/v1", "/ui"), Ports{80, 443}, "http://a.test/ui", "svc-ui"},
		"regex":        {ingress("a.test", "", false, "/app(/|$)(.*)"), Ports{80, 443}, "http://a.test/app", "svc-app"},
		"tls":          {ingress("a.test", "", true, "/"), Ports{80, 443}, "https://a.test/", "svc-"},
		"other ports":  {ingress("a.test", "", true, "/"), Ports{8080, 8443}, "https://a.test:8443/", "svc-"},
		"no host":      {ingress("", "localhost", false, "/"), Ports{8080, 8443}, "http://localhost:8080/", "svc-"},
		"no address":   {ingress("", "", false, "/"), Ports{80, 443}, "", "svc-"},
		"only a star":  {ingress("*.a.test", "10.0.0.1", false, "/"), Ports{80, 443}, "", ""},
		"nothing else": {ingress("a.test", "", false), Ports{80, 443}, "http://a.test/", ""},
	} {
		if f := frontOf(c.in, c.ports); f.url != c.url || f.service != c.service {
			t.Errorf("%s: got %q from %q, want %q from %q", name, f.url, f.service, c.url, c.service)
		}
	}
}

func TestFrameRules(t *testing.T) {
	for name, c := range map[string]struct {
		h    http.Header
		want []string
	}{
		"free":          {http.Header{}, []string{"*"}},
		"deny":          {http.Header{"X-Frame-Options": {"DENY"}}, nil},
		"same origin":   {http.Header{"X-Frame-Options": {"SAMEORIGIN"}}, nil},
		"none":          {http.Header{"Content-Security-Policy": {"default-src 'self'; frame-ancestors 'none'"}}, nil},
		"list":          {http.Header{"Content-Security-Policy": {"frame-ancestors 'self' http://localhost:8083"}}, []string{"http://localhost:8083"}},
		"csp wins":      {http.Header{"Content-Security-Policy": {"frame-ancestors *"}, "X-Frame-Options": {"DENY"}}, []string{"*"}},
		"other csp":     {http.Header{"Content-Security-Policy": {"default-src 'none'"}}, []string{"*"}},
		"file download": {http.Header{"Content-Type": {"application/zip"}}, nil},
	} {
		if got := frameRules(c.h); !(len(got) == 0 && len(c.want) == 0) && !reflect.DeepEqual(got, c.want) {
			t.Errorf("%s: got %v, want %v", name, got, c.want)
		}
	}
}

func TestRoutes(t *testing.T) {
	svc := func(_, name string) *corev1.Service {
		return &corev1.Service{Spec: corev1.ServiceSpec{Ports: []corev1.ServicePort{{Name: "https", Port: 9000}, {Name: "web", Port: 8000}}}}
	}
	f := front{url: "https://a.test/", host: "a.test", address: "10.1.2.3", service: "web", port: netv1.ServiceBackendPort{Name: "web"}}
	if got, want := routes(f, "shop", svc), []route{{"https", "10.1.2.3:443"}, {"http", "web.shop.svc:8000"}}; !reflect.DeepEqual(got, want) {
		t.Errorf("got %v, want %v", got, want)
	}
	f.address, f.port = "localhost", netv1.ServiceBackendPort{Number: 9000}
	if got, want := routes(f, "shop", svc), []route{{"https", "web.shop.svc:9000"}}; !reflect.DeepEqual(got, want) {
		t.Errorf("got %v, want %v", got, want)
	}
}

func TestVisit(t *testing.T) {
	mux := http.NewServeMux()
	mux.HandleFunc("/{$}", func(w http.ResponseWriter, r *http.Request) {
		if r.Host != "a.test" {
			t.Errorf("the site was asked as %q", r.Host)
		}
		http.Redirect(w, r, "http://a.test/login", http.StatusFound)
	})
	mux.HandleFunc("/login", func(w http.ResponseWriter, _ *http.Request) { w.Header().Set("X-Frame-Options", "DENY") })
	mux.HandleFunc("/sso", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "http://login.test/", http.StatusFound)
	})
	mux.HandleFunc("/loop", func(w http.ResponseWriter, r *http.Request) { http.Redirect(w, r, "/loop", http.StatusFound) })
	mux.HandleFunc("/down", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusServiceUnavailable) })
	srv := httptest.NewServer(mux)
	defer srv.Close()
	way := route{"http", srv.Listener.Addr().String()}
	dead := route{"http", "127.0.0.1:1"}
	for path, code := range map[string]int{"/": 200, "/sso": 302, "/loop": 302, "/down": 503} {
		got := visit(context.Background(), front{url: "http://a.test" + path, host: "a.test", path: path}, []route{dead, way})
		if got.Code != code || (path != "/down" && len(got.Frame) != 0) {
			t.Errorf("%s: got %+v, want status %d", path, got, code)
		}
	}
	if got := visit(context.Background(), front{url: "http://a.test/", host: "a.test", path: "/"}, []route{dead}); got.Code != 0 {
		t.Errorf("a site without an answer got status %d", got.Code)
	}
}
