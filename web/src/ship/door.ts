import * as THREE from 'three'
import { DOOR } from '../plan/ship'
import { Kit } from '../gfx/kit'
import type { Materials } from '../gfx/materials'
import type { Box, Cell } from './cell'

/** Two sliding leaves between two cells. */
export class Door {
  open = 0
  locked = false
  private target = 0
  private leaves: THREE.Group[] = []
  readonly group = new THREE.Group()
  readonly box: Box
  onMove: (opening: boolean) => void = () => {}

  constructor(mats: Materials, readonly a: Cell, readonly b: Cell, readonly pos: THREE.Vector3, ry: number, accent: THREE.ColorRepresentation) {
    this.group.position.copy(pos)
    this.group.rotation.y = ry
    for (const s of [-1, 1]) {
      const k = new Kit(), w = DOOR.w / 2, c = (s * w) / 2
      k.box('metal', c, DOOR.h / 2, 0, w, DOOR.h, 0.07, { color: 0x59636a, bevel: 0.012 })
      for (const f of [-1, 1]) {
        k.box('coated', c + s * 0.04, 1.95, f * 0.037, w - 0.24, 0.9, 0.022, { color: 0xb9c0c4, bevel: 0.01 })
        k.box('coated', c + s * 0.04, 0.8, f * 0.037, w - 0.24, 1.1, 0.022, { color: 0x3c454c, bevel: 0.01 })
        k.box('coated', c + s * 0.04, 1.42, f * 0.041, w - 0.24, 0.07, 0.016, { color: accent, bevel: 0.004 })
        k.box('steel', s * 0.05, DOOR.h / 2, f * 0.036, 0.06, DOOR.h, 0.03, { bevel: 0.008 })
        k.box('glow', s * 0.14, 1.15, f * 0.052, 0.014, 0.5, 0.006, { color: 0x9fe0ff, k: 2 })
      }
      const g = new THREE.Group()
      k.build(mats, g)
      this.group.add(g)
      this.leaves.push(g)
    }
    this.group.updateMatrixWorld(true)
    const along = Math.abs(Math.cos(ry)) > 0.5
    const hx = along ? DOOR.w / 2 : 0.12, hz = along ? 0.12 : DOOR.w / 2
    this.box = { x0: pos.x - hx, x1: pos.x + hx, z0: pos.z - hz, z1: pos.z + hz }
  }

  update(dt: number, player: THREE.Vector3) {
    const near = Math.hypot(player.x - this.pos.x, player.z - this.pos.z) < 3.1 && Math.abs(player.y - this.pos.y) < 1.5
    const want = near && !this.locked ? 1 : 0
    if (want !== this.target) { this.target = want; this.onMove(want === 1) }
    if (this.open === want) return
    this.open += Math.sign(want - this.open) * Math.min(Math.abs(want - this.open), dt * 2.3)
    const e = this.open * this.open * (3 - 2 * this.open)
    this.leaves[0].position.x = -e * (DOOR.w / 2 - 0.02)
    this.leaves[1].position.x = e * (DOOR.w / 2 - 0.02)
  }
  dispose() { this.group.removeFromParent(); this.group.traverse(o => (o as THREE.Mesh).geometry?.dispose()) }
}
