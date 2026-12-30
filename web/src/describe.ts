import type { Store } from './data/store'
import type { Pod } from './data/types'
import { HEALTH_COLOR } from './ship/look'

export interface Card { kind: string; title: string; hint: string; state: string; color: string; rows: [string, string][]; list?: { title: string; items: { a: string; b: string; bad?: boolean }[] }[] }

export const bytes = (n: number) => { const u = ['B', 'KiB', 'MiB', 'GiB', 'TiB']; let i = 0; while (n >= 1024 && i < 4) { n /= 1024; i++ } return `${n >= 100 || i === 0 ? n.toFixed(0) : n.toFixed(1)} ${u[i]}` }
export const cores = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} cores` : `${m} m`)
export function age(created: number, now = Date.now() / 1000) {
  const s = Math.max(0, now - created)
  return s < 120 ? `${Math.floor(s)} s` : s < 7200 ? `${Math.floor(s / 60)} min` : s < 172800 ? `${Math.floor(s / 3600)} h` : `${Math.floor(s / 86400)} days`
}
const GOOD = '#7dffb0', WAIT = HEALTH_COLOR.starting, BAD = HEALTH_COLOR.failing

/** What the information panel says about a thing. Null when it no longer exists. */
export function describe(store: Store, ref: string): Card | null {
  const cut = ref.indexOf(':'), kind = ref.slice(0, cut), id = ref.slice(cut + 1), d = store.data
  const warnings = (k: string, ns: string, name: string) => {
    const items = [...d.events.values()].filter(e => e.kind === k && e.object === name && (e.ns === ns || k === 'Node')).map(e => ({ a: `${e.reason}${e.count > 1 ? ` ×${e.count}` : ''}`, b: e.message, bad: true }))
    return items.length ? [{ title: 'Recent warnings', items }] : []
  }
  switch (kind) {
    case 'pods': {
      const p = d.pods.get(id)
      if (!p) return null
      const rows: [string, string][] = [['Namespace', p.ns], ['Node', p.node || 'none yet']]
      if (p.workload) { const w = d.workloads.get(p.workload); rows.push([p.workload.split('/')[0], w ? (w.kind === 'CronJob' ? `${w.name} (${w.schedule})` : w.kind === 'Job' ? w.name : `${w.name}, ${w.ready} of ${w.desired} ready`) : p.workload.split('/')[2]]) }
      rows.push(['CPU', use(p.cpuUse, p.cpuReq, cores)], ['Memory', use(p.memUse, p.memReq, bytes)], ['Restarts', String(p.restarts)], ['Age', age(p.created)])
      if (p.ip) rows.push(['Address', p.ip])
      if (p.configMaps?.length) rows.push(['ConfigMaps', p.configMaps.join(', ')])
      if (p.secrets?.length) rows.push(['Secrets', p.secrets.join(', ')])
      if (p.claims?.length) rows.push(['Storage', p.claims.map(c => c.split('/')[1]).join(', ')])
      return { kind: 'Pod', title: p.name, hint: hintFor(p), state: p.status, color: HEALTH_COLOR[p.health], rows, list: [...warnings('Pod', p.ns, p.name), { title: 'Containers', items: (p.containers ?? []).map(c => ({ a: c.name, b: `${c.state}${c.restarts ? `, ${c.restarts} restarts` : ''}\n${c.image}`, bad: !c.ready && p.health !== 'done' })) }] }
    }
    case 'nodes': {
      const n = d.nodes.get(id)
      if (!n) return null
      return {
        kind: 'Node', title: n.name, hint: 'A node is a machine that runs pods. This generator feeds every engine with the same colour.',
        state: !n.ready ? 'Not ready' : n.cordoned ? 'Cordoned: takes no new pods' : n.pressure?.join(', ') || 'Ready', color: !n.ready ? BAD : n.cordoned || n.pressure?.length ? WAIT : GOOD,
        rows: [['Role', n.controlPlane ? 'control plane' : 'worker'], ['CPU', n.cpuUse ? `${cores(n.cpuUse)} used of ${cores(n.cpu)}` : `${cores(n.cpuReq)} requested of ${cores(n.cpu)}`], ['Memory', n.memUse ? `${bytes(n.memUse)} used of ${bytes(n.mem)}` : `${bytes(n.memReq)} requested of ${bytes(n.mem)}`], ['Pods', `${n.pods} of ${n.maxPods}`], ['System', `${n.os}, ${n.arch}`], ['Kubelet', n.version], ...(n.zone ? [['Zone', n.zone] as [string, string]] : []), ['Age', age(n.created)]],
        list: warnings('Node', '', n.name),
      }
    }
    case 'services': {
      const s = d.services.get(id)
      if (!s) return null
      const bad = s.pods.filter(p => d.pods.get(p)?.health !== 'ok').length
      return {
        kind: 'Service', title: s.name, hint: 'A service gives a group of pods one address. Follow the green lines on the deck to its engines.', state: s.pods.length ? `${s.pods.length - bad} of ${s.pods.length} pods healthy` : 'No pods connected', color: !s.pods.length || bad === s.pods.length ? BAD : bad ? WAIT : GOOD,
        rows: [['Namespace', s.ns], ['Type', s.type], ['Cluster address', s.clusterIP || 'none'], ...(s.external?.length ? [['External', s.external.join(', ')] as [string, string]] : []), ['Ports', s.ports.join(', ') || 'none'], ['Age', age(s.created)]],
        list: [{ title: 'Pods', items: s.pods.slice(0, 10).map(p => ({ a: p.split('/')[1], b: d.pods.get(p)?.status ?? '' })) }],
      }
    }
    case 'ingresses': {
      const g = d.ingresses.get(id)
      if (!g) return null
      return { kind: 'Ingress', title: g.name, hint: 'An ingress lets traffic from outside into the cluster. The amber line leads to its service.', state: !g.code ? 'No answer from the site yet' : g.code >= 400 ? `The site answers with status ${g.code}` : 'The site works', color: !g.code ? WAIT : g.code >= 400 ? BAD : GOOD, rows: [['Namespace', g.ns], ['Address', g.url || 'none'], ['Encrypted', g.tls ? 'yes (TLS)' : 'no'], ['Hosts', g.hosts.join(', ') || 'any'], ['Services', g.services.map(s => s.split('/')[1]).join(', ') || 'none'], ['Age', age(g.created)]] }
    }
    case 'claims': {
      const c = d.claims.get(id)
      if (!c) return null
      const by = [...d.pods.values()].filter(p => p.claims?.includes(id)).map(p => p.name)
      return { kind: 'Storage claim', title: c.name, hint: 'A persistent volume claim keeps data when pods come and go. The level shows its size, not how full it is.', state: c.phase, color: c.phase === 'Bound' ? GOOD : WAIT, rows: [['Namespace', c.ns], ['Size', bytes(c.bytes)], ['Class', c.class || 'default'], ['Used by', by.join(', ') || 'no pod'], ['Age', age(c.created)]] }
    }
    case 'cluster': {
      const c = store.cluster
      if (!c) return null
      return { kind: 'Cluster', title: c.name || 'Kubernetes cluster', hint: 'The API server is the only door to the cluster. This ship is drawn from what it reports.', state: c.apiReady ? 'API server ready' : 'API server not ready', color: c.apiReady ? GOOD : BAD, rows: [['Version', c.version], ['Nodes', String(d.nodes.size)], ['Namespaces', String(d.namespaces.size)], ['Pods', String(d.pods.size)], ['Usage data', c.metrics ? 'from metrics-server' : 'not available, showing requests']], list: c.checks?.length ? [{ title: 'Health checks', items: c.checks.map(x => ({ a: x.name, b: x.ok ? 'ok' : 'failed', bad: !x.ok })) }] : [] }
    }
  }
  return null
}

const use = (u: number, r: number, f: (n: number) => string) => (u ? `${f(u)} used${r ? `, ${f(r)} requested` : ''}` : r ? `${f(r)} requested` : 'nothing requested')

function hintFor(p: Pod) {
  switch (p.health) {
    case 'ok': return 'This engine runs smoothly. Each spinning ring is a container.'
    case 'starting': return 'This engine is starting up.'
    case 'degraded': return p.node ? 'This engine runs, but it is not ready for traffic.' : 'No node has room for this pod, so the engine waits for power.'
    case 'failing': return 'This engine is broken. The warnings below may say why.'
    case 'done': return 'This engine has finished its work and is switched off.'
    case 'terminating': return 'This engine is shutting down.'
  }
}

/** The short label next to the crosshair. */
export function label(store: Store, ref: string): { title: string; sub: string; color: string } | null {
  if (ref.startsWith('lift')) return { title: 'Lift', sub: '', color: '#5fd6ff' }
  const c = describe(store, ref)
  return c && { title: c.title, sub: `${c.kind}, ${c.state}`, color: c.color }
}
