// Keeps the time on a parkour course, remembers checkpoints and shows where a jump will end.
import * as THREE from 'three'
import type { Sound } from './audio'
import type { PadKind } from './plan/course'
import type { World } from './plan/motion'
import { place } from './plan/ship'
import type { Player } from './player'
import type { Shaft } from './ship/shaft'
import type { UI } from './ui'

/** The number changes when courses do, because old times do not compare. */
const KEY = 'k83ds-times-2'
export const clock = (s: number) => `${Math.floor(s / 60)}:${(s % 60 < 10 ? '0' : '') + (Math.floor(s * 10) / 10 % 60).toFixed(1)}`

/** What is new on a course, told at its start. */
const IDEAS: [PadKind, string, string][] = [
  ['wheel', 'Space', 'Ride the arms of a wheel, and leave on the far side'], ['cannon', 'Space', 'Launchers throw you to the next platform by themselves'],
  ['ice', 'S', 'Ice is slippery. Walk back a little to stop'], ['belt', 'Shift', 'Belts carry you along or slow you down'],
  ['vent', 'W', 'Let the air lift you, then leave at the top'], ['crumble', 'Shift', 'Stones with glowing cracks fall soon after you land'],
]

export class Run {
  /** The course the player started or has just finished. */
  shaft: Shaft | null = null
  private state: 'ready' | 'running' | 'done' = 'ready'
  private reached = 0
  private time = 0
  private falls = 0
  private jumps = 0
  /** The platform the player stood on last. */
  private last = 0
  private beat = 0
  private times: Record<string, number>
  private ring: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>

  constructor(scene: THREE.Scene, private player: Player, private ui: UI, private sound: Sound, private id: (ns: string) => string) {
    try { this.times = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, number> } catch { this.times = {} }
    const g = new THREE.RingGeometry(0.2, 0.27, 32)
    g.rotateX(-Math.PI / 2)
    this.ring = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.6, 1.6), transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }))
    this.ring.visible = false
    scene.add(this.ring)
    const fall = player.onFall
    player.onFall = () => { this.falls++; fall() }
  }

  best(ns: string): string | null { const t = this.times[this.id(ns)]; return t ? clock(t) : null }

  /** Where a fall on this course ends. */
  abyss(here: Shaft) { return here.abyss(here === this.shaft ? this.last : 0, this.player.body) }
  /** `beat` is the time that platforms go by. */
  update(dt: number, here: Shaft | null, w: World, beat: number) {
    this.beat = beat
    const { body } = this.player, spot = here && !body.grounded ? body.landing(w) : null
    this.ring.visible = !!spot
    if (spot) this.ring.position.set(spot.x, spot.y + 0.03, spot.z)
    const pad = here?.padOf(body.on) ?? null, last = here ? here.course.pads.length - 1 : 0
    if (here && body.bounced && pad !== null) here.spring(pad)
    if (here && pad !== null && body.on) { this.last = pad; if (body.grounded && here.step(pad, this.beat)) this.sound.crack() }
    if (here && pad === 0 && body.grounded) this.begin(here)
    if (this.shaft && here === this.shaft && this.state !== 'done') {
      if (this.state === 'ready' && here.local(this.player.pos.x, this.player.pos.z).v > here.course.pads[0].v + here.course.pads[0].hv) this.state = 'running'
      if (this.state === 'running') this.time += dt
      if (body.grounded && pad !== null) {
        if (pad > 0) this.jumps++
        if (pad === last && this.state === 'running') this.finish()
        else if (pad > this.reached && here.checkpoint(pad)) { this.reached = pad; this.anchor(); here.light(pad); this.sound.checkpoint(); this.ui.shout('Checkpoint') }
      }
    }
    // A long leap can end on the deck behind the last ledge. That is an arrival too.
    if (this.shaft && this.state === 'running' && body.grounded && body.feet === 0) {
      const { len } = this.shaft.course, { u, v } = this.shaft.local(this.player.pos.x, this.player.pos.z)
      if (Math.abs(u) < 4 && v >= len && v < len + 8) this.finish()
    }
    const best = this.shaft && this.best(this.shaft.course.ns)
    this.ui.setRun(this.shaft && here === this.shaft && this.state !== 'done' ? { time: clock(this.time), note: best ? `Best ${best}` : `To ${this.shaft.course.ns}` } : null)
  }

  /** What to press, for somebody who stands at the start for the first time. */
hint() {
    const s = this.shaft
    if (!s || this.state !== 'ready' || this.jumps) return null
    if (Object.keys(this.times).length === 0) return { key: 'Shift', text: 'Hold to run, then jump with Space at the edge' }
    if (this.best(s.course.ns)) return null
    const pads = s.course.pads, idea = IDEAS.find(([kind]) => pads.some(p => p.kind === kind)) ?? (pads.some(p => p.flow) ? (['', 'Shift', 'Keep running where platforms have an amber frame. They fall soon after you land'] as const) : undefined)
    return s.course.gravity ? { key: 'Space', text: 'Gravity is weak here, so a jump carries you far' } : idea ? { key: idea[1], text: idea[2] } : null
  }

  private begin(s: Shaft) {
    if (this.shaft !== s || this.state !== 'ready') { this.shaft = s; this.state = 'ready'; s.light(0) }
    this.reached = this.time = this.falls = 0
    this.anchor()
  }
  private anchor() {
    if (!this.shaft) return
    const p = this.shaft.spot(this.reached)
    this.player.safe = { x: p.x, z: p.z, feet: p.feet, yaw: this.shaft.heading(this.reached) }
  }
  private finish() {
    const { ns } = this.shaft!.course, id = this.id(ns), old = this.times[id], t = this.time
    this.state = 'done'
    if (!old || t < old) { this.times[id] = t; localStorage.setItem(KEY, JSON.stringify(this.times)) }
    this.sound.finish()
    this.ui.shout(`${ns} reached`, `${clock(t)}, ${this.falls ? `${this.falls} ${this.falls === 1 ? 'fall' : 'falls'}` : 'no falls'}${old && t < old ? ', new best time' : old ? `, best ${clock(old)}` : ''}. Press R to run it again.`)
  }
  restart() {
    const s = this.shaft
    if (!s) return
    this.last = 0
    this.state = 'ready'
    this.begin(s)
    this.player.rescue()
  }
  /** The player went somewhere else. */
  leave() { this.shaft = null; this.state = 'ready'; this.ring.visible = false; this.ui.setRun(null) }
  /** The course was built again, maybe in another place. */
  shift(from: Shaft, to: Shaft) {
    const { pos } = this.player, { u, v } = from.local(pos.x, pos.z), p = place(to.frame, u, v)
    pos.x = p.x
    pos.z = p.z
    this.player.yaw += to.frame.ry - from.frame.ry
    if (this.shaft === from) { this.shaft = to; this.anchor(); to.light(this.reached) }
  }
}
