import type { Health, Kinds, Patch, Pod } from './types'
import type { Store } from './store'
import { rng } from '../plan/random'

const APPS: Record<string, string[]> = {
  'kube-system': ['coredns', 'metrics-server', '*kube-proxy', '*cni'], shop: ['web', 'cart', 'checkout', 'search', 'payments'],
  data: ['=postgres', '=kafka', '=redis'], monitoring: ['prometheus', 'grafana', '*node-exporter', '=loki'], ingress: ['controller'],
  'cert-manager': ['cert-manager', 'webhook'], media: ['transcoder', 'thumbnails', '=library'], home: ['assistant', 'mqtt'],
  ci: ['runner', '!build'], mail: ['smtp', 'imap'], blog: ['ghost', '=mysql'], lab: ['notebook'], games: ['lobby', 'matchmaker'], default: [],
}

/** An invented cluster, for `?demo` and for measuring performance: `?demo=8` has eight nodes. */
export function demo(store: Store, nodes: number) {
  const r = rng('demo'), now = Math.floor(Date.now() / 1000), size = Math.max(1, nodes / 4)
  const set = { cluster: {}, nodes: {}, namespaces: {}, workloads: {}, pods: {}, services: {}, ingresses: {}, claims: {}, events: {} } as { [K in keyof Kinds]: Record<string, Kinds[K]> }
  set.cluster.cluster = { name: 'demo', version: 'v1.35.0', metrics: true, apiReady: true, checks: ['ping', 'etcd', 'informer-sync'].map(name => ({ name, ok: true })) }
  const nodeNames = Array.from({ length: nodes }, (_, i) => (i ? `worker-${i}` : 'control-plane'))
  nodeNames.forEach((name, i) => {
    set.nodes[name] = { name, controlPlane: !i, ready: i !== 5, cordoned: i === 4, cpu: 8000, mem: 32 * 2 ** 30, cpuReq: 1500 + r() * 5000, memReq: r() * 24 * 2 ** 30, cpuUse: 600 + r() * 5000, memUse: 2 ** 32 + r() * 2 ** 34, pods: 0, maxPods: 110, version: 'v1.35.0', os: 'Linux', arch: 'arm64', created: now - 9e6 }
  })
  const pod = (ns: string, name: string, workload: string, node: string, health: Health, status: string, claims: string[] = []) => {
    const p: Pod = {
      ns, name, node, workload, status, health, restarts: health === 'failing' ? 14 : 0, cpuReq: 100, memReq: 2 ** 27, cpuUse: r() * 160, memUse: r() * 2 ** 28, ip: '10.0.0.1', claims,
      configMaps: r() > 0.5 ? ['settings'] : [], secrets: r() > 0.6 ? ['credentials'] : [], created: now - Math.floor(r() * 1e6),
      containers: Array.from({ length: 1 + Math.floor(r() * 2.4) }, (_, i) => ({ name: i ? `sidecar-${i}` : 'app', image: `example/${name.split('-')[0]}:1.4`, ready: health === 'ok', state: health === 'failing' ? 'waiting: CrashLoopBackOff' : 'running', restarts: 0 })),
    }
    set.pods[`${ns}/${name}`] = p
    if (set.nodes[node]) set.nodes[node].pods++
  }
  for (const part of ['etcd', 'kube-apiserver', 'kube-controller-manager', 'kube-scheduler']) pod('kube-system', `${part}-control-plane`, '', 'control-plane', 'ok', 'Running')
  Object.entries(APPS).forEach(([ns, apps], n) => {
    set.namespaces[ns] = { name: ns, terminating: false, created: now - 9e6 + n * 1000 }
    for (const raw of apps) {
      const app = raw.replace(/^\W/, ''), kind = { '*': 'DaemonSet', '=': 'StatefulSet', '!': 'Job' }[raw[0]] ?? 'Deployment'
      const count = kind === 'DaemonSet' ? nodes : kind === 'Job' ? 2 : 1 + Math.floor(r() * 4 * size), id = `${kind}/${ns}/${app}`
      const pods: string[] = []
      for (let i = 0; i < count; i++) {
        const name = kind === 'StatefulSet' ? `${app}-${i}` : `${app}-${Math.floor(r() * 46655).toString(36).padStart(3, '0')}${i}`
        const x = r(), h: Health = kind === 'Job' ? 'done' : ns === 'shop' && app === 'payments' ? 'failing' : x > 0.96 ? 'starting' : x > 0.93 ? 'degraded' : 'ok'
        const claims = kind === 'StatefulSet' ? [`${ns}/data-${name}`] : []
        for (const c of claims) set.claims[c] = { ns, name: c.split('/')[1], phase: 'Bound', class: 'standard', bytes: 2 ** (30 + Math.floor(r() * 7)), created: now }
        pod(ns, name, id, nodeNames[Math.floor(r() * nodes)], h, { ok: 'Running', done: 'Completed', failing: 'CrashLoopBackOff', starting: 'ContainerCreating', degraded: 'Running', terminating: 'Terminating' }[h], claims)
        pods.push(`${ns}/${name}`)
      }
      set.workloads[id] = { kind, ns, name: app, desired: kind === 'Job' ? 0 : count, ready: count, created: now - 1000 }
      if (kind === 'Deployment' || kind === 'StatefulSet') set.services[`${ns}/${app}`] = { ns, name: app, type: 'ClusterIP', clusterIP: '10.96.0.10', ports: ['80/TCP'], pods, created: now }
      if (['web', 'grafana', 'ghost'].includes(app)) set.ingresses[`${ns}/${app}`] = { ns, name: app, hosts: [`${app}.example.test`], services: [`${ns}/${app}`], tls: true, url: `https://${app}.example.test/`, code: app === 'grafana' ? 302 : 200, frame: [], created: now }
    }
  })
  set.events['x'] = { ns: 'shop', kind: 'Pod', object: Object.keys(set.pods).find(k => k.startsWith('shop/payments'))!.split('/')[1], reason: 'BackOff', message: 'Back-off restarting failed container', count: 41, last: now }
  store.apply({ full: true, set } as Patch)
}
