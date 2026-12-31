import * as THREE from 'three'
import { ABYSS, Body, type World } from './plan/motion'

const EYE = 1.68, EYE_LOW = 0.82

/** Keys, mouse and camera around the body that `plan/motion.ts` moves. */
export class Player {
  /** The place on the deck. How high the feet are above it is `body.feet`. */
  readonly pos = new THREE.Vector3()
  readonly body = new Body(this.pos)
  yaw = 0
  pitch = 0
  sensitivity = 1
  enabled = false
  /** Where a fall ends: the last place with solid deck all around, or the last checkpoint. */
  safe: { x: number; z: number; feet: number; yaw: number | null } = { x: 0, z: 0, feet: 0, yaw: null }
  onStep: (running: boolean) => void = () => {}
  onJump: () => void = () => {}
  onBounce: () => void = () => {}
  onLaunch: () => void = () => {}
  onLift: () => void = () => {}
  onLand: (hard: number) => void = () => {}
  onFall: () => void = () => {}
  private keys = new Set<string>()
  private press = false
  private stride = 0
  private bob = 0
  private lag = 0
  private falling = false

  constructor(private camera: THREE.PerspectiveCamera, canvas: HTMLElement) {
    camera.rotation.order = 'YXZ'
    addEventListener('keydown', e => {
      if (this.enabled && e.code === 'Space') e.preventDefault()
      if (e.repeat) return
      this.keys.add(e.code)
      if (e.code === 'Space') this.press = true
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

  /** Puts the player at `pos`, standing. */
  stand(feet = 0) { this.body.stand(feet); this.lag = 0; this.falling = false; this.save(null) }
  /** A fall leads back here from now on. */
  save(yaw: number | null, x = this.pos.x, z = this.pos.z) { this.safe = { x, z, feet: this.body.feet, yaw } }
  /** Back to the last safe place. */
  rescue() {
    const { x, z, feet, yaw } = this.safe
    this.pos.x = x
    this.pos.z = z
    if (yaw !== null) { this.yaw = yaw; this.pitch = -0.12 }
    this.body.stand(feet)
    this.lag = 0
    this.falling = false
  }

  /** Metres a second, up and down included. */
  get speed() { return Math.hypot(this.body.vx, this.body.vy, this.body.vz) }

  update(dt: number, w: World) {
    const k = (...c: string[]) => (this.enabled && c.some(x => this.keys.has(x)) ? 1 : 0), b = this.body, x0 = this.pos.x, z0 = this.pos.z
    const run = k('ShiftLeft', 'ShiftRight') === 1 && b.low < 0.5, carried = b.grounded ? b.on : null, lifted = b.draft
    b.step(dt, { f: k('KeyW', 'ArrowUp') - k('KeyS', 'ArrowDown'), s: k('KeyD', 'ArrowRight') - k('KeyA', 'ArrowLeft'), yaw: this.yaw, run, jump: k('Space') === 1, press: this.enabled && this.press, creep: k('KeyC') === 1 }, w)
    this.press = false
    if (b.jumped) this.onJump()
    if (b.hit) { this.onLand(Math.min(1, b.hit / 9)); this.lag = -Math.min(0.2, b.hit * 0.028) }
    if (b.bounced) (b.flung ? this.onLaunch : this.onBounce)()
    if (b.draft && !lifted) this.onLift()
    if (b.climbed > 0) this.lag -= b.climbed // the eye follows a step up smoothly
    if (b.grounded && b.feet === 0 && !w.gaps.some(g => near(g, this.pos))) this.save(null)
    if (b.feet < (w.abyss ?? ABYSS) && !this.falling) { this.falling = true; this.onFall() }

    const moved = Math.hypot(this.pos.x - x0 - (carried?.dx ?? 0), this.pos.z - z0 - (carried?.dz ?? 0)), speed = dt > 0 ? moved / dt : 0, creep = b.low > 0.5, pace = run ? 2.3 : creep ? 1.0 : 1.55
    if (b.grounded) this.stride += moved
    if (this.stride > pace) { this.stride = 0; this.onStep(run) }
    this.bob += ((b.grounded ? Math.min(1, speed / 4) : 0) - this.bob) * (1 - Math.exp(-dt * 11))
    this.lag *= Math.exp(-dt * 11)
    this.look((this.stride / pace) * Math.PI)
  }
  private look(phase: number) {
    const low = this.body.low, bend = low * low * (3 - 2 * low)
    this.camera.position.set(this.pos.x, this.pos.y + this.body.feet + this.lag + EYE + (EYE_LOW - EYE) * bend - Math.sin(phase) * 0.035 * this.bob, this.pos.z)
    this.camera.rotation.set(this.pitch, this.yaw, 0)
  }
}

const near = (g: { x: number; z: number; ry: number; hx: number; hz: number }, p: { x: number; z: number }) => {
  const c = Math.cos(g.ry), s = Math.sin(g.ry), dx = p.x - g.x, dz = p.z - g.z
  return Math.abs(dx * c - dz * s) < g.hx + 0.5 && Math.abs(dx * s + dz * c) < g.hz + 0.5
}
