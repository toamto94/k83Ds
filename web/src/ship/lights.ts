import * as THREE from 'three'
import type { Sun } from '../gfx/air'
import type { Lamp } from './cell'

const POINTS = 8
interface Slot { light: THREE.PointLight | THREE.SpotLight; lamp: Lamp | null; level: number }

/**
 * A ship has hundreds of lamps, but a pixel should pay for only a few. A fixed
 * set of real lights moves between the lamps that matter most, fading out and
 * in. Their number never changes, so shaders are never compiled again.
 */
export class Lights {
  private slots: Slot[] = []
  private key: Slot
  private stale = 9
  /** Sunlight, where there are windows or holes. */
  readonly sun = new THREE.DirectionalLight(0xffffff, 0)
  readonly way = new THREE.Vector3(0, -1, 0)
  private sunny: Sun | null = null
  constructor(private scene: THREE.Scene) {
    scene.add(new THREE.HemisphereLight(0xbfd6e6, 0x2a2622, 0.13))
    for (let i = 0; i < POINTS; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 10, 2)
      scene.add(light)
      this.slots.push({ light, lamp: null, level: 0 })
    }
    const spot = new THREE.SpotLight(0xffffff, 0, 16, 1, 1, 2)
    spot.shadow.bias = -0.0004
    spot.shadow.normalBias = 0.03
    spot.shadow.camera.near = 0.3
    scene.add(spot, spot.target)
    this.key = { light: spot, lamp: null, level: 0 }
    const { shadow } = this.sun
    shadow.bias = -0.0005
    shadow.normalBias = 0.04
    shadow.camera.near = 1
    shadow.camera.far = 260
    scene.add(this.sun, this.sun.target)
  }
  /** Shadows are drawn again 25 times a second, or at once when their lamp changes. Between that, frames get cheaper. */
  shadowsDue(dt: number): boolean {
    this.stale += dt
    if (this.stale < 0.038) return false
    this.stale = 0
    return true
  }
  setShadow({ shadow, sun }: { shadow: number; sun: number }) {
    this.stale = 9
    for (const [s, size] of [[this.key.light as THREE.SpotLight, shadow], [this.sun, sun]] as const) {
      s.castShadow = size > 0
      s.shadow.mapSize.set(size || 1024, size || 1024)
      s.shadow.map?.dispose()
      s.shadow.map = null
    }
  }
  get all() { return [...this.slots, this.key] }
  get air() { return this.sunny?.air }
  /** Sunlight follows the player. It fades when the place changes, because its direction does. */
  shine(dt: number, eye: THREE.Vector3, want: Sun | null) {
    const l = this.sun
    if (want !== this.sunny) {
      l.intensity = Math.max(0, l.intensity - dt * 4 * (this.sunny?.power ?? 1))
      if (l.intensity > 0) return
      this.sunny = want
      this.stale = 9
    }
    const s = this.sunny
    l.shadow.autoUpdate = !!s
    if (!s) return
    const power = s.power * SUN
    l.intensity = Math.min(power, l.intensity + dt * 3 * power)
    l.color.copy(s.color)
    this.way.copy(s.way).normalize()
    const c = l.shadow.camera, texel = (2 * s.reach) / l.shadow.mapSize.x
    if (c.right !== s.reach) { c.left = c.bottom = -s.reach; c.right = c.top = s.reach; c.updateProjectionMatrix() }
    // The light moves in whole pixels of its shadow map, so that edges do not crawl.
    look.lookAt(zero, this.way, up)
    turn.setFromRotationMatrix(look)
    at.copy(eye).applyQuaternion(turn.clone().invert())
    at.x = Math.round(at.x / texel) * texel
    at.y = Math.round(at.y / texel) * texel
    at.applyQuaternion(turn)
    l.target.position.copy(at)
    l.position.copy(at).addScaledVector(this.way, -130)
    l.target.updateMatrixWorld()
  }

  update(dt: number, eye: THREE.Vector3, forward: THREE.Vector3, lamps: Lamp[]) {
    const ahead = eye.clone().addScaledVector(forward, 2.2)
    const score = (l: Lamp) => { const d = l.pos.distanceToSquared(ahead); return (l.power * (l.key ? 1 : 2.5)) / (3 + d) }
    const ranked = lamps.map(l => ({ l, s: score(l) })).sort((a, b) => b.s - a.s)
    const keys = ranked.filter(r => r.l.key)
    // The shadow light stays with its lamp until another one is clearly better.
    const cur = this.key.lamp && ranked.find(r => r.l === this.key.lamp), best = keys[0]
    const wantKey = best && (!cur || best.s > cur.s * 1.5) ? best.l : (cur?.l ?? null)
    this.run(this.key, wantKey, dt)
    const want = new Set(ranked.filter(r => r.l !== this.key.lamp).slice(0, POINTS).map(r => r.l))
    for (const s of this.slots) if (s.lamp && want.has(s.lamp)) want.delete(s.lamp)
    const chosen = new Set(ranked.filter(r => r.l !== this.key.lamp).slice(0, POINTS).map(r => r.l)), waiting = [...want]
    for (const s of this.slots) this.run(s, s.lamp && chosen.has(s.lamp) ? s.lamp : (waiting.shift() ?? null), dt)
  }
  private run(s: Slot, want: Lamp | null, dt: number) {
    if (s.lamp !== want) {
      s.level = Math.max(0, s.level - dt * 4)
      if (s.level === 0) { s.lamp = want; if (s === this.key) this.stale = 9 }
    } else s.level = Math.min(1, s.level + dt * 4)
    const l = s.light, a = s.lamp
    if (!a) { l.intensity = 0; return }
    if (s === this.key && l.position.distanceToSquared(a.pos) > 1e-8) this.stale = 9
    l.position.copy(a.pos)
    // Too close to the ceiling, a lamp would burn a white spot into it.
    if (s !== this.key && a.key) l.position.y -= 0.9
    l.color.copy(a.color)
    l.distance = a.reach
    const spot = l instanceof THREE.SpotLight
    if (spot) { l.target.position.set(a.pos.x, a.pos.y - 5, a.pos.z); l.target.updateMatrixWorld() }
    l.intensity = a.power * (spot ? 1.35 : a.key ? 0.42 : 0.62) * s.level * (a.flicker?.() ?? 1)
  }
  /** Forget all lamps, for example after a jump to another room. */
  reset() { for (const s of [...this.slots, this.key]) { s.lamp = null; s.level = 0 } this.sun.intensity = 0; this.sunny = null; this.stale = 9; this.scene.updateMatrixWorld() }
}
/** The sun is a low one: bright enough for shadows, never glaring. */
const SUN = 0.5
const look = new THREE.Matrix4(), turn = new THREE.Quaternion(), at = new THREE.Vector3(), zero = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0)
