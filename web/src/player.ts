import * as THREE from 'three'
import { unplace } from './plan/measure'
import type { Box } from './ship/cell'

const R = 0.32, EYE = 1.68, EYE_LOW = 0.82, HEIGHT = 1.8, HEIGHT_LOW = 1.0
/** What a foot climbs without a jump. */
const STEP = 0.3
// A jump rises 0.8 m and lasts 0.8 s: enough for every obstacle at walking speed, and low enough for the doors.
const GRAVITY = 10, JUMP = 4
type Post = { x: number; z: number; r: number }

/** Walking, jumping, creeping, looking and collision with walls. */
export class Player {
  /** The place on the deck. How high the feet are above it is `feet`. */
  readonly pos = new THREE.Vector3()
  yaw = 0
  pitch = 0
  sensitivity = 1
  enabled = false
  feet = 0
  grounded = true
  /** 0 upright, 1 creeping. */
  low = 0
  /** The last place with solid deck all around. */
  readonly safe = new THREE.Vector3()
  onStep: (running: boolean) => void = () => {}
  onJump: () => void = () => {}
  onLand: (hard: number) => void = () => {}
  onFall: () => void = () => {}
  private vel = new THREE.Vector3()
  private keys = new Set<string>()
  private stride = 0
  private bob = 0
  private air = 0
  private lag = 0
  private jumped = false
  private falling = false

  constructor(private camera: THREE.PerspectiveCamera, canvas: HTMLElement) {
    camera.rotation.order = 'YXZ'
    addEventListener('keydown', e => {
      if (this.enabled && e.code === 'Space') e.preventDefault()
      if (!e.repeat) this.keys.add(e.code)
    })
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

  /** Puts the player on the deck at `pos`. */
  stand() { this.feet = this.lag = this.air = 0; this.vel.set(0, 0, 0); this.grounded = true; this.falling = this.jumped = false; this.safe.copy(this.pos) }

  update(dt: number, walls: Box[], posts: Post[], gaps: Box[], roof: number) {
    const k = (...c: string[]) => (this.enabled && c.some(x => this.keys.has(x)) ? 1 : 0)
    const f = k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown'), s = k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft')
    // Stay low for as long as something is overhead.
    const creep = k('KeyC') === 1 || (this.low > 0.05 && headroom(this.pos, walls, this.feet, roof) < this.feet + HEIGHT)
    this.low += Math.sign((creep ? 1 : 0) - this.low) * Math.min(Math.abs((creep ? 1 : 0) - this.low), dt * 6)
    const height = creep ? HEIGHT_LOW : HEIGHT
    const run = !creep && k('ShiftLeft', 'ShiftRight') === 1, top = creep ? 1.9 : run ? 8 : 4, l = Math.hypot(f, s) || 1
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw), ease = 1 - Math.exp(-dt * (this.grounded ? 11 : 4))
    this.vel.x += (((-sin * f + cos * s) / l) * top - this.vel.x) * ease
    this.vel.z += (((-cos * f - sin * s) / l) * top - this.vel.z) * ease

    const x0 = this.pos.x, z0 = this.pos.z, n = Math.max(1, Math.ceil((Math.hypot(this.vel.x, this.vel.z) * dt) / 0.15))
    const step = this.grounded ? STEP : 0.12, solid = walls.filter(b => b.y1 > this.feet + step && b.y0 < this.feet + height)
    const pit = this.feet < -0.3 ? gaps.find(g => inside(g, this.pos, 0.3)) : undefined
    for (let i = 0; i < n; i++) {
      this.pos.x += (this.vel.x * dt) / n
      this.pos.z += (this.vel.z * dt) / n
      if (pit) keepIn(this.pos, pit)
      collide(this.pos, solid, posts)
    }

    // up and down
    let ground = gaps.some(g => inside(g, this.pos)) ? -Infinity : 0
    for (const b of walls) if (b.y1 <= this.feet + step + 1e-3 && b.y1 > ground && inside(b, this.pos, 0.18)) ground = b.y1
    if (this.feet < -0.3) ground = -Infinity
    if (this.grounded && this.feet > ground + 0.02) this.grounded = false
    this.air = this.grounded ? 0 : this.air + dt
    if (k('Space') && !this.jumped && !creep && this.air < 0.12 && this.feet > -0.3) { this.vel.y = JUMP; this.jumped = true; this.grounded = false; this.onJump() }
    if (this.grounded) {
      if (ground > this.feet) this.lag -= ground - this.feet // the eye follows a step up smoothly
      this.feet = ground
      this.vel.y = 0
    } else {
      // The mean of old and new speed keeps the height of a jump the same at every frame rate.
      this.feet += (this.vel.y - (GRAVITY * dt) / 2) * dt
      this.vel.y -= GRAVITY * dt
      const lid = headroom(this.pos, walls, this.feet, roof) - height
      if (this.feet > lid && this.vel.y > 0) { this.feet = Math.max(ground, lid); this.vel.y = 0 }
      if (this.feet <= ground && this.vel.y <= 0) {
        this.onLand(Math.min(1, -this.vel.y / 6))
        this.lag = Math.max(-0.22, this.vel.y * 0.03)
        this.feet = ground
        this.vel.y = 0
        this.grounded = true
        this.jumped = false
      }
    }
    if (this.grounded && this.feet === 0 && !gaps.some(g => inside(g, this.pos, 0.5))) this.safe.copy(this.pos)
    if (this.feet < -3.2 && !this.falling) { this.falling = true; this.onFall() }

    const moved = Math.hypot(this.pos.x - x0, this.pos.z - z0), speed = dt > 0 ? moved / dt : 0, pace = run ? 2.3 : creep ? 1.0 : 1.55
    if (this.grounded) this.stride += moved
    if (this.stride > pace) { this.stride = 0; this.onStep(run) }
    this.bob += ((this.grounded ? Math.min(1, speed / 4) : 0) - this.bob) * (1 - Math.exp(-dt * 11))
    this.lag *= Math.exp(-dt * 11)
    const phase = (this.stride / pace) * Math.PI, bend = this.low * this.low * (3 - 2 * this.low)
    this.camera.position.set(this.pos.x, this.pos.y + this.feet + this.lag + EYE + (EYE_LOW - EYE) * bend - Math.sin(phase) * 0.035 * this.bob, this.pos.z)
    this.camera.rotation.set(this.pitch, this.yaw, 0)
  }
}

const local = (b: Box, p: { x: number; z: number }) => unplace({ x: b.x, y: 0, z: b.z, ry: b.ry }, p.x, p.z)
function inside(b: Box, p: { x: number; z: number }, margin = 0) {
  const { u, v } = local(b, p)
  return Math.abs(u) < b.hx + margin && Math.abs(v) < b.hz + margin
}
function put(b: Box, p: { x: number; z: number }, u: number, v: number) {
  const c = Math.cos(b.ry), s = Math.sin(b.ry)
  p.x = b.x + u * c + v * s
  p.z = b.z - u * s + v * c
}
/** Someone who falls into a gap must not end up inside its walls. */
function keepIn(p: { x: number; z: number }, b: Box) {
  const { u, v } = local(b, p), a = b.hx - R, c = b.hz - R
  put(b, p, Math.max(-a, Math.min(a, u)), Math.max(-c, Math.min(c, v)))
}
/** Height of the lowest thing above the feet. */
function headroom(p: { x: number; z: number }, walls: Box[], feet: number, roof: number) {
  let h = roof
  for (const b of walls) if (b.y0 > feet + 0.5 && b.y0 < h && inside(b, p, R * 0.9)) h = b.y0
  return h
}

export function collide(p: { x: number; z: number }, walls: Box[], posts: Post[]) {
  for (const b of walls) {
    const { u, v } = local(b, p), cu = Math.max(-b.hx, Math.min(b.hx, u)), cv = Math.max(-b.hz, Math.min(b.hz, v)), du = u - cu, dv = v - cv, d = Math.hypot(du, dv)
    if (d >= R) continue
    if (d > 1e-5) { put(b, p, cu + (du / d) * R, cv + (dv / d) * R); continue }
    // Inside the box: leave by the shortest way.
    if (b.hx - Math.abs(u) < b.hz - Math.abs(v)) put(b, p, (u < 0 ? -1 : 1) * (b.hx + R), v)
    else put(b, p, u, (v < 0 ? -1 : 1) * (b.hz + R))
  }
  for (const c of posts) {
    const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), m = c.r + R * 0.8
    if (d < m && d > 1e-5) { p.x = c.x + (dx / d) * m; p.z = c.z + (dz / d) * m }
  }
}
