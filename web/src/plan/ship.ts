// Where everything is. Pure functions and plain data, so it can be tested
// without a browser. All sizes are metres.
import type { Store } from '../data/store'
import { controlPlanePart } from '../data/store'
import type { KNode, Pod } from '../data/types'

export const CORRIDOR_W = 5
export const CORRIDOR_H = 3.5
export const WALL = 0.3 // between the corridor and a room; the door leaves run inside it
export const LOWER_Y = -14
export const DOOR = { w: 2.2, h: 2.6 }
export const LIFT = { z: 5, size: 3.2 }
export const POWER = { z0: 2, w: 17 }
const GAP = 0.5
const START = { [-1]: POWER.z0 + POWER.w + GAP, 1: 9 } as Record<number, number>

export interface Tier { cols: number[]; rows: number; w: number; d: number; h: number }
export const TIERS: Tier[] = [
  { cols: [-2.6, 2.6], rows: 2, w: 10, d: 13, h: 4.6 },
  { cols: [-2.4, 2.4, -5.5, 5.5], rows: 3, w: 15, d: 17, h: 5 },
  { cols: [-2.4, 2.4, -5.5, 5.5], rows: 6, w: 15, d: 27, h: 5.4 },
  { cols: [-2.4, 2.4, -5.5, 5.5, -8.6, 8.6], rows: 8, w: 21, d: 34, h: 6 },
  { cols: [-2.4, 2.4, -5.5, 5.5, -8.6, 8.6], rows: 16, w: 21, d: 61, h: 6.4 },
]
export const FIRST_ROW = 4.6
export const ROW = 3.4
export const capacity = (t: number) => TIERS[t].cols.length * TIERS[t].rows

/** u runs along the wall with the door, v from the door into the room. */
export function slotPosition(tier: number, slot: number): { u: number; v: number } {
  const { cols } = TIERS[tier]
  return { u: cols[slot % cols.length], v: FIRST_ROW + Math.floor(slot / cols.length) * ROW }
}

/**
 * Gives every workload a fixed set of engine slots and every pod one of them.
 * A replaced pod takes over a slot of its own workload, so a rollout does not
 * shuffle the room.
 */
export class SlotBook {
  private owner = new Map<number, string>()
  private pod = new Map<string, number>()

  update(want: { id: string; size: number; pods: string[] }[]) {
    const live = new Set(want.flatMap(w => w.pods))
    for (const id of this.pod.keys()) if (!live.has(id)) this.pod.delete(id)
    const wanted = new Map(want.map(w => [w.id, w]))
    const taken = new Set(this.pod.values())
    const mine = new Map<string, number[]>()
    for (const [slot, id] of [...this.owner].sort((a, b) => a[0] - b[0])) {
      const list = mine.get(id) ?? mine.set(id, []).get(id)!
      const w = wanted.get(id)
      if (!w || (list.length >= w.size && !taken.has(slot))) this.owner.delete(slot)
      else list.push(slot)
    }
    let free = 0
    for (const w of want) {
      const list = mine.get(w.id) ?? []
      while (list.length < w.size) {
        while (this.owner.has(free)) free++
        this.owner.set(free, w.id)
        list.push(free)
      }
      for (const p of w.pods) {
        if (this.pod.has(p)) continue
        const slot = list.find(s => !taken.has(s))
        if (slot === undefined) continue
        taken.add(slot)
        this.pod.set(p, slot)
      }
    }
  }
  /** slot -> pod id, or null for a slot that is waiting for a missing replica. */
  slots(): Map<number, string | null> {
    const out = new Map<number, string | null>([...this.owner.keys()].map(s => [s, null]))
    for (const [p, s] of this.pod) out.set(s, p)
    return out
  }
  get size() { return this.owner.size ? Math.max(...this.owner.keys()) + 1 : 0 }
}

export interface RoomPlan { ns: string; side: 1 | -1; z0: number; tier: number; gone: boolean; slots: SlotBook }

export interface Frame { x: number; y: number; z: number; ry: number }
export const roomFrame = (side: number, z0: number, w: number): Frame => ({ x: side * (CORRIDOR_W / 2 + WALL), y: 0, z: z0 + w / 2, ry: (side * Math.PI) / 2 })
/** Room coordinates to ship coordinates. */
export function place(f: Frame, u: number, v: number): { x: number; z: number } {
  const c = Math.cos(f.ry), s = Math.sin(f.ry)
  return { x: f.x + u * c + v * s, z: f.z - u * s + v * c }
}

export interface PowerSlot { u: number; v: number }
export function powerSlot(i: number): PowerSlot { return { u: i % 2 ? 4.6 : -4.6, v: 5 + Math.floor(i / 2) * 6 } }

/**
 * The deck plan. Rooms are ordered by the age of their namespace, so new ones
 * are added at the far end, and while the game runs nothing that already has
 * a place is moved unless a room has to grow.
 */
export class ShipPlan {
  rooms: RoomPlan[] = []
  nodes: string[] = []
  length = 0
  powerDepth = 0

  /** Returns true when walls have to be rebuilt. */
  update(store: Store): boolean {
    const before = this.signature()
    const byRoom = groupPods(store)
    const names = [...store.data.namespaces.values()].sort((a, b) => a.created - b.created || (a.name < b.name ? -1 : 1))
    for (const n of names) {
      if (!this.rooms.some(r => r.ns === n.name)) this.rooms.push({ ns: n.name, side: 1, z0: 0, tier: 0, gone: false, slots: new SlotBook() })
    }
    for (const r of this.rooms) {
      r.gone = !store.data.namespaces.has(r.ns)
      r.slots.update(byRoom.get(r.ns) ?? [])
      while (r.tier < TIERS.length - 1 && capacity(r.tier) < r.slots.size) r.tier++
    }
    const at: Record<number, number> = { ...START }
    for (const r of this.rooms) {
      r.side = at[1] <= at[-1] ? 1 : -1
      r.z0 = at[r.side]
      at[r.side] += TIERS[r.tier].w + GAP
    }
    this.length = Math.max(at[1], at[-1]) + 1.5

    const nodes = [...store.data.nodes.values()].sort(byAge)
    this.nodes = [...this.nodes.filter(n => store.data.nodes.has(n)), ...nodes.map(n => n.name).filter(n => !this.nodes.includes(n))]
    this.powerDepth = Math.max(this.powerDepth, 5 + Math.max(1, Math.ceil(this.nodes.length / 2)) * 6)
    return this.signature() !== before
  }
  private signature() { return `${this.length}|${this.powerDepth}|${this.rooms.map(r => `${r.ns}:${r.side}:${r.z0}:${r.tier}:${r.gone}`)}` }
}

function byAge(a: KNode, b: KNode) { return a.created - b.created || (a.name < b.name ? -1 : 1) }

function groupPods(store: Store) {
  const rooms = new Map<string, Map<string, { id: string; size: number; pods: string[]; created: number }>>()
  const group = (ns: string, id: string, size: number, created: number) => {
    const room = rooms.get(ns) ?? rooms.set(ns, new Map()).get(ns)!
    return room.get(id) ?? room.set(id, { id, size, pods: [], created }).get(id)!
  }
  for (const [id, w] of store.data.workloads) group(w.ns, id, w.desired, w.created)
  const pods: [string, Pod][] = [...store.data.pods].sort((a, b) => a[1].created - b[1].created || (a[0] < b[0] ? -1 : 1))
  for (const [id, p] of pods) {
    if (controlPlanePart(p)) continue // these stand on the lower deck
    const g = group(p.ns, p.workload || `Pod/${id}`, 0, p.created)
    g.pods.push(id)
    g.size = Math.max(g.size, g.pods.length)
  }
  return new Map([...rooms].map(([ns, m]) => [ns, [...m.values()].sort((a, b) => a.created - b.created || (a.id < b.id ? -1 : 1))]))
}
