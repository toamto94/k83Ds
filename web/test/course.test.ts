import { describe, expect, it } from 'vitest'
import { abyss, BEAT, beatLeft, BACK, complete, drafts, HOLD, makeCourse, type Pad, type PadKind, padAt, pitOf, SHAFT_W, solids, THEMES, type Touched } from '../src/plan/course'
import { Body, type Input, type World } from '../src/plan/motion'

const names = ['kube-system', 'default', 'shop', 'a', 'kube-public', 'kube-node-lease', 'local-path-storage', 'k83ds', 'cert-manager', 'x'.repeat(63), ...Array.from({ length: 30 }, (_, i) => `team-${i}`)]
const input = (i: Partial<Input>): Input => ({ f: 0, s: 0, yaw: Math.PI, run: false, jump: false, press: false, creep: false, ...i })
const flat = { x: 0, y: 0, z: 0, ry: 0 }

describe.each(THEMES.slice(0, 3))('%s courses', theme => {
  const courses = names.map(n => makeCourse(n, theme))
  it('can always be completed, in under a minute', () => {
    for (const c of courses) { const t = complete(c); expect(t, c.ns).not.toBeNull(); expect(t!).toBeGreaterThan(20); expect(t!).toBeLessThan(60) }
  })
  it('stay inside the shaft and have a checkpoint on the way', () => {
    for (const c of courses) {
      expect(c.pads.filter(p => p.kind === 'rest')).toHaveLength(1)
      for (const p of c.pads) for (let t = 0; t < 7; t += 0.5) {
        const a = padAt(p, t)
        expect(Math.abs(a.u)).toBeLessThan(SHAFT_W / 2 - 0.7)
        expect(a.v).toBeGreaterThan(0)
        expect(a.v).toBeLessThan(c.len)
        expect(a.y).toBeGreaterThanOrEqual(0)
      }
    }
  })
  it('depend only on the name', () => { for (const c of courses.slice(0, 5)) expect(makeCourse(c.ns, theme)).toEqual(c) })
  it('differ from each other', () => expect(new Set(courses.map(c => c.len)).size).toBe(courses.length))
})

// The huge halls, and the later visits to every kind, which borrow ideas from each other.
describe.each([...THEMES.slice(3).map(t => [t, 'first', false] as const), ...THEMES.map(t => [t, 'later', true] as const)])('%s hall, %s visit', (theme, _, later) => {
  it('can be completed, stays inside and has checkpoints', () => {
    for (const ns of ['kube-system', 'shop', 'a', 'team-1']) {
      const c = makeCourse(ns, theme, later), t = complete(c), rests = c.pads.filter(p => p.kind === 'rest').length
      expect(t, ns).not.toBeNull()
      expect(t!).toBeGreaterThan(20)
      expect(t!).toBeLessThan(90)
      expect(rests).toBeGreaterThan(0)
      for (const p of c.pads) for (let s = 0; s < 12; s += 1) {
        const a = padAt(p, s)
        expect(Math.abs(a.u)).toBeLessThan(c.w / 2)
        expect(a.v).toBeGreaterThan(0)
        expect(a.v).toBeLessThan(c.len)
      }
      if (ns === 'a') expect(makeCourse(ns, theme, later)).toEqual(c)
    }
  }, 60_000)
})

describe('running stretches', () => {
  // Holds the run key from the first platform of a stretch to the last and jumps near every edge.
  it.each(THEMES.flatMap(t => [[t, false], [t, true]] as const))('of %s (later: %s) can be run through without stopping', (theme, later) => {
    for (const ns of ['kube-system', 'shop', 'hostel']) {
      const c = makeCourse(ns, theme, later), dt = 1 / 60, gaps = [pitOf(c, flat)]
      expect(c.pads.filter(p => p.flow).length).toBeGreaterThan(3)
      for (let a = 1; a < c.pads.length; a++) {
        if (!c.pads[a].flow || c.pads[a - 1].flow) continue
        let n = a
        const p = c.pads[a], q = c.pads[a + 1], b = new Body({ x: p.u, z: p.v }), w: World = { walls: solids(c.pads, flat, 0), posts: [], gaps, roof: 999, gravity: c.gravity }, l = Math.hypot(q.u - p.u, q.v - p.v)
        b.stand(p.y)
        b.vx = ((q.u - p.u) / l) * 7
        b.vz = ((q.v - p.v) / l) * 7
        for (let t = 0; t < 30 && c.pads[n + 1].flow; t += dt) {
          const o = c.pads[n], g = c.pads[n + 1], x = g.u - b.pos.x, z = g.v - b.pos.z, d = Math.hypot(x, z), e = 0.5, u = b.pos.x + (x / d) * e - o.u, v = b.pos.z + (z / d) * e - o.v
          const edge = Math.abs(u * Math.cos(o.ry) - v * Math.sin(o.ry)) > o.hu || Math.abs(u * Math.sin(o.ry) + v * Math.cos(o.ry)) > o.hv
          b.step(dt, input({ f: 1, run: true, yaw: Math.atan2(-x, -z), jump: b.grounded && edge, press: b.grounded && edge }), w)
          if (b.grounded && b.on?.pad === n + 1) n++
          expect(b.feet, `${ns} ${n}`).toBeGreaterThan(Math.min(o.y, g.y) - 1)
        }
        expect(c.pads[n + 1].flow ?? false).toBe(false)
      }
    }
  }, 30_000)
})

describe('a tower', () => {
  it.each(['hostel', 'traefik', 'cert-manager'])('to %s lets you leap to the exit from the top but not from the lower half, and ends a hopeless fall early', ns => {
    const c = makeCourse(ns, 'foundry'), end = c.pads.length - 1, exit = c.pads[end], dt = 1 / 60
    let arrived = 0, early = 0
    c.pads.forEach((p, i) => {
      if (i === 0 || i === end || p.kind !== 'solid' && p.kind !== 'rest') return
      const b = new Body({ x: p.u, z: p.v }), w: World = { walls: solids(c.pads, flat, 0), posts: [], gaps: [pitOf(c, flat)], roof: 999 }
      b.stand(p.y)
      b.on = w.walls.find(s => s.pad === i)!
      for (let t = 0; t < 6; t += dt) {
        b.step(dt, input({ f: 1, run: true, yaw: Math.atan2(b.pos.x - exit.u, b.pos.z - exit.v), jump: t === 0, press: t === 0 }), w)
        if (b.on?.pad === end && b.grounded) { arrived++; return }
        if (b.feet < abyss(c, i, b.pos.x, b.pos.z, b.feet, b.vy)) { if (b.feet > 0) early++; return }
        if (b.grounded && b.on?.pad !== i) return
      }
    })
    expect(arrived).toBeGreaterThan(0)
    expect(early).toBeGreaterThan(0)
    // The way to the top is worth it: from the lower half nobody gets across.
    c.pads.forEach((p, i) => { if (p.y > 12 && p.y < c.pads[end - 1].y / 2) expect(abyss(c, i, p.u, p.v + p.hv, p.y, 5.4), `${p.y}`).toBeGreaterThan(-4) })
    // Straight down from the first round on the far side there is nothing left to reach.
    const high = c.pads.findIndex(p => p.y > 15)
    expect(abyss(c, high, 0, 3, c.pads[high].y - 8, -14)).toBeGreaterThan(0)
  })
})

describe('mechanics', () => {
  const dt = 1 / 60
  /** Stands on the first pad of a kind and waits. */
  const wait = (kind: PadKind, theme: (typeof THEMES)[number], seconds: number, each: (b: Body, i: number, t: number, pads: Pad[], start: { u: number; v: number; y: number }) => void) => {
    const c = ['kube-system', 'shop', 'a', 'team-1', 'team-2'].map(n => makeCourse(n, theme)).find(c => c.pads.some(p => p.kind === kind))!
    const i = c.pads.findIndex(p => p.kind === kind), a = padAt(c.pads[i], 0), b = new Body({ x: a.u, z: a.v }), touched: Touched = new Map()
    b.stand(a.y)
    for (let t = 0; t < seconds; t += dt) {
      b.step(dt, input({}), { walls: solids(c.pads, flat, t + dt, t, touched), posts: [], gaps: [pitOf(c, flat)], roof: 999, gravity: c.gravity, drafts: drafts(c.pads, flat) })
      if (b.on?.pad === i && kind === 'crumble' && !touched.has(i)) touched.set(i, t)
      each(b, i, t, c.pads, a)
    }
  }
  it('stones hold for a moment, fall and come back', () => {
    let held = 0
    wait('crumble', 'relic', 3, (b, i, t) => { if (b.grounded && b.on?.pad === i) held = t })
    expect(held).toBeGreaterThan(HOLD - 0.2)
    expect(held).toBeLessThan(HOLD + 0.2)
    const c = makeCourse('shop', 'relic'), i = c.pads.findIndex(p => p.kind === 'crumble'), there = (t: number) => solids(c.pads, flat, t, t, new Map([[i, 0]])).some(s => s.pad === i)
    expect([there(1), there(HOLD + 0.5), there(HOLD + BACK + 0.1)]).toEqual([true, false, true])
  })
  it('a draught lifts you well above its grating', () => {
    let top = 0
    wait('vent', 'foundry', 4, (b, _i, _t, _p, a) => { top = Math.max(top, b.feet - a.y) })
    expect(top).toBeGreaterThan(4)
  })
  it('a launcher throws you onto the next platform without steering', () => {
    let landed = -1, from = -1
    wait('cannon', 'storm', 6, (b, i) => { from = i; if (landed < 0 && b.on && b.on.pad !== i) landed = b.on.pad! })
    expect(landed).toBe(from + 1)
  })
  it('a belt moves whoever stands on it', () => {
    let moved = 0
    wait('belt', 'freight', 0.3, (b, _i, _t, _p, a) => { moved = Math.hypot(b.pos.x - a.u, b.pos.z - a.v) })
    expect(moved).toBeGreaterThan(0.2)
  })
  it('a wheel carries its passenger round', () => {
    let on = true
    wait('wheel', 'orrery', 8, (b, i) => { on &&= b.grounded && b.on?.pad === i })
    expect(on).toBe(true)
  })
  it('ice lets you slide on, other floors do not', () => {
    const slide = (slip?: boolean) => {
      const b = new Body({ x: 0, z: 0 }), w: World = { walls: [{ x: 0, z: 0, ry: 0, hx: 50, hz: 50, y0: 0, y1: 1, ...(slip === undefined ? {} : { slip }) }], posts: [], gaps: [], roof: 99 }
      b.stand(1)
      for (let t = 0; t < 1; t += dt) b.step(dt, input({ f: 1, run: true }), w)
      const z = b.pos.z
      for (let t = 0; t < 1; t += dt) b.step(dt, input({}), w)
      return Math.abs(b.pos.z - z)
    }
    const c = makeCourse('shop', 'cryo'), ice = solids(c.pads, flat, 0).find(s => s.slip)!
    expect(slide(ice.slip)).toBeGreaterThan(slide() * 2)
  })
})

describe('platforms', () => {
  it('of the two beats take turns, and both are there for a moment', () => {
    for (let t = 0; t < BEAT.half * 4; t += 0.05) expect(beatLeft(0, t) > 0 || beatLeft(1, t) > 0).toBe(true)
    expect(beatLeft(0, 0.2) > 0 && beatLeft(1, 0.2) > 0).toBe(true)
    expect(beatLeft(1, 1)).toBe(0)
  })
  it('take a passenger along', () => {
    const c = makeCourse('shop', 'hangar'), i = c.pads.findIndex(p => p.kind === 'mover'), a = padAt(c.pads[i], 0), b = new Body({ x: a.u, z: a.v }), dt = 1 / 60
    b.stand(a.y)
    for (let t = 0; t < 8; t += dt) b.step(dt, input({}), { walls: solids(c.pads, flat, t + dt, t), posts: [], gaps: [pitOf(c, flat)], roof: 99 })
    expect(b.grounded).toBe(true)
    expect(b.on?.pad).toBe(i)
  })
})

describe('jumps', () => {
  const world: World = { walls: [], posts: [], gaps: [{ x: 0, z: 13, ry: 0, hx: 9, hz: 10, y0: 0, y1: 0 }], roof: 99 }
  it.each([1 / 30, 1 / 60, 1 / 144])('reach the same height at %f s a frame', dt => {
    const b = new Body({ x: 0, z: 0 })
    let top = 0
    b.step(dt, input({ jump: true, press: true }), world)
    for (let t = 0; t < 1; t += dt) { b.step(dt, input({}), world); top = Math.max(top, b.feet) }
    expect(top).toBeCloseTo(1.08, 1)
    expect(b.feet).toBe(0)
  })
  it('still count shortly after the edge, but not later', () => {
    for (const [late, ok] of [[0.08, true], [0.3, false]] as const) {
      const b = new Body({ x: 0, z: 0 }), dt = 1 / 120
      while (b.pos.z < 3) b.step(dt, input({ f: 1, run: true }), world)
      for (let t = 0; t < late; t += dt) b.step(dt, input({ f: 1, run: true }), world)
      b.step(dt, input({ f: 1, run: true, jump: true, press: true }), world)
      expect(b.jumped).toBe(ok)
    }
  })
  it('count when pressed just before landing', () => {
    const b = new Body({ x: 0, z: 0 }), dt = 1 / 60
    b.step(dt, input({ jump: true, press: true }), world)
    while (b.vy > 0 || b.feet > 0.4) b.step(dt, input({}), world)
    b.step(dt, input({ press: true }), world)
    let again = false
    for (let t = 0; t < 0.2; t += dt) { b.step(dt, input({}), world); again ||= b.jumped }
    expect(again).toBe(true)
  })
})
