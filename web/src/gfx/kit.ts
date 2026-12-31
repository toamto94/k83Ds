import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { decalSpot, type Decal } from './decals'
import type { Mat, Materials } from './materials'

export interface Put {
  rx?: number; ry?: number; rz?: number; color?: THREE.ColorRepresentation; k?: number
  /** Lets the part move in a draught: metres from the point `at` where it is held. `up` is false for things that hang. */
  sway?: { at: number; up: boolean }
}
/** Layer of small things that the mirror in the floor leaves out. */
export const NEAR = 1
/** Positions inside a box are stored as 16-bit numbers in this range of metres. */
export const RANGE = 32

const color = new THREE.Color(), e = new THREE.Euler(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1)
const short = (x: number) => Math.round(Math.max(-1, Math.min(1, x / RANGE)) * 32767)

/**
 * Collects many small parts and joins them into one mesh per material, which
 * keeps a richly detailed room at a handful of draw calls.
 */
export class Kit {
  private parts = new Map<Mat, THREE.BufferGeometry[]>()
  private stack = new THREE.Matrix4()

  /** Runs `fn` with everything it adds moved by `m`. */
  at(m: THREE.Matrix4, fn: () => void) {
    const old = this.stack
    this.stack = old.clone().multiply(m)
    fn()
    this.stack = old
  }
  move(x: number, y: number, z: number, ry: number, fn: () => void) {
    this.at(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), one), fn)
  }

  add(mat: Mat, geo: THREE.BufferGeometry, x = 0, y = 0, z = 0, o: Put = {}, size?: [number, number, number]) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone()
    g.userData.wrapped = mat === 'decal' || mat === 'leaf' || wrap(geo, g)
    geo.dispose()
    // Where each corner lies in its box, and how large the box is. The materials wear the edges with it.
    const count = g.attributes.position.count, inBox = new Int16Array(count * 4), half = new Int16Array(count * 4)
    if (mat !== 'glow' && mat !== 'melt') {
      const p = g.attributes.position, h = size && Math.max(...size) < RANGE * 2 ? size.map(s => short(s / 2)) : [32767, 32767, 32767]
      for (let i = 0; i < count; i++) {
        if (size) { inBox[i * 4] = short(p.getX(i)); inBox[i * 4 + 1] = short(p.getY(i)); inBox[i * 4 + 2] = short(p.getZ(i)) }
        if (o.sway) inBox[i * 4 + 3] = short(Math.max(0, o.sway.up ? p.getY(i) - o.sway.at : o.sway.at - p.getY(i)))
        half.set(h, i * 4)
      }
    }
    g.setAttribute('inBox', new THREE.BufferAttribute(inBox, 4, true))
    g.setAttribute('halfBox', new THREE.BufferAttribute(half, 4, true))
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q.setFromEuler(e.set(o.rx ?? 0, o.ry ?? 0, o.rz ?? 0)), one))
    g.applyMatrix4(this.stack)
    const n = g.attributes.position.count, c = new Float32Array(n * 3)
    color.set(o.color ?? 0xffffff).multiplyScalar(o.k ?? 1)
    for (let i = 0; i < n; i++) c.set([color.r, color.g, color.b], i * 3)
    g.setAttribute('color', new THREE.BufferAttribute(c, 3))
    const list = this.parts.get(mat)
    if (list) list.push(g)
    else this.parts.set(mat, [g])
  }
  /** A box with softened edges, given by its centre and size. */
  box(mat: Mat, x: number, y: number, z: number, w: number, h: number, d: number, o: Put & { bevel?: number } = {}) {
    const bevel = Math.min(o.bevel ?? 0.015, w * 0.45, h * 0.45, d * 0.45)
    this.add(mat, bevel > 0.002 && mat !== 'glow' && mat !== 'melt' ? new RoundedBoxGeometry(w, h, d, 1, bevel) : new THREE.BoxGeometry(w, h, d), x, y, z, o, [w, h, d])
  }
  cyl(mat: Mat, x: number, y: number, z: number, r: number, h: number, o: Put & { r2?: number; seg?: number } = {}) {
    this.add(mat, new THREE.CylinderGeometry(o.r2 ?? r, r, h, o.seg ?? 16), x, y, z, o)
  }
  tube(mat: Mat, pts: [number, number, number][], r: number, o: Put & { seg?: number; tension?: number } = {}) {
    const path = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)), false, 'catmullrom', o.tension ?? 0.15)
    this.add(mat, new THREE.TubeGeometry(path, o.seg ?? pts.length * 5, r, 8), 0, 0, 0, o)
  }

  /** Paint on a wall that faces +z, `h` metres high. */
  decal(name: Decal, x: number, y: number, z: number, h: number, o: Put = {}) {
    const [u0, v0, u1, v1] = decalSpot(name), g = new THREE.PlaneGeometry(((u1 - u0) / (v1 - v0)) * h, h), uv = g.attributes.uv
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0))
    this.add('decal', g, x, y, z, o)
  }

  /** A ball of twigs full of leaves, `rad` wide. Every card is lit as a part of the ball. */
  leaves(x: number, y: number, z: number, rad: number, flat: number, n: number, r: () => number, o: Put = {}) {
    for (let i = 0; i < n; i++) {
      const g = new THREE.PlaneGeometry(rad * (0.9 + r() * 0.5), rad * (0.9 + r() * 0.5)), uv = g.attributes.uv, a = r() * 6.283, h = r() * 2 - 1, w = Math.sqrt(1 - h * h), d = 0.45 + r() * 0.5
      const out = new THREE.Vector3(Math.cos(a) * w, h, Math.sin(a) * w), at = out.clone().multiplyScalar(rad * d)
      for (let j = 0; j < 4; j++) uv.setX(j, uv.getX(j) * 0.5)
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), out.clone().add(new THREE.Vector3(r() - 0.5, r() * 0.8, r() - 0.5).multiplyScalar(1.3)).normalize()))
      g.translate(at.x, at.y * flat, at.z)
      const p = g.attributes.position, nor = g.attributes.normal
      for (let j = 0; j < 4; j++) { const q = new THREE.Vector3(p.getX(j), p.getY(j) / flat + rad * 0.35, p.getZ(j)).normalize(); nor.setXYZ(j, q.x, q.y, q.z) }
      this.add('leaf', g, x, y, z, { ...o, k: (o.k ?? 1) * (0.55 + 0.45 * d + h * 0.2) })
    }
  }
  geometry(mat: Mat): THREE.BufferGeometry | null {
    const list = this.parts.get(mat)
    return list ? join(list) : null
  }
  build(mats: Materials, into: THREE.Object3D, shadow = true): THREE.Mesh[] {
    const out: THREE.Mesh[] = []
    for (const [mat, list] of this.parts) {
      const m = new THREE.Mesh(join(list), mats[mat])
      m.castShadow = shadow && mat !== 'glow' && mat !== 'melt' && mat !== 'decal'
      m.receiveShadow = mat !== 'glow' && mat !== 'melt'
      m.matrixAutoUpdate = false
      if (mat === 'decal') m.layers.set(NEAR)
      into.add(m)
      out.push(m)
    }
    this.parts.clear()
    return out
  }
}

const TILE = 0.5
/** Round parts keep their own texture coordinates, in metres, so that brushed metal runs around them. */
function wrap(geo: THREE.BufferGeometry, g: THREE.BufferGeometry): boolean {
  const tube = geo.type === 'TubeGeometry', ring = geo.type === 'TorusGeometry'
  if (!tube && !ring && geo.type !== 'LatheGeometry' && geo.type !== 'CylinderGeometry') return false
  const uv = g.attributes.uv, whole = (m: number) => Math.max(1, Math.round(m * TILE))
  geo.computeBoundingBox()
  const s = geo.boundingBox!.getSize(new THREE.Vector3())
  const [a, b] = tube ? [Math.hypot(s.x, s.y, s.z) * TILE, 0.25] : ring ? [whole(s.x * Math.PI), 0.25] : [whole(s.x * Math.PI), (s.y + (geo.type === 'LatheGeometry' ? s.x / 2 : 0)) * TILE]
  // The brush marks run along x in the texture.
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * a, uv.getY(i) * b)
  return true
}

/** Joins parts and lays textures over them in metres, by the direction each triangle faces. */
function join(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const count = list.reduce((s, g) => s + g.attributes.position.count, 0)
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), col = new Float32Array(count * 3), uv = new Float32Array(count * 2)
  const inBox = new Int16Array(count * 4), half = new Int16Array(count * 4), solid = list.some(g => (g.attributes.halfBox.array as Int16Array)[0] > 0)
  let at = 0
  const own: [number, number][] = []
  for (const g of list) {
    if (g.userData.wrapped) { uv.set(g.attributes.uv.array, at * 2); own.push([at, at + g.attributes.position.count]) }
    pos.set(g.attributes.position.array, at * 3)
    nor.set(g.attributes.normal.array, at * 3)
    col.set(g.attributes.color.array, at * 3)
    inBox.set(g.attributes.inBox.array, at * 4)
    half.set(g.attributes.halfBox.array, at * 4)
    at += g.attributes.position.count
    g.dispose()
  }
  for (let i = 0, o = 0; i < count; i += 3) {
    while (own[o] && i >= own[o][1]) o++
    if (own[o] && i >= own[o][0]) { i = own[o][1] - 3; continue }
    const a = i * 3
    const x = Math.abs(nor[a] + nor[a + 3] + nor[a + 6]), y = Math.abs(nor[a + 1] + nor[a + 4] + nor[a + 7]), z = Math.abs(nor[a + 2] + nor[a + 5] + nor[a + 8])
    const [s, t] = x > y && x > z ? [2, 1] : y > z ? [0, 2] : [0, 1]
    for (let k = 0; k < 3; k++) {
      uv[(i + k) * 2] = pos[a + k * 3 + s] * TILE
      uv[(i + k) * 2 + 1] = pos[a + k * 3 + t] * TILE
    }
  }
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  // Normals and colours are packed, which makes up for the two attributes that describe the box.
  const n16 = new Int16Array(count * 4), c16 = new Uint16Array(count * 4), f16 = THREE.DataUtils.toHalfFloat
  const last = [NaN, NaN, NaN], packed = [0, 0, 0]
  for (let i = 0; i < count; i++) for (let k = 0; k < 3; k++) {
    n16[i * 4 + k] = Math.round(nor[i * 3 + k] * 32767)
    const c = col[i * 3 + k]
    if (c !== last[k]) { last[k] = c; packed[k] = f16(c) }
    c16[i * 4 + k] = packed[k]
  }
  for (let i = 3; i < c16.length; i += 4) c16[i] = 0x3c00 // one
  out.setAttribute('normal', new THREE.BufferAttribute(n16, 4, true))
  out.setAttribute('color', new THREE.Float16BufferAttribute(c16, 4))
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  if (solid) {
    out.setAttribute('inBox', new THREE.BufferAttribute(inBox, 4, true))
    out.setAttribute('halfBox', new THREE.BufferAttribute(half, 4, true))
  }
  return out
}
