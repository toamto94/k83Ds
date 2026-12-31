# k83Ds

Your Kubernetes cluster as a space ship that you walk through in the browser. The ship is generated from the live cluster it is installed in, and it changes when the cluster does: scale a deployment and new engines rise from the deck, break one and it sputters and smokes.

![A namespace with two crashing pods in front and healthy ones behind](docs/room.jpg)

## Play

You need a cluster, `docker`, `kind`, `helm`, `kubectl` and a desktop browser with a real graphics chip.

```sh
make kind    # builds the game and installs it into your local kind cluster
make open    # http://localhost:8083
```

If the cluster is empty, `kubectl apply -f examples/demo-workloads.yaml` adds a few healthy, waiting and broken things to look at.

| Key | |
| --- | --- |
| `W` `A` `S` `D`, mouse | Walk and look |
| `Shift` | Run |
| `Space` | Jump |
| `C` | Creep, while you hold it |
| `E` | Inspect, use the lift |
| Click | Open the site on a big display |
| `1` `2` `3` | Act on the pod you inspect, [where allowed](#act-on-the-cluster) |
| `R` | Start a parkour course again |
| `M` | Map and fast travel |
| `Esc` | Menu with graphics, volume, music, mouse speed and a frame rate display |

The ship is broken, and the way to a namespace is part of the game.

**A parkour course leads to every room.** There are ten kinds, and each has its own place and its own idea:

| Place | Idea |
| --- | --- |
| Cargo hall | Platforms swing on cranes |
| Overgrown hall | Mushrooms throw you up |
| Neon city | Tiles come and go to a beat |
| Open space | Low gravity, with long jumps between the pieces of a broken ship |
| Sunken temple | Stones crumble under your feet |
| Great furnace | A climb on pistons and rising hot air |
| Orrery | Platforms circle among the planets |
| Ice chasm | Slippery floes |
| Charge field | Launchers shoot you from tower to tower |
| Freight yard | Conveyor belts |

Most courses mix slower parts with stretches that you can run through without stopping. Platforms with an amber frame belong to those: they fall soon after you land.

With more than ten namespaces the kinds come back, but then they borrow ideas from each other. A fall takes you back to the last checkpoint. The clock runs from the first jump, and the browser remembers your best times.

![Broken rings of the ship in open space, with platforms between them](docs/space.jpg)

Fast travel on the map leads around all of it.

![A course with mushrooms that throw you up](docs/course.jpg)

![Launchers between glowing towers above a sea of clouds](docs/storm.jpg)

Every course is generated from the name of its namespace, so it stays the same whatever the pods do. The generator plays each jump with the game's own movement code (`web/src/plan/course.ts`, `motion.ts`) and keeps only what can be reached.

## What is what

| Kubernetes | On the ship |
| --- | --- |
| Cluster | The bridge, with a hologram in which pods circle their nodes |
| Control plane | The lowest deck: the API server is the reactor, with etcd, the scheduler and the controller manager around it |
| Node | A generator in the power hall. Its colour marks every engine it feeds |
| Namespace | A room off the winding main corridor, in one of several looks |
| Pod | An engine. Its rings are the containers, its speed is the CPU use |
| Missing replica | An empty engine mount |
| Service | A console below the window, with green lines to its pods |
| Ingress | A big display with the live website, and a round hatch with an amber line to its service |
| Persistent volume claim | A tank next to the door, with a violet line to its pod |
| Deployment, StatefulSet, DaemonSet, Job, CronJob | The group an engine stands in, named on its plate |
| ConfigMap, Secret | Names on the engine's information panel |
| Warning event | The bridge screen and the information panel |

Engine colours: blue runs, amber starts, orange is not ready, red is broken, dark has finished.

## Big displays

A room with an ingress has a huge display on its far wall. It shows the live website, and a click hands you the mouse to use it. If the site cannot be shown, the display says why, and a click opens it in a new tab.

![A web shop on the big display of its namespace](docs/display.jpg)

- **Your browser has to reach the ingress.** It loads the site itself, from the host in the ingress. If your ingress controller listens on other ports than 80 and 443, set `sites.httpPort` and `sites.httpsPort`.
- **The site has to allow it.** Many tools forbid other pages to show them, with the header `X-Frame-Options` or `Content-Security-Policy: frame-ancestors`. For a site of your own, `frame-ancestors 'self' http://localhost:8083` lets the game in.
- **Logins** may not work inside the display, because browsers hold back cookies there. Use the new tab for those.

While somebody plays, the server asks each site for its first page once a minute, to learn its status and these headers. A room has space for two displays.

To try it on a kind cluster without published ports, install an ingress controller and the demo workloads, forward a port such as `8088` to the controller, and install the game with `--set sites.httpPort=8088`. The demo shop is at `shop.localhost`, which browsers look for on your own machine.

## Act on the cluster

Out of the box the game only looks. If you name namespaces at installation, players can change three things there from the information panel of an engine: replace the pod, add a pod to its workload, or remove one. The game asks before each of them.

![The game asks before it adds a pod](docs/act.jpg)

```sh
make kind ACT=shop,data                              # on kind
helm upgrade ... --set 'actions.namespaces={shop,data}'  # anywhere else
kubectl --namespace k83ds logs deployment/k83ds | grep "access code"
```

- **Access code.** The game has no login, so actions need a code, which players enter once in the menu. It is in the log and changes when the game restarts, unless you set `actions.code`.
- **Few permissions.** The game may evict pods and set the number of pods, only in the namespaces you name. It cannot change what runs in a pod, and it does not get around disruption budgets.
- **Limits.** One pod at a time, never below one and never above `actions.maxReplicas` (10). Pods that nothing would start again, and pods of jobs, cannot be replaced.
- An autoscaler, or a tool such as Argo CD that syncs from Git, may undo a change of the number of pods.
- Every action is written to the log of the game.

## Install on any cluster

The chart needs an image that the cluster can pull. Pushing a tag such as `v0.1.0` publishes image and chart to the GitHub registry; make the two packages public once, and then:

```sh
helm install k83ds oci://ghcr.io/toamto94/charts/k83ds --version 0.1.0 --namespace k83ds --create-namespace
```

Or push the image to a registry of your own and set `image.repository` and `image.tag`. On managed clusters the provider hides the control plane pods; the lowest deck then shows what the API server reports about itself. With [metrics-server](https://github.com/kubernetes-sigs/metrics-server) installed, engines and generators follow real usage.

Unless you allow [actions](#act-on-the-cluster), the game can only read from the Kubernetes API. It has no permission to read Secrets or ConfigMaps. It also has no login, so everyone who can open it sees the names and states of your objects. Use `port-forward`, or put authentication in front of the ingress.

## Develop

```sh
cd server && go run . -kubeconfig ~/.kube/config   # reads your cluster, port 8080
cd web && npm install && npm run dev               # the game, with live reload
```

`?demo=8` at the end of the address shows an invented cluster with eight nodes instead of the real one.

- `server/`: Go. Informers keep a copy of the cluster, `internal/world` turns it into a small model, `internal/hub` streams changes to browsers, `internal/act` carries out actions.
- `web/src/plan/`: the deck plan, computed from the model. `path.ts` bends the corridor and finds room for every namespace. Pure functions, covered by tests.
- `web/src/ship/`: what stands on the decks. A new look for rooms needs an entry in `VIBES`, in `look.ts` and in `vibes.ts`. `web/src/gfx/`: materials, effects and rendering with three.js. `web/src/sound/`: how sounds are computed and how the music is written.
- Light: every place is lit by a picture of itself (`gfx/probe.ts`), by sunlight that falls through windows and holes (`Lights.shine`), and by air that glows around lamps (`gfx/air.ts`). The quality levels are in `gfx/pipeline.ts`. Automatic starts at Ultra and steps down when the frame rate drops.
- All geometry, textures and sounds are generated in code. There are no asset files apart from the font.
