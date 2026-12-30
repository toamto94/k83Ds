import { describe, expect, it } from 'vitest'
import { BEAT, beatLeft, complete, makeCourse, padAt, pitOf, SHAFT_W, solids, THEMES } from '../src/plan/course'
import { Body, type Input, type World } from '../src/plan/motion'

const names = ['kube-system', 'default', 'shop', 'a', 'kube-public', 'kube-node-lease', 'local-path-storage', 'k83ds', 'cert-manager', 'x'.repeat(63), ...Array.from({ length: 30 }, (_, i) => `team-${i}`)]
const input = (i: Partial<Input>): Input => ({ f: 0, s: 0, yaw: Math.PI, run: false, jump: false, press: false, creep: false, ...i })
const flat = { x: 0, y: 0, z: 0, ry: 0 }

describe.each(THEMES)('%s courses', theme => {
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
