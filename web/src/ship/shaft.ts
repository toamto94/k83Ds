// A torn-open shaft with a parkour course. u runs across it, v along it, like in plan/course.ts.
import * as THREE from 'three'
import { airBox, type Haze, type Sun } from '../gfx/air'
import { type Beam, beams, flowMaterial, gustMaterial, hazeMaterial, mistMaterial } from '../gfx/effects'
import { NOTE_NAMES } from '../gfx/decals'
import { Kit } from '../gfx/kit'
import type { Materials } from '../gfx/materials'
import { Sign, text } from '../gfx/signs'
import { abyss, BACK, type Course, beatLeft, drafts, DUCT, fallen, isCheckpoint, type Pad, padAt, pitOf, solids, type Touched } from '../plan/course'
import { type Body, type Box, type Draft, flight, GRAVITY, type Solid } from '../plan/motion'
import { type Section, shaftFrame } from '../plan/path'
import { rng } from '../plan/random'
import { CORRIDOR_H, CORRIDOR_W, type Frame, place, unplace } from '../plan/ship'
import { type Hum, type Lamp, TALL } from './cell'
import { css, roomStyle, VIBE } from './look'
import { PLACE, scenery } from './scenery'
import { deck, foliage, type Style } from './shell'

type R = () => number
const MOUTH = CORRIDOR_W / 2, YELLOW = 0xd9a521, BLACK = 0x15171a

export class Shaft {
  readonly course: Course
  readonly frame: Frame
  readonly height: number
  /** The platforms as they are right now, in ship coordinates. */
  solids: Solid[] = []
  readonly pit: Box
  readonly floors: THREE.Object3D[] = []
  readonly lamps: Lamp[] = []
  readonly walls: Solid[] = []
  /** The motors of cranes and lifts. */
  readonly hums: Hum[] = []
  readonly key: string
  readonly group = new THREE.Group()
  readonly drafts: Draft[]
  /** True once everything can be seen. */
  built = false
  readonly title: string
  readonly fog: number
  sun: Sun | null = null
  readonly haze: Haze
  /** Platforms that do not hold, once somebody has landed on them. */
  private touched: Touched = new Map()
  private deepest: number
  private open: boolean
  private todo: (() => void)[] = []
  private ticks: ((dt: number, t: number) => void)[] = []
  private moving: { pad: Pad; group: THREE.Group; push: number; hum: THREE.Vector3 | null; speed: number; part?: number }[] = []
  private loose: { pad: Pad; group: THREE.Group; frame: THREE.Object3D }[] = []
  private hubs: { pad: Pad; group: THREE.Group }[] = []
  private flow: THREE.ShaderMaterial | null = null
  private reached = 0
  private beats: { on: THREE.Mesh[]; mat: THREE.MeshBasicMaterial }[] = []
  private beacons = new Map<number, THREE.MeshBasicMaterial>()
  /** The colour of the light at the bottom. */
  private below: THREE.ColorRepresentation
  private st: Style & { accent: number; light: number }

  /** `number` tells the courses apart. */
  constructor(section: Section, readonly number: number, private mats: Materials) {
    const c = (this.course = section.shaft!.course), f = (this.frame = shaftFrame(section)), W = c.w / 2, L = c.len
    this.st = roomStyle(c.ns, c.theme)
    const { title, open, fog, deep } = PLACE[c.theme]
    this.below = c.theme === 'hangar' || c.theme === 'freight' ? 0x2f9fe0 : this.st.second!
    this.open = !!c.vast && open
    this.deepest = c.vast ? deep : 11
    this.title = c.vast ? title : { hangar: 'Broken shaft', garden: 'Overgrown shaft', neon: 'Pulsing shaft' }[c.theme as string] ?? title
    this.fog = c.vast ? fog : 0.011
    const { sun, sea, glow } = PLACE[c.theme]
    this.haze = !c.vast ? { glow: 0.0013 } : { glow, sea: sea && { color: new THREE.Color(sea.color ?? this.below).multiplyScalar(sea.light), top: sea.top, soft: sea.soft, thick: sea.thick } }
    this.key = Shaft.keyOf(section)
    this.height = Math.max(13, c.top + (c.vast ? 13 : 5))
    this.pit = pitOf(c, f)
    this.drafts = drafts(c.pads, f).map(d => ({ ...d, pad: d.pad + number * 1000 }))
    this.group.position.set(f.x, 0, f.z)
    this.group.rotation.y = f.ry
    this.group.updateMatrixWorld(true)
    if (c.vast && sun) this.sun = this.daylight(sun.way(W), sun.color, sun.power, 48)
    const wall = (u: number, v: number, hu: number, hv: number, y0 = -30, y1 = TALL) => this.walls.push({ ...place(f, u, v), ry: f.ry, hx: hu, hz: hv, y0, y1 })
    for (const s of [-1, 1]) wall(s * (W + 0.2), L / 2, 0.35, L / 2)
    for (const v of [-0.12, L + 0.12]) {
      for (const s of [-1, 1]) wall((s * (W + MOUTH)) / 2, v, (W - MOUTH) / 2, 0.2)
      wall(0, v, MOUTH, 0.2, CORRIDOR_H, TALL)
      wall(0, v, MOUTH, 0.1, -30, -0.45)
    }
    // The ledges are needed at once, because the mirror in the floor leaves them out.
    for (const i of [0, c.pads.length - 1]) { const p = c.pads[i]; this.floors.push(deck(mats, this.group, p.hu * 2, p.v - p.hv, p.v + p.hv, this.st.floor)) }
    this.move(0, 0)
  }

  /**
   * Builds what can be seen, until `ms` have passed. A course takes long enough to be felt,
   * so it is built piece by piece while the player is still on the way. Returns true when something new is there.
   */
  work(ms: number): boolean {
    if (this.built) return false
    const { course: c, mats } = this, end = performance.now() + ms
    if (!this.todo.length) {
      const r = rng(`shaft ${c.ns}`)
      if (c.vast) {
        this.todo = scenery({ course: c, height: this.height, st: this.st, below: this.below, mats, group: this.group, r: rng(`scene ${c.ns}`), lamp: (...a) => this.lamp(...a), tick: fn => this.ticks.push(fn), sun: (w, color, power) => { this.sun = this.daylight([w.x, w.y, w.z], color, power, 48) } })
        this.todo.push(() => { const k = new Kit(); this.mouths(k); k.build(mats, this.group) })
      } else this.todo = [() => this.hull(r), () => this.deep(r)]
      for (let i = 0; i < c.pads.length; i += 6) this.todo.push(() => { const still = new Kit(); c.pads.slice(i, i + 6).forEach((p, j) => (p.hold && p.kind !== 'crumble' ? this.brief(p, i + j, r) : this.pad(still, p, i + j, r))); still.build(mats, this.group) })
      this.todo.push(() => this.sign())
      // The first step is the longest and must not come on top of the preparation above.
      if (ms < 100) return false
    }
    while (this.todo.length && performance.now() < end) this.todo.shift()!()
    this.group.updateMatrixWorld(true)
    this.built = !this.todo.length
    if (this.built) this.light(this.reached)
    return true
  }

  private daylight(way: readonly [number, number, number], color: THREE.ColorRepresentation, power: number, reach: number): Sun { return { way: new THREE.Vector3(...way).applyAxisAngle(new THREE.Vector3(0, 1, 0), this.frame.ry), color: new THREE.Color(color), power, reach, air: this.open ? undefined : airBox(this.group, this.course.w, -this.deepest, this.height, this.course.len) } }

  static keyOf(c: Section) { return [c.shaft!.course.ns, c.x, c.z, c.th, c.shaft!.at].join() }
  get gravity() { return this.course.gravity ?? GRAVITY }
  /** The height below which `b` has fallen, after coming as far as platform `pad`. */
  abyss(pad: number, b: Body) { const { u, v } = this.local(b.pos.x, b.pos.z); return abyss(this.course, pad, u, v, b.feet, b.vy) }
  /** Somebody stands on a platform. Returns true when that makes it fall. */
  step(pad: number, t: number): boolean {
    const { hold } = this.course.pads[pad]
    if (!hold || t - (this.touched.get(pad) ?? -99) < hold + BACK) return false
    this.touched.set(pad, t)
    return true
  }
  /** The number of a platform in this course, from the number a solid carries. */
  padOf(s: Solid | null): number | null { const i = (s?.pad ?? -1) - this.number * 1000; return this.course.pads[i] ? i : null }

  private lamp(u: number, y: number, v: number, color: THREE.ColorRepresentation, power: number, reach: number, key = false) {
    const p = place(this.frame, u, v)
    this.lamps.push({ pos: new THREE.Vector3(p.x, y, p.z), color: new THREE.Color(color), power, reach, key })
  }

  // ---------------------------------------------------------------- walls

  private hull(r: R) {
    const { st, height: H, mats } = this, L = this.course.len, W = this.course.w / 2, k = new Kit(), glow = VIBE[this.course.theme].power
    const rows = [-this.deepest, -5.4, 0, CORRIDOR_H]
    while (rows[rows.length - 1] < H - 5.5) rows.push(rows[rows.length - 1] + 4)
    rows.push(H)
    const n = Math.round(L / 4.6), cols = Array.from({ length: n + 1 }, (_, i) => (i * L) / n)
    const holes: Hole[][] = [[], []]
    k.move(-W, 0, L, Math.PI / 2, () => cladding(k, cols, rows, st, r, 0.17, undefined, holes[0]))
    k.move(W, 0, 0, -Math.PI / 2, () => cladding(k, cols, rows, st, r, 0.17, undefined, holes[1]))
    this.sunbeams(holes[0].length > holes[1].length ? -1 : 1, holes)
    const ends = [0, W - MOUTH, W + MOUTH, W * 2], mouth = (i: number, j: number) => i === 1 && j === 2
    k.move(-W, 0, 0, 0, () => cladding(k, ends, rows, st, r, 0, mouth))
    k.move(W, 0, L, Math.PI, () => cladding(k, ends, rows, st, r, 0.1, mouth))
    this.mouths(k)
    this.roof(k, n, r, rows, L, W, H, glow)
    k.build(mats, this.group)
  }
  /** The frames where the corridor breaks off. */
  private mouths(k: Kit) {
    const { st } = this, L = this.course.len
    for (const [v, s] of [[0, 1], [L, -1]]) {
      for (const e of [-1, 1]) {
        k.box('metal', e * (MOUTH + 0.1), CORRIDOR_H / 2, v + s * 0.15, 0.4, CORRIDOR_H + 0.4, 0.6, { color: st.rib, bevel: 0.07 })
        k.box('glow', e * (MOUTH - 0.12), CORRIDOR_H / 2, v + s * 0.4, 0.05, CORRIDOR_H - 0.3, 0.05, { color: s < 0 ? st.second : st.light, k: 4 })
      }
      k.box('metal', 0, CORRIDOR_H + 0.12, v + s * 0.15, CORRIDOR_W + 0.6, 0.4, 0.6, { color: st.rib, bevel: 0.07 })
    }
  }
  private roof(k: Kit, n: number, r: R, rows: number[], L: number, W: number, H: number, glow: number) {
    const { st } = this
    // ceiling with beams, some of them loose
    for (let i = 0; i < n; i++) {
      const v = (i + 0.5) * (L / n)
      if (r() < 0.8) k.box('metal', 0, H + 0.05, v, W * 2, 0.1, L / n - 0.02, { color: st.dark, bevel: 0 })
      k.box('metal', 0, H - 0.3, i * (L / n), W * 2, 0.6, 0.35, { color: st.rib, bevel: 0.06 })
    }
    for (let i = 0; i < n / 3; i++) {
      const v = 4 + r() * (L - 8), a = 0.12 + r() * 0.2
      k.box('metal', (r() - 0.5) * 2, H - 1.6, v, W * 2 - 1, 0.4, 0.4, { color: st.rib, rz: r() < 0.5 ? a : -a, ry: (r() - 0.5) * 0.8, bevel: 0.06 })
    }
    for (let i = 0; i < 14; i++) { // torn cables
      const u = (r() < 0.5 ? -1 : 1) * (W - 0.6 - r() * 0.8), v = 1 + r() * (L - 2), l = 2 + r() * 5, sway = (r() - 0.5) * 0.8
      k.tube('rubber', [[u, H, v], [u + sway * 0.3, H - l * 0.6, v + sway * 0.4], [u + sway, H - l, v + sway]], 0.03 + r() * 0.03, { color: 0x15181b, seg: 8, sway: { at: H, up: false } })
    }
    if (this.course.theme === 'garden') for (let i = 0; i < L / 2.4; i++) { // plants took over the beams
      const s = r() < 0.5 ? -1 : 1, v = 1 + r() * (L - 2), y = rows[2 + Math.floor(r() * (rows.length - 3))] + 0.15, u = s * (W - 0.32)
      foliage(k, u, y, v, 0.12, 0.8, 0.9, 16, r)
      for (let q = 0; q < 3; q++) { const z = v + (r() - 0.5) * 1.6, l = 1 + r() * 2.6; k.tube('coated', [[u, y, z], [u - s * 0.12, y - l * 0.5, z + (r() - 0.5) * 0.3], [u - s * 0.05, y - l, z + (r() - 0.5) * 0.5]], 0.03, { color: 0x3f7a3a, seg: 6, sway: { at: y, up: false } }) }
    }
    // lamps: a row above, and long lights on the walls
    const over = Math.max(2, Math.round(L / 13))
    for (let i = 0; i < over; i++) {
      const v = ((i + 0.5) * L) / over
      k.box('metal', 0, H - 0.75, v, 3.2, 0.3, 1.3, { color: 0x3a4249, bevel: 0.05 })
      for (const s of [-1, 1]) k.box('glow', s * 0.75, H - 0.92, v, 1.3, 0.03, 1, { color: st.light, k: 9 })
      this.lamp(0, H - 1.1, v, st.light, 250 * glow, H + 14, true)
    }
    for (let i = 1; i < n; i += 2) for (const s of [-1, 1]) {
      const v = i * (L / n), y = 1.2 + r() * 4.5, color = r() < 0.5 ? st.light : (st.second ?? st.light)
      k.box('metal', s * (W - 0.4), y, v, 0.14, 3, 0.26, { color: 0x22272c, bevel: 0.03 })
      k.box('glow', s * (W - 0.49), y, v, 0.05, 2.7, 0.09, { color, k: 6 })
      this.lamp(s * (W - 1.3), y, v, color, 30, 13)
    }
  }

  /** The sun stands on one side and shines through the holes there. */
  private sunbeams(side: 1 | -1, holes: Hole[][]) {
    const L = this.course.len, W = this.course.w / 2, list: Beam[] = [], warm = new THREE.Color(0xffdfb4)
    for (const h of holes[side > 0 ? 1 : 0].slice(0, 5)) {
      const v = side > 0 ? h.x : L - h.x, along = new THREE.Vector3(-side * W * 1.7, -W * 0.95, W * 0.4)
      list.push({ from: new THREE.Vector3(side * (W - 0.1), h.y, v), along, rx: h.w * 0.36, ry: h.h * 0.36, side: new THREE.Vector3(0, 0, 1), color: warm.clone().multiplyScalar(0.2) })
      this.lamp(side * W * 0.1, h.y - W * 0.5, v + W * 0.2, 0xffdfb4, 42, 15)
    }
    this.sun = this.daylight([-side * W * 1.7, -W * 0.95, W * 0.4], warm, this.course.theme === 'neon' ? 5 : 11, 34)
    if (list.length) this.group.add(beams(list, this.mats))
  }

  /** What lies below: wreckage, light and mist. Nobody lands there. */
  private deep(r: R) {
    const { st, mats, deepest: DEEP } = this, L = this.course.len, W = this.course.w / 2, k = new Kit()
    k.box('metal', 0, -DEEP - 0.1, L / 2, W * 2, 0.2, L, { color: 0x0c1013, bevel: 0 })
    for (let v = 1.5; v < L; v += 3) k.box('glow', 0, -DEEP + 0.05, v, W * 2 - 1.6, 0.06, 1.1, { color: this.below, k: 0.45 })
    for (let i = 0; i < L / 3.2; i++) k.box(r() < 0.5 ? 'coated' : 'metal', (r() - 0.5) * (W * 2 - 3), -DEEP + 1.2 + r() * 2, r() * L, 1 + r() * 2.6, 0.25, 1 + r() * 2.6, { color: r() < 0.5 ? st.panel : st.rib, k: 0.7, rx: (r() - 0.5) * 1.4, rz: (r() - 0.5) * 1.4, bevel: 0.04 })
    k.build(mats, this.group, false)
    const tint = new THREE.Color(this.below).multiplyScalar(0.13).getHex()
    for (const [i, y] of [-8.6, -6.4, -4.4].entries()) {
      const g = new THREE.PlaneGeometry(W * 2, L)
      g.rotateX(-Math.PI / 2)
      const m = new THREE.Mesh(g, mistMaterial(mats.time, tint, i))
      m.position.set(0, y, L / 2)
      this.group.add(m)
    }
  }

  /** The goal in large letters above the way out. */
  private sign() {
    const s = new Sign(5.6, 1.5, 140, 2.2), { ns, len } = this.course, k = new Kit()
    s.draw(ns, (c, w, h) => {
      c.fillStyle = css(this.st.accent)
      c.fillRect(0, 0, 0.12, h)
      text(c, 'Namespace', 0.4, 0.33, 0.3, '#9fc3cf', w - 0.7, 500)
      text(c, ns, 0.4, 0.95, 0.78, '#f4fbfd', w - 0.7, 700)
    })
    s.mesh.position.set(0, CORRIDOR_H + 1.35, len - 0.5)
    s.mesh.rotation.y = Math.PI
    this.group.add(s.mesh)
    k.box('metal', 0, CORRIDOR_H + 1.35, len - 0.36, 5.9, 1.8, 0.24, { color: 0x22272c, bevel: 0.05 })
    k.build(this.mats, this.group)
  }

  // ---------------------------------------------------------------- platforms

  private pad(still: Kit, p: Pad, i: number, r: R) {
    const { st, mats, deepest: DEEP, open } = this, { theme, pads } = this.course, next = pads[i + 1], H = this.height
    /** An arrow on top that points to the next platform. */
    const arrow = (k: Kit, size = 0.3) => {
      if (!next) return
      const a = Math.atan2(next.u - p.u, next.v - p.v) - p.ry
      k.move(0, 0.012, 0, a, () => { for (const e of [-1, 1]) k.box('glow', e * size * 0.42, 0, 0, size * 1.25, 0.012, 0.07, { ry: e * 0.85, color: st.light, k: 1.5 }); k.box('glow', 0, 0, -size * 0.45, 0.07, 0.012, size * 1.5, { color: st.light, k: 1.5 }) })
    }
    const edge = (k: Kit, color: THREE.ColorRepresentation, glow = 2.4) => {
      for (const s of [-1, 1]) {
        k.box('glow', 0, -0.09, s * (p.hv + 0.005), p.hu * 2 - 0.1, 0.05, 0.02, { color, k: glow })
        k.box('glow', s * (p.hu + 0.005), -0.09, 0, 0.02, 0.05, p.hv * 2 - 0.1, { color, k: glow })
      }
    }
    const stripes = (k: Kit) => {
      for (const s of [-1, 1]) for (let j = 0, m = Math.max(2, Math.round(p.hu * 5)); j < m; j++) k.box('coated', -p.hu + 0.06 + ((j + 0.5) * (p.hu * 2 - 0.12)) / m, 0.004, s * (p.hv - 0.1), (p.hu * 2 - 0.12) / m, 0.006, 0.14, { color: j % 2 ? YELLOW : BLACK, bevel: 0 })
    }
    const slab = (k: Kit, color: THREE.ColorRepresentation) => {
      k.box('coated', 0, -0.1, 0, p.hu * 2, 0.2, p.hv * 2, { color, bevel: 0.035 })
      k.box('metal', 0, -0.29, 0, p.hu * 2 - 0.16, 0.2, p.hv * 2 - 0.16, { color: st.rib, bevel: 0.04 })
    }
    const here = (k: Kit, fn: () => void) => k.move(p.u, p.y, p.v, p.ry, fn)
    /** What keeps a platform in the air: a small engine in open space, a beam to the wall, or nothing that anybody understands. */
    const hold = (k: Kit, top: number) => {
      const s = Math.min(p.hu, p.hv)
      if (open) {
        k.cyl('metal', 0, -0.56, 0, s * 0.34, 0.36, { r2: s * 0.55, seg: 16, color: st.rib })
        k.cyl('glow', 0, -0.76, 0, s * 0.27, 0.04, { seg: 16, color: st.second, k: 4 })
      } else if (theme === 'relic') k.add('glow', new THREE.OctahedronGeometry(0.2, 0).scale(1, 1.8, 1), 0, -0.95, 0, { color: st.second, k: 3 })
      else if (theme === 'foundry') {
        const c = this.course, W = c.w / 2, x = p.u, z = p.v - c.len / 2, side = W - Math.abs(x) < c.len / 2 - Math.abs(z), l = side ? W - Math.abs(x) : c.len / 2 - Math.abs(z), a = side ? (x > 0 ? 1 : -1) * Math.PI / 2 : z > 0 ? 0 : Math.PI
        k.move(0, -0.5, 0, a - p.ry, () => { k.box('metal', 0, 0, l / 2, 0.3, 0.36, l, { color: st.rib, bevel: 0.03 }); k.box('metal', 0, -1.1, l - 1.2, 0.24, 0.24, 3.4, { rx: 0.72, color: st.rib, bevel: 0 }) })
      } else cables(k, top)
    }
    const cables = (k: Kit, top: number) => { for (const [x, z] of p.kind === 'rest' ? [[-1, -1], [1, -1], [-1, 1], [1, 1]] : [[-1, 1], [1, -1]]) k.cyl('steel', x * (p.hu - 0.1), top / 2, z * (p.hv - 0.1), 0.018, top, { seg: 5, color: theme === 'garden' ? 0x4a5a34 : 0x8a9298 }) }

    if (p.kind === 'ledge') {
      const v0 = p.v - p.hv, v1 = p.v + p.hv, inner = i ? v0 : v1, s = i ? -1 : 1
      still.box('metal', 0, -0.23, p.v, p.hu * 2, 0.44, p.hv * 2, { color: 0x2a3036, bevel: 0.02 })
      for (let j = 0; j < 12; j++) still.box('coated', -p.hu + 0.2 + ((j + 0.5) * (p.hu * 2 - 0.4)) / 12, 0.004, inner - s * 0.18, 0.38, 0.006, 0.22, { color: j % 2 ? YELLOW : BLACK, bevel: 0 })
      for (let j = 0; j < 7; j++) still.box('steel', (r() - 0.5) * p.hu * 1.9, -0.2 - r() * 0.1, inner + s * (0.02 + r() * 0.2), 0.1 + r() * 0.3, 0.05, 0.3 + r() * 0.5, { rx: r() * 0.7 * s, ry: (r() - 0.5) * 0.7, color: 0x8a6a56, bevel: 0.01 })
      return
    }
    if (p.kind === 'rest') {
      here(still, () => { slab(still, st.panel); stripes(still); hold(still, H - p.y); arrow(still, 0.45) })
      const mat = new THREE.MeshBasicMaterial({ color: st.light, toneMapped: false }), ring = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.035, 8, 48), mat), g = new THREE.CylinderGeometry(1.15, 1.15, 4.5, 32, 1, true), col = new Float32Array(g.attributes.position.count * 3), uv = g.attributes.uv
      ring.rotation.x = Math.PI / 2
      ring.position.set(p.u, p.y + 0.03, p.v)
      for (let j = 0; j < uv.count; j++) { uv.setY(j, 1 - uv.getY(j)); new THREE.Color(st.second).multiplyScalar(0.16).toArray(col, j * 3) }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3))
      const column = new THREE.Mesh(g, hazeMaterial(mats.time))
      column.position.set(p.u, p.y + 2.25, p.v)
      this.group.add(ring, column)
      this.beacons.set(i, mat)
      return
    }
    if (p.kind === 'beam') {
      here(still, () => {
        still.box('coated', 0, -0.05, 0, p.hu * 2, 0.1, p.hv * 2, { color: YELLOW, k: 0.85, bevel: 0.02 })
        still.box('steel', 0, -0.2, 0, p.hu * 0.7, 0.24, p.hv * 2 - 0.1, { color: 0x6d767c, bevel: 0.02 })
        still.box('coated', 0, -0.35, 0, p.hu * 2, 0.08, p.hv * 2 - 0.2, { color: st.rib, bevel: 0.02 })
        for (const s of [-1, 1]) still.box('glow', s * (p.hu + 0.005), -0.05, 0, 0.012, 0.03, p.hv * 2 - 0.2, { color: st.light, k: 2.4 })
        if (open) for (const z of [-0.6, 0.6]) still.cyl('metal', 0, -0.5, z * p.hv, 0.16, 0.3, { r2: 0.26, seg: 12, color: st.rib })
        else for (const z of [-0.6, 0.6]) still.cyl('steel', p.hu * z * 1.4, (H - p.y) / 2, z * p.hv, 0.02, H - p.y, { seg: 5, color: 0x8a9298 })
      })
      return
    }
    if (p.kind === 'beat') { this.tile(still, p, arrow); return }
    if (p.kind === 'solid') {
      here(still, () => {
        if (theme === 'garden') {
          still.box('coated', 0, -0.05, 0, p.hu * 2, 0.1, p.hv * 2, { color: 0x4d7a3c, bevel: 0.04 })
          still.box('coated', 0, -0.24, 0, p.hu * 2 - 0.08, 0.3, p.hv * 2 - 0.08, { color: st.panel, k: 0.85, bevel: 0.05 })
          for (let j = 0; j < 4; j++) foliage(still, (j < 2 ? (j ? 1 : -1) : 0) * p.hu, -0.12, (j > 1 ? (j > 2 ? 1 : -1) : 0) * p.hv, j < 2 ? 0.05 : p.hu * 0.9, j > 1 ? 0.05 : p.hv * 0.9, 0.32, 8, r)
          for (let j = 0; j < 4; j++) { const x = (r() - 0.5) * p.hu * 1.6, z = (r() - 0.5) * p.hv * 1.6, l = 0.6 + r() * 1.5; still.tube('coated', [[x, -0.3, z], [x + (r() - 0.5) * 0.3, -0.3 - l / 2, z], [x + (r() - 0.5) * 0.5, -0.3 - l, z]], 0.025, { color: 0x4a5a34, seg: 6, sway: { at: -0.3, up: false } }) }
        } else if (theme === 'neon') { slab(still, 0x3a3550); edge(still, st.light, 2.6) } else if (theme === 'relic') this.rock(still, p, r)
        else if (theme === 'cryo') this.frozen(still, p, r)
        else if (theme === 'void' || theme === 'storm') { slab(still, theme === 'void' ? 0xe2e8ee : 0x3c4c58); edge(still, st.second!, 2.8) } else if (theme === 'orrery') {
          still.box('coated', 0, -0.1, 0, p.hu * 2 - 0.1, 0.2, p.hv * 2 - 0.1, { color: st.panel, bevel: 0.03 })
          for (const e of [-1, 1]) { still.box('steel', 0, -0.08, e * (p.hv - 0.05), p.hu * 2, 0.17, 0.12, { color: 0xd0a050, bevel: 0.03 }); still.box('steel', e * (p.hu - 0.05), -0.08, 0, 0.12, 0.17, p.hv * 2, { color: 0xd0a050, bevel: 0.03 }) }
          still.add('steel', new THREE.SphereGeometry(Math.min(p.hu, p.hv) * 0.85, 24, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2).scale(1, 0.6, 1), 0, -0.2, 0, { color: 0xa87a3a })
        } else if (theme === 'freight') {
          slab(still, YELLOW)
          still.box('coated', 0, -0.9, 0, p.hu * 2 - 0.1, 1.1, p.hv * 2 - 0.1, { color: [st.accent, 0xc9582a, 0x2f6fa8][Math.floor(r() * 3)], bevel: 0.03 })
          for (const e of [-1, 1]) for (let q = -2; q <= 2; q++) still.box('coated', (q * p.hu) / 2.8, -0.9, e * (p.hv - 0.03), 0.16, 0.9, 0.05, { color: 0x2a3036, bevel: 0 })
          stripes(still)
        } else { slab(still, [st.accent, st.panel, 0x7f8f98][Math.floor(r() * 3)]); stripes(still) }
        hold(still, H - p.y)
        arrow(still, Math.min(0.32, p.hu * 0.45))
      })
      return
    }
    if (p.kind === 'ice') { here(still, () => { this.frozen(still, p, r); arrow(still, 0.36) }); return }
    if (p.kind === 'vent') { this.vent(still, p); return }
    if (p.kind === 'cannon') { here(still, () => { slab(still, 0x2a3440); edge(still, st.accent, 3.4); hold(still, H - p.y); arrow(still, 0.62) }); this.gates(still, p, next!); return }
    if (p.kind === 'belt') { here(still, () => { this.belt(still, p); hold(still, H - p.y) }); return }
    if (p.kind === 'duct') { here(still, () => { slab(still, st.panel); stripes(still); this.tunnel(still, p); hold(still, H - p.y) }); return }
    if (p.kind === 'wheel') { this.wheel(still, p, k => { slab(k, theme === 'orrery' ? st.panel : st.accent); edge(k, st.second!, 2.8) }); return }
    // everything that moves
    const k = new Kit(), g = new THREE.Group()
    if (p.kind === 'crumble') {
      if (theme === 'cryo') this.frozen(k, p, r)
      else this.rock(k, p, r)
      // Glowing cracks tell it from a stone that holds.
      for (let j = 0; j < 7; j++) { const a = j * 2.1 + r(), l = 0.3 + r() * 0.5; k.box('glow', Math.cos(a) * p.hu * 0.45, 0.004, Math.sin(a) * p.hv * 0.45, l, 0.01, 0.035, { ry: r() * 3, color: 0xffb040, k: 2.4 }) }
    } else if (p.kind === 'bounce') {
      const cap = new THREE.SphereGeometry(1, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2)
      cap.scale(p.hu * 1.22, 0.36, p.hv * 1.22)
      k.add('rubber', cap, 0, -0.3, 0, { color: 0xb45ad0 })
      k.cyl('rubber', 0, -0.36, 0, p.hu * 1.2, 0.12, { r2: p.hu * 1.22, seg: 28, color: 0xe8d8c0 })
      for (let j = 0; j < 9; j++) { const a = j * 2.4, d = p.hu * (0.35 + (j % 3) * 0.26), e = d / (p.hu * 1.22); k.add('glow', new THREE.SphereGeometry(0.07 + (j % 2) * 0.04, 8, 6), Math.cos(a) * d, -0.3 + 0.36 * Math.sqrt(1 - e * e), Math.sin(a) * d, { color: 0xffe0ff, k: 2.6 }) }
      k.add('glow', new THREE.TorusGeometry(p.hu * 1.2, 0.03, 6, 40), 0, -0.33, 0, { rx: Math.PI / 2, color: st.second, k: 3 })
      still.tube('coated', [[p.u + 1.2, -DEEP, p.v + 0.6], [p.u - 0.3, (p.y - DEEP) / 2, p.v], [p.u, p.y - 0.4, p.v]], 0.2, { color: 0xd8c8b0, seg: 16 })
    } else {
      slab(k, st.accent)
      stripes(k)
      edge(k, st.second ?? st.light, 3)
      arrow(k, 0.4)
      if (open && theme !== 'neon') hold(k, 0)
      else if (p.swing?.y) k.cyl(theme === 'relic' ? 'stone' : 'steel', 0, -0.4 - (DEEP + p.y) / 2, 0, 0.22, DEEP + p.y, { seg: 16, color: theme === 'relic' ? st.panel : 0xa8b0b5 })
      else {
        for (const x of [-1, 1]) for (const z of [-1, 1]) k.tube('steel', [[x * (p.hu - 0.1), 0, z * (p.hv - 0.1)], [x * 0.1, 3.6, z * 0.1]], 0.022, { seg: 1, color: 0x8a9298 })
        k.box('coated', 0, 3.75, 0, 0.5, 0.4, 0.5, { color: YELLOW, bevel: 0.05 })
        k.cyl('steel', 0, (H - 1 - p.y + 3.9) / 2, 0, 0.035, H - 1 - p.y - 3.9, { seg: 6, color: 0x8a9298 })
        k.box('metal', 0, H - 0.95 - p.y, 0, 0.8, 0.3, 0.8, { color: 0x3a4249, bevel: 0.05 })
        const s = p.swing!
        still.move(p.u, H - 0.72, p.v, Math.atan2(s.u, s.v), () => still.box('metal', 0, 0, 0, 0.34, 0.22, Math.hypot(s.u, s.v) * 2 + 2.4, { color: st.rib, bevel: 0.04 }))
      }
    }
    k.build(mats, g)
    g.position.set(p.u, p.y, p.v)
    this.group.add(g)
    const m = { pad: p, group: g, push: 0, hum: p.kind === 'mover' ? new THREE.Vector3() : null, speed: 0 }
    this.moving.push(m)
    if (m.hum) this.hums.push({ pos: m.hum, kind: 'crane', level: () => 0.12 + Math.min(1, m.speed / 1.6) * 0.8, pitch: () => 0.7 + Math.min(1, m.speed / 1.6) * 0.5 })
  }

  /** A platform that gives way: everything that belongs to it falls together. An amber frame tells it from one that holds. */
  private brief(p: Pad, i: number, r: R) {
    const had = new Set(this.group.children), group = new THREE.Group(), frame = new THREE.Group(), own = new Kit(), k = new Kit()
    this.pad(own, p, i, r)
    own.build(this.mats, group)
    for (const s of [-1, 1]) {
      k.box('glow', 0, 0.006, s * (p.hv - 0.09), p.hu * 2 - 0.1, 0.012, 0.08, { color: 0xffb040, k: 2.6 })
      k.box('glow', s * (p.hu - 0.09), 0.006, 0, 0.08, 0.012, p.hv * 2 - 0.26, { color: 0xffb040, k: 2.6 })
    }
    k.build(this.mats, frame)
    frame.position.set(p.u, p.y, p.v)
    frame.rotation.y = p.ry
    group.add(...this.group.children.filter(o => !had.has(o)), frame)
    this.group.add(group)
    this.loose.push({ pad: p, group, frame })
  }
  /** A block of old stone. */
  private rock(k: Kit, p: Pad, r: R) {
    const { st } = this, cut = (r() - 0.5) * p.hu * 0.8
    for (const [a, b] of [[-p.hu, cut], [cut, p.hu]]) k.box('stone', (a + b) / 2, -0.24, 0, b - a - 0.02, 0.48, p.hv * 2, { color: st.panel, k: 0.75 + r() * 0.35, bevel: 0.06 })
    for (let j = 0; j < 4; j++) k.box('stone', (r() - 0.5) * p.hu, -0.6 - r() * 0.2, (r() - 0.5) * p.hv, p.hu * (0.5 + r() * 0.6), 0.4, p.hv * (0.5 + r() * 0.6), { color: st.panel, k: 0.6, ry: r(), rx: (r() - 0.5) * 0.3, bevel: 0.05 })
  }
  /** A slab of ice with a cold light in it. */
  private frozen(k: Kit, p: Pad, r: R) {
    k.box('ice', 0, -0.12, 0, p.hu * 2, 0.24, p.hv * 2, { color: 0xcfeafa, bevel: 0.07 })
    k.box('glow', 0, -0.27, 0, p.hu * 2 - 0.3, 0.06, p.hv * 2 - 0.3, { color: this.st.second, k: 1.6 })
    for (let j = 0; j < 9; j++) { const l = 0.4 + r() * 1.5; k.add('ice', new THREE.CylinderGeometry(0.16 + r() * 0.12, 0.005, l, 5), (r() - 0.5) * p.hu * 1.6, -0.28 - l / 2, (r() - 0.5) * p.hv * 1.6, { color: r() < 0.6 ? 0xd8f0ff : 0x9fd8f8 }) }
  }
  /** A grille with a column of air above it. */
  private vent(still: Kit, p: Pad) {
    const { st, mats } = this, rad = p.hu * 0.92, h = p.rise ?? 7
    still.move(p.u, p.y, p.v, p.ry, () => {
      still.box('metal', 0, -0.22, 0, p.hu * 2, 0.4, p.hv * 2, { color: st.rib, bevel: 0.05 })
      still.cyl('glow', 0, 0.0, 0, rad, 0.02, { seg: 32, color: st.second, k: 1.4 })
      for (let j = -4; j <= 4; j++) { const x = (j / 4.6) * rad; still.box('metal', x, 0.03, 0, 0.07, 0.06, Math.sqrt(rad * rad - x * x) * 2, { color: 0x1a1f24, bevel: 0 }) }
      still.add('coated', new THREE.TorusGeometry(rad, 0.07, 8, 40), 0, 0.03, 0, { rx: Math.PI / 2, color: YELLOW })
      still.cyl('metal', 0, -0.9, 0, 0.5, 1, { r2: p.hu * 0.85, seg: 20, color: 0x2a3036 })
    })
    for (const [k, w] of [[1, 0.6], [0.55, 1]]) {
      const g = new THREE.CylinderGeometry(rad * k * 1.1, rad * k, h, 28, 1, true).translate(0, h / 2, 0), m = new THREE.Mesh(g, gustMaterial(mats.time, new THREE.Color(st.second).lerp(new THREE.Color(0xffffff), 0.35).multiplyScalar(w)))
      m.position.set(p.u, p.y, p.v)
      this.group.add(m)
    }
  }
  /** Rings along the arc of a launcher. */
  private gates(still: Kit, p: Pad, next: Pad) {
    const { st } = this, g = this.gravity, up = p.up ?? 3, top = Math.max(p.y, next.y) + up, time = flight(p.y, next.y, up, g), vy = Math.sqrt(2 * g * (top - p.y)), dir = new THREE.Vector3(), face = new THREE.Vector3(0, 0, 1)
    for (const [j, k] of [0.22, 0.42, 0.62, 0.82].entries()) {
      const t = k * time, at = new THREE.Vector3(p.u + (next.u - p.u) * k, p.y + vy * t - (g * t * t) / 2 + 0.9, p.v + (next.v - p.v) * k)
      dir.set((next.u - p.u) / time, vy - g * t, (next.v - p.v) / time).normalize()
      still.at(new THREE.Matrix4().compose(at, new THREE.Quaternion().setFromUnitVectors(face, dir), new THREE.Vector3(1, 1, 1)), () => {
        still.add('metal', new THREE.TorusGeometry(1.9, 0.12, 8, 40), 0, 0, 0, { color: 0x22272c })
        still.add('glow', new THREE.TorusGeometry(1.78, 0.045, 6, 40), 0, 0, 0, { color: j % 2 ? st.accent : st.second, k: 4 })
      })
    }
  }
  private belt(still: Kit, p: Pad) {
    const { st, mats } = this, L = p.hv * 2
    still.box('rubber', 0, -0.09, 0, p.hu * 2 - 0.2, 0.18, L, { color: 0x1c2024, bevel: 0.05 })
    for (const e of [-1, 1]) { still.box('coated', e * (p.hu - 0.06), -0.12, 0, 0.12, 0.3, L, { color: YELLOW, bevel: 0.02 }); still.cyl('steel', 0, -0.13, e * (p.hv - 0.14), 0.13, p.hu * 2 - 0.2, { rz: Math.PI / 2, seg: 14, color: 0x8a9298 }) }
    still.box('metal', 0, -0.36, 0, p.hu * 1.4, 0.2, L - 0.5, { color: st.rib, bevel: 0.03 })
    // Lights run along with the belt.
    const pos: number[] = [], uv: number[] = [], col: number[] = [], c = new THREE.Color(p.belt! > 0 ? 0x7dffb0 : 0xffb040).multiplyScalar(1.6), way = Math.sign(p.belt!)
    for (const x of [-0.45, 0, 0.45]) for (const [a, b] of [[0, 0], [0, 1], [1, 1], [0, 0], [1, 1], [1, 0]]) { pos.push(x * p.hu + (a - 0.5) * 0.2, 0.012, (b - 0.5) * (L - 0.2)); uv.push(way * (b - 0.5) * L, a); col.push(c.r, c.g, c.b) }
    const g = new THREE.BufferGeometry()
    for (const [name, a, n] of [['position', pos, 3], ['uv', uv, 2], ['color', col, 3]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(a, n))
    const m = new THREE.Mesh(g, (this.flow ??= flowMaterial(mats.time)))
    this.flow.side = THREE.DoubleSide
    m.position.set(p.u, p.y, p.v)
    m.rotation.y = p.ry
    this.group.add(m)
  }
  /** The part of a duct that is left. */
  private tunnel(still: Kit, p: Pad) {
    const { st } = this, L = DUCT.hv * 2, h = DUCT.h
    for (const e of [-1, 1]) {
      still.box('metal', e * (p.hu - 0.06), h / 2, 0, 0.12, h, L, { color: st.rib, bevel: 0.02 })
      still.box('glow', e * (p.hu - 0.13), h - 0.16, 0, 0.02, 0.05, L - 0.3, { color: st.light, k: 2.4 })
      for (let j = 0; j < 6; j++) still.box('coated', -p.hu + ((j + 0.5) * p.hu) / 3, h + 0.16, e * (DUCT.hv + 0.01), p.hu / 3, 0.22, 0.03, { color: j % 2 ? YELLOW : BLACK, bevel: 0 })
    }
    still.box('coated', 0, h + 0.62, 0, p.hu * 2, 1.25, L, { color: st.panel, k: 0.8, bevel: 0.05 })
    for (let j = -1; j <= 1; j++) still.cyl('steel', j * p.hu * 0.6, h + 1.3, 0, 0.12, L + 0.3, { rx: Math.PI / 2, seg: 12, color: j ? 0x9aa3a8 : 0xb8744a })
  }
  /** Platforms on arms around a hub. */
  private wheel(still: Kit, p: Pad, slab: (k: Kit) => void) {
    const w = p.wheel!, { st, mats, deepest: DEEP } = this, arms = new THREE.Group(), k = new Kit(), brass = this.course.theme === 'orrery' ? 0xc89a4a : 0x8a9298
    for (let part = 0; part < w.arms; part++) {
      const g = new THREE.Group(), q = new Kit()
      slab(q)
      q.build(mats, g)
      this.group.add(g)
      this.moving.push({ pad: p, group: g, push: 0, hum: null, speed: 0, part })
      k.box('steel', Math.cos((part / w.arms) * Math.PI * 2) * w.r * 0.5, -0.62, Math.sin((part / w.arms) * Math.PI * 2) * w.r * 0.5, w.r, 0.16, 0.22, { ry: -(part / w.arms) * Math.PI * 2, color: brass, bevel: 0.03 })
    }
    k.add('steel', new THREE.TorusGeometry(w.r, 0.06, 8, 60), 0, -0.62, 0, { rx: Math.PI / 2, color: brass })
    k.add('steel', new THREE.SphereGeometry(0.62, 24, 16), 0, -0.62, 0, { color: brass })
    k.add('glow', new THREE.TorusGeometry(0.66, 0.05, 6, 32), 0, -0.62, 0, { rx: Math.PI / 2, color: st.second, k: 4 })
    k.build(mats, arms)
    arms.position.set(p.u, p.y, p.v)
    this.group.add(arms)
    this.hubs.push({ pad: p, group: arms })
    if (!this.open) still.cyl('steel', p.u, (p.y - 0.6 - DEEP) / 2, p.v, 0.24, p.y - 0.6 + DEEP, { seg: 14, color: brass })
    else still.cyl('metal', p.u, p.y - 1.5, p.v, 0.25, 0.7, { r2: 0.5, seg: 16, color: st.rib })
  }

  private tile(still: Kit, p: Pad, arrow: (k: Kit, s: number) => void) {
    const DEEP = this.deepest, color = p.beat ? this.st.second! : this.st.accent, k = new Kit(), b = (this.beats[p.beat!] ??= { on: [], mat: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true, opacity: 0.94 }) })
    const lit = b.mat
    k.move(p.u, p.y, p.v, p.ry, () => {
      k.box('glow', 0, -0.06, 0, p.hu * 2, 0.12, p.hv * 2, { color, k: 0.35 })
      for (const s of [-1, 1]) { k.box('glow', 0, -0.05, s * (p.hv - 0.05), p.hu * 2, 0.12, 0.1, { color, k: 3 }); k.box('glow', s * (p.hu - 0.05), -0.05, 0, 0.1, 0.12, p.hv * 2, { color, k: 3 }) }
      arrow(k, 0.36)
    })
    const g = k.geometry('glow')!, m = new THREE.Mesh(g, lit)
    this.group.add(m)
    b.on.push(m)
    // corner posts that stay while the tile is gone
    still.move(p.u, p.y, p.v, p.ry, () => { for (const x of [-1, 1]) for (const z of [-1, 1]) {
      still.box('metal', x * p.hu, -0.1, z * p.hv, 0.16, 0.22, 0.16, { color: 0x22272c, bevel: 0.02 })
      still.box('glow', x * p.hu, 0.02, z * p.hv, 0.08, 0.03, 0.08, { color, k: 2 })
      if (!this.open) still.cyl('metal', x * p.hu, -0.2 - (p.y + DEEP) / 2, z * p.hv, 0.025, p.y + DEEP, { seg: 5, color: 0x3a3550 })
    } })
  }

  // ---------------------------------------------------------------- every frame

  /** Moves the platforms to where they are at time `t`. */
  move(t: number, before: number) {
    this.solids = solids(this.course.pads, this.frame, t, before, this.touched)
    for (const s of this.solids) s.pad! += this.number * 1000
    if (!this.built) return
    for (const f of this.ticks) f(t - before, t)
    for (const h of this.hubs) { const w = h.pad.wheel!; h.group.rotation.y = -(t / w.period + w.phase) * Math.PI * 2 }
    for (const m of this.moving) {
      const a = padAt(m.pad, t, m.part)
      if (m.pad.kind === 'crumble') { this.crumble(m.pad, m.group, t); continue }
      m.push = Math.max(0, m.push - (t - before) * 3)
      const squash = Math.sin(m.push * Math.PI * 3) * m.push * 0.35
      if (m.hum) {
        const dt = t - before, { position: q } = m.group
        if (dt > 0) m.speed += (Math.hypot(a.u - q.x, a.y - q.y, a.v - q.z) / dt - m.speed) * Math.min(1, dt * 8)
        const w = place(this.frame, a.u, a.v)
        m.hum.set(w.x, a.y + 1, w.z)
      }
      m.group.position.set(a.u, a.y, a.v)
      m.group.scale.set(1 + squash * 0.4, 1 - squash, 1 + squash * 0.4)
    }
    for (const { pad, group, frame } of this.loose) {
      const since = this.touched.get(this.course.pads.indexOf(pad)), hold = pad.hold!, age = since === undefined ? 99 : t - since, fall = Math.max(0, age - hold), gone = fallen(pad, since, t), warn = age < hold
      group.visible = !gone || fall < 1.3
      group.position.set(warn ? Math.sin(t * 61) * 0.02 : 0, gone ? -6.75 * fall * fall : 0, warn ? Math.cos(t * 53) * 0.02 : 0)
      frame.visible = !warn || Math.sin(age * age * 22) > -0.2
    }
    this.beats.forEach((b, i) => {
      const left = beatLeft(i as 0 | 1, t), warn = left < 0.6 && Math.sin(left * 42) > 0 ? 0.35 : 1
      for (const m of b.on) m.visible = left > 0
      b.mat.color.setScalar(warn)
    })
  }
  /** It shakes, falls, and grows again. */
  private crumble(p: Pad, g: THREE.Group, t: number) {
    const since = this.touched.get(this.course.pads.indexOf(p)), hold = p.hold!, back = hold + BACK, age = since === undefined ? 99 : t - since, fall = Math.max(0, age - hold), gone = fallen(p, since, t), shake = age < hold ? Math.min(1, age / hold + 0.25) * 0.035 : 0
    g.visible = !gone || fall < 1.3
    g.position.set(p.u + Math.sin(t * 61) * shake, p.y - (gone ? 6.75 * fall * fall : 0), p.v + Math.cos(t * 53) * shake)
    g.rotation.set(gone ? fall * 0.7 : 0, p.ry, gone ? fall * 0.5 : 0)
    g.scale.setScalar(!gone && age >= back ? Math.min(1, 0.4 + (age - back) * 2.5) : 1)
  }
  /** Takes away what can be seen, and with it the memory it needs. */
  drop() {
    if (!this.built && !this.todo.length) return
    for (const o of [...this.group.children]) {
      if (this.floors.includes(o)) continue
      o.removeFromParent()
      o.traverse(x => {
        const m = x as THREE.Mesh
        m.geometry?.dispose()
        const mat = m.material as THREE.Material & { map?: THREE.Texture }
        if (mat?.map instanceof THREE.CanvasTexture) mat.map.dispose()
        if ((mat instanceof THREE.ShaderMaterial || mat instanceof THREE.MeshBasicMaterial) && !Object.values(this.mats).includes(mat)) mat.dispose()
      })
    }
    this.todo = []
    this.ticks = []
    this.moving = []
    this.hubs = []
    this.loose = []
    this.beats = []
    this.beacons.clear()
    this.lamps.length = this.hums.length = 0
    this.flow = null
    this.built = false
  }
  /** Somebody landed on a springy platform. */
  spring(pad: number) { const m = this.moving.find(x => x.pad === this.course.pads[pad]); if (m) m.push = 1 }
  /** Shows which checkpoint counts. */
  light(reached: number) { this.reached = reached; for (const [i, m] of this.beacons) m.color.set(i <= reached ? 0x7dffb0 : this.st.light).multiplyScalar(i <= reached ? 3 : 1.5) }

  local(x: number, z: number) { return unplace(this.frame, x, z) }
  holds(x: number, z: number, margin = 0) { const { u, v } = this.local(x, z); return Math.abs(u) < this.course.w / 2 + margin && v > -margin && v < this.course.len + margin }
  /** Only the two ledges have a polished deck. Away from them its reflection need not be drawn. */
  nearDeck(x: number, z: number) { const { v } = this.local(x, z); return v < 5 || v > this.course.len - 6 }
  /** Where the way goes on from a checkpoint: the direction to look. */
  heading(pad: number) {
    const { pads } = this.course, a = pads[pad], b = pads[pad + 1]
    if (!b) return null
    const p = place(this.frame, a.u, a.v), q = place(this.frame, b.u, b.v)
    return Math.atan2(p.x - q.x, p.z - q.z)
  }
  checkpoint(pad: number) { return isCheckpoint(this.course.pads[pad]) }
  /** The middle of a platform that does not move. */
  spot(pad: number) { const p = this.course.pads[pad]; return { ...place(this.frame, p.u, p.v), feet: p.y } }
}

/** A hole in the wall, by its middle and size in the plane of the wall. */
interface Hole { x: number; y: number; w: number; h: number }

/** Large plates on a grid of beams, in the plane z = 0 facing +z. Where one is missing, space shines in. */
function cladding(k: Kit, xs: number[], ys: number[], st: Style, r: R, torn: number, skip: (i: number, j: number) => boolean = () => false, holes: Hole[] = []) {
  let lastHole = -9
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < ys.length - 1; j++) {
    if (skip(i, j)) continue
    const x = (xs[i] + xs[i + 1]) / 2, y = (ys[j] + ys[j + 1]) / 2, w = xs[i + 1] - xs[i], h = ys[j + 1] - ys[j]
    if (j > 1 && r() < torn && i - lastHole > 1) {
      lastHole = i
      holes.push({ x, y, w, h })
      for (let q = 0, n = 13; q < n; q++) { // bent remains around the hole
        const a = (q / n) * Math.PI * 2 + r() * 0.3, cx = Math.cos(a), cy = Math.sin(a), s = 0.7 + r() * 0.8
        k.box('coated', x + cx * (w / 2 - 0.15), y + cy * (h / 2 - 0.15), -0.12, s, s * (0.6 + r() * 0.6), 0.06, { color: r() < 0.6 ? st.panel : st.lower, k: 0.75, rz: a + (r() - 0.5), rx: (r() - 0.5) * 1.3, ry: (r() - 0.5) * 1.3, bevel: 0.01 })
      }
      for (let q = 0; q < 3; q++) { const u = x + (r() - 0.5) * w * 0.8, l = 0.6 + r() * 1.4; k.tube('steel', [[u, y + h / 2, 0], [u + 0.1, y + h / 2 - l * 0.6, 0.15], [u + (r() - 0.5) * 0.6, y + h / 2 - l, 0.1]], 0.035, { color: 0xb8744a, seg: 6 }) }
      continue
    }
    k.box('metal', x, y, -0.16, w, h, 0.1, { color: st.dark, bevel: 0 })
    const kind = r(), mark = r()
    if (kind < 0.3 && j > 0) { // a plate with ribs
      const n = Math.round(h / 0.5)
      k.box('coated', x, y, -0.03, w - 0.3, h - 0.3, 0.1, { color: j < 2 ? st.lower : st.panel, k: 0.85, bevel: 0.03 })
      for (let q = 0; q < n; q++) k.box('coated', x, y + ((q + 0.5) / n - 0.5) * (h - 0.6), 0.05, w - 0.62, 0.16, 0.12, { color: j < 2 ? st.lower : st.panel, k: 0.75 + r() * 0.12, bevel: 0.05 })
      for (const e of [-1, 1]) k.box('metal', x + e * (w / 2 - 0.24), y, 0.05, 0.1, h - 0.5, 0.12, { color: st.rib, bevel: 0.03 })
    } else if (kind < 0.55) { // one large plate, seldom quite straight
      const loose = r() < 0.18 ? (r() - 0.5) * 0.16 : 0
      k.box('coated', x, y, 0, w - 0.3, h - 0.3, 0.12, { color: j < 2 ? st.lower : st.panel, k: 0.8 + r() * 0.25, bevel: 0.04, rz: loose })
      if (r() < 0.5) k.box('coated', x, y - h * 0.22, 0.07, w - 0.34, 0.12, 0.03, { color: st.accent, bevel: 0 })
      const ink = j < 2 ? 0xb9c4ca : 0x2a3136
      if (!loose && mark < 0.4) { // painted numbers, notes and arrows
        k.decal(`${(i + 1) % 10}`, x - w * 0.22, y + h * 0.14, 0.063, Math.min(1.9, h * 0.42), { color: mark < 0.2 ? st.accent : ink })
        k.decal(NOTE_NAMES[Math.floor(mark * 97) % NOTE_NAMES.length], x + w * 0.16, y + h * 0.28, 0.063, 0.22, { color: ink })
        k.decal('code', x + w * 0.2, y + h * 0.08, 0.063, 0.4, { color: ink })
      } else if (!loose && mark < 0.6) k.decal(mark < 0.5 ? 'arrow' : 'warning', x + w * 0.26, y - h * 0.04, 0.063, 0.8, { color: mark < 0.5 ? st.accent : ink })
    } else if (kind < 0.78) { // four small plates
      for (const a of [-1, 1]) for (const b of [-1, 1]) if (r() < 0.9) k.box('coated', x + (a * (w - 0.3)) / 4, y + (b * (h - 0.3)) / 4, r() * 0.05, (w - 0.4) / 2, (h - 0.4) / 2, 0.1, { color: r() < 0.88 ? st.panel : st.lower, k: 0.8 + r() * 0.18, bevel: 0.03 })
    } else { // pipes behind an opening
      for (let q = 0; q < 6; q++) { const rad = 0.06 + r() * 0.14; k.cyl('steel', x + ((q + 0.5) / 6 - 0.5) * (w - 0.5), y, 0.02, rad, h, { seg: 10, color: [0x9aa3a8, 0xb8744a, 0x6d767c][Math.floor(r() * 3)] }) }
      k.box('glow', x, y - h / 2 + 0.3, 0.06, w - 0.6, 0.04, 0.05, { color: st.second ?? st.light, k: 2 })
      for (const s of [-1, 1]) k.box('metal', x, y + s * h * 0.25, 0.16, w - 0.2, 0.16, 0.14, { color: st.rib, bevel: 0.03 })
    }
  }
  const y0 = ys[0], y1 = ys[ys.length - 1]
  xs.forEach(x => k.box('metal', x, (y0 + y1) / 2, 0.08, 0.34, y1 - y0, 0.5, { color: st.rib, bevel: 0.07 }))
  ys.slice(1, -1).forEach(y => { for (let i = 0; i < xs.length - 1; i++) if (!skip(i, ys.indexOf(y)) && !skip(i, ys.indexOf(y) - 1)) k.box('metal', (xs[i] + xs[i + 1]) / 2, y, 0.04, xs[i + 1] - xs[i], 0.3, 0.4, { color: st.rib, bevel: 0.06 }) })
}
