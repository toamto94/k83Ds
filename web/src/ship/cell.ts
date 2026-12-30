import * as THREE from 'three'
import { place, unplace, type Frame } from '../plan/ship'
import type { Display } from './display'

/** Something the player can look at and read. `ref` is `kind:id` in the store. */
export interface Target {
  ref: string; pos: THREE.Vector3; radius: number
  /** For large flat things: how far away they work, and where a look hits them. */
  reach?: number; hit?: (eye: THREE.Vector3, dir: THREE.Vector3) => number | null
}
export interface Lamp { pos: THREE.Vector3; color: THREE.Color; power: number; reach: number; key?: boolean; flicker?: () => number }
/** An upright box, turned by `ry`. `y0` and `y1` are heights above the deck: the player can stand on it or creep below it. */
export interface Box { x: number; z: number; ry: number; hx: number; hz: number; y0: number; y1: number }
export const TALL = 99
/** A looping sound in the world, chosen by distance. */
export interface Hum { pos: THREE.Vector3; kind: 'engine' | 'broken' | 'generator' | 'reactor'; level: () => number; pitch: () => number }

/** One closed part of the ship. Cells behind closed doors are not drawn at all. */
export class Cell {
  readonly group = new THREE.Group()
  floors: THREE.Object3D[] = []
  lamps: Lamp[] = []
  walls: Box[] = []
  /** Holes in the deck. */
  gaps: Box[] = []
  /** The highest point the player's head can reach. */
  roof = 2.75
  posts: { x: number; z: number; r: number }[] = []
  targets: Target[] = []
  hums: Hum[] = []
  displays: Display[] = []
  title = ''
  subtitle = ''
  update: (dt: number, t: number) => void = () => {}

  constructor(readonly id: string, readonly frame: Frame, readonly w: number, readonly d: number) {
    this.group.position.set(frame.x, frame.y, frame.z)
    this.group.rotation.y = frame.ry
    this.group.updateMatrixWorld(true)
  }
  world(u: number, y: number, v: number) {
    const p = place(this.frame, u, v)
    return new THREE.Vector3(p.x, this.frame.y + y, p.z)
  }
  wall(u0: number, v0: number, u1: number, v1: number, y0 = 0, y1 = TALL) {
    this.walls.push({ ...place(this.frame, (u0 + u1) / 2, (v0 + v1) / 2), ry: this.frame.ry, hx: Math.abs(u1 - u0) / 2, hz: Math.abs(v1 - v0) / 2, y0, y1 })
  }
  post(u: number, v: number, r: number) { this.posts.push({ ...place(this.frame, u, v), r }) }
  lamp(u: number, y: number, v: number, color: THREE.ColorRepresentation, power: number, reach: number, key = false) {
    this.lamps.push({ pos: this.world(u, y, v), color: new THREE.Color(color), power, reach, key })
  }
  contains(x: number, z: number, margin = 0) {
    const { u, v } = unplace(this.frame, x, z)
    return Math.abs(u) < this.w / 2 + margin && v > -margin && v < this.d + margin
  }
  dispose() {
    this.group.removeFromParent()
    this.group.traverse(o => {
      if (o instanceof THREE.InstancedMesh) o.dispose()
      const m = o as THREE.Mesh
      m.geometry?.dispose()
      const map = (m.material as THREE.MeshBasicMaterial | undefined)?.map
      if (map instanceof THREE.CanvasTexture) { map.dispose(); (m.material as THREE.Material).dispose() }
    })
  }
}
