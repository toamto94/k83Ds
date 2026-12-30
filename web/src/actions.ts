import type { Store } from './data/store'

/** What the server is asked to do. Mirrors server/internal/act. */
export interface Request { do: 'replace' | 'add' | 'remove'; kind: string; ns: string; name: string; from: number }
/** One thing the player can do to the engine on the information panel. */
export interface Action { label: string; question: string; done: string; request: Request }

const RESTARTED = ['Deployment', 'ReplicaSet', 'StatefulSet', 'DaemonSet'], SCALED = ['Deployment', 'StatefulSet']

/** Whether anything in this ship can be acted on. */
export const canAct = (store: Store) => [...store.data.namespaces.values()].some(n => n.actions)

/** The actions for a thing, in a fixed order. The server checks each of them again. */
export function actionsFor(store: Store, ref: string): Action[] {
  const p = ref.startsWith('pods:') ? store.data.pods.get(ref.slice(5)) : undefined, w = p && store.data.workloads.get(p.workload)
  if (!p || !w || !store.data.namespaces.get(p.ns)?.actions) return []
  const out: Action[] = [], request = { kind: w.kind, ns: w.ns, name: w.name, from: w.desired }
  if (RESTARTED.includes(w.kind) && p.health !== 'terminating') out.push({
    label: 'Replace this pod', done: `${p.name} shuts down, and a new pod takes its place`, request: { ...request, do: 'replace', name: p.name },
    question: `Replace ${p.name}? It shuts down, and ${w.name} starts a new pod.${w.desired === 1 ? ' It is the only one, so there is a short outage.' : ''}`,
  })
  if (SCALED.includes(w.kind)) {
    out.push({ label: 'Add a pod', done: `${w.name} grows to ${w.desired + 1} pods`, question: `Scale ${w.name} from ${w.desired} to ${w.desired + 1} pods?`, request: { ...request, do: 'add' } })
    if (w.desired > 1) out.push({
      label: 'Remove a pod', done: `${w.name} shrinks to ${pods(w.desired - 1)}`, request: { ...request, do: 'remove' },
      question: `Scale ${w.name} from ${w.desired} to ${pods(w.desired - 1)}? ${w.kind === 'StatefulSet' ? 'The pod with the highest number shuts down.' : 'Kubernetes chooses which one shuts down, not always this one.'}`,
    })
  }
  return out
}
const pods = (n: number) => `${n} ${n === 1 ? 'pod' : 'pods'}`

/** Returns null when it worked, otherwise what to tell the player. */
export async function act(r: Request, code: string): Promise<string | null> {
  try {
    const res = await fetch('api/actions', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Action-Code': encodeURIComponent(code) }, body: JSON.stringify(r), signal: AbortSignal.timeout(20000) })
    return res.ok ? null : (await res.text()).trim().slice(0, 200) || `The server answered with status ${res.status}.`
  } catch { return 'No answer from the server. Look whether it happened before you try again.' }
}
