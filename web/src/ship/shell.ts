// The modular building kit: walls, ceilings and decks that fit any room size.
import * as THREE from 'three'
import { DOOR } from '../plan/ship'
import { NOTE_NAMES } from '../gfx/decals'
import { Kit } from '../gfx/kit'
import type { Materials } from '../gfx/materials'
import { airBox } from '../gfx/air'
import type { Cell } from './cell'

export interface Style { accent: THREE.ColorRepresentation; panel: THREE.ColorRepresentation; lower: THREE.ColorRepresentation; light: THREE.ColorRepresentation
  /** Structure behind the panels, and the ribs between them. */
  dark?: THREE.ColorRepresentation; rib?: THREE.ColorRepresentation; second?: THREE.ColorRepresentation; floor?: THREE.ColorRepresentation
  /** Special wall panels, how the ribs stand, and what hangs from the ceiling. */
  motif?: Motif; lean?: number; ceiling?: 'beams' | 'arches'; lamp?: 'ring' | 'bars' }
export type Motif = 'planter' | 'glyph' | 'neon' | 'frost' | 'furnace'
export const SHIP: Style = { accent: 0xd8662a, panel: 0xb9c0c4, lower: 0x3c454c, light: 0xd9ecff }

type R = () => number
interface WallOptions { doors?: number[]; window?: { from: number; to: number; y0: number; y1: number }; plain?: boolean }

const FLOOR = new THREE.Color(0.34, 0.34, 0.34)
const DARK = 0x23282d, BLACK = 0x0c0e10

/** Builds one wall in the plane z = 0, from x = 0 to `len`, facing +z. */
export function wall(k: Kit, len: number, h: number, st: Style, r: R, o: WallOptions = {}) {
  const cuts: [number, number, 'door' | 'window'][] = [
    ...(o.doors ?? []).map(s => [s - DOOR.w / 2 - 0.22, s + DOOR.w / 2 + 0.22, 'door'] as [number, number, 'door']),
    ...(o.window ? [[o.window.from, o.window.to, 'window'] as [number, number, 'window']] : []),
  ].sort((a, b) => a[0] - b[0])
  let s = 0
  for (const [a, b, kind] of cuts) {
    panels(k, s, a, h, st, r, o.plain)
    if (kind === 'door') doorway(k, (a + b) / 2, h, st)
    else windowBay(k, a, b, h, o.window!.y0, o.window!.y1, st)
    s = b
  }
  panels(k, s, len, h, st, r, o.plain)
}

function panels(k: Kit, a: number, b: number, h: number, st: Style, r: R, plain = false) {
  const len = b - a
  if (len < 0.02) return
  const dark = st.dark ?? DARK, rib = st.rib ?? 0x4a535a
  k.box('metal', (a + b) / 2, h / 2, -0.05, len, h, 0.1, { color: dark, bevel: 0 })
  if (len < 0.35) return
  const n = Math.max(1, Math.round(len / 2.1)), w = len / n, top = h - 0.62
  for (let i = 0; i < n; i++) {
    const c = a + (i + 0.5) * w, p = w - 0.05
    // kick plate and floor light
    k.box('metal', c, 0.13, 0.05, w, 0.26, 0.14, { color: dark, bevel: 0.02 })
    k.box('glow', c, 0.285, 0.055, p - 0.3, 0.018, 0.02, { color: st.light, k: 1.3 })
    // lower bumper, middle panels, cornice
    k.box('coated', c, 0.72, 0.035, p, 0.8, 0.11, { color: st.lower, bevel: 0.03 })
    const mid = (1.18 + top) / 2, mh = top - 1.18, kind = plain ? 0 : r()
    if (st.motif && !plain && r() < 0.6) MOTIFS[st.motif](k, c, p, 1.18, top, st, r)
    else if (kind < 0.42) {
      k.box('coated', c, mid, 0.02, p, mh, 0.08, { color: st.panel, bevel: 0.025 })
      for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) k.cyl('steel', c + x * (p / 2 - 0.09), mid + y * (mh / 2 - 0.09), 0.062, 0.022, 0.014, { rx: Math.PI / 2, seg: 6 })
      paint(k, c, mid, p, mh, st)
    } else if (kind < 0.7) { // split panel with an accent line
      const cut = 1.18 + mh * 0.36
      k.box('coated', c, (1.18 + cut) / 2 - 0.02, 0.03, p, cut - 1.18 - 0.05, 0.1, { color: st.panel, bevel: 0.025 })
      k.box('coated', c, (cut + top) / 2 + 0.02, 0.015, p, top - cut - 0.05, 0.07, { color: st.panel, k: 0.93, bevel: 0.025 })
      k.box('coated', c, cut, 0.04, p, 0.045, 0.06, { color: st.accent, bevel: 0.01 })
    } else if (kind < 0.86) { // air vent
      k.box('coated', c, mid, 0.0, p, mh, 0.05, { color: st.panel, k: 0.8, bevel: 0.02 })
      const vh = Math.min(1, mh * 0.5), slats = 9
      k.box('metal', c, mid, 0.03, p * 0.72, vh + 0.1, 0.05, { color: DARK })
      k.box('rubber', c, mid, 0.045, p * 0.66, vh, 0.03, { color: BLACK, bevel: 0 })
      for (let j = 0; j < slats; j++) k.box('steel', c, mid - vh / 2 + (j + 0.5) * (vh / slats), 0.07, p * 0.66, 0.018, 0.075, { rx: 0.6, color: 0x9aa3a8, bevel: 0 })
    } else { // open service bay with pipes
      k.box('metal', c, mid, -0.01, p, mh, 0.03, { color: 0x30373d })
      for (let j = 0; j < 4; j++) {
        const x = c + (j - 1.5) * p * 0.2, rad = 0.03 + r() * 0.035, tint = [0x9aa3a8, 0xb8744a, 0x9aa3a8, st.accent][j]
        k.cyl(j === 3 ? 'coated' : 'steel', x, mid, 0.075, rad, mh, { seg: 10, color: tint })
        for (let y = 1.4; y < top; y += 0.7) k.box('metal', x, y, 0.07, rad * 2.6, 0.05, 0.13, { color: DARK })
      }
    }
    // cove light under the cornice
    k.box('metal', c, h - 0.2, 0.12, w, 0.4, 0.34, { color: dark, bevel: 0.05 })
    k.box('glow', c, h - 0.415, 0.2, p - 0.12, 0.022, 0.09, { color: st.light, k: 3.6 })
  }
  // ribs
  for (let i = 0; i <= n; i += 2) {
    const c = Math.min(b - 0.09, Math.max(a + 0.09, a + i * w))
    const lean = st.lean && i && i < n ? (r() - 0.5) * 2 * st.lean : 0
    k.box('metal', c, h / 2, 0.11, 0.18, h, 0.24, { color: rib, bevel: 0.045, rz: lean })
    k.box('metal', c - Math.sin(lean) * h * 0.4, h - 0.42, 0.26, 0.16, 0.34, 0.26, { color: rib, bevel: 0.04, rx: -0.75 })
    k.box('coated', c, 1.0, 0.235, 0.1, 0.34, 0.012, { color: st.accent, bevel: 0 })
  }
}

/** Numbers and notes on some of the plain panels. What a panel shows follows from its place, not from `r`. */
function paint(k: Kit, c: number, mid: number, w: number, h: number, st: Style) {
  const f = Math.abs(Math.sin(c * 91.7 + w * 13.3 + h * 7.1) * 43758.5) % 1, ink = new THREE.Color(st.panel).getHSL({ h: 0, s: 0, l: 0 }).l > 0.25 ? 0x272e33 : 0xaab6c2, z = 0.0615
  if (w < 1.2 || f > 0.62) return
  if (f < 0.24) {
    k.decal(`${Math.floor(f * 1000) % 10}`, c - w * 0.27, mid + h * 0.1, z, Math.min(0.8, h * 0.45), { color: st.accent })
    k.decal(NOTE_NAMES[Math.floor(f * 700) % NOTE_NAMES.length], c + w * 0.12, mid + h * 0.24, z, 0.1, { color: ink })
    k.decal('code', c + w * 0.08, mid + h * 0.1, z, 0.16, { color: ink })
  } else if (f < 0.42) {
    k.decal('warning', c + w * 0.3, mid - h * 0.26, z, 0.26, { color: st.accent })
    k.decal(NOTE_NAMES[Math.floor(f * 900) % NOTE_NAMES.length], c - w * 0.08, mid - h * 0.32, z, 0.09, { color: ink })
  } else k.decal(f < 0.52 ? 'arrow' : 'stripes', c, mid - h * 0.38, z, f < 0.52 ? 0.24 : 0.07, { color: st.accent })
}

type MotifFn = (k: Kit, c: number, w: number, y0: number, y1: number, st: Style, r: R) => void
/** One special panel between the bumper and the cornice, `w` wide around `c`. */
const MOTIFS: Record<Motif, MotifFn> = {
  // plants on a shelf below a grow light
  planter(k, c, w, y0, y1, st, r) {
    k.box('coated', c, (y0 + y1) / 2, 0, w, y1 - y0, 0.04, { color: 0x24382c, bevel: 0.02 })
    for (let y = y0 + 0.12; y < y1 - 0.7; y += 1.05) {
      k.box('coated', c, y, 0.14, w * 0.92, 0.16, 0.26, { color: st.panel, bevel: 0.03 })
      k.box('glow', c, y + 0.92, 0.16, w * 0.8, 0.02, 0.05, { color: st.second, k: 2.2 })
      foliage(k, c, y + 0.08, 0.15, w * 0.42, 0.06, 0.34 + r() * 0.3, 16, r)
    }
  },
  // courses of stone with a line of old signs
  glyph(k, c, w, y0, y1, st, r) {
    const rows = Math.max(2, Math.round((y1 - y0) / 0.62)), rh = (y1 - y0) / rows
    for (let j = 0; j < rows; j++) {
      const cut = (j % 2 ? 0.3 : 0.62) + r() * 0.1
      for (const [a, b] of [[0, cut], [cut, 1]]) k.box('stone', c - w / 2 + ((a + b) / 2) * w, y0 + (j + 0.5) * rh, 0.0 + r() * 0.05, (b - a) * w - 0.02, rh - 0.02, 0.1, { color: st.panel, k: 0.75 + r() * 0.4, bevel: 0.03 })
    }
    const x = c + (r() - 0.5) * w * 0.4
    for (let y = y0 + 0.25; y < y1 - 0.2; y += 0.36) for (let j = 0; j < 3; j++) {
      const up = r() < 0.5
      k.box('glow', x + (r() - 0.5) * 0.2, y + (r() - 0.5) * 0.2, 0.105, up ? 0.02 : 0.08 + r() * 0.14, up ? 0.08 + r() * 0.14 : 0.02, 0.012, { color: st.second, k: 2.4 })
    }
  },
  // light tubes at odd angles
  neon(k, c, w, y0, y1, st, r) {
    const h = y1 - y0
    k.box('coated', c, (y0 + y1) / 2, 0.01, w, h, 0.06, { color: st.lower, bevel: 0.02 })
    for (let j = 0; j < 3; j++) {
      const l = 0.5 + r() * Math.min(1.1, w * 0.5), x = c + (r() - 0.5) * (w - l), y = y0 + 0.3 + r() * (h - 0.6), rz = [0.6, -0.6, Math.PI / 2, 0][Math.floor(r() * 4)]
      k.box('metal', x, y, 0.05, l + 0.08, 0.06, 0.04, { rz, color: 0x15181b })
      k.box('glow', x, y, 0.09, l, 0.026, 0.026, { rz, color: j % 2 ? st.second : st.accent, k: 3.2 })
    }
  },
  // cold cylinders with ice below the cornice
  frost(k, c, w, y0, y1, st, r) {
    k.box('glow', c, (y0 + y1) / 2, -0.01, w * 0.9, y1 - y0 - 0.1, 0.02, { color: st.second, k: 0.5 })
    for (let j = 0; j < 3; j++) k.cyl('steel', c + (j - 1) * w * 0.33, (y0 + y1) / 2, 0.02, w * 0.135, y1 - y0, { seg: 16, color: 0xdfeef6 })
    for (let j = 0; j < 9; j++) { const l = 0.12 + r() * 0.5; k.cyl('steel', c + (r() - 0.5) * w * 0.9, y1 + 0.18 - l / 2, 0.24 + r() * 0.06, 0.002, l, { r2: 0.03 + r() * 0.02, seg: 5, color: 0xe8f7ff }) }
  },
  // hot metal behind a grille
  furnace(k, c, w, y0, y1, st, r) {
    const h = y1 - y0, tall = h * (0.45 + r() * 0.4), y = y0 + 0.15 + tall / 2
    k.box('coated', c, (y0 + y1) / 2, 0, w, h, 0.05, { color: st.panel, k: 0.7, bevel: 0.02 })
    k.box('glow', c, y, 0.03, w * 0.62, tall, 0.01, { color: st.second, k: 1.1 })
    for (let j = 0; j <= 6; j++) k.box('metal', c - w * 0.33 + (j * w * 0.66) / 6, y, 0.08, 0.07, tall + 0.1, 0.07, { color: 0x1d1a18, bevel: 0.015 })
    for (const s of [-1, 1]) k.box('metal', c, y + (s * tall) / 2, 0.08, w * 0.74, 0.1, 0.1, { color: 0x3a302a, bevel: 0.02 })
  },
}

/** Fronds that bend outward from a bed around x, y, z. */
export function foliage(k: Kit, x: number, y: number, z: number, rx: number, rz: number, tall: number, n: number, r: R) {
  for (let i = 0; i < n; i++) {
    const l = tall * (0.55 + r() * 0.65), g = new THREE.PlaneGeometry(l * (0.3 + r() * 0.16), l, 1, 3).translate(0, l / 2, 0), p = g.attributes.position, uv = g.attributes.uv, nor = g.attributes.normal, bow = 0.3 + r() * 0.5
    for (let j = 0; j < p.count; j++) {
      const t = p.getY(j) / l
      p.setZ(j, bow * l * t * t)
      p.setY(j, l * t * (1 - bow * 0.35 * t))
      uv.setX(j, 0.5 + uv.getX(j) * 0.5)
      nor.setXYZ(j, 0, 0.8, 0.6)
    }
    const a = r() * 6.283
    g.applyMatrix4(new THREE.Matrix4().makeRotationY(a))
    k.add('leaf', g, x + (r() - 0.5) * 2 * rx, y, z + (r() - 0.5) * 2 * rz, { sway: { at: 0, up: true }, color: [0x6fae52, 0x4a8f4a, 0x9ac860, 0x4a9a72][Math.floor(r() * 4)] })
  }
}

function doorway(k: Kit, c: number, h: number, st: Style) {
  const w = DOOR.w + 0.44, over = h - DOOR.h
  k.box('metal', c, DOOR.h + over / 2, -0.05, w, over, 0.1, { color: DARK, bevel: 0 })
  for (const s of [-1, 1]) {
    k.box('metal', c + s * (DOOR.w / 2 + 0.11), DOOR.h / 2 + 0.06, 0.04, 0.24, DOOR.h + 0.36, 0.28, { color: 0x4a535a, bevel: 0.05 })
    k.box('glow', c + s * (DOOR.w / 2 + 0.035), DOOR.h / 2, 0.187, 0.022, DOOR.h - 0.3, 0.012, { color: st.light, k: 2.2 })
    k.box('coated', c + s * (DOOR.w / 2 + 0.14), 0.6, 0.18, 0.12, 0.9, 0.02, { color: st.accent, bevel: 0.005 })
  }
  k.box('metal', c, DOOR.h + 0.13, 0.04, w, 0.26, 0.3, { color: 0x4a535a, bevel: 0.05 })
  k.box('metal', c, h - 0.2, 0.12, w, 0.4, 0.34, { color: DARK, bevel: 0.05 })
  k.box('steel', c, 0.012, -0.02, DOOR.w, 0.024, 0.3, { color: 0x8a9298, bevel: 0.008 })
}

function windowBay(k: Kit, a: number, b: number, h: number, y0: number, y1: number, st: Style) {
  const c = (a + b) / 2, len = b - a, n = Math.max(1, Math.round(len / 2.8))
  k.box('metal', c, y0 / 2, -0.05, len, y0, 0.1, { color: DARK, bevel: 0 })
  k.box('coated', c, y0 / 2 + 0.08, 0.05, len - 0.05, y0 - 0.3, 0.14, { color: st.lower, bevel: 0.03 })
  k.box('metal', c, y0, 0.02, len, 0.14, 0.4, { color: 0x4a535a, bevel: 0.04 })
  k.box('glow', c, y0 + 0.075, 0.1, len - 0.2, 0.01, 0.025, { color: st.light, k: 1.4 })
  k.box('metal', c, (y1 + h) / 2, 0, len, h - y1, 0.34, { color: 0x3a4249, bevel: 0.05 })
  for (let i = 0; i <= n; i++) k.box('metal', a + (i * len) / n, (y0 + y1) / 2, 0.0, 0.16, y1 - y0 + 0.1, 0.34, { color: 0x4a535a, bevel: 0.05 })
}

export interface ShellOptions { h: number; style: Style; r: R; door?: boolean; backDoor?: boolean; window?: boolean; lampPower?: number; lampColor?: THREE.ColorRepresentation; lanes?: number[] }

/** A closed room of `cell.w` by `cell.d` with a door in the middle of the front wall. */
export function shell(cell: Cell, mats: Materials, o: ShellOptions) {
  const { w, d } = cell, { h, r, style } = o, k = new Kit()
  const side = (x: number, z: number, ry: number, len: number, opt: WallOptions) => k.move(x, 0, z, ry, () => wall(k, len, h, style, r, opt))
  side(-w / 2, 0, 0, w, { doors: o.door === false ? [] : [w / 2] })
  side(w / 2, 0, -Math.PI / 2, d, {})
  side(-w / 2, d, Math.PI / 2, d, {})
  const win = o.window ? { from: 0.9, to: w - 0.9, y0: 1.5, y1: h - 0.75 } : undefined
  side(w / 2, d, Math.PI, w, { window: win, doors: o.backDoor ? [w / 2] : [] })
  ceiling(k, w, 0, d, h, style, r)
  k.build(mats, cell.group)
  if (win) {
    const g = new THREE.Mesh(new THREE.PlaneGeometry(win.to - win.from, win.y1 - win.y0), mats.glass)
    g.position.set(0, (win.y0 + win.y1) / 2, d + 0.02)
    g.rotation.y = Math.PI
    cell.group.add(g)
    // The sun looks in through the window, a little from the side.
    const way = new THREE.Vector3(r() < 0.5 ? 0.55 : -0.55, -0.62, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), cell.frame.ry)
    cell.sun = { way, color: new THREE.Color(0xffe6c4), power: 9, reach: 24, air: airBox(cell.group, w, 0, h, d) }
  }
  cell.floors.push(deck(mats, cell.group, w, 0, d, style.floor))

  const gap = DOOR.w / 2
  for (const [v, open] of [[0, o.door !== false], [d, !!o.backDoor]] as const) {
    if (open) { cell.wall(-w / 2, v - 0.15, -gap, v + 0.15); cell.wall(gap, v - 0.15, w / 2, v + 0.15) } else cell.wall(-w / 2, v - 0.15, w / 2, v + 0.15)
  }
  cell.roof = h - 0.5
  cell.wall(-w / 2 - 0.1, 0, -w / 2 + 0.25, d)
  cell.wall(w / 2 - 0.25, 0, w / 2 + 0.1, d)

  const lanes = o.lanes ?? (w > 18 ? [-w / 4, w / 4] : [0])
  for (const z of lampSteps(d)) for (const x of lanes) {
    lampPanel(cell, mats, x, h - 0.24, z, o.lampColor ?? style.light, style.lamp)
    cell.lamp(x, h - 0.4, z, o.lampColor ?? style.light, o.lampPower ?? 60, h + 9, true)
  }
}

export const lampSteps = (d: number) => { const n = Math.max(1, Math.round(d / 6)); return Array.from({ length: n }, (_, i) => ((i + 0.5) * d) / n) }

function lampPanel(cell: Cell, mats: Materials, x: number, y: number, z: number, color: THREE.ColorRepresentation, kind?: Style['lamp']) {
  const k = new Kit()
  if (kind === 'ring') {
    k.add('metal', new THREE.TorusGeometry(0.95, 0.09, 10, 48), x, y, z, { rx: Math.PI / 2, color: 0x3a4249 })
    k.add('glow', new THREE.TorusGeometry(0.95, 0.045, 8, 48), x, y - 0.075, z, { rx: Math.PI / 2, color, k: 6 })
    k.build(mats, cell.group, false)
    return
  }
  if (kind === 'bars') {
    for (const [dx, dz, ry, l] of [[-0.3, -0.3, 0.5, 1.9], [0.45, 0.15, -0.85, 1.5], [-0.2, 0.55, 0.12, 1.2]]) {
      k.box('metal', x + dx, y + 0.02, z + dz, l + 0.1, 0.1, 0.16, { ry, color: 0x22272c, bevel: 0.02 })
      k.box('glow', x + dx, y - 0.04, z + dz, l, 0.03, 0.07, { ry, color, k: 8 })
    }
    k.build(mats, cell.group, false)
    return
  }
  k.box('metal', x, y, z, 1.9, 0.16, 0.7, { color: 0x3a4249, bevel: 0.04 })
  for (const s of [-1, 1]) k.box('glow', x, y - 0.085, z + s * 0.16, 1.66, 0.02, 0.2, { color, k: 7 })
  k.build(mats, cell.group, false)
}

export function ceiling(k: Kit, w: number, v0: number, v1: number, h: number, st: Style, r: R) {
  const d = v1 - v0, n = Math.max(1, Math.round(d / 2.6)), step = d / n
  k.box('metal', 0, h + 0.05, (v0 + v1) / 2, w, 0.1, d, { color: 0x1b1f23, bevel: 0 })
  for (let i = 0; i < n; i++) {
    const z = v0 + (i + 0.5) * step, cols = Math.max(1, Math.round((w - 0.8) / 2.6)), cw = (w - 0.8) / cols
    for (let j = 0; j < cols; j++) k.box('coated', -w / 2 + 0.4 + (j + 0.5) * cw, h - 0.03, z, cw - 0.08, 0.07, step - 0.3, { color: st.lower, k: 0.8 + r() * 0.3, bevel: 0.02 })
    k.box('metal', 0, h - 0.13, v0 + i * step, w, 0.26, 0.2, { color: 0x3a4249, bevel: 0.05 })
  }
  if (st.ceiling === 'beams') { // crooked timbers of steel
    for (let i = 0; i < n * 0.7; i++) {
      const z = v0 + 1 + r() * (d - 2), a = 0.25 + r() * 0.5, room = Math.min(w, (Math.min(z - v0, v1 - z) * 2) / Math.sin(a))
      k.box('metal', 0, h - 0.38 - r() * 0.12, z, Math.max(1, Math.min(room, w / Math.cos(a)) - 0.4), 0.22, 0.24, { ry: r() < 0.5 ? a : -a, color: st.rib, bevel: 0.05 })
    }
  } else if (st.ceiling === 'arches') {
    for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
      const z = v0 + (i + 0.5) * step, l = 1.1 + r() * 0.9
      k.box('metal', s * (w / 2 - l * 0.35), h - l * 0.35, z, 0.26, l, 0.34, { rz: -s * Math.PI / 4, color: st.rib, bevel: 0.07 })
    }
  }
  // long pipes and a cable tray, away from the lamps in the middle
  const x = w / 2 - 0.75
  for (const s of [-1, 1]) {
    k.cyl('steel', s * x, h - 0.36, (v0 + v1) / 2, 0.075, d, { rx: Math.PI / 2, seg: 12, color: 0xa8b0b5 })
    k.cyl('steel', s * (x - 0.2), h - 0.33, (v0 + v1) / 2, 0.045, d, { rx: Math.PI / 2, seg: 10, color: 0xb8744a })
    k.box('rubber', s * (x - 0.45), h - 0.34, (v0 + v1) / 2, 0.22, 0.05, d, { color: 0x15181b, bevel: 0 })
    for (let i = 0; i < n; i++) k.box('metal', s * (x - 0.2), h - 0.25, v0 + (i + 0.5) * step, 0.8, 0.05, 0.07, { color: DARK })
  }
}

export function deck(mats: Materials, group: THREE.Object3D, w: number, v0: number, v1: number, tint: THREE.ColorRepresentation = FLOOR) {
  const g = new THREE.PlaneGeometry(w, v1 - v0)
  g.rotateX(-Math.PI / 2)
  g.translate(0, 0, (v0 + v1) / 2)
  const p = g.attributes.position, uv = g.attributes.uv, c = new Float32Array(p.count * 3), col = new THREE.Color(tint)
  for (let i = 0; i < p.count; i++) { uv.setXY(i, p.getX(i) * 0.5, p.getZ(i) * 0.5); col.toArray(c, i * 3) }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3))
  const m = new THREE.Mesh(g, mats.floor)
  m.receiveShadow = true
  group.add(m)
  return m
}
