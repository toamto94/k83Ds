// Where everything is. Pure functions and plain data, so it can be tested
// without a browser. All sizes are metres.
export * from './measure'
import type { Store } from '../data/store'
import { controlPlanePart } from '../data/store'
import type { KNode, Pod } from '../data/types'
import { hash, rng } from './random'
import type { Frame } from './measure'
import { type Course, makeCourse, type Theme, THEMES } from './course'
import { layOut, type Room as Site, type Section } from './path'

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

/** u runs along the wall with the door, v from the door into the room. `shift` moves each column away from the door. */
export function slotPosition(tier: number, slot: number, shift: number[] = []): { u: number; v: number } {
  const { cols } = TIERS[tier], c = slot % cols.length
  return { u: cols[c], v: FIRST_ROW + Math.floor(slot / cols.length) * ROW + (shift[c] ?? 0) }
}
export const MAX_SHIFT = ROW / 2
/** Every room sets its columns of engines back by different amounts, so that no two sides mirror each other. */
export function columnShift(ns: string, tier: number): number[] {
  const h = hash(ns) >>> 0, late = h & 1 ? 1 : -1, bent = h & 2
  return TIERS[tier].cols.map(u => MAX_SHIFT * (bent && Math.abs(u) > 4 ? (u * late > 0 ? 0.4 : 0.8) : u * late > 0 ? 1 : 0))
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

/** The looks a room can have. What they consist of is defined in ship/look.ts. */
export const VIBES = THEMES
export type VibeName = Theme

export interface RoomPlan { ns: string; frame: Frame; tier: number; gone: boolean; vibe: VibeName; slots: SlotBook; course: Course }

/** Every cluster has these, and they are mostly empty. They come last, so that the courses at the start lead somewhere. */
const QUIET = new Set(['default', 'kube-public', 'kube-node-lease'])

export interface PowerSlot { u: number; v: number }
export function powerSlot(i: number): PowerSlot { return { u: i % 2 ? 4.6 : -4.6, v: 5 + Math.floor(i / 2) * 6 + (i % 2 ? 2.4 : 0) } }

/**
 * The deck plan. Rooms are ordered by the age of their namespace, so new ones
 * are added at the far end of the winding corridor (see path.ts), and while the
 * game runs nothing that already has a place is moved unless a room has to grow.
 */
export class ShipPlan {
  rooms: RoomPlan[] = []
  nodes: string[] = []
  path: Section[] = []
  powerDepth = 0
  private laid = ''

  /** Returns true when walls have to be rebuilt. */
  update(store: Store): boolean {
    const before = this.signature()
    const byRoom = groupPods(store)
    const names = [...store.data.namespaces.values()].sort((a, b) => +QUIET.has(a.name) - +QUIET.has(b.name) || a.created - b.created || (a.name < b.name ? -1 : 1))
    for (const n of names) {
      if (!this.rooms.some(r => r.ns === n.name)) {
        // The way to every room is a parkour course. What it is like fits the look of the room.
        const theme: Theme | undefined = THEMES[this.rooms.length], vibe = theme ?? this.pickVibe(n.name)
        this.rooms.push({ ns: n.name, frame: { x: 0, y: 0, z: 0, ry: 0 }, tier: 0, gone: false, vibe, slots: new SlotBook(), course: makeCourse(n.name, vibe, !theme) })
      }
    }
    for (const r of this.rooms) {
      r.gone = !store.data.namespaces.has(r.ns)
      r.slots.update(byRoom.get(r.ns) ?? [])
      while (r.tier < TIERS.length - 1 && capacity(r.tier) < r.slots.size) r.tier++
    }
    const nodes = [...store.data.nodes.values()].sort(byAge)
    this.nodes = [...this.nodes.filter(n => store.data.nodes.has(n)), ...nodes.map(n => n.name).filter(n => !this.nodes.includes(n))]
    this.powerDepth = Math.max(this.powerDepth, 5 + Math.max(1, Math.ceil(this.nodes.length / 2)) * 6)
    const sites: Site[] = this.rooms.map(r => ({ seed: r.ns, w: TIERS[r.tier].w, d: TIERS[r.tier].d, course: r.course }))
    // Most changes in the cluster leave the walls alone.
    const key = `${this.powerDepth}|${this.rooms.map(r => `${r.ns}:${r.tier}`)}`
    if (key !== this.laid) {
      this.laid = key
      const plan = layOut(sites, this.powerDepth)
      this.path = plan.sections
      this.rooms.forEach((r, i) => { r.frame = plan.frames[i] })
    }
    return this.signature() !== before
  }
  /** The name decides the look, but rooms close to each other never share one. */
  private pickVibe(ns: string): VibeName {
    const near = this.rooms.slice(-4).map(r => r.vibe), free = VIBES.filter(v => !near.includes(v))
    return free[Math.floor(rng(`vibe ${ns}`)() * free.length)]
  }
  private signature() {
    const n = (x: number) => x.toFixed(3)
    return `${this.powerDepth}|${this.path.map(s => `${n(s.x)},${n(s.z)},${n(s.th)},${n(s.len)}`)}|${this.rooms.map(roomKey)}`
  }
}

/** Changes when a room has to be built again. */
export const roomKey = (r: RoomPlan) => `${r.ns}:${r.frame.x.toFixed(3)}:${r.frame.z.toFixed(3)}:${r.frame.ry.toFixed(4)}:${r.tier}:${r.gone}`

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
