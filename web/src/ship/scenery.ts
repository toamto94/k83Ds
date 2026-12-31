// What surrounds the courses in vast halls: walls far away, wrecks, columns and planets.
// None of it can be touched. u runs across the hall, v along it, like in plan/course.ts.
import * as THREE from 'three'
import { type Beam, beams, hazeMaterial, makeSun, mistMaterial, planetMaterial } from '../gfx/effects'
import { Kit } from '../gfx/kit'
import type { Materials } from '../gfx/materials'
import type { Course, Theme } from '../plan/course'
import { CORRIDOR_H, CORRIDOR_W } from '../plan/ship'
import { foliage, type Style } from './shell'

type R = () => number
export interface Scene {
  course: Course; height: number; st: Style & { accent: number; light: number }; below: THREE.ColorRepresentation
  mats: Materials; group: THREE.Group; r: R
  lamp: (u: number, y: number, v: number, color: THREE.ColorRepresentation, power: number, reach: number, key?: boolean) => void
  /** Sunlight whose way depends on what the hall holds. */
  sun: (way: THREE.Vector3, color: number, power: number) => void
  /** Runs every frame while the hall can be seen. */
  tick: (fn: (dt: number, t: number) => void) => void
}
type Way = [number, number, number]
interface Place {
  title: string; open: boolean; fog: number; deep: number
  /** Sunlight, by its way through the hall. In closed halls it falls through the torn wall. */
  sun?: { way: (W: number) => Way; color: number; power: number }
  /** The glow around lamps, and the fog that lies in the depth. */
  glow: number; sea?: { top: number; soft: number; thick: number; light: number; color?: number }
}
const through = (W: number): Way => [-W * 1.6, -W * 0.8, W * 0.3]
/** Halls without side walls stand open to space. `fog` is how soon things fade with distance. */
export const PLACE: Record<Theme, Place> = {
  hangar: { title: 'Cargo hall', open: false, fog: 0.008, deep: 40, sun: { way: through, color: 0xffdfb4, power: 11 }, glow: 0.00198, sea: { top: -14, soft: 5, thick: 0.05, light: 0.16 } },
  garden: { title: 'Overgrown hall', open: false, fog: 0.008, deep: 40, sun: { way: through, color: 0xffeec0, power: 13 }, glow: 0.00231, sea: { top: -13, soft: 5, thick: 0.06, light: 0.13 } },
  neon: { title: 'Neon city', open: true, fog: 0.007, deep: 46, sun: { way: () => [0.5, -0.8, 0.35], color: 0x7f8cff, power: 0.9 }, glow: 0.00231, sea: { top: -16, soft: 6, thick: 0.05, light: 0.12 } },
  void: { title: 'Open space', open: true, fog: 0.0035, deep: 60, sun: { way: () => [-0.75, -0.6, 0.35], color: 0xfff4e6, power: 5.5 }, glow: 0.0001 },
  relic: { title: 'Sunken temple', open: false, fog: 0.009, deep: 46, sun: { way: through, color: 0xffd8a0, power: 14 }, glow: 0.00231, sea: { top: -15, soft: 5, thick: 0.06, light: 0.13 } },
  foundry: { title: 'Great furnace', open: false, fog: 0.008, deep: 34, glow: 0.00198, sea: { top: -20, soft: 5, thick: 0.03, light: 0.35, color: 0xff5a1a } },
  orrery: { title: 'Orrery', open: true, fog: 0.003, deep: 60, glow: 0.00025 },
  cryo: { title: 'Ice chasm', open: false, fog: 0.01, deep: 46, sun: { way: through, color: 0xe6f2ff, power: 11 }, glow: 0.00231, sea: { top: -15, soft: 6, thick: 0.06, light: 0.2 } },
  storm: { title: 'Charge field', open: true, fog: 0.005, deep: 50, sun: { way: () => [0.6, -0.55, 0.5], color: 0xbfd4ff, power: 2.6 }, glow: 0.00132, sea: { top: -15, soft: 2.6, thick: 0.22, light: 0.42, color: 0x2a9aa8 } },
  freight: { title: 'Freight yard', open: false, fog: 0.008, deep: 40, sun: { way: through, color: 0xffe2b8, power: 11 }, glow: 0.00198, sea: { top: -14, soft: 5, thick: 0.05, light: 0.14 } },
}
const MOUTH = CORRIDOR_W / 2
const steps = (from: number, to: number, size: number) => { const n = Math.max(1, Math.round((to - from) / size)); return Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n) }

interface Cladding { torn?: number; skip?: (x: number, y: number) => boolean; stone?: boolean; ice?: boolean; holes?: { x: number; y: number; w: number; h: number }[] }
/** A wall of large plates in the plane z = 0, facing +z. It is seen from far away, so it gets by with few parts. */
function plates(k: Kit, xs: number[], ys: number[], st: Style, r: R, o: Cladding = {}) {
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < ys.length - 1; j++) {
    const x = (xs[i] + xs[i + 1]) / 2, y = (ys[j] + ys[j + 1]) / 2, w = xs[i + 1] - xs[i], h = ys[j + 1] - ys[j], hole = r() < (o.torn ?? 0) && ys[j] > 3, kind = r(), shade = 0.62 + r() * 0.36
    if (o.skip?.(x, y)) continue
    if (hole) {
      o.holes?.push({ x, y, w, h })
      for (let q = 0; q < 9; q++) { const a = (q / 9) * Math.PI * 2 + r(), s = 0.9 + r() * 1.5; k.box(o.stone ? 'stone' : 'coated', x + Math.cos(a) * w * 0.46, y + Math.sin(a) * h * 0.46, 0, s, s * 0.7, 0.1, { color: st.panel, k: shade, rx: (r() - 0.5) * 1.4, ry: (r() - 0.5) * 1.4, rz: a, bevel: 0 }) }
      continue
    }
    if (o.stone) {
      const cut = 0.35 + r() * 0.3
      for (const [a, b] of [[0, cut], [cut, 1]]) k.box(o.ice ? 'ice' : 'stone', xs[i] + ((a + b) / 2) * w, y, r() * 0.35 - 0.3, (b - a) * w - 0.06, h - 0.06, 0.9, { color: st.panel, k: 0.5 + r() * 0.45, bevel: 0 })
      if (kind < 0.07) for (let q = 0; q < 5; q++) k.box('glow', x + (r() - 0.5) * w * 0.4, y + (q / 5 - 0.4) * h, 0.24, q % 2 ? 0.08 : 0.5 + r() * 0.6, q % 2 ? 0.5 : 0.08, 0.04, { color: st.second, k: 2.2 })
      continue
    }
    k.box('metal', x, y, -0.4, w, h, 0.2, { color: st.dark, bevel: 0 })
    k.box('coated', x, y, -0.12, w - 0.5, h - 0.5, 0.3, { color: kind < 0.25 ? st.lower : st.panel, k: shade, bevel: 0 })
    if (kind < 0.25) for (let q = 0; q < 4; q++) k.box('coated', x, y + ((q + 0.5) / 4 - 0.5) * (h - 1), 0.12, w - 1, 0.5, 0.2, { color: st.panel, k: shade * 0.8, bevel: 0 })
    else if (kind < 0.42) k.box('coated', x, y - h * 0.22, 0.06, w - 0.5, 0.34, 0.06, { color: st.accent, bevel: 0 })
    else if (kind < 0.55) for (let q = 0; q < 3; q++) k.cyl('steel', x + (q - 1) * w * 0.24, y, 0.25, 0.18 + r() * 0.2, h, { seg: 10, color: [0x9aa3a8, 0xb8744a, 0x6d767c][q] })
    else if (kind < 0.64) k.box('glow', x, y, 0.06, 0.16, h * 0.6, 0.04, { color: r() < 0.6 ? st.light : st.second, k: 3.4 })
  }
  if (o.stone) return
  for (const [i, x] of xs.entries()) for (let j = 0; j < ys.length - 1; j++) if (!o.skip?.(x - 0.1, (ys[j] + ys[j + 1]) / 2) || (i < xs.length - 1 && !o.skip?.(x + 0.1, (ys[j] + ys[j + 1]) / 2))) k.box('metal', x, (ys[j] + ys[j + 1]) / 2, 0.1, 0.6, ys[j + 1] - ys[j], 0.9, { color: st.rib, bevel: 0 })
  for (const y of ys.slice(1, -1)) for (let i = 0; i < xs.length - 1; i++) if (!o.skip?.((xs[i] + xs[i + 1]) / 2, y + 0.1) && !o.skip?.((xs[i] + xs[i + 1]) / 2, y - 0.1)) k.box('metal', (xs[i] + xs[i + 1]) / 2, y, 0.05, xs[i + 1] - xs[i], 0.45, 0.7, { color: st.rib, bevel: 0 })
}

/** Everything around the platforms, in small steps, so that it can be built while somebody plays. */
export function scenery(s: Scene): (() => void)[] {
  const { course: c, st, mats, group, r, height: H } = s, W = c.w / 2, L = c.len, place = PLACE[c.theme], D = place.deep, todo: (() => void)[] = []
  const kit = (fn: (k: Kit) => void, shadow = false) => todo.push(() => { const k = new Kit(); fn(k); k.build(mats, group, shadow) })
  /** A part that moves on its own. */
  const part = (fill: (k: Kit) => void) => { const k = new Kit(), g = new THREE.Group(); fill(k); k.build(mats, g, false); group.add(g); return g }
  const mist = (ys: number[], w: number, color: THREE.ColorRepresentation, power: number) => todo.push(() => {
    const tint = new THREE.Color(color).multiplyScalar(power).getHex()
    for (const [i, y] of ys.entries()) { const g = new THREE.PlaneGeometry(w, L + (place.open ? 60 : 0)); g.rotateX(-Math.PI / 2); const m = new THREE.Mesh(g, mistMaterial(mats.time, tint, i)); m.position.set(0, y, L / 2); group.add(m) }
  })
  const ice = c.theme === 'cryo', stone = c.theme === 'relic' || ice, holes: { x: number; y: number; w: number; h: number }[] = [], ys = [...steps(-D, 0, 7), CORRIDOR_H, ...steps(CORRIDOR_H, H, 7).slice(1)]

  // The walls with the mouths of the corridor. In open space they are what is left of the hull.
  const wide = place.open ? 21 : W, ends = [...steps(-wide, -MOUTH, 6), ...steps(MOUTH, wide, 6)], ragged = (x: number, y: number) => place.open && Math.hypot(x / 19, (y - 4) / (y > 4 ? 22 : 26)) + Math.sin(x * 1.7 + y * 2.3) * 0.12 > 1
  for (const [v, ry, x0] of [[0, 0, 0], [L, Math.PI, 0]]) kit(k => k.move(x0, 0, v, ry, () => plates(k, ends, ys, st, r, { stone, ice, torn: place.open ? 0.06 : 0, skip: (x, y) => (Math.abs(x) < MOUTH && y > 0 && y < CORRIDOR_H) || ragged(x, y) })), !place.open)
  if (!place.open) {
    const cols = steps(0, L, stone ? 6.5 : 7)
    for (const e of [-1, 1]) for (let i = 0; i < cols.length - 1; i += 5) kit(k => k.move(e * W, 0, e < 0 ? L : 0, (-e * Math.PI) / 2, () => plates(k, cols.slice(i, i + 6), ys, st, r, { stone, ice, torn: e > 0 && c.theme !== 'foundry' ? 0.07 : 0, holes: e > 0 ? holes : undefined })), e > 0)
    kit(k => {
      k.box('metal', 0, -D - 0.2, L / 2, W * 2, 0.4, L, { color: 0x0b0e11, bevel: 0 })
      if (c.theme === 'foundry') k.box('melt', 0, -D + 0.1, L / 2, W * 2, 0.1, L)
      else for (let v = 3; v < L; v += 7) k.box('glow', 0, -D + 0.1, v, W * 2 - 4, 0.1, 2.4, { color: s.below, k: 0.6 })
      for (let i = 0, n = Math.round(L / 9); i < n; i++) {
        const v = ((i + 0.5) * L) / n
        if (r() < 0.8) k.box(stone ? 'stone' : 'metal', 0, H + 0.2, v, W * 2, 0.4, L / n - 0.1, { color: stone ? st.panel : st.dark, k: stone ? 0.5 : 1, bevel: 0 })
        k.box('metal', 0, H - 0.8, (i * L) / n, W * 2, 1.6, 0.9, { color: st.rib, bevel: 0 })
      }
    }, true)
    // Sunlight falls in where the wall is torn.
    todo.push(() => {
      const list: Beam[] = holes.slice(0, 6).map(h => ({ from: new THREE.Vector3(W - 0.2, h.y, h.x), along: new THREE.Vector3(-W * 1.6, -W * 0.8, W * 0.3), rx: h.w * 0.4, ry: h.h * 0.4, side: new THREE.Vector3(0, 0, 1), color: new THREE.Color(0xffdfb4).multiplyScalar(0.12) }))
      if (list.length) group.add(beams(list, mats))
    })
    mist([-12, -19, -27], W * 2, s.below, 0.16)
  }
  // Lamps follow the way, because the hall is too large to be lit from its ceiling.
  let since = 9
  kit(k => c.pads.forEach((p, i) => {
    const next = c.pads[Math.min(i + 1, c.pads.length - 1)]
    since += Math.hypot(next.u - p.u, next.v - p.v)
    if (since < 11) return
    since = 0
    const u = p.u + (p.u > 0 ? -2.6 : 2.6), y = p.y + 8 + (p.rise ?? 0), v = p.v + 1.5
    s.lamp(u, y - 0.5, v, st.light, 210, 34, true)
    if (place.open) {
      k.add('metal', new THREE.OctahedronGeometry(0.75, 0), u, y + 0.35, v, { color: 0x3a4249 })
      k.add('glow', new THREE.TorusGeometry(0.85, 0.07, 6, 28), u, y, v, { rx: Math.PI / 2, color: st.light, k: 7 })
    } else {
      k.box('metal', u, y, v, 2.4, 0.3, 1.2, { color: 0x3a4249, bevel: 0.05 })
      k.box('glow', u, y - 0.17, v, 2, 0.04, 0.9, { color: st.light, k: 8 })
      for (const e of [-1, 1]) k.cyl('steel', u + e, (y + H) / 2, v, 0.025, H - y, { seg: 5, color: 0x6d767c })
    }
  }))
  SCENES[c.theme]({ ...s, W, L, H, D, kit, part, mist, todo })
  return todo
}

interface Stage extends Scene { W: number; L: number; H: number; D: number; kit: (fn: (k: Kit) => void, shadow?: boolean) => void; part: (fill: (k: Kit) => void) => THREE.Group; mist: (ys: number[], w: number, color: THREE.ColorRepresentation, power: number) => void; todo: (() => void)[] }

/** A stack of cargo containers beside a wall. */
function stacks({ kit, W, L, D, H, r, st }: Stage, colors: THREE.ColorRepresentation[]) {
  for (const e of [-1, 1]) kit(k => {
    for (let v = 5; v < L - 7; v += 6.6) {
      const top = -D + (0.35 + r() * 0.6) * (D + H * 0.55)
      for (let y = -D * 0.6; y < top; y += 2.7) {
        if (r() < 0.12) continue
        const color = colors[Math.floor(r() * colors.length)], u = e * (W - 2.1 - r() * 0.5), shade = 0.7 + r() * 0.3
        k.box('coated', u, y, v, 2.5, 2.55, 6.1, { color, k: shade, bevel: 0 })
        for (let q = 0; q < 7; q++) k.box('coated', u - e * 1.27, y, v - 2.6 + q * 0.87, 0.08, 2.2, 0.4, { color, k: shade * 0.75, bevel: 0 })
      }
      k.box('metal', e * (W - 3.7), (top - D) / 2, v - 3.3, 0.35, top + D, 0.35, { color: st.rib, bevel: 0 })
    }
  })
}

const SCENES: Record<Theme, (s: Stage) => void> = {
  hangar(s) { stacks(s, [s.st.accent, s.st.panel, 0x7f8f98, 0x4f5f58]) },

  garden({ kit, W, L, D, H, r, st }) { // a forest that grew up from below
    for (const e of [-1, 1]) for (let v = 6; v < L - 3; v += 13) kit(k => {
      const u = e * (W - 4 - r() * 3), z = v + r() * 5, top = 8 + r() * (H - 12), lean = (r() - 0.5) * 4
      k.tube('stone', [[u, -D, z], [u + lean * 0.4, -D * 0.3, z + 1], [u - lean * 0.2, top * 0.5, z - 1], [u + lean, top, z]], 0.9, { color: 0x7a6248, seg: 18 })
      for (let q = 0; q < 6; q++) {
        const a = q * 1.05 + r(), y = top - r() * 9, l = 3 + r() * 3, x = u + lean * 0.7 + Math.cos(a) * l, y1 = y + 1 + r() * 2, z1 = z + Math.sin(a) * l
        k.tube('stone', [[u + lean * 0.5, y - 1, z], [(u + x) / 2, y + 0.6, (z + z1) / 2], [x, y1, z1]], 0.22, { color: 0x6a5236, seg: 7 })
        k.leaves(x, y1 + 0.4, z1, 2.4 + r() * 1.5, 0.5, 34, r, { color: [0x5f9a4a, 0x4a8a48, 0x86b458][q % 3], sway: { at: y1 - 2, up: true } })
        foliage(k, x, y1 + 0.2, z1, 1.6, 1.6, 1.8, 7, r)
      }
      for (let q = 0; q < 5; q++) { const x = u + (r() - 0.5) * 8, z1 = z + (r() - 0.5) * 9, l = 5 + r() * 12; k.tube('coated', [[x, H, z1], [x + 0.4, H - l * 0.5, z1], [x, H - l, z1 + 0.4]], 0.07, { color: 0x4a7a34, seg: 8, sway: { at: H, up: false } }); k.add('glow', new THREE.SphereGeometry(0.16, 8, 6), x, H - l, z1 + 0.4, { color: st.second, k: 3 }) }
    })
  },

  neon({ kit, mist, W, L, D, H, r, st }) { // a city without streets
    for (const e of [-1, 1]) for (let row = 0; row < 3; row++) kit(k => {
      for (let v = -10 + r() * 6; v < L + 14; v += 9 + r() * 7) {
        const w = 4 + r() * 5, u = e * (W + 5 + row * 15 + r() * 5), top = -10 + r() * (H + 14) + row * 7, h = top + D, color = [st.accent, st.second!, st.light][Math.floor(r() * 3)]
        k.box('metal', u, top - h / 2, v, w, h, w, { color: 0x151422, bevel: 0 })
        for (const x of [-1, 1]) k.box('glow', u - e * (w / 2 + 0.03), top - h * 0.4, v + x * (w / 2 - 0.15), 0.06, h * 0.8, 0.12, { color, k: 2.4 })
        for (let y = top - 1.5; y > Math.max(-24, top - 30); y -= 1.7) if (r() < 0.72) k.box('glow', u - e * (w / 2 + 0.03), y, v + (r() - 0.5) * w * 0.3, 0.05, 0.5, w * (0.2 + r() * 0.4), { color: r() < 0.7 ? st.light : color, k: 0.7 + r() })
      }
    })
    mist([-15, -21, -28], W * 4, st.accent, 0.12)
  },

  void({ kit, part, tick, todo, W, L, r, st }) { // the ribs of a hull that is gone
    for (let v = 12; v < L - 5; v += 23) kit(k => {
      const arc = 2 + r() * 2.6, at = r() * 6.3, rad = W + 3
      k.add('metal', new THREE.TorusGeometry(rad, 1, 6, 44, arc), 0, 8, v, { rz: at, color: st.rib })
      k.add('coated', new THREE.TorusGeometry(rad - 1.1, 0.25, 5, 44, arc), 0, 8, v, { rz: at, color: st.accent })
      for (let q = 0; q < 7; q++) { const a = at + (q + r()) * (arc / 7); {
          const tall = 6 + r() * 5, long = 7 + r() * 7, shade = 0.6 + r() * 0.4
          k.at(new THREE.Matrix4().makeTranslation(Math.cos(a) * (rad + 1), 8 + Math.sin(a) * (rad + 1), v + 4 + r() * 8).multiply(new THREE.Matrix4().makeRotationZ(a)).multiply(new THREE.Matrix4().makeRotationX((r() - 0.5) * 0.3)), () => {
            k.box('coated', 0, 0, 0, 0.3, tall, long, { color: st.panel, k: shade, bevel: 0.05 })
            for (let z = -long / 2 + 0.6; z < long / 2; z += 1.7) k.box('metal', -0.32, 0, z, 0.4, tall - 0.3, 0.16, { color: st.rib, bevel: 0 })
            for (const y of [-0.3, 0.3]) k.box('metal', -0.45, y * tall, 0, 0.5, 0.22, long - 0.2, { color: st.dark, bevel: 0 })
            for (let j = 0; j < 7; j++) { const s = 0.5 + r() * 1.4; k.box('metal', (r() < 0.5 ? 1 : -1) * 0.12, (r() < 0.5 ? 1 : -1) * tall / 2, (r() - 0.5) * long, 0.06, s, s * 0.5, { rx: r() * 3, rz: (r() - 0.5) * 0.8, color: st.rib, bevel: 0 }) }
            if (r() < 0.5) k.box('coated', 0.17, tall * 0.2, 0, 0.03, 0.5, long, { color: st.accent, bevel: 0 })
          })
        } }
      for (let q = 1; q < 9; q++) { const a = at + (q * arc) / 9; k.box('glow', Math.cos(a) * (rad - 1.4), 8 + Math.sin(a) * (rad - 1.4), v, 0.3, 0.9, 0.3, { rz: a, color: st.second, k: 5 }) }
    })
    // wreckage that turns slowly
    for (let i = 0; i < 16; i++) todo.push(() => {
      const e = i % 2 ? 1 : -1, size = 1 + r() * r() * 5, spin = new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(0.14), g = part(k => {
        for (let q = 0; q < 6; q++) k.box(q % 3 ? 'coated' : 'metal', (r() - 0.5) * size, (r() - 0.5) * size, (r() - 0.5) * size, size * (0.3 + r()), size * (0.05 + r() * 0.3), size * (0.3 + r() * 0.8), { color: q % 2 ? st.panel : st.rib, k: 0.6 + r() * 0.4, rx: r(), ry: r(), bevel: 0 })
      })
      g.position.set(e * (W * 0.7 + r() * 40), -28 + r() * 62, r() * L)
      tick(dt => { g.rotation.x += spin.x * dt; g.rotation.y += spin.y * dt; g.rotation.z += spin.z * dt })
    })
    // the other half of the ship, far away
    kit(k => {
      const e = r() < 0.5 ? 1 : -1
      k.move(e * 130, -26, L * 0.5, e * 0.35, () => {
        for (let q = 0; q < 9; q++) { const l = q < 4 ? 88 - Math.abs(q - 1.5) * 14 : 34 - (q - 4) * 6, y = q * 4 - 12, z0 = q < 4 ? (r() - 0.5) * 12 : 16; k.box('coated', 0, y, z0, 26 - q * 1.6, 3.9, l, { color: st.panel, k: 0.5 + r() * 0.3, bevel: 0 }); for (let z = -l / 2 + 2; z < l / 2; z += 2.4) if (r() < 0.7) k.box('glow', -e * (13.1 - q * 0.8), y + 0.5, z + z0, 0.2, 0.7, 1.1, { color: r() < 0.8 ? st.light : st.second, k: 2.5 }) }
        for (const x of [-8, 8]) k.cyl('metal', x, -6, 46, 5, 14, { rx: Math.PI / 2, r2: 3.4, seg: 20, color: st.rib })
      })
    })
  },

  relic({ kit, part, tick, todo, lamp, W, L, D, H, r, st }) { // columns, and stones that never fell
    for (const e of [-1, 1]) kit(k => {
      for (let v = 8; v < L - 4; v += 14) {
        const u = e * (W - 4.5), broken = r() < 0.3, top = broken ? 4 + r() * 10 : H
        for (let y = -D; y < top; y += 4.4) k.cyl('stone', u + (r() - 0.5) * 0.25, y + 2.2, v + (r() - 0.5) * 0.25, 1.75, 4.36, { r2: 1.7, seg: 10, ry: r(), color: st.panel, k: 0.6 + r() * 0.35 })
        for (const y of [-6, 10]) if (y < top) k.add('glow', new THREE.TorusGeometry(1.8, 0.07, 6, 30), u, y, v, { rx: Math.PI / 2, color: st.second, k: 3 })
        if (!broken) { k.box('stone', u, H - 1.4, v, 5, 1.4, 5, { color: st.panel, k: 0.8, bevel: 0 }); if (v + 14 < L - 4) k.add('stone', new THREE.TorusGeometry(7, 0.9, 5, 18, Math.PI), u, H - 9, v + 7, { ry: Math.PI / 2, color: st.panel, k: 0.7 }) }
      }
    })
    todo.push(() => {
      const y = H - 7, v = L / 2, g = part(k => {
        for (let ring = 0; ring < 2; ring++) for (let j = 0, n = 11 + ring * 6; j < n; j++) { const a = (j / n) * Math.PI * 2, d = 4 + ring * 2.8; k.box('stone', Math.cos(a) * d, (r() - 0.5) * 1.4, Math.sin(a) * d, 0.8 + r(), 1 + r() * 1.6, 1.1, { ry: -a, rz: (r() - 0.5) * 0.8, color: st.panel, k: 0.8, bevel: 0 }) }
        k.add('glow', new THREE.IcosahedronGeometry(1.3, 0), 0, 0, 0, { color: st.second, k: 5 })
      })
      g.position.set(0, y, v)
      lamp(0, y - 3, v, st.second!, 260, 40)
      tick((dt, t) => { g.rotation.y += dt * 0.07; g.position.y = y + Math.sin(t * 0.3) * 0.5 })
    })
  },

  foundry({ group, kit, part, tick, todo, lamp, W, L, D, H, r, st }) { // gears as large as houses above a pool of metal
    lamp(0, -14, L / 2, 0xff7a2a, 900, 60)
    for (let i = 0; i < 7; i++) todo.push(() => {
      const wall = i % 4, rad = 3 + r() * 3.4, y = -8 + i * ((H + 2) / 7), teeth = Math.round(rad * 4), speed = (i % 2 ? 1 : -1) * (0.9 / rad), g = part(k => {
        k.add('steel', new THREE.TorusGeometry(rad, 0.45, 6, 44), 0, 0, 0, { color: i % 3 ? 0x8a6a52 : 0x9a7a4a })
        for (let j = 0; j < teeth; j++) { const a = (j / teeth) * Math.PI * 2; k.box('steel', Math.cos(a) * (rad + 0.6), Math.sin(a) * (rad + 0.6), 0, 0.8, 0.62, 0.8, { rz: a, color: 0x8a6a52, bevel: 0 }) }
        for (let j = 0; j < 3; j++) k.box('metal', 0, 0, 0, rad * 2, 0.6, 0.4, { rz: (j * Math.PI) / 3, color: st.rib, bevel: 0 })
        k.cyl('coated', 0, 0, 0.2, 0.9, 1.1, { rx: Math.PI / 2, seg: 18, color: st.accent })
      })
      const hold = new THREE.Group()
      hold.position.set(wall === 0 ? -W + 1.1 : wall === 1 ? W - 1.1 : (r() - 0.5) * W, wall > 1 ? Math.max(y, 14) : y, wall === 2 ? 1.1 : wall === 3 ? L - 1.1 : L * (0.3 + r() * 0.4))
      hold.rotation.y = wall < 2 ? Math.PI / 2 : 0
      group.add(hold)
      hold.add(g)
      tick(dt => { g.rotation.z += dt * speed })
    })
    kit(k => {
      for (let i = 0; i < 6; i++) { // streams of melt along the walls
        const e = i % 2 ? 1 : -1, v = 3 + ((i + r()) / 6) * (L - 6), top = 6 + r() * (H - 12)
        k.box('metal', e * (W - 0.9), top + 0.5, v, 1.8, 1, 1.8, { color: st.rib, bevel: 0 })
        k.box('melt', e * (W - 1.1), (top - D) / 2, v, 0.5, top + D, 0.9)
      }
      for (const [x, z] of [[-W + 2, 2], [W - 2, 2], [-W + 2, L - 2], [W - 2, L - 2]]) k.cyl('steel', x, (H - D) / 2, z, 0.9, H + D, { seg: 14, color: 0xb8744a })
    })
  },

  orrery({ kit, part, tick, todo, lamp, group, mats, sun: shine, W, L, r, st }) { // a brass model of a solar system, at the size of one that you can walk in
    const e = r() < 0.5 ? 1 : -1, sun = new THREE.Vector3(e * (W + 34), 20, L * 0.5), world = new THREE.Vector3()
    todo.push(() => { const g = makeSun(mats.time, 13); g.position.copy(sun); group.add(g); group.updateMatrixWorld(true); g.getWorldPosition(world) })
    shine(new THREE.Vector3(-e * (W + 34), -16, 0), 0xffc27a, 5)
    kit(k => {
      for (const v of [0.2, 0.5, 0.8]) lamp(e * W * 0.7, 20, L * v, 0xffcf8a, 500, 90)
      for (let i = 0; i < 90; i++) { const a = r() * 6.3, y = -30 + r() * 80, d = 100 + r() * 60; k.add('glow', new THREE.OctahedronGeometry(0.12 + r() * 0.2, 0), Math.cos(a) * d, y, L / 2 + Math.sin(a) * d, { color: st.light, k: 3 }) }
    })
    const colors = [0x4a7ab8, 0xb8643a, 0xd8c08a, 0x5a9a7a, 0x8a5ab0, 0xc8d4e0]
    for (let i = 0; i < 6; i++) todo.push(() => { // planets around the sun, below and beside the course
      const rad = 2.4 + r() * 3.6, d = 21 + i * 11, tilt = (r() - 0.5) * 0.3, speed = 0.9 / (d * 0.7), phase = r() * 6.3, low = i < 2 ? 0 : -22 - i * 5, g = part(k => {
        if (i % 2) for (let q = 0; q < 9; q++) { const from = rad * (1.45 + q * 0.09), to = from + rad * (0.04 + r() * 0.045), shade = 0.5 + r() * 0.6; for (const rx of [-1.25, Math.PI - 1.25]) k.add('steel', new THREE.RingGeometry(from, to, 80), 0, 0, 0, { rx, color: 0xd8b878, k: shade }) }
      })
      g.add(new THREE.Mesh(new THREE.SphereGeometry(rad, 48, 32), planetMaterial(mats.time, world, colors[i], i % 2 === 1 || i === 2, i * 3.7)))
      tick((dt, t) => { const a = phase + t * speed; g.position.set(sun.x + Math.cos(a) * d, sun.y + low + Math.sin(a) * d * tilt, sun.z + Math.sin(a) * d); g.rotation.y += dt * 0.05 })
    })
    for (let i = 0; i < 3; i++) todo.push(() => { // rings as wide as the hall
      const d = Math.max(W, L / 2) + 22 + i * 8, g = part(k => {
        k.add('steel', new THREE.TorusGeometry(d, 0.6, 6, 110), 0, 0, 0, { color: 0xc89a4a })
        for (let q = 0; q < 36; q++) { const a = (q / 36) * Math.PI * 2; k.box('glow', Math.cos(a) * d, Math.sin(a) * d, 0.62, q % 3 ? 0.7 : 1.8, 0.14, 0.05, { rz: a, color: st.second, k: 2 }) }
      })
      g.position.set(0, 8, L / 2)
      g.rotation.set(0.5 + i * 0.7, i * 1.1, 0)
      tick(dt => { g.rotation.z += dt * 0.02 * (i % 2 ? 1 : -1); g.rotation.y += dt * 0.012 })
    })
  },

  cryo({ kit, todo, group, mats, W, L, D, H, r, st }) { // ice that grew for a thousand years
    const shard = (k: Kit, x: number, y: number, z: number, l: number, rad: number, rx: number, rz: number) => k.add('ice', new THREE.CylinderGeometry(0.01, rad, l, 5).translate(0, l / 2, 0), x, y, z, { rx, rz, ry: r() * 3, color: [0xd8f0ff, 0xbfe4fa, 0x7cc4ee][Math.floor(r() * 3)] })
    for (const e of [-1, 1]) for (let from = 0; from < L; from += 32) kit(k => {
      for (let i = 0; i < 30; i++) {
        const v = from + r() * Math.min(32, L - from), y = -D * 0.8 + r() * (D * 0.8 + H - 5), n = 3 + Math.floor(r() * 4)
        for (let q = 0; q < n; q++) shard(k, e * (W + 1.2), y + r() * 1.6, v + (r() - 0.5) * 2.4, 2 + r() * r() * 8, 0.6 + r() * 1.1, (r() - 0.5) * 0.9, e * (1.1 + r() * 0.8))
        if (r() < 0.4) k.add('glow', new THREE.OctahedronGeometry(0.5, 0).scale(1, 2.6, 1), e * (W - 0.6), y + 1, v, { rz: e * 0.5, color: st.second, k: 2 })
      }
    })
    kit(k => { for (let i = 0; i < L * 0.9; i++) shard(k, (r() - 0.5) * W * 1.9, H, r() * L, 1.5 + r() * r() * 9, 0.3 + r() * 0.7, Math.PI + (r() - 0.5) * 0.15, 0) })
    todo.push(() => { // light that hangs like curtains
      for (const [i, color] of [0x3affc0, 0x4a9aff].entries()) {
        const n = 60, g = new THREE.PlaneGeometry(L, 9, n, 1), p = g.attributes.position, uv = g.attributes.uv, col = new Float32Array(p.count * 3), c = new THREE.Color(color).multiplyScalar(0.22)
        for (let q = 0; q < p.count; q++) { const x = p.getX(q); p.setZ(q, Math.sin(x * 0.13 + i * 2) * 4 + Math.sin(x * 0.31) * 1.6); uv.setY(q, 1 - uv.getY(q)); c.toArray(col, q * 3) }
        g.setAttribute('color', new THREE.BufferAttribute(col, 3))
        g.computeVertexNormals()
        const m = new THREE.Mesh(g, hazeMaterial(mats.time))
        m.position.set((i - 0.5) * W * 0.8, H - 6 - i * 2, L / 2)
        m.rotation.y = Math.PI / 2
        group.add(m)
      }
    })
  },

  storm({ kit, part, tick, todo, lamp, mist, W, L, D, r, st }) { // towers that hold a charge above the clouds
    const tops: Record<number, [number, number, number][]> = { [-1]: [], 1: [] }
    for (const e of [-1, 1] as const) kit(k => {
      for (let v = 6 + (e > 0 ? 12 : 0); v < L; v += 27) {
        const u = e * (W + 4 + r() * 8), top = 18 + r() * 24
        tops[e].push([u, top + 2.6, v])
        k.cyl('metal', u, (top - D) / 2, v, 2.4, top + D, { r2: 1, seg: 12, color: st.rib })
        for (let y = -8; y < top; y += 3.4) k.add('steel', new THREE.TorusGeometry(2.3 - ((y + D) / (top + D)) * 0.7, 0.24, 6, 28), u, y, v, { rx: Math.PI / 2, color: 0xb8744a })
        k.add('glow', new THREE.SphereGeometry(2, 24, 16), u, top + 2.6, v, { color: e > 0 ? st.second : 0x8f6bff, k: 2.4 })
        lamp(u - e * 5, top, v, e > 0 ? st.second! : 0x8f6bff, 420, 46)
      }
    })
    for (const e of [-1, 1]) todo.push(() => { // currents between them swell and fade slowly
      for (let i = 0; i < tops[e].length - 1; i++) {
        const [a, b] = [tops[e][i], tops[e][i + 1]], pts = Array.from({ length: 11 }, (_, q): [number, number, number] => { const t = q / 10, w = Math.sin(t * Math.PI); return [a[0] + (b[0] - a[0]) * t + (r() - 0.5) * 2.4 * w, a[1] + (b[1] - a[1]) * t - w * 5 + (r() - 0.5) * 2.4 * w, a[2] + (b[2] - a[2]) * t] })
        const g = part(k => k.tube('glow', pts, 0.09, { seg: 40, tension: 0.1, color: e > 0 ? st.second : 0xb09aff, k: 3.5 })), phase = r() * 6
        tick((_, t) => { const s = 0.5 + 0.5 * Math.sin(t * 0.7 + phase); g.visible = s > 0.12; g.scale.y = 0.985 + s * 0.015 })
      }
    })
    mist([-13, -16.5, -20, -24], 260, 0x2a8f9a, 0.3)
  },

  freight(s) {
    const { part, tick, todo, W, L, r, st } = s, colors = [st.accent, 0xc9582a, 0x2f6fa8, 0x9a9a8a, 0xc9a227]
    stacks(s, colors)
    for (let i = 0; i < 2; i++) todo.push(() => { // trains that still run, on no track at all
      const n = 6, e = i ? 1 : -1, y = i ? -11 : -7, g = part(k => {
        for (let q = 0; q < n; q++) {
          k.box('coated', 0, 0, q * 7, 2.6, 2.6, 6.4, { color: colors[Math.floor(r() * colors.length)], bevel: 0 })
          k.box('metal', 0, -1.6, q * 7, 2.2, 0.5, 6.8, { color: 0x2a3036, bevel: 0 })
          for (const x of [-1, 1]) k.box('glow', x * 1.32, -1.35, q * 7, 0.05, 0.08, 6, { color: st.second, k: 3 })
        }
        k.box('glow', 0, 0.2, n * 7 - 3.7, 1.6, 0.4, 0.1, { color: st.light, k: 7 })
      })
      g.position.set(e * W * 0.55, y, 0)
      g.rotation.y = i ? Math.PI : 0
      tick((_, t) => { const span = L + 90, z = ((t * 9 + i * 60) % span) - 45; g.position.z = i ? L - z : z; g.visible = g.position.z > -1 - (i ? -n * 7 : 0) && g.position.z < L - (i ? 0 : n * 7) })
    })
  },
}
