import * as THREE from 'three'
import type { Box } from './ship/cell'

const R = 0.32, EYE = 1.68

/** Walking, looking and collision with walls. */
export class Player {
  readonly pos = new THREE.Vector3()
  yaw = 0
  pitch = 0
  sensitivity = 1
  enabled = false
  onStep: (running: boolean) => void = () => {}
  private vel = new THREE.Vector3()
  private keys = new Set<string>()
  private stride = 0
  private bob = 0

  constructor(private camera: THREE.PerspectiveCamera, canvas: HTMLElement) {
    camera.rotation.order = 'YXZ'
    addEventListener('keydown', e => { if (!e.repeat) this.keys.add(e.code) })
    addEventListener('keyup', e => this.keys.delete(e.code))
    addEventListener('blur', () => this.keys.clear())
    addEventListener('mousemove', e => {
      if (!this.enabled || document.pointerLockElement !== canvas) return
      // Some browsers report one huge jump right after locking the pointer.
      if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return
      this.yaw -= e.movementX * 0.0021 * this.sensitivity
      this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - e.movementY * 0.0021 * this.sensitivity))
    })
  }

  update(dt: number, walls: Box[], posts: { x: number; z: number; r: number }[]) {
    const k = (...c: string[]) => (this.enabled && c.some(x => this.keys.has(x)) ? 1 : 0)
    const f = k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown'), s = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft')
    const run = k('ShiftLeft', 'ShiftRight') === 1, top = run ? 8 : 4, l = Math.hypot(f, s) || 1
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw), ease = 1 - Math.exp(-dt * 11)
    this.vel.x += (((-sin * f + cos * s) / l) * top - this.vel.x) * ease
    this.vel.z += (((-cos * f - sin * s) / l) * top - this.vel.z) * ease
    const x0 = this.pos.x, z0 = this.pos.z, n = Math.max(1, Math.ceil((Math.hypot(this.vel.x, this.vel.z) * dt) / 0.15))
    for (let i = 0; i < n; i++) {
      this.pos.x += (this.vel.x * dt) / n
      this.pos.z += (this.vel.z * dt) / n
      collide(this.pos, walls, posts)
    }
    const moved = Math.hypot(this.pos.x - x0, this.pos.z - z0), speed = dt > 0 ? moved / dt : 0
    this.stride += moved
    if (this.stride > (run ? 2.3 : 1.55)) { this.stride = 0; this.onStep(run) }
    this.bob += (Math.min(1, speed / 4) - this.bob) * ease
    const phase = (this.stride / (run ? 2.3 : 1.55)) * Math.PI
    this.camera.position.set(this.pos.x, this.pos.y + EYE - Math.sin(phase) * 0.035 * this.bob, this.pos.z)
    this.camera.rotation.set(this.pitch, this.yaw, 0)
  }
}

export function collide(p: { x: number; z: number }, walls: Box[], posts: { x: number; z: number; r: number }[]) {
  for (const b of walls) {
    const cx = Math.max(b.x0, Math.min(b.x1, p.x)), cz = Math.max(b.z0, Math.min(b.z1, p.z)), dx = p.x - cx, dz = p.z - cz, d = Math.hypot(dx, dz)
    if (d >= R) continue
    if (d > 1e-5) { p.x = cx + (dx / d) * R; p.z = cz + (dz / d) * R; continue }
    // Inside the box: leave by the shortest way.
    const out = [p.x - b.x0, b.x1 - p.x, p.z - b.z0, b.z1 - p.z], i = out.indexOf(Math.min(...out))
    if (i === 0) p.x = b.x0 - R
    else if (i === 1) p.x = b.x1 + R
    else if (i === 2) p.z = b.z0 - R
    else p.z = b.z1 + R
  }
  for (const c of posts) {
    const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), m = c.r + R * 0.8
    if (d < m && d > 1e-5) { p.x = c.x + (dx / d) * m; p.z = c.z + (dz / d) * m }
  }
}
