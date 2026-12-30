import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { Mat, Materials } from './materials'

export interface Put { rx?: number; ry?: number; rz?: number; color?: THREE.ColorRepresentation; k?: number }

const color = new THREE.Color(), e = new THREE.Euler(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1)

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

  add(mat: Mat, geo: THREE.BufferGeometry, x = 0, y = 0, z = 0, o: Put = {}) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone()
    geo.dispose()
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
    this.add(mat, bevel > 0.002 && mat !== 'glow' ? new RoundedBoxGeometry(w, h, d, 1, bevel) : new THREE.BoxGeometry(w, h, d), x, y, z, o)
  }
  cyl(mat: Mat, x: number, y: number, z: number, r: number, h: number, o: Put & { r2?: number; seg?: number } = {}) {
    this.add(mat, new THREE.CylinderGeometry(o.r2 ?? r, r, h, o.seg ?? 16), x, y, z, o)
  }
  tube(mat: Mat, pts: [number, number, number][], r: number, o: Put & { seg?: number; tension?: number } = {}) {
    const path = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)), false, 'catmullrom', o.tension ?? 0.15)
    this.add(mat, new THREE.TubeGeometry(path, o.seg ?? pts.length * 5, r, 8), 0, 0, 0, o)
  }

  geometry(mat: Mat): THREE.BufferGeometry | null {
    const list = this.parts.get(mat)
    return list ? join(list) : null
  }
  build(mats: Materials, into: THREE.Object3D, shadow = true): THREE.Mesh[] {
    const out: THREE.Mesh[] = []
    for (const [mat, list] of this.parts) {
      const m = new THREE.Mesh(join(list), mats[mat])
      m.castShadow = shadow && mat !== 'glow'
      m.receiveShadow = mat !== 'glow'
      m.matrixAutoUpdate = false
      into.add(m)
      out.push(m)
    }
    this.parts.clear()
    return out
  }
}

/** Joins parts and lays textures over them in metres, by the direction each triangle faces. */
function join(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const count = list.reduce((s, g) => s + g.attributes.position.count, 0)
  const pos = new Float32Array(count * 3), nor = new Float32Array(count * 3), col = new Float32Array(count * 3), uv = new Float32Array(count * 2)
  let at = 0
  for (const g of list) {
    pos.set(g.attributes.position.array, at * 3)
    nor.set(g.attributes.normal.array, at * 3)
    col.set(g.attributes.color.array, at * 3)
    at += g.attributes.position.count
    g.dispose()
  }
  const TILE = 0.5
  for (let i = 0; i < count; i += 3) {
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
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3))
  out.setAttribute('color', new THREE.BufferAttribute(col, 3))
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  return out
}
