// Package world turns Kubernetes objects into the small, flat model that the
// game draws. The model is deliberately poor in detail: it carries no
// ConfigMap or Secret contents, no environment variables and no annotations.
package world

// Health is the one state the game animates. It folds the many Kubernetes
// conditions into something a player can see from across a room.
type Health string

const (
	Healthy     Health = "ok"
	Starting    Health = "starting"
	Degraded    Health = "degraded"
	Failing     Health = "failing"
	Done        Health = "done"
	Terminating Health = "terminating"
)

type Cluster struct {
	Name     string  `json:"name"`
	Version  string  `json:"version"`
	Metrics  bool    `json:"metrics"`
	APIReady bool    `json:"apiReady"`
	Checks   []Check `json:"checks,omitempty"`
}

// Check is one line of the API server's /readyz?verbose report.
type Check struct {
	Name string `json:"name"`
	OK   bool   `json:"ok"`
}

type Node struct {
	Name         string   `json:"name"`
	ControlPlane bool     `json:"controlPlane"`
	Ready        bool     `json:"ready"`
	Cordoned     bool     `json:"cordoned"`
	Pressure     []string `json:"pressure,omitempty"`
	CPU          int64    `json:"cpu"` // allocatable, millicores
	Mem          int64    `json:"mem"` // allocatable, bytes
	CPUReq       int64    `json:"cpuReq"`
	MemReq       int64    `json:"memReq"`
	CPUUse       int64    `json:"cpuUse"`
	MemUse       int64    `json:"memUse"`
	Pods         int      `json:"pods"`
	MaxPods      int64    `json:"maxPods"`
	Version      string   `json:"version"`
	OS           string   `json:"os"`
	Arch         string   `json:"arch"`
	Zone         string   `json:"zone,omitempty"`
	Created      int64    `json:"created"`
}

type Namespace struct {
	Name        string `json:"name"`
	Terminating bool   `json:"terminating"`
	Actions     bool   `json:"actions,omitempty"` // whether players may act here
	Created     int64  `json:"created"`
}

type Workload struct {
	Kind      string `json:"kind"`
	Namespace string `json:"ns"`
	Name      string `json:"name"`
	Desired   int32  `json:"desired"`
	Ready     int32  `json:"ready"`
	Schedule  string `json:"schedule,omitempty"`
	Suspended bool   `json:"suspended,omitempty"`
	Created   int64  `json:"created"`
}

type Container struct {
	Name     string `json:"name"`
	Image    string `json:"image"`
	Ready    bool   `json:"ready"`
	State    string `json:"state"`
	Restarts int32  `json:"restarts"`
}

type Pod struct {
	Namespace  string      `json:"ns"`
	Name       string      `json:"name"`
	Node       string      `json:"node"`
	Workload   string      `json:"workload"` // id of the owning workload, or ""
	Status     string      `json:"status"`   // what `kubectl get pods` would print
	Health     Health      `json:"health"`
	Restarts   int32       `json:"restarts"`
	Containers []Container `json:"containers"`
	CPUReq     int64       `json:"cpuReq"`
	MemReq     int64       `json:"memReq"`
	CPUUse     int64       `json:"cpuUse"`
	MemUse     int64       `json:"memUse"`
	IP         string      `json:"ip,omitempty"`
	Claims     []string    `json:"claims,omitempty"`
	ConfigMaps []string    `json:"configMaps,omitempty"`
	Secrets    []string    `json:"secrets,omitempty"` // names only, taken from the pod spec
	Created    int64       `json:"created"`
}

type Service struct {
	Namespace string   `json:"ns"`
	Name      string   `json:"name"`
	Type      string   `json:"type"`
	ClusterIP string   `json:"clusterIP"`
	External  []string `json:"external,omitempty"`
	Ports     []string `json:"ports"`
	Pods      []string `json:"pods"`
	Created   int64    `json:"created"`
}

type Ingress struct {
	Namespace string   `json:"ns"`
	Name      string   `json:"name"`
	Hosts     []string `json:"hosts"`
	Services  []string `json:"services"`
	TLS       bool     `json:"tls"`
	URL       string   `json:"url,omitempty"`   // for the player's browser; "" when the ingress names no address
	Code      int      `json:"code,omitempty"`  // HTTP status of the site, 0 while unknown
	Frame     []string `json:"frame,omitempty"` // who may embed the site, see Site
	Created   int64    `json:"created"`
}

type Claim struct {
	Namespace string `json:"ns"`
	Name      string `json:"name"`
	Phase     string `json:"phase"`
	Class     string `json:"class"`
	Bytes     int64  `json:"bytes"`
	Created   int64  `json:"created"`
}

type Event struct {
	Namespace string `json:"ns"`
	Kind      string `json:"kind"`
	Object    string `json:"object"`
	Reason    string `json:"reason"`
	Message   string `json:"message"`
	Count     int32  `json:"count"`
	Last      int64  `json:"last"`
}

// State maps kind -> id -> object. Keeping it generic lets the hub diff two
// states without knowing what is in them.
type State map[string]map[string]any
