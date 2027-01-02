import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import type { Health } from '../data/types'
import { Kit } from '../gfx/kit'
import { hazeMaterial, plasmaMaterial } from '../gfx/effects'
import type { Materials } from '../gfx/materials'

export const ENGINE_R = 1.02
export const CORE_Y = 1.62
export const MAX_RINGS = 4

/** Colour, brightness and speed for each pod state. */
export const LOOK: Record<Health, { color: number; glow: number; spin: number }> = {
  ok: { color: 0x38c6ff, glow: 2.6, spin: 1 },
  starting: { color: 0xffb443, glow: 1.6, spin: 0.25 },
  degraded: { color: 0xff8a1e, glow: 2.1, spin: 0.45 },
  failing: { color: 0xff2a14, glow: 2.6, spin: 0.08 },
  done: { color: 0x5f7f8c, glow: 0.12, spin: 0 },
  terminating: { color: 0xb48cff, glow: 0.9, spin: 0.1 },
}

/** The base that stays when a replica is missing. */
function plinth(): Kit {
  const k = new Kit()
  k.cyl('metal', 0, 0.07, 0, 1.0, 0.14, { seg: 8, ry: Math.PI / 8, color: 0x3a4249 })
  k.cyl('metal', 0, 0.2, 0, 0.9, 0.12, { r2: 0.82, seg: 8, ry: Math.PI / 8, color: 0x2a3036 })
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4
    k.cyl('steel', Math.cos(a) * 0.88, 0.16, Math.sin(a) * 0.88, 0.035, 0.05, { seg: 6 })
  }
  // reading console at the front
  k.box('metal', 0, 0.55, 1.0, 0.16, 0.9, 0.12, { color: 0x3a4249, bevel: 0.03 })
  k.box('metal', 0, 1.06, 0.98, 0.78, 0.3, 0.07, { color: 0x22272c, bevel: 0.02, rx: -0.5 })
  return k
}

/** Two rods on opposite sides of the upper housing. */
function rods(): THREE.BufferGeometry {
  const k = new Kit()
  for (const s of [-1, 1]) { k.cyl('steel', s * 0.66, 2.78, 0, 0.03, 0.42, { seg: 8 }); k.cyl('steel', s * 0.66, 3.0, 0, 0.055, 0.07, { seg: 10, color: 0xc27a4c }) }
  k.box('steel', 0, 3.0, 0, 1.3, 0.035, 0.06, { bevel: 0 })
  return k.geometry('steel')!
}

function body(accent: THREE.ColorRepresentation): Kit {
  const k = new Kit(), lathe = (pts: [number, number][], seg = 28) => new THREE.LatheGeometry(pts.map(p => new THREE.Vector2(...p)), seg)
  // lower and upper housings
  k.add('steel', lathe([[0, 0.26], [0.74, 0.26], [0.78, 0.32], [0.78, 0.5], [0.7, 0.56], [0.7, 0.74], [0.74, 0.78], [0.74, 0.88], [0.56, 1.02], [0.5, 1.06], [0, 1.06]]))
  k.add('steel', lathe([[0, 2.18], [0.5, 2.18], [0.56, 2.22], [0.72, 2.36], [0.72, 2.5], [0.62, 2.56], [0.62, 2.72], [0.46, 2.86], [0.24, 2.9], [0, 2.9]]))
  k.cyl('coated', 0, 0.65, 0, 0.715, 0.15, { seg: 28, color: accent })
  k.cyl('coated', 0, 2.64, 0, 0.635, 0.12, { seg: 28, color: 0xc9d0d3 })
  // cooling fins and struts
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8
    k.box('metal', Math.cos(a) * 0.78, 0.41, Math.sin(a) * 0.78, 0.1, 0.26, 0.03, { ry: -a, color: 0x59636a, bevel: 0 })
    k.box('metal', Math.cos(a) * 0.68, 2.43, Math.sin(a) * 0.68, 0.12, 0.2, 0.025, { ry: -a, color: 0x59636a, bevel: 0 })
  }
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2, x = Math.cos(a), z = Math.sin(a)
    k.box('metal', x * 0.71, CORE_Y, z * 0.71, 0.1, 1.36, 0.15, { ry: -a, color: 0x30373d, bevel: 0.025 })
    k.box('steel', x * 0.77, CORE_Y, z * 0.77, 0.025, 1.1, 0.05, { ry: -a, bevel: 0 })
    k.cyl('steel', x * 0.71, 0.96, z * 0.71, 0.075, 0.1, { seg: 6 })
    k.cyl('steel', x * 0.71, 2.29, z * 0.71, 0.075, 0.1, { seg: 6 })
  }
  // pipes on the back
  for (const s of [-1, 1]) {
    k.tube('steel', [[s * 0.3, 0.45, -0.66], [s * 0.42, 0.5, -0.92], [s * 0.42, 1.5, -0.96], [s * 0.34, 2.4, -0.9], [s * 0.26, 2.5, -0.56]], 0.05, { color: 0xc27a4c, seg: 16, tension: 0.3 })
    for (const y of [1.0, 1.9]) k.cyl('steel', s * 0.42, y, -0.955, 0.075, 0.06, { seg: 8 })
  }
  k.tube('rubber', [[0.12, 0.42, 0.74], [0.24, 0.3, 0.95], [0.12, 0.5, 1.02], [0.03, 0.8, 0.97]], 0.022, { color: 0x111315, seg: 14, tension: 0.5 })
  // feed line up to the ceiling
  k.cyl('steel', 0, 3.0, 0, 0.13, 0.24, { seg: 14 })
  return k
}

function ring(): THREE.BufferGeometry {
  const k = new Kit()
  k.add('steel', new THREE.TorusGeometry(0.53, 0.034, 6, 30), 0, 0, 0, { rx: Math.PI / 2 })
  for (let i = 0; i < 9; i++) {
    const a = (i * Math.PI * 2) / 9
    k.box('steel', Math.cos(a) * 0.53, 0, Math.sin(a) * 0.53, 0.13, 0.11, 0.15, { ry: -a + 0.35, bevel: 0, color: 0xe6e9ea })
  }
  return k.geometry('steel')!
}

const Y = new THREE.Vector3(0, 1, 0)

export interface EngineState { x: number; z: number; ry: number; look: Health; rings: number; load: number; seed: number; node: THREE.Color; full: boolean }
interface Live extends EngineState { appear: number; glow: number; spin: number; angle: number; color: THREE.Color }

/** All engines of one room. Every kind of part is a single draw call. */
export class EngineBank {
  readonly live: (Live | null)[]
  private base: THREE.InstancedMesh[] = []
  private body: THREE.InstancedMesh[] = []
  private rings: THREE.InstancedMesh
  private rods: THREE.InstancedMesh
  private core: THREE.InstancedMesh
  private band: THREE.InstancedMesh
  private feed: THREE.InstancedMesh
  private moved = true
  private m = new THREE.Matrix4()
  private q = new THREE.Quaternion()
  private p = new THREE.Vector3()
  private s = new THREE.Vector3()
  private c = new THREE.Color()

  constructor(group: THREE.Object3D, mats: Materials, count: number, ceilingH: number, accent: THREE.ColorRepresentation) {
    this.live = Array(count).fill(null)
    const add = (g: THREE.BufferGeometry, mat: THREE.Material, n = count, shadow = true, tint = false) => {
      const i = new THREE.InstancedMesh(g, mat, n)
      i.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      if (tint) for (let k = 0; k < n; k++) i.setColorAt(k, this.c.set(0))
      i.castShadow = i.receiveShadow = shadow
      i.frustumCulled = false
      group.add(i)
      return i
    }
    const zero = new THREE.Matrix4().makeScale(0, 0, 0)
    const p = plinth(), b = body(accent)
    for (const mat of ['metal', 'steel'] as const) this.base.push(add(p.geometry(mat)!, mats[mat]))
    for (const mat of ['metal', 'steel', 'coated', 'rubber'] as const) this.body.push(add(b.geometry(mat)!, mats[mat]))
    this.rings = add(ring(), mats.steel, count * MAX_RINGS)
    this.rods = add(rods(), mats.steel, count * 2)
    this.core = add(new THREE.CylinderGeometry(0.34, 0.34, 1.14, 20, 1, true), plasmaMaterial(mats.time, 0.34), count, false, true)
    const band = new THREE.CylinderGeometry(0.145, 0.145, 0.07, 16)
    white(band)
    this.band = add(band, mats.glow, count, false, true)
    const feedLen = ceilingH - 3.05, feed = new Kit()
    feed.cyl('steel', 0, 3.05 + feedLen / 2, 0, 0.085, feedLen, { seg: 12, color: 0x8f989d })
    for (let y = 3.3; y < ceilingH - 0.2; y += 0.6) feed.cyl('steel', 0, y, 0, 0.11, 0.05, { seg: 12 })
    this.feed = add(feed.geometry('steel')!, mats.steel)
    for (const i of [...this.base, ...this.body, this.rings, this.rods, this.core, this.band, this.feed]) for (let k = 0; k < i.count; k++) i.setMatrixAt(k, zero)
  }

  /** `next[i]` is null for a slot that nobody owns. `full` is false for a missing replica. */
  set(next: (EngineState | null)[]) {
    next.forEach((n, i) => {
      const old = this.live[i]
      this.live[i] = n && { ...n, appear: n.full ? (old?.full ? old.appear : 0) : 0, glow: old?.glow ?? 0, spin: old?.spin ?? 0, angle: old?.angle ?? n.seed * 6, color: old?.color ?? new THREE.Color(LOOK[n.look].color) }
    })
    this.moved = true
  }

  update(dt: number, t: number) {
    const { m, q, p, s } = this
    let moving = this.moved
    this.moved = false
    this.live.forEach((e, i) => {
      if (!e) {
        if (!moving) return
        m.makeScale(0, 0, 0)
        for (const x of [...this.base, ...this.body, this.core, this.band, this.feed]) x.setMatrixAt(i, m)
        for (let r = 0; r < MAX_RINGS; r++) this.rings.setMatrixAt(i * MAX_RINGS + r, m)
        for (let r = 0; r < 2; r++) this.rods.setMatrixAt(i * 2 + r, m)
        return
      }
      const look = LOOK[e.look], ease = 1 - Math.exp(-dt * 2.5)
      if (e.full && e.appear < 1) { e.appear = Math.min(1, e.appear + dt * 0.8); moving = true }
      const flick = e.look === 'failing' ? (Math.sin(t * 23 + e.seed * 90) * Math.sin(t * 7.3 + e.seed * 30) > 0.1 ? 1 : 0.12)
        : e.look === 'starting' ? 0.55 + 0.45 * Math.sin(t * 3 + e.seed * 9) : e.look === 'degraded' ? 0.75 + 0.25 * Math.sin(t * 9 + e.seed * 9) : 0.94 + 0.06 * Math.sin(t * 5 + e.seed * 40)
      e.glow += (look.glow * (e.look === 'ok' ? 0.75 + e.load * 0.7 : 1) - e.glow) * ease
      e.spin += (look.spin * (1.5 + e.load * 9) - e.spin) * ease * 0.6
      e.angle += e.spin * dt
      e.color.lerp(this.c.set(look.color), ease)

      const grow = e.appear * e.appear * (3 - 2 * e.appear)
      q.setFromAxisAngle(Y, e.ry)
      if (moving) {
        m.compose(p.set(e.x, 0, e.z), q, s.setScalar(1))
        for (const x of this.base) x.setMatrixAt(i, m)
        m.compose(p.set(e.x, 0, e.z), q, s.set(e.full ? 1 : 0, e.full ? Math.max(0.001, grow) : 0, e.full ? 1 : 0))
        for (const x of [...this.body, this.feed]) x.setMatrixAt(i, m)
        m.compose(p.set(e.x, CORE_Y * grow, e.z), q, s.setScalar(e.full ? grow : 0))
        this.core.setMatrixAt(i, m)
        m.compose(p.set(e.x, 3.16 * grow, e.z), q, s.setScalar(e.full ? 1 : 0))
        this.band.setMatrixAt(i, m)
      } else if (e.look === 'failing') {
        m.compose(p.set(e.x + Math.sin(t * 61 + e.seed * 7) * 0.006, 0, e.z + Math.cos(t * 53 + e.seed * 9) * 0.006), q, s.setScalar(1))
        for (const x of this.body) { x.setMatrixAt(i, m); x.instanceMatrix.needsUpdate = true }
      }
      for (let r = 0; r < MAX_RINGS; r++) {
        const on = e.full && r < e.rings
        q.setFromAxisAngle(Y, e.angle * (r % 2 ? -1 : 1) + r)
        m.compose(p.set(e.x, (CORE_Y + (r - (e.rings - 1) / 2) * 0.26) * grow, e.z), q, s.setScalar(on ? grow : 0))
        this.rings.setMatrixAt(i * MAX_RINGS + r, m)
      }
      // The rods pump with the engine: the two pairs take turns.
      for (let r = 0; r < 2; r++) {
        q.setFromAxisAngle(Y, e.ry + Math.PI / 4 + (r * Math.PI) / 2)
        m.compose(p.set(e.x, (Math.sin(e.angle * 1.3 + r * Math.PI) * 0.07 + r * 0.045) * grow, e.z), q, s.setScalar(e.full ? grow : 0))
        this.rods.setMatrixAt(i * 2 + r, m)
      }
      this.core.setColorAt(i, this.c.copy(e.color).multiplyScalar(e.glow * flick * 0.72))
      this.band.setColorAt(i, this.c.copy(e.node).multiplyScalar(e.look === 'done' ? 0.4 : 2.6))
    })
    this.rods.instanceMatrix.needsUpdate = this.rings.instanceMatrix.needsUpdate = true
    this.core.instanceColor!.needsUpdate = this.band.instanceColor!.needsUpdate = true
    if (moving) for (const x of [...this.base, ...this.body, this.core, this.band, this.feed]) x.instanceMatrix.needsUpdate = true
  }
}

/** Cones of light below the lamps, joined into one mesh. */
export function haze(group: THREE.Object3D, mats: Materials, spots: { x: number; y: number; z: number; r0: number; r1: number; h: number; color: THREE.Color }[]): THREE.Mesh {
  const parts = spots.map(s => {
    const g = new THREE.CylinderGeometry(s.r0, s.r1, s.h, 28, 1, true)
    const c = new Float32Array(g.attributes.position.count * 3)
    for (let i = 0; i < c.length; i += 3) s.color.toArray(c, i)
    g.setAttribute('color', new THREE.BufferAttribute(c, 3))
    return g.translate(s.x, s.y - s.h / 2, s.z)
  })
  const m = new THREE.Mesh(mergeGeometries(parts), hazeMaterial(mats.time))
  group.add(m)
  return m
}

export function white(g: THREE.BufferGeometry) {
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3).fill(1), 3))
  return g
}
