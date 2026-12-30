import * as THREE from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { DOOR } from '../plan/ship'
import { Kit } from '../gfx/kit'
import type { Materials } from '../gfx/materials'
import type { Box } from '../plan/motion'
import { TALL, type Cell } from './cell'

const BLUE = new THREE.Color(0x9fe0ff).multiplyScalar(2), GREEN = new THREE.Color(0x5dffa0).multiplyScalar(3), AMBER = new THREE.Color(0xffb14a).multiplyScalar(1.6)

/** Two sliding leaves between two cells. */
export class Door {
  open = 0
  locked = false
  private target = 0
  private leaves: THREE.Group[] = []
  readonly group = new THREE.Group()
  private bolt = new THREE.Group()
  private lamp = new THREE.MeshBasicMaterial({ toneMapped: false })
  readonly box: Box
  onMove: (opening: boolean) => void = () => {}

  constructor(mats: Materials, readonly a: Cell, readonly b: Cell, readonly pos: THREE.Vector3, ry: number, accent: THREE.ColorRepresentation) {
    this.group.position.copy(pos)
    this.group.rotation.y = ry
    for (const s of [-1, 1]) {
      const k = new Kit(), w = DOOR.w / 2, c = (s * w) / 2, strips: THREE.BufferGeometry[] = []
      k.box('metal', c, DOOR.h / 2, 0, w, DOOR.h, 0.07, { color: 0x59636a, bevel: 0.012 })
      for (const f of [-1, 1]) {
        k.box('coated', c + s * 0.04, 1.95, f * 0.037, w - 0.24, 0.9, 0.022, { color: 0xb9c0c4, bevel: 0.01 })
        k.box('coated', c + s * 0.04, 0.8, f * 0.037, w - 0.24, 1.1, 0.022, { color: 0x3c454c, bevel: 0.01 })
        k.box('coated', c + s * 0.04, 1.42, f * 0.041, w - 0.24, 0.07, 0.016, { color: accent, bevel: 0.004 })
        k.box('steel', s * 0.05, DOOR.h / 2, f * 0.036, 0.06, DOOR.h, 0.03, { bevel: 0.008 })
        strips.push(new THREE.BoxGeometry(0.014, 0.5, 0.006).translate(s * 0.14, 1.15, f * 0.052))
        k.decal('warning', c + s * 0.12, 1.98, f * 0.0495, 0.3, { ry: f < 0 ? Math.PI : 0, color: 0x3c454c })
      }
      const g = new THREE.Group(), light = new THREE.Mesh(mergeGeometries(strips), this.lamp)
      k.build(mats, g)
      g.add(light)
      this.group.add(g)
      this.leaves.push(g)
    }
    // A bolt across the seam. It turns upright before the leaves move.
    const bar = new Kit()
    for (const f of [-1, 1]) {
      bar.cyl('steel', 0, 0, f * 0.075, 0.12, 0.05, { rx: Math.PI / 2, seg: 20 })
      bar.box('coated', 0, 0, f * 0.1, 0.52, 0.09, 0.05, { color: accent, bevel: 0.015 })
      bar.cyl('steel', 0, 0, f * 0.128, 0.035, 0.02, { rx: Math.PI / 2, seg: 6 })
    }
    bar.build(mats, this.bolt)
    this.bolt.position.y = 1.02
    this.leaves[0].add(this.bolt)
    this.group.updateMatrixWorld(true)
    this.box = { x: pos.x, z: pos.z, ry, hx: DOOR.w / 2, hz: 0.12, y0: 0, y1: TALL }
  }

  update(dt: number, player: THREE.Vector3) {
    const near = Math.hypot(player.x - this.pos.x, player.z - this.pos.z) < 3.1 && Math.abs(player.y - this.pos.y) < 1.5
    const want = near && !this.locked ? 1 : 0
    if (want !== this.target) { this.target = want; this.onMove(want === 1) }
    this.lamp.color.lerp(want ? GREEN : this.locked ? AMBER : BLUE, 1 - Math.exp(-dt * 14))
    if (this.open === want) return
    this.open += Math.sign(want - this.open) * Math.min(Math.abs(want - this.open), dt * 2.3)
    const t = Math.min(1, this.open / 0.24), o = Math.max(0, (this.open - 0.16) / 0.84), e = o * o * (3 - 2 * o)
    this.bolt.rotation.z = t * t * (3 - 2 * t) * (Math.PI / 2)
    this.leaves[0].position.x = -e * (DOOR.w / 2 - 0.02)
    this.leaves[1].position.x = e * (DOOR.w / 2 - 0.02)
  }
  dispose() { this.lamp.dispose(); this.group.removeFromParent(); this.group.traverse(o => (o as THREE.Mesh).geometry?.dispose()) }
}
