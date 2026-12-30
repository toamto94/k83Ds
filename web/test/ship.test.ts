import { describe, expect, it } from 'vitest'
import { Store } from '../src/data/store'
import { demo } from '../src/data/demo'
import { capacity, place, roomFrame, ShipPlan, SlotBook, slotPosition, TIERS } from '../src/plan/ship'

const load = (nodes = 4) => { const s = new Store(); demo(s, nodes); const p = new ShipPlan(); p.update(s); return { s, p } }
const where = (p: ShipPlan) => p.rooms.map(r => [r.ns, r.side, r.z0])

describe('ship plan', () => {
  it('builds the same ship for the same cluster', () => expect(where(load().p)).toEqual(where(load().p)))

  it.each([1, 4, 12, 40])('keeps rooms apart and gives every pod a slot with %i nodes', n => {
    const { s, p } = load(n)
    for (const side of [1, -1]) {
      let end = 0
      for (const r of p.rooms.filter(r => r.side === side)) { expect(r.z0).toBeGreaterThan(end); end = r.z0 + TIERS[r.tier].w }
      expect(p.length).toBeGreaterThan(end)
    }
    const placed = p.rooms.flatMap(r => [...r.slots.slots().values()].filter(Boolean))
    expect(new Set(placed).size).toBe(placed.length)
    expect(placed.length).toBe(s.data.pods.size - 4) // four control plane pods are on the lower deck
  })

  it('adds a new namespace at the end and leaves the others in place', () => {
    const { s, p } = load(), before = where(p)
    s.apply({ set: { namespaces: { aaa: { name: 'aaa', terminating: false, created: 9e9 } } } })
    expect(p.update(s)).toBe(true)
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
      const { u, v } = slotPosition(i, capacity(i) - 1)
      expect(Math.abs(u) + 1.2).toBeLessThan(t.w / 2 + 0.01)
      expect(v + 2.5).toBeLessThan(t.d)
    })
    expect(place(roomFrame(1, 10, 10), 0, 5).x).toBeCloseTo(7.8)
    expect(place(roomFrame(-1, 10, 10), 0, 5).x).toBeCloseTo(-7.8)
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
