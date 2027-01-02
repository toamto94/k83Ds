import * as THREE from 'three'
import { act, actionsFor, canAct, type Action } from './actions'
import { Sound } from './audio'
import { controlPlanePart, type Store } from './data/store'
import { describe, label } from './describe'
import { makeSky, Motes, Puff } from './gfx/effects'
import { NEAR } from './gfx/kit'
import { Sites } from './gfx/sites'
import { makeEnvironment, Materials } from './gfx/materials'
import { Probe } from './gfx/probe'
import { Pipeline, type Quality } from './gfx/pipeline'
import { DOOR, LIFT, LOWER_Y, place, POWER, roomKey, ShipPlan, unplace, WALL, CORRIDOR_W } from './plan/ship'
import { BEAT } from './plan/course'
import { Player } from './player'
import type { Cell, Target } from './ship/cell'
import { Door } from './ship/door'
import { Bridge, ControlDeck, Corridor, Lift, PowerHall } from './ship/halls'
import { Lights } from './ship/lights'
import { HEALTH_COLOR, PLAIN, VIBE } from './ship/look'
import { Room } from './ship/room'
import { Run } from './run'
import type { Surface } from './sound/synth'
import { UI, type MapRoom, type Settings } from './ui'

const GAP_X = CORRIDOR_W / 2 + WALL / 2
const FOG = 0.011
const HAZE = { glow: 0.0013 }
const DOWNGRADE: Record<Quality, Quality> = { ultra: 'high', high: 'medium', medium: 'low', low: 'low' }

export class Game {
  readonly scene = new THREE.Scene()
  private fog = new THREE.FogExp2(0x0b1116, FOG)
  readonly camera = new THREE.PerspectiveCamera(68, 1, 0.06, 400)
  readonly pipeline: Pipeline
  readonly mats: Materials
  readonly player: Player
  readonly sound = new Sound()
  readonly plan = new ShipPlan()
  readonly ui: UI
  private lights: Lights
  private bridge: Bridge
  private lower: ControlDeck
  private lift: Lift
  private corridor!: Corridor
  private power!: PowerHall
  private rooms = new Map<string, Room>()
  private doors: Door[] = []
  private mainDoor!: Door
  private lowerDoor!: Door
  private here!: Cell
  private aim: Target | null = null
  private open: string | null = null
  /** The action that waits for the player's yes, and whether one is on its way. */
  private asking: Action | null = null
  private acting = false
  private broken: Set<string> | null = null
  private playing = false
  private crept = false
  readonly sites = new Sites(document.getElementById('sites')!)
  private clock = 0
  readonly run: Run
  private motes: Motes
  private probe: Probe
  private puff: Puff
  /** The time that platforms go by. */
  private beat = 0
  private slow = { t: 0, n: 0 }
  private rate = { t: 0, n: 0, worst: 0 }
  private built = ''

  constructor(private canvas: HTMLCanvasElement, root: HTMLElement, private store: Store, private settings: Settings) {
    this.pipeline = new Pipeline(canvas, this.scene, this.camera)
    const r = this.pipeline.renderer
    this.mats = new Materials(Math.min(8, r.capabilities.getMaxAnisotropy()))
    this.scene.environmentIntensity = 0.78
    this.probe = new Probe(r, this.scene, ...makeEnvironment(r))
    this.scene.background = makeSky(r)
    this.scene.fog = this.fog
    this.lights = new Lights(this.scene)
    this.motes = new Motes(this.mats.time, this.pipeline.pointScale)
    this.puff = new Puff(this.pipeline.pointScale)
    this.motes.points.layers.set(NEAR)
    this.scene.add(this.motes.points, this.puff.points)
    this.player = new Player(this.camera, canvas)
    this.player.onStep = run => this.sound.step(run, this.surface())
    this.player.onJump = () => this.sound.jump()
    this.player.onLand = hard => { this.sound.land(hard, this.surface()); if (hard > 0.3) this.puff.at(this.player.pos, this.player.body.feet, hard, 0xb8c0c6) }
    this.player.onFall = () => { this.sound.fall(); void this.ui.blink(() => { this.player.rescue() }) }
    this.player.onBounce = () => { this.sound.bounce(); this.puff.at(this.player.pos, this.player.body.feet, 1.3, 0xe9b8ff) }
    this.player.onLaunch = () => this.sound.launch()
    this.player.onLift = () => this.sound.lift()
    this.bridge = new Bridge(this.mats)
    this.lower = new ControlDeck(this.mats)
    this.lift = new Lift(this.mats)
    this.scene.add(this.bridge.group, this.lower.group, this.lift.group)
    this.here = this.bridge
    this.player.pos.copy(this.bridge.world(-3.1, 0, 3.4))
    this.player.stand()
    this.player.yaw = 0.85
    this.player.pitch = -0.04
    this.ui = new UI(root, { play: () => this.play(), travel: id => void this.travel(id), closeMap: () => this.closeMap(), closeSite: () => this.closeSite(), settings: s => this.apply(s) }, settings)
    this.run = new Run(this.scene, this.player, this.ui, this.sound, ns => `${store.cluster?.name ?? ''}/${ns}`)
    this.apply(settings, true)
    store.onChange(() => this.sync())
    addEventListener('resize', () => this.pipeline.resize())
    addEventListener('keydown', e => this.key(e))
    canvas.addEventListener('click', () => this.click())
    document.addEventListener('pointerlockchange', () => { if (document.pointerLockElement !== canvas && this.playing && !this.ui.mapOpen && !this.sites.using) this.pause() })
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.sound.suspend(); else if (this.playing) this.sound.start() })
  }

  // ---------------------------------------------------------------- cluster

  private sync() {
    const rebuilt = this.plan.update(this.store) || !this.corridor, powerKey = this.plan.nodes.join() + this.plan.powerDepth
    if (rebuilt || this.built !== powerKey) this.build(powerKey)
    this.corridor.refresh(this.plan.nodes)
    this.power.refresh(this.store, this.plan)
    this.bridge.refresh(this.store, this.plan)
    this.lower.refresh(this.store)
    for (const r of this.rooms.values()) r.refresh(this.store, this.plan.nodes)
    this.corridor.subtitle = `${this.store.data.namespaces.size} rooms`

    const broken = new Set([...this.store.data.pods].filter(([, p]) => p.health === 'failing').map(([id]) => id))
    if (this.broken) for (const id of broken) if (!this.broken.has(id)) {
      const p = this.store.data.pods.get(id)!
      this.ui.toast(`${p.name} in ${p.ns}: ${p.status}`)
      this.sound.alarm()
    }
    // A pod that crashes in a loop runs for a moment between crashes. Remember it, so that it raises one alarm.
    this.broken = new Set([...broken, ...[...(this.broken ?? [])].filter(id => this.store.data.pods.has(id) && (this.store.data.pods.get(id)!.restarts > 0))])
    if (this.open) this.showCard(this.open)
    this.ui.setActing(canAct(this.store))
    this.ui.ready()
  }

  private build(powerKey: string) {
    // Remember where in the room the player stands, in case the room moves.
    const inside = this.here instanceof Room ? { ns: this.here.plan.ns, tier: this.here.plan.tier, ...unplace(this.here.frame, this.player.pos.x, this.player.pos.z), ry: this.here.frame.ry } : null
    for (const [ns, r] of this.rooms) {
      const p = this.plan.rooms.find(x => x.ns === ns)
      const key = p && roomKey(p)
      if (key !== r.group.userData.key) { r.dispose(); this.rooms.delete(ns) }
    }
    for (const p of this.plan.rooms) if (!this.rooms.has(p.ns)) {
      const r = new Room({ ...p }, this.mats, this.pipeline.pointScale)
      r.group.userData.key = roomKey(p)
      this.rooms.set(p.ns, r)
      this.scene.add(r.group)
    }
    const old = this.corridor as Corridor | undefined
    this.corridor = new Corridor(this.plan.path, this.mats, old?.shafts)
    const shaft = this.here === old && old ? old.shaftAt(this.player.pos.x, this.player.pos.z) : null
    for (const r of this.rooms.values()) this.corridor.attach(r.outside)
    old?.dispose()
    this.scene.add(this.corridor.group)
    if (this.built !== powerKey) {
      const was = this.power as PowerHall | undefined
      this.power = new PowerHall(this.plan, this.mats)
      was?.dispose()
      this.scene.add(this.power.group)
      if (this.here === was) this.here = this.power
      this.built = powerKey
    }
    if (old && this.here === old) {
      this.here = this.corridor
      // Whoever is on a course stays on it, even if the course moves.
      const same = shaft && this.corridor.shafts.find(s => s.number === shaft.number && s.course.ns === shaft.course.ns)
      if (same) { if (same !== shaft) this.run.shift(shaft, same) }
      else if (JSON.stringify(old.path) !== JSON.stringify(this.corridor.path)) { Object.assign(this.player.pos, old.carry(this.player.pos.x, this.player.pos.z, this.corridor)); this.player.stand() }
    }

    for (const d of this.doors) d.dispose()
    const door = (a: Cell, b: Cell, x: number, y: number, z: number, ry: number, accent: number) => {
      const d = new Door(this.mats, a, b, new THREE.Vector3(x, y, z), ry, accent)
      d.onMove = o => this.sound.door(o, d.pos)
      this.scene.add(d.group)
      this.doors.push(d)
      return d
    }
    this.doors = []
    if (this.here === this.corridor) this.corridor.prepare(this.player.pos.x, this.player.pos.z, true)
    door(this.corridor, this.bridge, 0, 0, -WALL / 2, 0, 0xd8662a)
    door(this.corridor, this.power, -GAP_X, 0, POWER.z0 + POWER.w / 2, Math.PI / 2, 0xc9a227)
    this.mainDoor = door(this.corridor, this.lift, GAP_X, 0, LIFT.z, Math.PI / 2, 0xd8662a)
    this.lowerDoor = door(this.lift, this.lower, CORRIDOR_W / 2 + WALL * 1.5 + LIFT.size, LOWER_Y, LIFT.z, Math.PI / 2, 0xa8443c)
    for (const r of this.rooms.values()) {
      const p = place(r.frame, 0, -WALL / 2)
      door(this.corridor, r, p.x, 0, p.z, r.frame.ry, r.accent).locked = r.plan.gone
    }

    const r = inside && this.rooms.get(inside.ns)
    if (inside && r) {
      const same = r.plan.tier === inside.tier, p = same ? place(r.frame, inside.u, inside.v) : place(r.frame, 0, 2)
      if (Math.hypot(p.x - this.player.pos.x, p.z - this.player.pos.z) > 0.001) { this.player.pos.set(p.x, 0, p.z); this.player.yaw += r.frame.ry - inside.ry; this.player.stand() }
      this.here = r
    }
    this.scene.updateMatrixWorld(true)
    this.relight()
  }

  // ---------------------------------------------------------------- player

  private play() {
    this.sound.start()
    this.playing = this.player.enabled = true
    this.ui.setPlaying(true)
    this.lock()
  }
  private lock() {
    // Safari returns nothing here; other browsers may refuse shortly after Esc.
    const p = this.canvas.requestPointerLock() as Promise<void> | undefined
    p?.catch(() => { if (this.playing && document.pointerLockElement !== this.canvas) this.pause() })
  }
  private pause() { this.playing = this.player.enabled = false; this.ui.setPlaying(false); this.sound.suspend() }

  private key(e: KeyboardEvent) {
    if (!this.playing || e.repeat) return
    if (this.sites.using) { if (e.code === 'Escape') this.closeSite(); return }
    if (e.code === 'KeyM' || (e.code === 'Escape' && this.ui.mapOpen)) { if (this.ui.mapOpen) this.closeMap(); else this.openMap() }
    if (e.code === 'KeyR' && !this.ui.mapOpen && this.here === this.corridor && this.run.shaft) void this.ui.blink(() => { this.run.restart(); this.relight() })
    if (this.ui.mapOpen) return
    if (e.code === 'KeyE') this.use()
    const n = /^(?:Digit|Numpad)([1-9])$/.exec(e.code)
    if (n && this.open && !this.asking && !this.acting) this.ask(actionsFor(this.store, this.open)[+n[1] - 1])
    if ((e.code === 'Enter' || e.code === 'NumpadEnter') && this.asking) void this.act(this.asking)
  }
  /** A click on a big display opens its site: in the game where that works, otherwise in a new tab. */
  private click() {
    const g = this.playing && document.pointerLockElement === this.canvas && this.aimedIngress()
    if (!g || !g.url) return
    this.sound.click()
    const id = this.aim!.ref.slice(this.aim!.ref.indexOf(':') + 1)
    if (!this.sites.live(id)) { window.open(g.url, '_blank', 'noopener,noreferrer'); return }
    this.showCard(null)
    this.player.enabled = false
    this.sites.use(id)
    this.ui.setSite({ name: g.name, url: g.url })
    document.exitPointerLock()
  }
  private closeSite() {
    this.sites.use(null)
    this.ui.setSite(null)
    this.player.enabled = true
    this.lock()
  }
  private aimedIngress() {
    const ref = this.aim?.ref ?? ''
    return ref.startsWith('ingresses:') ? this.store.data.ingresses.get(ref.slice(10)) : undefined
  }
  private ask(a: Action | undefined) {
    if (!a) return
    this.sound.click()
    this.asking = a
    this.showCard(this.open)
  }
  private async act(a: Action) {
    this.asking = null
    this.showCard(this.open)
    this.sound.click()
    this.acting = true
    const problem = await act(a.request, this.settings.code)
    this.acting = false
    this.ui.toast(problem ?? a.done, !problem)
    if (!problem) this.sound.open()
  }
  private use() {
    if (this.asking) { this.asking = null; this.sound.click(); this.showCard(this.open); return }
    const ref = this.aim?.ref ?? null
    if (ref === 'lift') { this.sound.click(); if (this.lift.at) { this.lift.call(this.lift.at === 'main' ? 'lower' : 'main'); this.sound.liftStart() } return }
    const next = this.open && (!ref || ref === this.open) ? null : ref
    if (next || this.open) this.sound[next ? 'open' : 'click']()
    this.showCard(next)
  }
  private showCard(ref: string | null) {
    const c = ref ? describe(this.store, ref) : null
    const actions = c && ref ? actionsFor(this.store, ref) : []
    // A question about numbers that are no longer true is taken back.
    if (ref !== this.open || !actions.some(x => JSON.stringify(x) === JSON.stringify(this.asking))) this.asking = null
    this.open = c ? ref : null
    this.ui.setCard(c, actions, this.asking)
  }

  private openMap() {
    this.sound.click()
    this.player.enabled = false
    const note = (ns: string) => this.rooms.get(ns)!
    const rooms: MapRoom[] = [
      { id: 'bridge', name: 'Bridge', note: 'Overview', color: '#5fd6ff' },
      { id: 'power', name: 'Power hall', note: this.power.subtitle, color: [...this.store.data.nodes.values()].every(n => n.ready) ? '#5fd6ff' : HEALTH_COLOR.failing },
      { id: 'lower', name: 'Control plane', note: 'Lowest deck', color: this.store.cluster?.apiReady ? '#5fd6ff' : HEALTH_COLOR.failing },
      ...this.plan.rooms.filter(r => !r.gone).map(r => ({ id: `room:${r.ns}`, name: r.ns, note: note(r.ns).subtitle, color: this.colorOf(r.ns) })),
    ]
    this.ui.openMap(this.plan, rooms, { x: this.player.pos.x, z: this.player.pos.z, yaw: this.player.yaw, lower: this.player.pos.y < LOWER_Y / 2, here: this.here.id }, ns => this.run.best(ns))
    document.exitPointerLock()
  }
  private colorOf(ns: string) {
    const h = [...this.store.data.pods.values()].filter(p => p.ns === ns && !controlPlanePart(p)).map(p => p.health)
    return h.includes('failing') ? HEALTH_COLOR.failing : h.includes('degraded') ? HEALTH_COLOR.degraded : h.includes('starting') ? HEALTH_COLOR.starting : h.length ? '#5fd6ff' : '#54656e'
  }
  private closeMap() { this.ui.closeMap(); this.player.enabled = true; this.lock() }
  private async travel(id: string) {
    this.closeMap()
    await this.ui.blink(() => this.goto(id))
  }
  /** Puts the player just inside the door of a cell. */
  goto(id: string, u = 0, v = 1.5, turn = 0) {
    const c = [this.bridge, this.power, this.lower, this.corridor, this.lift, ...this.rooms.values()].find(x => x.id === id)
    if (!c) return
    this.lift.jump(id === 'lower' ? 'lower' : 'main')
    this.run.leave()
    const p = place(c.frame, u, v)
    this.player.pos.set(p.x, c.frame.y, p.z)
    this.player.stand()
    this.player.yaw = c.frame.ry + Math.PI + turn
    this.player.pitch = 0
    this.here = c
    this.corridor.prepare(p.x, p.z, true)
    for (const d of this.doors) d.open = 0
    this.relight()
    this.showCard(null)
  }

  /** After a jump, light starts afresh. */
  private relight() { this.lights.reset(); this.probe.reset(); this.pipeline.air.reset() }

  // ---------------------------------------------------------------- frame

  frame(dt: number) {
    if (!this.corridor) return
    this.showRate(dt)
    dt = Math.min(dt, 0.1)
    this.clock += dt
    this.mats.time.value = this.clock
    const { pos } = this.player

    // lift
    const inLift = this.here === this.lift, wasMoving = this.lift.moving
    if (!inLift && !this.lift.moving && Math.hypot(pos.x - this.lift.frame.x, pos.z - LIFT.z) < 6 && pos.y > LOWER_Y / 2 && this.lift.at === 'lower') this.lift.call('main')
    if (!inLift && !this.lift.moving && pos.y < LOWER_Y / 2 && Math.hypot(pos.x - this.lower.frame.x, pos.z - LIFT.z) < 6 && this.lift.at === 'main') this.lift.call('lower')
    this.mainDoor.locked = this.lift.at !== 'main'
    this.lowerDoor.locked = this.lift.at !== 'lower'
    this.lift.step(dt, this.mainDoor.open > 0 || this.lowerDoor.open > 0)
    if (wasMoving && !this.lift.moving && inLift) this.sound.liftStop()
    if (inLift) pos.y = this.lift.y

    for (const d of this.doors) d.update(dt, pos)
    const cells = this.visible()
    // Courses stand still while the game is paused, and so does whoever is on one.
    const shaft = this.here === this.corridor ? this.corridor.shaftAt(pos.x, pos.z) : null, held = !this.player.enabled && !!shaft
    if (!held && cells.includes(this.corridor)) {
      const before = this.beat
      this.beat += dt
      for (const s of this.corridor.shafts) s.move(this.beat, before)
      if (shaft?.course.pads.some(p => p.kind === 'beat') && Math.floor(before / BEAT.half) !== Math.floor(this.beat / BEAT.half)) this.sound.beat(Math.floor(this.beat / BEAT.half) % 2)
    }
    const walls = cells.flatMap(c => (c === this.corridor ? [...c.walls, ...this.corridor.shafts.flatMap(s => s.solids)] : c.walls))
    for (const d of this.doors) if (d.open < 0.75 && (inLift || Math.abs(d.pos.y - pos.y) < 2)) walls.push(d.box)
    else if (Math.abs(d.pos.y - pos.y) < 2) walls.push({ ...d.box, y0: DOOR.h })
    const world = { walls, posts: cells.flatMap(c => c.posts), gaps: cells.flatMap(c => c.gaps), roof: shaft ? shaft.height - 1 : this.here.roof, ...(shaft ? { gravity: shaft.gravity, drafts: shaft.drafts, abyss: this.run.abyss(shaft) } : {}) }
    if (!held) { this.player.update(dt, world); this.run.update(dt, this.here === this.corridor ? this.corridor.shaftAt(pos.x, pos.z) : null, world, this.beat) }
    // Doorways belong to no cell, so the player stays in the last one until inside the next.
    const now = cells.find(c => c.contains(pos.x, pos.z, -0.05) && (c === this.lift || Math.abs(c.frame.y - pos.y) < 1))
    if (now) { this.here = now; if (now !== this.lift) pos.y = now.frame.y }
    if (shaft) this.ui.setPlace(shaft.title, `The way to ${shaft.course.ns}`)
    else this.ui.setPlace(this.here.title, this.here.subtitle)

    const all = [this.bridge, this.power, this.lower, this.corridor, this.lift, ...this.rooms.values()]
    for (const c of all) c.group.visible = cells.includes(c)
    this.corridor.cull(pos.x, pos.z)
    if (cells.includes(this.corridor)) this.corridor.prepare(pos.x, pos.z)
    this.fog.density += ((shaft?.fog ?? FOG) - this.fog.density) * (1 - Math.exp(-dt * 2))
    for (const d of this.doors) d.group.visible = d.b.group.visible || (d.a.group.visible && (d.a !== this.corridor || this.corridor.shows(d.pos.x, d.pos.z)))
    for (const c of cells) c.update(dt, this.clock)
    if (this.corridor.group.visible) for (const r of this.rooms.values()) r.signal(this.clock)

    this.camera.updateMatrixWorld()
    const forward = new THREE.Vector3(0, 0, -1).transformDirection(this.camera.matrixWorld)
    this.lights.update(dt, this.camera.position, forward, cells.flatMap(c => c.lamps))
    this.lights.shine(dt, this.camera.position, (shaft ? shaft.sun : this.here.sun) ?? null)
    this.pick(forward)
    this.hint()
    const place = this.here instanceof Room ? VIBE[this.here.plan.vibe] : shaft ? VIBE[shaft.course.theme] : PLAIN
    this.motes.set(place.air)
    this.motes.update(dt)
    this.puff.update(dt)
    this.pipeline.setGrade(place.grade)
    this.pipeline.air.set(shaft?.haze ?? HAZE)
    this.pipeline.air.lights(this.lights.all)
    this.pipeline.air.sun(this.lights.sun, this.lights.way, this.lights.air)
    if (this.lights.shadowsDue(dt)) this.pipeline.renderer.shadowMap.needsUpdate = true
    this.probe.update(dt, this.camera.position, shaft ? (shaft.built ? shaft : null) : this.here, this.mats.mirror.mirrorOn)
    this.sound.setMood(this.here instanceof Room ? VIBE[this.here.plan.vibe].mood : shaft ? VIBE[shaft.course.theme].mood : null)
    this.sound.setSong(this.here instanceof Room ? this.here.plan.vibe : shaft ? shaft.course.theme : 'hangar', shaft ? 1 : 0)
    this.sound.setSpace(shaft ? 'shaft' : this.here === this.corridor || this.here === this.lift ? 'cabin' : 'hall')
    this.sound.motion(this.player.speed, !held && !this.player.body.grounded)
    this.sound.update(this.camera, cells.flatMap(c => c.hums))
    const using = this.sites.using, holes = this.sites.update(dt, cells.flatMap(c => c.displays), this.camera)
    // The site can vanish while somebody uses it, for example with its ingress.
    if (using && !this.sites.using) { this.ui.setSite(null); this.pause() }
    this.pipeline.render(dt, this.mats, cells.flatMap(c => c.floors), (this.lift.moving && this.here === this.lift) || (shaft && !shaft.nearDeck(pos.x, pos.z)) ? null : this.here.frame.y, holes)
    this.adapt(dt)
  }

  /** Cells that can be seen: this one, and those behind doors that are not shut. */
  private visible(): Cell[] {
    const out = [this.here]
    for (let i = 0; i < out.length; i++) for (const d of this.doors) {
      if (d.open <= 0) continue
      const next = d.a === out[i] ? d.b : d.b === out[i] ? d.a : null
      if (next && !out.includes(next)) out.push(next)
    }
    return out
  }

  private pick(forward: THREE.Vector3) {
    let best: Target | null = null, near = Infinity
    const to = new THREE.Vector3()
    for (const t of this.here.targets) {
      if (t.hit) {
        const at = t.hit(this.camera.position, forward)
        if (at !== null && at < near && at < (t.reach ?? 5.5)) { near = at; best = t }
        continue
      }
      to.copy(t.pos).sub(this.camera.position)
      const along = to.dot(forward), off = Math.sqrt(Math.max(0, to.lengthSq() - along * along))
      if (along < 0.2 || off > t.radius || along - t.radius > 5.5) continue
      if (along < near) { near = along; best = t }
    }
    // In the cabin the button always works, wherever the player looks.
    this.aim = this.here === this.lift ? (this.lift.moving ? null : this.lift.targets[0]) : best
    const l = this.aim && this.aim.ref !== this.open && label(this.store, this.aim.ref)
    this.ui.setAim(l && this.aim ? { ...l, action: this.aim.ref === 'lift' ? (this.lift.at === 'main' ? 'Go down to the control plane' : 'Go up to the main deck') : 'Inspect', click: this.aimedIngress()?.url ? (this.sites.live(this.aim.ref.slice(10)) ? 'Use the site' : 'Open the site in a new tab') : undefined } : null)
    if (this.open && this.aim?.ref !== this.open && !this.here.targets.some(t => t.ref === this.open && t.pos.distanceTo(this.camera.position) < (t.reach ?? t.radius + 5.5) + 1)) this.showCard(null)
  }

  /** Says what is new, until the player has done it. */
  private hint() {
    const s = this.here === this.corridor ? this.corridor.shaftAt(this.player.pos.x, this.player.pos.z) : null, on = s?.padOf(this.player.body.on) ?? null
    if (this.player.body.low > 0.9) this.crept = true
    const duct = s && on !== null && !this.crept && s.course.pads[on].kind === 'duct'
    this.ui.setHint(duct ? { key: 'C', text: 'Hold to creep through' } : s ? this.run.hint() : null)
  }

  // ---------------------------------------------------------------- settings

  private apply(s: Settings, first = false) {
    const changed = first || s.quality !== this.settings.quality
    this.settings = s
    localStorage.setItem('k83ds', JSON.stringify(s))
    this.sound.setVolume(s.volume, s.music)
    if (!s.fps) this.ui?.setRate(null)
    this.player.sensitivity = s.sensitivity
    if (changed) this.setQuality(s.quality === 'auto' ? 'ultra' : s.quality)
  }
  setQuality(q: Quality) {
    this.pipeline.setQuality(q, this.mats)
    this.lights.setShadow(this.pipeline.shadowSize)
    this.slow = { t: 0, n: -40 }
  }
  private showRate(dt: number) {
    if (!this.settings.fps) return
    this.rate.t += dt
    this.rate.worst = Math.max(this.rate.worst, dt)
    if (++this.rate.n && this.rate.t > 0.5) {
      const { width, height } = this.canvas
      this.ui.setRate(`${Math.round(this.rate.n / this.rate.t)} fps, slowest frame ${Math.round(this.rate.worst * 1000)} ms, ${this.pipeline.quality}, ${width} × ${height}`)
      this.rate = { t: 0, n: 0, worst: 0 }
    }
  }
  /** What the player stands on, for the sound of a step. */
  private surface(): Surface {
    const s = this.here === this.corridor ? this.corridor.shaftAt(this.player.pos.x, this.player.pos.z) : null, i = s?.padOf(this.player.body.on) ?? null, p = s && i !== null ? s.course.pads[i] : null
    if (p && p.kind !== 'ledge') return p.kind === 'beat' || p.kind === 'ice' ? 'glass' : p.kind === 'belt' || (s!.course.theme === 'garden' && p.kind === 'solid') ? 'soft' : s!.course.theme === 'relic' ? 'stone' : 'hollow'
    if (this.player.body.on) return 'hollow'
    return this.here === this.lift ? 'soft' : this.here instanceof Room && this.here.plan.vibe === 'relic' ? 'stone' : 'deck'
  }

  /** Automatic quality only ever steps down: a screen that waits for vsync cannot tell how much power is left. */
  private adapt(dt: number) {
    if (this.settings.quality !== 'auto' || !this.playing || document.hidden) return
    // The first frames after a change are slow anyway, and a single hiccup says little.
    if (++this.slow.n <= 0) return
    this.slow.t += Math.min(dt, 0.05)
    if (this.slow.n < 30 || (this.slow.n < 90 && this.slow.t / this.slow.n < 1 / 38)) return
    const mean = this.slow.t / this.slow.n
    this.slow = { t: 0, n: 0 }
    if (mean < 1 / 50) return
    if (this.pipeline.fineScale > 0.8) this.pipeline.setFine(this.pipeline.fineScale - 0.15)
    else if (this.pipeline.quality !== 'low') this.setQuality(DOWNGRADE[this.pipeline.quality])
    else if (this.pipeline.fineScale > 0.6) this.pipeline.setFine(this.pipeline.fineScale - 0.15)
  }
}
