import * as THREE from 'three'
import type { Ingress } from '../data/types'
import type { Kit } from '../gfx/kit'
import { Sign, text } from '../gfx/signs'
import type { Cell, Target } from './cell'

const AMBER = '#ffb14a', FRAME = 0x23282d
const BOTTOM = 1.46, CEILING = 0.66 // clear of the consoles below and the feed rails above

/** What a display shows: the live site, or its address with a line on why not. */
export interface Screen { live: boolean; note: string; click: string }

/** A huge screen on the far wall of a room, for one ingress. */
export class Display {
  readonly target: Target
  /** The middle of the glass, with its x to the right and its z towards the viewer. */
  readonly matrix: THREE.Matrix4
  private sign: Sign
  constructor(readonly id: string, public ingress: Ingress, cell: Cell, k: Kit, into: THREE.Object3D, u: number, readonly w: number, readonly h: number, private more: number) {
    const y = BOTTOM + h / 2, v = cell.d - 0.5
    k.move(u, y, v, Math.PI, () => {
      k.box('metal', 0, 0, -0.07, w + 0.2, h + 0.2, 0.1, { color: FRAME, bevel: 0.03 })
      for (const s of [-1, 1]) {
        k.box('metal', s * (w / 2 + 0.05), 0, 0, 0.1, h + 0.2, 0.07, { color: 0x4a535a, bevel: 0.02 })
        k.box('metal', 0, s * (h / 2 + 0.05), 0, w + 0.2, 0.1, 0.07, { color: 0x4a535a, bevel: 0.02 })
        k.box('metal', s * w * 0.3, h / 2 + 0.32, -0.1, 0.14, 0.6, 0.1, { color: 0x3a4249, bevel: 0.03 })
        k.box('metal', s * w * 0.3, 0, -0.26, 0.2, h * 0.7, 0.34, { color: 0x3a4249, bevel: 0.03 })
      }
      k.box('glow', 0, -h / 2 - 0.115, 0.01, w * 0.5, 0.018, 0.03, { color: AMBER, k: 2.4 })
    })
    this.sign = new Sign(w, h, 1280 / w, 1.15)
    this.sign.mesh.position.set(u, y, v)
    this.sign.mesh.rotation.y = Math.PI
    into.add(this.sign.mesh)
    this.sign.mesh.updateWorldMatrix(true, false)
    this.matrix = this.sign.mesh.matrixWorld.clone()

    const inverse = this.matrix.clone().invert(), ray = new THREE.Ray()
    this.target = {
      ref: `ingresses:${id}`, pos: cell.world(u, y, v), radius: h / 2, reach: 24,
      hit: (eye, dir) => {
        ray.set(eye, dir).applyMatrix4(inverse)
        const t = -ray.origin.z / ray.direction.z
        return ray.direction.z < 0 && t > 0 && Math.abs(ray.origin.x + ray.direction.x * t) < w / 2 && Math.abs(ray.origin.y + ray.direction.y * t) < h / 2 ? t : null
      },
    }
  }

  show(s: Screen) {
    const { w, h, ingress: g } = this
    this.sign.draw(JSON.stringify([s, g]), c => {
      const u = h / 10
      const bg = c.createLinearGradient(0, 0, 0, h)
      bg.addColorStop(0, s.live ? '#26343d' : '#0b1922')
      bg.addColorStop(1, s.live ? '#1a252c' : '#050b10')
      c.fillStyle = bg
      c.fillRect(0, 0, w, h)
      if (s.live) return
      c.fillStyle = AMBER
      c.fillRect(0, 0, u * 0.14, h)
      const where = g.url ? g.url.replace(/^\w+:\/\//, '').replace(/\/$/, '') : (g.hosts[0] ?? 'any host'), x = u * 0.8, max = w - u * 1.6
      text(c, `Ingress ${g.name}`, x, u * 1.2, u * 0.62, '#d9a765', max, 600)
      text(c, where, x, u * 3.4, u * 1.75, '#fff3e0', max, 700)
      text(c, s.note, x, u * 5.4, u * 0.66, '#a9c3ce', max, 500)
      if (this.more) text(c, `${this.more} more ${this.more === 1 ? 'ingress has' : 'ingresses have'} no display here`, x, u * 6.5, u * 0.5, '#7d97a3', max, 500)
      if (!g.url) return
      c.fillStyle = AMBER
      c.fillRect(x, u * 7.4, u * 6.4, u * 1.3)
      text(c, s.click, x + u * 3.2, u * 8.07, u * 0.62, '#1a1206', u * 6, 700, 'center')
    })
  }
}

/** Hangs up to two displays side by side and returns them. */
export function hangDisplays(cell: Cell, roomH: number, k: Kit, into: THREE.Object3D, list: [string, Ingress][]): Display[] {
  const shown = list.slice(0, 2), n = shown.length, gap = 0.34
  // As high as the wall allows and up to 2.4 times as wide, but never narrower than 16:9.
  const high = roomH - CEILING - BOTTOM, w = Math.min(high * 2.4, (cell.w - 1.3 - gap * (n - 1)) / n), h = Math.min(high, (w * 9) / 16)
  return shown.map(([id, g], i) => new Display(id, g, cell, k, into, (i - (n - 1) / 2) * (w + gap), w, h, i === n - 1 ? list.length - n : 0))
}
