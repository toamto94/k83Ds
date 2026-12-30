import { describe, expect, it } from 'vitest'
import { actionsFor } from '../src/actions'
import { Store } from '../src/data/store'
import type { Health, Pod, Workload } from '../src/data/types'

function ship(kind: string, desired: number, health: Health = 'ok', actions = true) {
  const store = new Store(), id = `${kind}/shop/web`
  store.apply({ full: true, set: {
    namespaces: { shop: { name: 'shop', terminating: false, actions, created: 0 } },
    workloads: kind ? { [id]: { kind, ns: 'shop', name: 'web', desired, ready: desired, created: 0 } as Workload } : {},
    pods: { 'shop/web-0': { ns: 'shop', name: 'web-0', node: 'n', workload: kind ? id : '', status: '', health, restarts: 0, containers: [] } as unknown as Pod },
  } })
  return actionsFor(store, 'pods:shop/web-0')
}
const does = (...a: Parameters<typeof ship>) => ship(...a).map(x => x.request.do)

describe('what a player can do to an engine', () => {
  it('follows the kind of workload', () => {
    expect(does('Deployment', 3)).toEqual(['replace', 'add', 'remove'])
    expect(does('StatefulSet', 1)).toEqual(['replace', 'add'])
    expect(does('DaemonSet', 3)).toEqual(['replace'])
    expect(does('Job', 1)).toEqual([])
    expect(does('', 0)).toEqual([])
  })
  it('is nothing where the installation does not allow it', () => expect(does('Deployment', 3, 'ok', false)).toEqual([]))
  it('does not replace a pod that already leaves', () => expect(does('Deployment', 3, 'terminating')).toEqual(['add', 'remove']))
  it('warns before the only pod goes, and names the pod, not its workload', () => {
    const [replace] = ship('Deployment', 1)
    expect(replace.question).toContain('short outage')
    expect(replace.request.name).toBe('web-0')
  })
  it('sends the number that the player saw', () => expect(ship('Deployment', 3)[1].request).toEqual({ do: 'add', kind: 'Deployment', ns: 'shop', name: 'web', from: 3 }))
})
