import * as THREE from 'three'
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
  constructor(private scene: THREE.Scene) {
    scene.add(new THREE.HemisphereLight(0xbfd6e6, 0x2a2622, 0.42))
    for (let i = 0; i < POINTS; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 10, 2)
      scene.add(light)
      this.slots.push({ light, lamp: null, level: 0 })
    }
    const spot = new THREE.SpotLight(0xffffff, 0, 16, 1.15, 0.9, 2)
    spot.shadow.bias = -0.0004
    spot.shadow.normalBias = 0.03
    spot.shadow.camera.near = 0.3
    scene.add(spot, spot.target)
    this.key = { light: spot, lamp: null, level: 0 }
  }
  /** Shadows are drawn again 25 times a second, or at once when their lamp changes. Between that, frames get cheaper. */
  shadowsDue(dt: number): boolean {
    this.stale += dt
    if (this.stale < 0.038) return false
    this.stale = 0
    return true
  }
  setShadow(size: number) {
    this.stale = 9
    const s = this.key.light as THREE.SpotLight
    s.castShadow = size > 0
    s.shadow.mapSize.set(size || 1024, size || 1024)
    s.shadow.map?.dispose()
    s.shadow.map = null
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
    l.color.copy(a.color)
    l.distance = a.reach
    const spot = l instanceof THREE.SpotLight
    if (spot) { l.target.position.set(a.pos.x, a.pos.y - 5, a.pos.z); l.target.updateMatrixWorld() }
    l.intensity = a.power * (spot ? 2.1 : a.key ? 0.8 : 1) * s.level * (a.flicker?.() ?? 1)
  }
  /** Forget all lamps, for example after a jump to another room. */
  reset() { for (const s of [...this.slots, this.key]) { s.lamp = null; s.level = 0 } this.scene.updateMatrixWorld() }
}
