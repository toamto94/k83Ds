import * as THREE from 'three'
import { place, type Frame } from '../plan/ship'
import type { Display } from './display'

/** Something the player can look at and read. `ref` is `kind:id` in the store. */
export interface Target {
  ref: string; pos: THREE.Vector3; radius: number
  /** For large flat things: how far away they work, and where a look hits them. */
  reach?: number; hit?: (eye: THREE.Vector3, dir: THREE.Vector3) => number | null
}
export interface Lamp { pos: THREE.Vector3; color: THREE.Color; power: number; reach: number; key?: boolean; flicker?: () => number }
export interface Box { x0: number; x1: number; z0: number; z1: number }
/** A looping sound in the world, chosen by distance. */
export interface Hum { pos: THREE.Vector3; kind: 'engine' | 'broken' | 'generator' | 'reactor'; level: () => number; pitch: () => number }

/** One closed part of the ship. Cells behind closed doors are not drawn at all. */
export class Cell {
  readonly group = new THREE.Group()
  floors: THREE.Object3D[] = []
  lamps: Lamp[] = []
  walls: Box[] = []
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
  wall(u0: number, v0: number, u1: number, v1: number) {
    const a = place(this.frame, u0, v0), b = place(this.frame, u1, v1)
    this.walls.push({ x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), z0: Math.min(a.z, b.z), z1: Math.max(a.z, b.z) })
  }
  post(u: number, v: number, r: number) { this.posts.push({ ...place(this.frame, u, v), r }) }
  lamp(u: number, y: number, v: number, color: THREE.ColorRepresentation, power: number, reach: number, key = false) {
    this.lamps.push({ pos: this.world(u, y, v), color: new THREE.Color(color), power, reach, key })
  }
  contains(x: number, z: number, margin = 0) {
    const a = place(this.frame, -this.w / 2, 0), b = place(this.frame, this.w / 2, this.d)
    return x > Math.min(a.x, b.x) - margin && x < Math.max(a.x, b.x) + margin && z > Math.min(a.z, b.z) - margin && z < Math.max(a.z, b.z) + margin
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
