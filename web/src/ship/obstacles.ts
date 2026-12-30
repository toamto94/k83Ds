// What lies in the way on the main corridor. `x` runs across it, `z` along it.
import * as THREE from 'three'
import { hazeMaterial } from '../gfx/effects'
import { Kit } from '../gfx/kit'
import type { Materials } from '../gfx/materials'
import { rng } from '../plan/random'
import { along, type Section } from '../plan/path'
import { CORRIDOR_H, CORRIDOR_W } from '../plan/ship'
import type { Cell } from './cell'

const W = CORRIDOR_W, H = CORRIDOR_H, HOLE = { w: 1.5, h: 1.18 }
const YELLOW = 0xd9a521, BLACK = 0x15171a, STEEL = 0x59636a

export function obstacle(cell: Cell, into: THREE.Group, mats: Materials, c: Section, index: number) {
  const o = c.obstacle!, k = new Kit(), r = rng(`obstacle ${index}`), m = o.mirror
  const box = (x: number, z: number, hx: number, hz: number, y0: number, y1: number) => ({ ...along(c, o.at + z, x * m), ry: c.th, hx, hz, y0, y1 })
  const lamp = (x: number, y: number, z: number, color: number, power: number, reach: number) => { const p = along(c, o.at + z, x * m); cell.lamps.push({ pos: new THREE.Vector3(p.x, y, p.z), color: new THREE.Color(color), power, reach }) }
  /** Slanted warning stripes, `w` wide around x. */
  const stripes = (x: number, y: number, z: number, w: number, h: number) => {
    k.box('coated', x, y, z, w, h, 0.03, { color: YELLOW, bevel: 0 })
    const n = Math.max(1, Math.floor(w / 0.42))
    for (let i = 0; i < n; i++) k.box('coated', x - w / 2 + ((i + 0.5) * w) / n, y, z, 0.13, h * 0.98, 0.036, { color: BLACK, bevel: 0 })
  }
  const start = along(c, o.at)
  k.move(start.x, 0, start.z, c.th, () => {
    if (o.kind === 'gap') {
      const L = o.len, D = 9
      cell.gaps.push(box(0, L / 2, W / 2 + 0.3, L / 2, 0, 0))
      for (const [z, s] of [[0, 1], [L, -1]] as const) {
        k.box('metal', 0, -D / 2, z - s * 0.06, W + 0.6, D, 0.12, { color: 0x2a3036, bevel: 0 })
        k.box('steel', 0, -0.05, z + s * 0.02, W, 0.12, 0.16, { color: 0x8a9298, bevel: 0.03 })
        // painted warning in front of the edge
        for (let i = 0; i < 12; i++) k.box('coated', -W / 2 + 0.2 + ((i + 0.5) * (W - 0.4)) / 12, 0.004, z - s * 0.3, 0.2, 0.006, 0.28, { color: i % 2 ? YELLOW : BLACK, bevel: 0 })
        for (let i = 0; i < 5; i++) k.box('glow', 0, -0.7 - i * 1.5, z + s * 0.02, W, 0.05, 0.03, { color: 0x4fc8ff, k: 3 / (1 + i * 0.5) })
        for (let i = 0; i < 4; i++) k.box('metal', -W / 2 + 0.6 + i * 1.27, -D / 2, z + s * 0.06, 0.16, D, 0.16, { color: 0x3a4249, bevel: 0.03 })
        // torn ends of the deck
        for (let i = 0; i < 3; i++) { const x = (r() - 0.5) * (W - 1); k.cyl('steel', x, -0.25 - r() * 0.3, z + s * 0.25, 0.04 + r() * 0.03, 0.5 + r() * 0.3, { rx: Math.PI / 2 + s * (0.3 + r() * 0.4), seg: 8, color: 0xb8744a }) }
      }
      for (const s of [-1, 1]) k.box('metal', s * (W / 2 + 0.1), -D / 2, L / 2, 0.2, D, L, { color: 0x23282d, bevel: 0 })
      k.box('glow', 0, -D, L / 2, W, 0.05, L, { color: 0x2f9fe0, k: 1.6 })
      lamp(0, -1.2, L / 2, 0x4fb8ff, 22, 9)
      const g = new THREE.CylinderGeometry(1.1, 1.5, D - 0.2, 24, 1, true), col = new Float32Array(g.attributes.position.count * 3)
      for (let i = 0; i < col.length; i += 3) col.set([0.02, 0.07, 0.11], i)
      g.setAttribute('color', new THREE.BufferAttribute(col, 3))
      const uv = g.attributes.uv
      for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i))
      const glow = new THREE.Mesh(g, hazeMaterial(mats.time)), at = along(c, o.at + L / 2)
      glow.position.set(at.x, -D / 2, at.z)
      into.add(glow)
    } else if (o.kind === 'crawl') {
      // A bulkhead that came down. Only a maintenance duct is still open.
      const L = o.len, x0 = -0.75 * m, a = x0 - HOLE.w / 2, b = x0 + HOLE.w / 2, mid = L / 2
      const part = (from: number, to: number, y0: number, y1: number, inset: number) => k.box('coated', (from + to) / 2, (y0 + y1) / 2, mid, to - from, y1 - y0, L - inset, { color: 0x6d767c, bevel: 0.04 })
      part(-W / 2, a, 0, H, 0.1)
      part(b, W / 2, 0, H, 0.1)
      part(a, b, HOLE.h, H, 0.1)
      cell.walls.push(box((-W / 2 + a) / 2 * m, mid, (a + W / 2) / 2, L / 2, 0, 99), box((W / 2 + b) / 2 * m, mid, (W / 2 - b) / 2, L / 2, 0, 99), box(x0 * m, mid, HOLE.w / 2, L / 2, HOLE.h, 99))
      for (const [z, s] of [[0, -1], [L, 1]] as const) {
        const f = z + s * 0.02
        for (let y = 0.5; y < H - 0.3; y += 0.62) for (const [p, q] of y < HOLE.h + 0.35 ? [[-W / 2, a - 0.2], [b + 0.2, W / 2]] : [[-W / 2, W / 2]]) if (q - p > 0.2) k.box('metal', (p + q) / 2, y, f, q - p - 0.1, 0.5, 0.1, { color: STEEL, bevel: 0.03 })
        stripes(x0, HOLE.h + 0.13, f + s * 0.06, HOLE.w + 0.4, 0.2)
        for (const e of [a - 0.1, b + 0.1]) k.box('metal', e, HOLE.h / 2, f + s * 0.03, 0.2, HOLE.h, 0.16, { color: 0x3a4249, bevel: 0.03 })
        for (const e of [a - 0.005, b + 0.005]) k.box('glow', e, HOLE.h / 2, f + s * 0.12, 0.03, HOLE.h - 0.15, 0.02, { color: 0xffb14a, k: 3 })
        // arrows that point down into the duct
        for (let i = 0; i < 3; i++) for (const e of [-1, 1]) k.box('glow', x0 + e * 0.12, 2.35 - i * 0.24, f + s * 0.07, 0.34, 0.05, 0.02, { rz: e * 0.7, color: 0xffb14a, k: 1.2 + i * 0.9 })
      }
      for (let i = 0; i < 5; i++) for (const e of [a + 0.03, b - 0.03]) k.box('metal', e, HOLE.h / 2, 0.3 + i * 0.45, 0.06, HOLE.h, 0.08, { color: 0x3a4249, bevel: 0 })
      k.box('glow', x0, HOLE.h - 0.02, mid, 0.08, 0.02, L * 0.7, { color: 0xffe0b0, k: 2.5 })
      lamp(x0 * m, 0.85, mid, 0xffc88a, 3, 5)
    } else {
      // Cargo that slid out of its nets: a crooked stair over the pile. The tall stacks force a turn on top.
      const d = o.len / 3, hw = W / 4
      const pile: [number, number, number][] = [[-1, 0, 0.65], [1, 0, 2.5], [-1, 1, 1.3], [1, 1, 1.3], [1, 2, 0.65], [-1, 2, 2.5]]
      for (const [sx, row, top] of pile) {
        const x = sx * hw * m, z = (row + 0.5) * d
        cell.walls.push(box(sx * hw, z, hw, d / 2, 0, top))
        let y = 0
        while (y < top - 0.01) {
          const h = 0.65 + (top === 2.5 && y > 1.2 ? -0.05 : 0), tint = [0xc98a2a, 0x7f8f98, 0x4f7f92, 0x9a5a3a][Math.floor(r() * 4)], hh = Math.min(h, top - y), e = 2 * hw - 0.06
          k.box('coated', x, y + hh / 2, z, e, hh - 0.02, d - 0.05, { color: tint, bevel: 0.04 })
          for (const q of [-0.36, 0.36]) k.box('metal', x + q * e, y + hh / 2, z, 0.12, hh, d, { color: 0x30373d, bevel: 0.02 })
          k.box('metal', x, y + hh / 2, z, e * 0.3, hh * 0.3, d - 0.02, { color: 0x22272c, bevel: 0.02 })
          y += hh
        }
        if (top < 2) for (const s of [-1, 1]) k.box('coated', x, top + 0.002, z + s * (d / 2 - 0.09), 2 * hw - 0.3, 0.008, 0.07, { color: YELLOW, bevel: 0 })
      }
      lamp(0, 2.9, o.len / 2, 0xffe2b8, 16, 7)
      for (const [x, z] of [[hw * m, -0.25], [-hw * m, o.len + 0.2]]) k.cyl('coated', x + r() * 0.4, 0.16, z, 0.16, 0.7, { rz: Math.PI / 2, ry: r(), seg: 14, color: 0x9a5a3a })
    }
  })
  k.build(mats, into)
}
