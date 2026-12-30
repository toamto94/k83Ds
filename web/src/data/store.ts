import type { Kind, Kinds, Patch, Pod } from './types'

const KINDS: Kind[] = ['cluster', 'nodes', 'namespaces', 'workloads', 'pods', 'services', 'ingresses', 'claims', 'events']

/** The browser's copy of the cluster. */
export class Store {
  readonly data = Object.fromEntries(KINDS.map(k => [k, new Map()])) as unknown as { [K in Kind]: Map<string, Kinds[K]> }
  loaded = false
  private listeners: (() => void)[] = []

  get cluster() { return this.data.cluster.get('cluster') }
  onChange(fn: () => void) { this.listeners.push(fn) }

  apply(p: Patch) {
    if (!p.full && !p.set && !p.del) return // heartbeat
    if (p.full) for (const k of KINDS) this.data[k].clear()
    for (const k of KINDS) {
      const map = this.data[k] as Map<string, unknown>
      for (const [id, o] of Object.entries(p.set?.[k] ?? {})) map.set(id, o)
      for (const id of p.del?.[k] ?? []) map.delete(id)
    }
    this.loaded = true
    for (const fn of this.listeners) fn()
  }
}

/** Follows the server and reconnects for as long as the page is open. */
export function connect(store: Store, onStatus: (online: boolean) => void) {
  const open = () => {
    const es = new EventSource('api/stream')
    es.onmessage = e => { onStatus(true); store.apply(JSON.parse(e.data) as Patch) }
    es.onerror = () => {
      onStatus(false)
      // The browser retries dropped streams itself, but gives up on HTTP errors.
      if (es.readyState === EventSource.CLOSED) setTimeout(open, 3000)
    }
  }
  open()
}

const CONTROL_PLANE = /^(etcd|kube-apiserver|kube-controller-manager|kube-scheduler)-/

/** Which control plane part a pod is, or '' for every ordinary pod. */
export function controlPlanePart(p: Pod): string {
  return p.ns === 'kube-system' && !p.workload ? (CONTROL_PLANE.exec(p.name)?.[1] ?? '') : ''
}
