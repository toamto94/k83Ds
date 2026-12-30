// Command server reads the cluster it runs in and serves the game.
package main

import (
	"context"
	"errors"
	"flag"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"sync/atomic"
	"syscall"
	"time"

	"k8s.io/client-go/kubernetes"
	"k8s.io/client-go/tools/clientcmd"
	metrics "k8s.io/metrics/pkg/client/clientset/versioned"

	"github.com/toamto94/k83ds/server/internal/act"
	"github.com/toamto94/k83ds/server/internal/hub"
	"github.com/toamto94/k83ds/server/internal/world"
)

func main() {
	addr := flag.String("addr", ":8080", "address to listen on")
	web := flag.String("web", "/app/web", "folder with the built game")
	kubeconfig := flag.String("kubeconfig", os.Getenv("KUBECONFIG"), "kubeconfig for running outside a cluster")
	name := flag.String("cluster-name", "", "name shown in the game")
	hide := flag.String("hide-namespaces", "kube-public,kube-node-lease", "comma-separated namespaces that get no room")
	var ports world.Ports
	flag.IntVar(&ports.HTTP, "site-http-port", 80, "port at which browsers reach the ingress controller")
	flag.IntVar(&ports.HTTPS, "site-https-port", 443, "the same for HTTPS")
	actIn := flag.String("action-namespaces", "", "comma-separated namespaces in which players may act; empty switches actions off")
	actMax := flag.Int("action-max-replicas", 10, "most pods to which a player may scale a workload")
	flag.Parse()

	if err := run(*addr, *web, *kubeconfig, *name, *hide, ports, set(*actIn), int32(*actMax)); err != nil {
		slog.Error("stopped", "error", err)
		os.Exit(1)
	}
}

func run(addr, web, kubeconfig, name, hide string, ports world.Ports, actIn map[string]bool, actMax int32) error {
	// With an empty path this falls back to the service account in the pod.
	cfg, err := clientcmd.BuildConfigFromFlags("", kubeconfig)
	if err != nil {
		return err
	}
	cfg.UserAgent = "k83ds"
	client, err := kubernetes.NewForConfig(cfg)
	if err != nil {
		return err
	}
	usage, err := metrics.NewForConfig(cfg)
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	h := hub.New()
	var ready atomic.Bool
	w := &world.Watcher{Client: client, Metrics: usage, Name: name, Hidden: set(hide), Actions: actIn, Publish: h.Publish, Ports: ports, Watched: h.Watched, Ready: func() {
		ready.Store(true)
		slog.Info("the cluster is loaded")
	}}
	go w.Run(ctx)

	ok := func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte("ok")) }
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", ok)
	mux.HandleFunc("GET /readyz", func(w http.ResponseWriter, r *http.Request) {
		if !ready.Load() {
			http.Error(w, "still reading the cluster", http.StatusServiceUnavailable)
			return
		}
		ok(w, r)
	})
	mux.Handle("GET /api/stream", h)
	if len(actIn) > 0 {
		code := os.Getenv("ACTION_CODE")
		a := act.New(client, actIn, actMax, code)
		if code == "" {
			slog.Info("players need this access code to act on the cluster", "code", a.Code)
		}
		// Other websites that the player has open must not act in their name.
		mux.Handle("POST /api/actions", http.NewCrossOriginProtection().Handler(a))
	}
	mux.Handle("GET /", static(web))

	srv := &http.Server{Addr: addr, Handler: secure(mux), ReadHeaderTimeout: 10 * time.Second}
	go func() {
		<-ctx.Done()
		c, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		if srv.Shutdown(c) != nil {
			_ = srv.Close()
		}
	}()
	slog.Info("listening", "addr", addr)
	if err := srv.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}

// set reads a comma-separated list.
func set(list string) map[string]bool {
	out := map[string]bool{}
	for _, n := range strings.Split(list, ",") {
		if n = strings.TrimSpace(n); n != "" {
			out[n] = true
		}
	}
	return out
}

func static(dir string) http.Handler {
	files := http.FileServer(http.Dir(dir))
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/assets/") { // names contain a content hash
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		} else {
			w.Header().Set("Cache-Control", "no-cache")
		}
		files.ServeHTTP(w, r)
	})
}

func secure(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("X-Frame-Options", "SAMEORIGIN")
		h.Set("Referrer-Policy", "no-referrer")
		// frame-src and connect-src let the big displays show the sites behind the
		// cluster's ingresses, and find out first if the browser can reach them.
		h.Set("Content-Security-Policy", "default-src 'self'; frame-src http: https:; connect-src 'self' http: https:; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:")
		next.ServeHTTP(w, r)
	})
}
