import { describe, expect, it } from 'vitest'
import { Store } from '../src/data/store'
import { demo } from '../src/data/demo'
import { onSection, outline, overlap, roomOutline } from '../src/plan/path'
import { capacity, columnShift, MAX_SHIFT, place, ShipPlan, SlotBook, slotPosition, TIERS, unplace } from '../src/plan/ship'

const load = (nodes = 4) => { const s = new Store(); demo(s, nodes); const p = new ShipPlan(); p.update(s); return { s, p } }
const where = (p: ShipPlan) => p.rooms.map(r => [r.ns, r.frame, r.vibe])

describe('ship plan', () => {
  it('builds the same ship for the same cluster', () => expect(where(load().p)).toEqual(where(load().p)))

  it.each([1, 4, 12, 40])('keeps rooms apart and gives every pod a slot with %i nodes', n => {
    const { s, p } = load(n)
    const rooms = p.rooms.map(r => roomOutline(r.frame, TIERS[r.tier].w, TIERS[r.tier].d)), halls = p.path.map((_, i) => outline(p.path, i, 2.7))
    rooms.forEach((a, i) => { for (const b of [...rooms.slice(i + 1), ...halls]) expect(overlap(a, b)).toBe(false) })
    const placed = p.rooms.flatMap(r => [...r.slots.slots().values()].filter(Boolean))
    expect(new Set(placed).size).toBe(placed.length)
    expect(placed.length).toBe(s.data.pods.size - 4) // four control plane pods are on the lower deck
  })

  it('adds a new namespace at the end and leaves the others in place', () => {
    const { s, p } = load(), before = where(p)
    s.apply({ set: { namespaces: { aaa: { name: 'aaa', terminating: false, created: 9e9 } } } })
    const path = p.path
    expect(p.update(s)).toBe(true)
    p.path.slice(0, path.length - 1).forEach((c, i) => expect(c).toEqual(path[i]))
    expect(where(p).slice(0, before.length)).toEqual(before)
  })

  it('seals the room of a deleted namespace instead of moving its neighbours', () => {
    const { s, p } = load(), before = where(p)
    s.apply({ del: { namespaces: ['shop'] } })
    p.update(s)
    expect(where(p)).toEqual(before)
    expect(p.rooms.find(r => r.ns === 'shop')!.gone).toBe(true)
  })

  it('does not rebuild when only pods change', () => {
    const { s, p } = load()
    const [id, pod] = [...s.data.pods].find(([k]) => k.startsWith('shop/web'))!
    s.apply({ del: { pods: [id] }, set: { pods: { 'shop/web-new': { ...pod, name: 'web-new' } } } })
    const slot = [...p.rooms.find(r => r.ns === 'shop')!.slots.slots()].find(([, v]) => v === id)![0]
    expect(p.update(s)).toBe(false)
    expect(p.rooms.find(r => r.ns === 'shop')!.slots.slots().get(slot)).toBe('shop/web-new')
  })

  it('keeps engines inside their room', () => {
    TIERS.forEach((t, i) => {
      const { u, v } = slotPosition(i, capacity(i) - 1, t.cols.map(() => MAX_SHIFT))
      expect(Math.abs(u) + 1.2).toBeLessThan(t.w / 2 + 0.01)
      expect(v + 2.5).toBeLessThan(t.d)
      for (const n of ['a', 'b', 'c', 'd', 'e']) for (const x of columnShift(n, i)) { expect(x).toBeGreaterThanOrEqual(0); expect(x).toBeLessThanOrEqual(MAX_SHIFT) }
    })
  })

  it('converts between ship and room coordinates', () => {
    const f = { x: 3, y: 0, z: -2, ry: 0.7 }, p = place(f, 1.5, 4), q = unplace(f, p.x, p.z)
    expect(q.u).toBeCloseTo(1.5)
    expect(q.v).toBeCloseTo(4)
  })

  it('leads to the first three rooms through a course each', () => {
    const { s, p } = load()
    expect(p.path.filter(c => c.shaft).map(c => c.shaft!.course.ns)).toEqual(p.rooms.slice(0, 3).map(r => r.ns))
    expect(p.rooms.slice(0, 3).map(r => r.vibe)).toEqual(['hangar', 'garden', 'neon'])
    const courses = p.rooms.map(r => r.course)
    s.apply({ del: { pods: [...s.data.pods.keys()].slice(0, 9) } })
    p.update(s)
    p.rooms.forEach((r, i) => expect(r.course).toBe(courses[i]))
  })

  it.each([1, 2, 3])('works with %i namespaces', n => {
    const s = new Store()
    s.apply({ full: true, set: { namespaces: Object.fromEntries(['kube-public', 'shop', 'default'].slice(0, n).map((name, i) => [name, { name, created: i }])) } } as never)
    const p = new ShipPlan()
    p.update(s)
    expect(p.path.filter(c => c.shaft)).toHaveLength(n)
    if (n > 1) expect(p.rooms[0].ns).toBe('shop')
  })

  it('bends the corridor and gives neighbours different looks', () => {
    const { p } = load(4)
    p.path.slice(1).forEach((c, i) => expect(c.th).not.toBe(p.path[i].th))
    p.rooms.slice(1).forEach((r, i) => expect(r.vibe).not.toBe(p.rooms[i].vibe))
  })

  it('keeps obstacles clear of doors and bends', () => {
    for (const n of [1, 4, 12, 40]) load(n).p.path.forEach((c, i, all) => {
      const o = c.obstacle
      if (!o) return
      for (const d of c.doors) expect(d.s - 1.4).toBeGreaterThan(o.at + o.len)
      const corners = outline(all, i).map(([x, z]) => onSection(c, x, z).s)
      expect(o.at).toBeGreaterThan(Math.max(corners[0], corners[3]))
      expect(o.at + o.len).toBeLessThan(Math.min(corners[1], corners[2]))
    })
  })

  it('finds a place for sixty rooms of any size', () => {
    const s = new Store(), set = { namespaces: {} as Record<string, object>, workloads: {} as Record<string, object> }
    for (let i = 0; i < 60; i++) { set.namespaces[`ns-${i}`] = { name: `ns-${i}`, created: i }; set.workloads[`w${i}`] = { ns: `ns-${i}`, name: 'w', kind: 'Deployment', desired: (i * 37) % 90, ready: 0, created: i } }
    s.apply({ full: true, set } as never)
    const p = new ShipPlan()
    p.update(s)
    const rooms = p.rooms.map(r => roomOutline(r.frame, TIERS[r.tier].w, TIERS[r.tier].d)), halls = p.path.map((_, i) => outline(p.path, i, 2.7))
    rooms.forEach((a, i) => { for (const b of [...rooms.slice(i + 1), ...halls]) if (overlap(a, b)) throw new Error(`room ${i} overlaps`) })
  })
})

describe('slots', () => {
  it('shows a missing replica as an empty slot', () => {
    const b = new SlotBook()
    b.update([{ id: 'a', size: 3, pods: ['p1'] }])
    expect([...b.slots().values()]).toEqual(['p1', null, null])
    b.update([{ id: 'a', size: 1, pods: ['p1'] }])
    expect([...b.slots().values()]).toEqual(['p1'])
  })
  it('reuses slots that a deleted workload left', () => {
    const b = new SlotBook()
    b.update([{ id: 'a', size: 1, pods: ['p1'] }, { id: 'b', size: 1, pods: ['p2'] }])
    b.update([{ id: 'b', size: 1, pods: ['p2'] }, { id: 'c', size: 2, pods: ['p3', 'p4'] }])
    expect(b.slots()).toEqual(new Map([[0, 'p3'], [1, 'p2'], [2, 'p4']]))
  })
})
