package world

import (
	"context"
	"crypto/tls"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"sort"
	"strings"
	"sync"
	"time"

	corev1 "k8s.io/api/core/v1"
	netv1 "k8s.io/api/networking/v1"
	"k8s.io/apimachinery/pkg/util/intstr"
)

const (
	siteLook    = 2 * time.Second  // how often to look for sites that are due
	siteAgain   = time.Minute      // between two checks of a site that answers
	siteRetry   = 15 * time.Second // between two checks of a site that does not
	siteTimeout = 4 * time.Second
	siteAtOnce  = 8
	siteHops    = 5
)

// Ports are where the ingress controller listens, as seen by the player's
// browser. Local clusters often publish it on other ports than 80 and 443.
type Ports struct{ HTTP, HTTPS int }

// Site is what one request to the website behind an ingress said.
type Site struct {
	Code int // HTTP status, or 0 without an answer
	// Frame lists who may show the site inside another page, in the words of
	// the CSP directive frame-ancestors. "*" is everybody, empty is nobody.
	Frame []string
}

// front is the page of an ingress that a player should see first, and the
// service that answers for it.
type front struct {
	url     string // for the browser; "" when the ingress names no address
	host    string
	path    string
	address string // of the ingress controller, when it reported one
	service string
	port    netv1.ServiceBackendPort
}

func frontOf(i *netv1.Ingress, p Ports) front {
	var f front
	for _, a := range i.Status.LoadBalancer.Ingress {
		if f.address = orElse(a.IP, a.Hostname); f.address != "" {
			break
		}
	}
	use := func(b *netv1.IngressBackend) {
		if b != nil && b.Service != nil {
			f.service, f.port = b.Service.Name, b.Service.Port
		}
	}
	use(i.Spec.DefaultBackend)
	f.path = "/"

	// The first rule with a real host wins, then one without a host.
	var rule *netv1.IngressRule
	for n := range i.Spec.Rules {
		r := &i.Spec.Rules[n]
		if strings.HasPrefix(r.Host, "*") {
			continue
		}
		if rule == nil || (rule.Host == "" && r.Host != "") {
			rule = r
		}
	}
	if rule != nil {
		f.host = rule.Host
		if rule.HTTP != nil {
			best := ""
			for n := range rule.HTTP.Paths {
				path := plainPath(rule.HTTP.Paths[n].Path)
				if best == "" || len(path) < len(best) {
					best = path
					use(&rule.HTTP.Paths[n].Backend)
				}
			}
			f.path = orElse(best, "/")
		}
	}
	if f.host == "" && (rule != nil || len(i.Spec.Rules) == 0) {
		f.host = f.address
	}
	if f.host == "" {
		return f
	}
	u := url.URL{Scheme: "http", Host: f.host, Path: f.path}
	port, usual := p.HTTP, 80
	if encrypted(i, f.host) {
		u.Scheme, port, usual = "https", p.HTTPS, 443
	}
	if port != 0 && port != usual {
		u.Host = net.JoinHostPort(f.host, fmt.Sprint(port))
	} else if strings.Contains(f.host, ":") { // IPv6
		u.Host = "[" + f.host + "]"
	}
	f.url = u.String()
	return f
}

// plainPath cuts a path off where a regular expression starts, which some
// controllers allow: "/api(/|$)(.*)" becomes "/api".
func plainPath(p string) string {
	if n := strings.IndexAny(p, `([{*+?|^$\`); n >= 0 {
		p = p[:n]
	}
	if !strings.HasPrefix(p, "/") {
		p = "/" + p
	}
	return p
}

func encrypted(i *netv1.Ingress, host string) bool {
	for _, t := range i.Spec.TLS {
		if len(t.Hosts) == 0 {
			return true
		}
		for _, h := range t.Hosts {
			if _, parent, ok := strings.Cut(host, "."); h == host || (ok && h == "*."+parent) {
				return true
			}
		}
	}
	return false
}

// checker asks the website behind each ingress for its first page, to learn if
// it works and if it may be shown inside the game. Only the status and the
// frame rules are kept.
type checker struct {
	mu    sync.Mutex
	sites map[string]Site
	seen  map[string]sighting
}
type sighting struct {
	what string // the front that was checked; a changed ingress is checked again
	at   time.Time
}

func (c *checker) all() map[string]Site {
	c.mu.Lock()
	defer c.mu.Unlock()
	out := make(map[string]Site, len(c.sites))
	for k, v := range c.sites {
		out[k] = v
	}
	return out
}

// check visits every site that is due and reports whether anything changed.
func (c *checker) check(ctx context.Context, ingresses []*netv1.Ingress, service func(ns, name string) *corev1.Service) bool {
	var wg sync.WaitGroup
	slots, now, changed, live := make(chan struct{}, siteAtOnce), time.Now(), false, map[string]bool{}
	for _, i := range ingresses {
		id, f := key(i.Namespace, i.Name), frontOf(i, Ports{})
		live[id] = true
		what := fmt.Sprint(f)
		c.mu.Lock()
		last, wait := c.seen[id], siteAgain
		if s := c.sites[id]; s.Code == 0 || s.Code >= 400 {
			wait = siteRetry
		}
		due := last.what != what || now.Sub(last.at) >= wait
		if due {
			c.seen[id] = sighting{what, now}
		}
		c.mu.Unlock()
		if !due || f.url == "" {
			continue
		}
		wg.Add(1)
		slots <- struct{}{}
		go func() {
			defer func() { <-slots; wg.Done() }()
			s := visit(ctx, f, routes(f, i.Namespace, service))
			c.mu.Lock()
			defer c.mu.Unlock()
			if fmt.Sprint(c.sites[id]) != fmt.Sprint(s) {
				c.sites[id], changed = s, true
			}
		}()
	}
	wg.Wait()
	c.mu.Lock()
	defer c.mu.Unlock()
	for id := range c.seen {
		if !live[id] {
			delete(c.seen, id)
			delete(c.sites, id)
		}
	}
	return changed
}

// route is one way to reach a site from inside the cluster.
type route struct{ scheme, addr string }

// routes prefers the ingress controller, because that is the way a browser
// takes and it may add headers. Where the controller has no address that works
// from here, as on kind, the service itself answers.
func routes(f front, ns string, service func(ns, name string) *corev1.Service) (out []route) {
	if ip := net.ParseIP(f.address); f.address != "" && f.address != "localhost" && (ip == nil || !ip.IsLoopback()) {
		if strings.HasPrefix(f.url, "https:") {
			out = append(out, route{"https", net.JoinHostPort(f.address, "443")})
		} else {
			out = append(out, route{"http", net.JoinHostPort(f.address, "80")})
		}
	}
	if f.service == "" {
		return out
	}
	number, name := f.port.Number, f.port.Name
	if s := service(ns, f.service); s != nil {
		for _, p := range s.Spec.Ports {
			if (name != "" && p.Name == name) || (name == "" && p.Port == number) {
				number, name = p.Port, p.Name
				if p.TargetPort.Type == intstr.String && name == "" {
					name = p.TargetPort.StrVal
				}
				break
			}
		}
	}
	if number == 0 {
		return out
	}
	scheme := "http"
	if number == 443 || number == 8443 || strings.HasPrefix(name, "https") {
		scheme = "https"
	}
	return append(out, route{scheme, net.JoinHostPort(f.service+"."+ns+".svc", fmt.Sprint(number))})
}

func visit(ctx context.Context, f front, ways []route) Site {
	for _, w := range ways {
		if s, ok := ask(ctx, f, w); ok {
			return s
		}
	}
	return Site{}
}

func ask(ctx context.Context, f front, w route) (Site, bool) {
	ctx, cancel := context.WithTimeout(ctx, siteTimeout)
	defer cancel()
	t := &http.Transport{
		// Certificates of local clusters are often self-signed. Nothing secret is
		// sent and only the status and the frame rules are read, so that is fine.
		TLSClientConfig:   &tls.Config{InsecureSkipVerify: true, ServerName: f.host},
		DisableKeepAlives: true,
	}
	client := &http.Client{Transport: t, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	at := &url.URL{Scheme: w.scheme, Host: w.addr, Path: f.path}
	for hop := 0; ; hop++ {
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, at.String(), nil)
		if err != nil {
			return Site{}, false
		}
		req.Host = f.host
		req.Header.Set("User-Agent", "k83ds")
		req.Header.Set("Accept", "text/html,*/*;q=0.8")
		if strings.HasPrefix(f.url, "https:") {
			req.Header.Set("X-Forwarded-Proto", "https")
		}
		res, err := client.Do(req)
		if err != nil {
			return Site{}, false
		}
		_ = res.Body.Close()
		site := Site{Code: res.StatusCode, Frame: frameRules(res.Header)}
		to := res.Header.Get("Location")
		if res.StatusCode < 300 || res.StatusCode >= 400 || to == "" {
			return site, true
		}
		next, err := url.Parse(to)
		if err != nil || hop == siteHops {
			return Site{Code: res.StatusCode}, true
		}
		if h := next.Hostname(); h != "" && h != f.host {
			// Mostly a login page elsewhere, which this check cannot judge.
			return Site{Code: res.StatusCode}, true
		}
		// Stay on the same way in, whatever address the site believes it has.
		n := at.ResolveReference(&url.URL{Path: next.Path, RawQuery: next.RawQuery})
		if next.Scheme == "https" && w.scheme == "http" && w.addr == net.JoinHostPort(f.address, "80") {
			w = route{"https", net.JoinHostPort(f.address, "443")}
		}
		n.Scheme, n.Host = w.scheme, w.addr
		at = n
	}
}

// frameRules reads who may embed a page. frame-ancestors replaces the older
// X-Frame-Options where a page sends both.
func frameRules(h http.Header) []string {
	// A file download would show nothing.
	if t := h.Get("Content-Type"); t != "" && !strings.HasPrefix(t, "text/") && !strings.HasPrefix(t, "image/") && !strings.Contains(t, "json") && !strings.Contains(t, "xhtml") {
		return nil
	}
	var rules []string
	found := false
	for _, policy := range h.Values("Content-Security-Policy") {
		for _, d := range strings.FieldsFunc(policy, func(r rune) bool { return r == ';' || r == ',' }) {
			w := strings.Fields(d)
			if len(w) == 0 || !strings.EqualFold(w[0], "frame-ancestors") {
				continue
			}
			if found { // several policies must all agree; that is rare, so say no
				return nil
			}
			found = true
			for _, s := range w[1:] {
				// 'self' is the site itself, and the game is another one.
				if !strings.HasPrefix(s, "'") {
					rules = append(rules, s)
				}
			}
		}
	}
	if found {
		sort.Strings(rules)
		return rules
	}
	if x := h.Get("X-Frame-Options"); strings.EqualFold(x, "deny") || strings.EqualFold(x, "sameorigin") {
		return nil
	}
	return []string{"*"}
}
