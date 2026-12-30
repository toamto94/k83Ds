// A torn-open shaft with a parkour course. u runs across it, v along it, like in plan/course.ts.
import * as THREE from 'three'
import { type Beam, beams, hazeMaterial, mistMaterial } from '../gfx/effects'
import { NOTE_NAMES } from '../gfx/decals'
import { Kit } from '../gfx/kit'
import type { Materials } from '../gfx/materials'
import { Sign, text } from '../gfx/signs'
import { type Course, beatLeft, isCheckpoint, type Pad, padAt, pitOf, solids } from '../plan/course'
import type { Box, Solid } from '../plan/motion'
import { type Section, shaftFrame } from '../plan/path'
import { rng } from '../plan/random'
import { CORRIDOR_H, CORRIDOR_W, type Frame, place, unplace } from '../plan/ship'
import { type Hum, type Lamp, TALL } from './cell'
import { css, roomStyle, VIBE } from './look'
import { deck, foliage, type Style } from './shell'

type R = () => number
const DEEP = 11, MOUTH = CORRIDOR_W / 2, YELLOW = 0xd9a521, BLACK = 0x15171a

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
  private moving: { pad: Pad; group: THREE.Group; push: number; hum: THREE.Vector3 | null; speed: number }[] = []
  private beats: { on: THREE.Mesh[]; mat: THREE.MeshBasicMaterial }[] = []
  private beacons = new Map<number, THREE.MeshBasicMaterial>()
  /** The colour of the light at the bottom. */
  private below: THREE.ColorRepresentation
  private st: Style & { accent: number; light: number }

  /** `number` tells the courses apart. */
  constructor(section: Section, readonly number: number, private mats: Materials) {
    const c = (this.course = section.shaft!.course), f = (this.frame = shaftFrame(section)), W = c.w / 2, L = c.len, r = rng(`shaft ${c.ns}`)
    this.st = roomStyle(c.ns, c.theme)
    this.below = c.theme === 'hangar' ? 0x2f9fe0 : this.st.second!
    this.key = Shaft.keyOf(section)
    this.height = Math.max(13, c.top + 5)
    this.pit = pitOf(c, f)
    this.group.position.set(f.x, 0, f.z)
    this.group.rotation.y = f.ry
    const wall = (u: number, v: number, hu: number, hv: number, y0 = -30, y1 = TALL) => this.walls.push({ ...place(f, u, v), ry: f.ry, hx: hu, hz: hv, y0, y1 })
    for (const s of [-1, 1]) wall(s * (W + 0.2), L / 2, 0.35, L / 2)
    for (const v of [-0.12, L + 0.12]) {
      for (const s of [-1, 1]) wall((s * (W + MOUTH)) / 2, v, (W - MOUTH) / 2, 0.2)
      wall(0, v, MOUTH, 0.2, CORRIDOR_H, TALL)
      wall(0, v, MOUTH, 0.1, -30, -0.45)
    }
    this.hull(r)
    this.deep(r)
    const still = new Kit()
    c.pads.forEach((p, i) => this.pad(still, p, i, r))
    still.build(mats, this.group)
    this.sign()
    this.move(0, 0)
  }

  static keyOf(c: Section) { return [c.shaft!.course.ns, c.x, c.z, c.th, c.shaft!.at].join() }
  /** The number of a platform in this course, from the number a solid carries. */
  padOf(s: Solid | null): number | null { const i = (s?.pad ?? -1) - this.number * 1000; return this.course.pads[i] ? i : null }

  private lamp(u: number, y: number, v: number, color: THREE.ColorRepresentation, power: number, reach: number, key = false) {
    const p = place(this.frame, u, v)
    this.lamps.push({ pos: new THREE.Vector3(p.x, y, p.z), color: new THREE.Color(color), power, reach, key })
  }

  // ---------------------------------------------------------------- walls

  private hull(r: R) {
    const { st, height: H, mats } = this, L = this.course.len, W = this.course.w / 2, k = new Kit(), glow = VIBE[this.course.theme].power
    const rows = [-DEEP, -5.4, 0, CORRIDOR_H]
    while (rows[rows.length - 1] < H - 5.5) rows.push(rows[rows.length - 1] + 4)
    rows.push(H)
    const n = Math.round(L / 4.6), cols = Array.from({ length: n + 1 }, (_, i) => (i * L) / n)
    const holes: Hole[][] = [[], []]
    k.move(-W, 0, L, Math.PI / 2, () => cladding(k, cols, rows, st, r, 0.17, undefined, holes[0]))
    k.move(W, 0, 0, -Math.PI / 2, () => cladding(k, cols, rows, st, r, 0.17, undefined, holes[1]))
    this.sun(holes[0].length > holes[1].length ? -1 : 1, holes)
    const ends = [0, W - MOUTH, W + MOUTH, W * 2], mouth = (i: number, j: number) => i === 1 && j === 2
    k.move(-W, 0, 0, 0, () => cladding(k, ends, rows, st, r, 0, mouth))
    k.move(W, 0, L, Math.PI, () => cladding(k, ends, rows, st, r, 0.1, mouth))
    // the mouths of the corridor
    for (const [v, s] of [[0, 1], [L, -1]]) {
      for (const e of [-1, 1]) {
        k.box('metal', e * (MOUTH + 0.1), CORRIDOR_H / 2, v + s * 0.15, 0.4, CORRIDOR_H + 0.4, 0.6, { color: st.rib, bevel: 0.07 })
        k.box('glow', e * (MOUTH - 0.12), CORRIDOR_H / 2, v + s * 0.4, 0.05, CORRIDOR_H - 0.3, 0.05, { color: s < 0 ? st.second : st.light, k: 4 })
      }
      k.box('metal', 0, CORRIDOR_H + 0.12, v + s * 0.15, CORRIDOR_W + 0.6, 0.4, 0.6, { color: st.rib, bevel: 0.07 })
    }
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
      this.lamp(0, H - 1.1, v, st.light, 330 * glow, H + 14, true)
    }
    for (let i = 1; i < n; i += 2) for (const s of [-1, 1]) {
      const v = i * (L / n), y = 1.2 + r() * 4.5, color = r() < 0.5 ? st.light : (st.second ?? st.light)
      k.box('metal', s * (W - 0.4), y, v, 0.14, 3, 0.26, { color: 0x22272c, bevel: 0.03 })
      k.box('glow', s * (W - 0.49), y, v, 0.05, 2.7, 0.09, { color, k: 6 })
      this.lamp(s * (W - 1.3), y, v, color, 30, 13)
    }
    k.build(mats, this.group)
  }

  /** The sun stands on one side and shines through the holes there. */
  private sun(side: 1 | -1, holes: Hole[][]) {
    const L = this.course.len, W = this.course.w / 2, list: Beam[] = [], warm = new THREE.Color(0xffdfb4)
    for (const h of holes[side > 0 ? 1 : 0].slice(0, 5)) {
      const v = side > 0 ? h.x : L - h.x, along = new THREE.Vector3(-side * W * 1.7, -W * 0.95, W * 0.4)
      list.push({ from: new THREE.Vector3(side * (W - 0.1), h.y, v), along, rx: h.w * 0.36, ry: h.h * 0.36, side: new THREE.Vector3(0, 0, 1), color: warm.clone().multiplyScalar(0.2) })
      this.lamp(side * W * 0.1, h.y - W * 0.5, v + W * 0.2, 0xffdfb4, 42, 15)
    }
    if (list.length) this.group.add(beams(list, this.mats.time))
  }

  /** What lies below: wreckage, light and mist. Nobody lands there. */
  private deep(r: R) {
    const { st, mats } = this, L = this.course.len, W = this.course.w / 2, k = new Kit()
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
    const { st, mats } = this, { theme, pads } = this.course, next = pads[i + 1], H = this.height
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
    const cables = (k: Kit, top: number) => { for (const [x, z] of p.kind === 'rest' ? [[-1, -1], [1, -1], [-1, 1], [1, 1]] : [[-1, 1], [1, -1]]) k.cyl('steel', x * (p.hu - 0.1), top / 2, z * (p.hv - 0.1), 0.018, top, { seg: 5, color: theme === 'garden' ? 0x4a5a34 : 0x8a9298 }) }

    if (p.kind === 'ledge') {
      const v0 = p.v - p.hv, v1 = p.v + p.hv, inner = i ? v0 : v1, s = i ? -1 : 1
      this.floors.push(deck(mats, this.group, p.hu * 2, v0, v1, st.floor))
      still.box('metal', 0, -0.23, p.v, p.hu * 2, 0.44, p.hv * 2, { color: 0x2a3036, bevel: 0.02 })
      for (let j = 0; j < 12; j++) still.box('coated', -p.hu + 0.2 + ((j + 0.5) * (p.hu * 2 - 0.4)) / 12, 0.004, inner - s * 0.18, 0.38, 0.006, 0.22, { color: j % 2 ? YELLOW : BLACK, bevel: 0 })
      for (let j = 0; j < 7; j++) still.box('steel', (r() - 0.5) * p.hu * 1.9, -0.2 - r() * 0.1, inner + s * (0.02 + r() * 0.2), 0.1 + r() * 0.3, 0.05, 0.3 + r() * 0.5, { rx: r() * 0.7 * s, ry: (r() - 0.5) * 0.7, color: 0x8a6a56, bevel: 0.01 })
      return
    }
    if (p.kind === 'rest') {
      here(still, () => { slab(still, st.panel); stripes(still); cables(still, H - p.y); arrow(still, 0.45) })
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
        for (const z of [-0.6, 0.6]) still.cyl('steel', p.hu * z * 1.4, (H - p.y) / 2, z * p.hv, 0.02, H - p.y, { seg: 5, color: 0x8a9298 })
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
        } else if (theme === 'neon') { slab(still, 0x3a3550); edge(still, st.light, 2.6) } else { slab(still, [st.accent, st.panel, 0x7f8f98][Math.floor(r() * 3)]); stripes(still) }
        cables(still, H - p.y)
        arrow(still, Math.min(0.32, p.hu * 0.45))
      })
      return
    }
    // everything that moves
    const k = new Kit(), g = new THREE.Group()
    if (p.kind === 'bounce') {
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
      if (p.swing?.y) k.cyl('steel', 0, -0.4 - (DEEP + p.y) / 2, 0, 0.22, DEEP + p.y, { seg: 16, color: 0xa8b0b5 })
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

  private tile(still: Kit, p: Pad, arrow: (k: Kit, s: number) => void) {
    const color = p.beat ? this.st.second! : this.st.accent, k = new Kit(), b = (this.beats[p.beat!] ??= { on: [], mat: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false, transparent: true, opacity: 0.94 }) })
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
      still.cyl('metal', x * p.hu, -0.2 - (p.y + DEEP) / 2, z * p.hv, 0.025, p.y + DEEP, { seg: 5, color: 0x3a3550 })
    } })
  }

  // ---------------------------------------------------------------- every frame

  /** Moves the platforms to where they are at time `t`. */
  move(t: number, before: number) {
    this.solids = solids(this.course.pads, this.frame, t, before)
    for (const s of this.solids) s.pad! += this.number * 1000
    for (const m of this.moving) {
      const a = padAt(m.pad, t)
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
    this.beats.forEach((b, i) => {
      const left = beatLeft(i as 0 | 1, t), warn = left < 0.6 && Math.sin(left * 42) > 0 ? 0.35 : 1
      for (const m of b.on) m.visible = left > 0
      b.mat.color.setScalar(warn)
    })
  }
  /** Somebody landed on a springy platform. */
  spring(pad: number) { const m = this.moving.find(x => x.pad === this.course.pads[pad]); if (m) m.push = 1 }
  /** Shows which checkpoint counts. */
  light(reached: number) { for (const [i, m] of this.beacons) m.color.set(i <= reached ? 0x7dffb0 : this.st.light).multiplyScalar(i <= reached ? 3 : 1.5) }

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
