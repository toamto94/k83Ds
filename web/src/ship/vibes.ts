// What stands in a room besides engines, so that every namespace feels like another place.
// Decoration keeps to the side walls. The window wall and the last metres before it stay free.
import * as THREE from 'three'
import { mistMaterial } from '../gfx/effects'
import { Kit } from '../gfx/kit'
import type { Materials } from '../gfx/materials'
import type { VibeName } from '../plan/ship'
import type { Room } from './room'
import { VIBE } from './look'
import { foliage, type Style } from './shell'

type R = () => number
type Tick = (dt: number, t: number) => void
/** Builds one piece against a wall. Local x runs along the wall, z away from it; `len` is the space along the wall. */
type Piece = (k: Kit, len: number, st: Style, r: R) => { depth: number; top: number }

const PIECES: Record<VibeName, Piece> = {
  hangar(k, len, st, r) {
    for (let x = -len / 2 + 0.4; x < len / 2 - 0.3; x += 0.85) {
      const high = r() < 0.4 ? 2 : 1
      for (let j = 0; j < high; j++) {
        k.box('coated', x, 0.27 + j * 0.54, 0.26, 0.78, 0.52, 0.5, { color: [st.accent, 0x7f8f98, 0x4f5f58][Math.floor(r() * 3)], bevel: 0.03 })
        k.box('metal', x, 0.27 + j * 0.54, 0.52, 0.2, 0.12, 0.02, { color: 0x22272c })
      }
    }
    return { depth: 0.52, top: 0.54 }
  },
  garden(k, len, st, r) {
    k.box('coated', 0, 0.22, 0.27, len, 0.44, 0.52, { color: st.panel, bevel: 0.05 })
    k.box('rubber', 0, 0.442, 0.27, len - 0.12, 0.02, 0.4, { color: 0x2a1d14, bevel: 0 })
    k.box('glow', 0, 0.06, 0.535, len - 0.2, 0.02, 0.012, { color: st.second, k: 1.6 })
    foliage(k, 0, 0.44, 0.24, len / 2 - 0.2, 0.14, 1.0, Math.round(len * 14), r)
    for (let x = -len / 2 + 0.5; x < len / 2 - 0.3; x += 0.9 + r() * 0.6) { // young trees
      const h = 1.5 + r() * 0.9
      k.tube('coated', [[x, 0.4, 0.24], [x + (r() - 0.5) * 0.2, 0.4 + h / 2, 0.3], [x + (r() - 0.5) * 0.4, 0.4 + h, 0.34]], 0.03, { color: 0x6a5236, seg: 6 })
      k.leaves(x, 0.45 + h, 0.34, 0.3, 0.9, 16, r, { color: 0x6fae52, sway: { at: 0.4, up: true } })
    }
    return { depth: 0.55, top: 0.46 }
  },
  relic(k, len, st, r) {
    k.box('stone', 0, 0.15, 0.27, len, 0.3, 0.54, { color: st.panel, k: 0.8, bevel: 0.04 })
    for (let x = -len / 2 + 0.6; x < len / 2 - 0.3; x += 1.3) { // standing stones, none of them straight
      const h = 1.7 + r() * 1.5, rz = (r() - 0.5) * 0.3
      k.at(new THREE.Matrix4().makeTranslation(x, 0.28, 0.26).multiply(new THREE.Matrix4().makeRotationZ(rz)), () => {
        k.cyl('stone', 0, h / 2, 0, 0.3, h, { r2: 0.17, seg: 4, ry: Math.PI / 4, color: st.panel, k: 0.6 + r() * 0.3 })
        for (let y = 0.4; y < h - 0.3; y += 0.24) k.box('glow', (r() - 0.5) * 0.1, y, 0.215 - (y / h) * 0.09, 0.05 + r() * 0.12, 0.022, 0.02, { color: st.second, k: 2.6 })
      })
    }
    return { depth: 0.54, top: 0.3 }
  },
  neon(k, len, st, r) {
    k.box('rubber', 0, 0.21, 0.27, len, 0.36, 0.54, { color: 0x2b2440, bevel: 0.08 })
    k.box('rubber', 0, 0.62, 0.08, len, 0.5, 0.14, { color: 0x2b2440, bevel: 0.06 })
    k.box('glow', 0, 0.03, 0.5, len - 0.1, 0.03, 0.03, { color: st.accent, k: 3 })
    for (let i = 0; i < 2; i++) k.add('glow', new THREE.TorusGeometry(0.32 + r() * 0.35, 0.018, 6, [3, 4, 6, 40][Math.floor(r() * 4)]), (i - 0.5) * len * 0.5, 1.95 + (r() - 0.5) * 0.5, 0.06, { rz: r() * 3, color: i ? st.second : st.accent, k: 3.2 })
    return { depth: 0.54, top: 0.39 }
  },
  cryo(k, len, st, r) {
    k.box('metal', 0, 0.12, 0.26, len, 0.24, 0.52, { color: st.rib, bevel: 0.04 })
    for (let i = 0; i < len * 5; i++) { // ice that grew out of the wall
      const l = 0.35 + r() * r() * 1.7
      k.cyl('ice', (r() - 0.5) * (len - 0.4), 0.2 + l / 2, 0.1 + r() * 0.24, 0.07 + r() * 0.07, l, { r2: 0.004, seg: 5, rx: r() * 0.35, rz: (r() - 0.5) * 0.9, color: i % 3 ? 0xd8f0ff : 0x8fd0f4 })
    }
    k.box('glow', 0, 0.25, 0.3, len - 0.3, 0.012, 0.3, { color: st.second, k: 0.9 })
    return { depth: 0.52, top: 0.26 }
  },
  void(k, len, st, r) { // suits and air tanks for work outside
    k.box('metal', 0, 0.12, 0.27, len, 0.24, 0.54, { color: st.rib, bevel: 0.04 })
    k.box('glow', 0, 0.25, 0.5, len - 0.2, 0.012, 0.03, { color: st.second, k: 2.4 })
    for (let x = -len / 2 + 0.35; x < len / 2 - 0.2; x += 0.5) {
      const h = 0.9 + Math.floor(r() * 2) * 0.35
      k.cyl('coated', x, 0.24 + h / 2, 0.26, 0.17, h, { seg: 16, color: r() < 0.3 ? st.accent : 0xe4e8ec })
      k.add('steel', new THREE.SphereGeometry(0.17, 16, 8), x, 0.24 + h, 0.26, { color: 0xb8c2ca })
      k.cyl('steel', x, 0.34 + h + 0.1, 0.26, 0.04, 0.16, { seg: 8, color: 0x8a9298 })
    }
    return { depth: 0.54, top: 0.26 }
  },
  orrery(k, len, st, r) { // small planets on brass stands
    k.box('coated', 0, 0.2, 0.27, len, 0.4, 0.54, { color: st.panel, bevel: 0.05 })
    k.box('steel', 0, 0.41, 0.27, len, 0.03, 0.54, { color: 0xc89a4a, bevel: 0.01 })
    for (let x = -len / 2 + 0.45; x < len / 2 - 0.3; x += 0.85) {
      const rad = 0.12 + r() * 0.17, y = 0.95 + r() * 0.7
      k.cyl('steel', x, (y + 0.4) / 2, 0.27, 0.018, y - 0.4, { seg: 8, color: 0xc89a4a })
      k.add('coated', new THREE.SphereGeometry(rad, 20, 14), x, y, 0.27, { color: [0x4a7ab8, 0xb8643a, 0xd8c08a, 0x5a9a7a][Math.floor(r() * 4)] })
      k.add('steel', new THREE.TorusGeometry(rad * 1.6, 0.012, 6, 36), x, y, 0.27, { rx: 1.2 + r() * 0.6, ry: r() * 0.6, color: 0xd8aa5a })
    }
    return { depth: 0.54, top: 0.42 }
  },
  storm(k, len, st, r) { // coils that hold a charge
    k.box('metal', 0, 0.14, 0.27, len, 0.28, 0.54, { color: st.rib, bevel: 0.04 })
    for (let x = -len / 2 + 0.45; x < len / 2 - 0.3; x += 0.8) {
      const h = 0.9 + r() * 0.9
      k.cyl('coated', x, 0.28 + h / 2, 0.27, 0.09, h, { seg: 12, color: 0xd8c8a8 })
      for (let y = 0.4; y < 0.2 + h; y += 0.13) k.add('steel', new THREE.TorusGeometry(0.15, 0.022, 6, 20), x, y, 0.27, { rx: Math.PI / 2, color: 0xb8744a })
      k.add('glow', new THREE.SphereGeometry(0.11, 16, 10), x, 0.36 + h, 0.27, { color: r() < 0.5 ? st.second : st.accent, k: 2.6 })
    }
    return { depth: 0.54, top: 0.3 }
  },
  freight(k, len, st, r) { // stacked containers
    for (let y = 0; y < 2; y++) for (let x = -len / 2; x < len / 2 - 0.4;) {
      const w = Math.min(len / 2 - x, 1 + r() * 0.5), c = [st.accent, 0xc9582a, 0x2f6fa8, 0x8a8a7a][Math.floor(r() * 4)]
      if (!y || r() < 0.6) {
        k.box('coated', x + w / 2, 0.36 + y * 0.72, 0.27, w - 0.05, 0.7, 0.52, { color: c, bevel: 0.03 })
        for (let q = x + 0.12; q < x + w - 0.1; q += 0.14) k.box('coated', q, 0.36 + y * 0.72, 0.54, 0.06, 0.56, 0.02, { color: c, k: 0.8, bevel: 0.008 })
      }
      x += w
    }
    return { depth: 0.55, top: 0.72 }
  },
  foundry(k, len, st, r) {
    for (const [y, z, rad] of [[0.24, 0.3, 0.22], [0.72, 0.18, 0.14], [2.5, 0.2, 0.17]]) {
      k.cyl('steel', 0, y, z, rad, len, { rz: Math.PI / 2, seg: 16, color: y > 1 ? 0xb8744a : 0x8a6a56 })
      for (let x = -len / 2 + 0.2; x < len / 2; x += 0.9) k.cyl('metal', x, y, z, rad + 0.04, 0.1, { rz: Math.PI / 2, seg: 16, color: 0x3a302a })
    }
    const x = (r() - 0.5) * len * 0.5
    k.cyl('steel', x, 1.6, 0.2, 0.08, 1.8, { seg: 10, color: 0xb8744a })
    k.add('coated', new THREE.TorusGeometry(0.2, 0.03, 8, 24), x, 1.6, 0.36, { color: st.accent })
    for (let i = 0; i < 3; i++) k.box('coated', x, 1.6, 0.36, 0.38, 0.03, 0.03, { rz: (i * Math.PI) / 3, color: st.accent })
    return { depth: 0.52, top: 0.46 }
  },
}

export function dress(room: Room, mats: Materials, name: VibeName, st: Style, r: R): Tick {
  const { w, d, h } = room, vibe = VIBE[name], k = new Kit(), face = w / 2 - 0.22, ticks: Tick[] = []
  for (const s of [-1, 1]) for (let v = 2.4 + r() * 1.5; v < d - 6.5;) {
    const len = Math.min(d - 5 - v, 1.8 + r() * 1.8)
    if (r() < 0.75) {
      let size = { depth: 0, top: 0 }
      k.move(s * face, 0, v + len / 2, (-s * Math.PI) / 2, () => { size = PIECES[name](k, len, st, r) })
      room.wall(s * face, v, s * (face - size.depth), v + len, 0, size.top)
    }
    v += len + 0.8 + r() * 2.5
  }
  k.build(mats, room.group)

  const spin = (x: number, y: number, z: number, axis: 'x' | 'y' | 'z', speed: number, fill: (k: Kit) => void) => {
    const g = new THREE.Group(), kk = new Kit()
    fill(kk)
    kk.build(mats, g)
    g.position.set(x, y, z)
    room.group.add(g)
    ticks.push(dt => { g.rotation[axis] += dt * speed })
    return g
  }
  if (name === 'relic') for (let i = 0, n = Math.max(1, Math.round(d / 14)); i < n; i++) { // stones that hang in the air
    const z = d * ((i + 0.5) / n) + (r() - 0.5) * 2, y = h - 1.35, phase = r() * 6, g = spin(0, y, z, 'y', 0.12, q => {
      for (let j = 0; j < 9; j++) { const a = (j * Math.PI * 2) / 9, l = 0.3 + r() * 0.35; q.box('stone', Math.cos(a) * 1.35, (r() - 0.5) * 0.35, Math.sin(a) * 1.35, 0.3, l, 0.42, { ry: -a, rz: (r() - 0.5) * 0.7, color: st.panel, k: 0.7, bevel: 0.05 }) }
      q.add('glow', new THREE.OctahedronGeometry(0.16, 0), 0, 0, 0, { color: st.second, k: 4 })
    })
    ticks.push((_, t) => { g.position.y = y + Math.sin(t * 0.5 + phase) * 0.09 })
    room.lamp(0, y, z, st.second!, 9, 7)
  }
  if (name === 'foundry') for (const s of [-1, 1]) for (let v = 3 + r() * 4; v < d - 6; v += 8 + r() * 5) { // gears high on the walls
    const teeth = 10 + Math.floor(r() * 6), rad = 0.5 + r() * 0.35
    spin(s * (w / 2 - 0.32), h - 1.35, v, 'x', (r() < 0.5 ? 1 : -1) * 0.35, q => {
      q.add('steel', new THREE.TorusGeometry(rad, 0.08, 6, 32), 0, 0, 0, { ry: Math.PI / 2, color: 0x9a7a62 })
      for (let j = 0; j < teeth; j++) { const a = (j * Math.PI * 2) / teeth; q.box('steel', 0, Math.sin(a) * (rad + 0.11), Math.cos(a) * (rad + 0.11), 0.14, 0.13, 0.12, { rx: -a, color: 0x9a7a62, bevel: 0.01 }) }
      for (let j = 0; j < 3; j++) q.box('metal', 0, 0, 0, 0.08, rad * 2, 0.1, { rx: (j * Math.PI) / 3, color: 0x54443a })
    })
  }
  if (vibe.mist) {
    const g = new THREE.PlaneGeometry(w - 0.4, d - 0.4)
    g.rotateX(-Math.PI / 2)
    for (const [i, y] of [0.12, 0.3, 0.5].entries()) {
      const m = new THREE.Mesh(i ? g.clone() : g, mistMaterial(mats.time, vibe.mist, i))
      m.position.set(0, y, d / 2)
      room.group.add(m)
    }
  }
  return (dt, t) => { for (const f of ticks) f(dt, t) }
}
