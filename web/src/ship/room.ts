import * as THREE from 'three'
import type { Store } from '../data/store'
import type { Claim, Ingress, Pod, Service } from '../data/types'
import { flowMaterial, plasmaMaterial, Trouble } from '../gfx/effects'
import { Kit } from '../gfx/kit'
import type { Materials } from '../gfx/materials'
import { FONT, Sign, text } from '../gfx/signs'
import { hash, rng } from '../plan/random'
import { capacity, columnShift, slotPosition, TIERS, WALL, type RoomPlan } from '../plan/ship'
import { Cell, type Hum, type Target } from './cell'
import { hangDisplays } from './display'
import { CORE_Y, ENGINE_R, EngineBank, haze, LOOK, MAX_RINGS, white, type EngineState } from './engine'
import { css, HEALTH_COLOR, nodeColor, roomStyle, VIBE } from './look'
import { lampSteps, shell } from './shell'
import { dress } from './vibes'

const PLATE = { w: 320, h: 112, cols: 6 }
const SERVICE = new THREE.Color(0x1effa8), STORAGE = new THREE.Color(0x8f6bff), OUTSIDE = new THREE.Color(0xffb14a)
type Path = [number, number][]

/** One namespace. Pods are engines, services are consoles below the window, claims are tanks, ingresses are hatches with a big display. */
export class Room extends Cell {
  /** The parts in the corridor: the sign and the alarm above the door. */
  readonly outside = new THREE.Group()
  private bank: EngineBank
  private trouble: Trouble
  private plates: { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; seen: string[] }
  private sign = new Sign(2.5, 0.52, 220, 1.8)
  private alarm: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[] = []
  private extras = new THREE.Group()
  private extrasKey = ''
  private staticHums: Hum[] = []
  private extraTargets: Target[] = []
  private engineTargets: Target[] = []
  private pods: (string | null)[]
  private broken = 0
  private baseLamps: number
  private flow: THREE.ShaderMaterial
  private fluid: THREE.ShaderMaterial
  readonly accent: number
  /** Height of the ceiling. It differs from room to room. */
  readonly h: number
  private shift: number[]
  private decor: (dt: number, t: number) => void

  constructor(readonly plan: RoomPlan, private mats: Materials, pointScale: { value: number }) {
    const t = TIERS[plan.tier]
    super(`room:${plan.ns}`, plan.frame, t.w, t.d)
    const style = roomStyle(plan.ns, plan.vibe), vibe = VIBE[plan.vibe], r = rng(plan.ns)
    this.h = t.h + vibe.lift
    this.shift = columnShift(plan.ns, plan.tier)
    this.accent = style.accent
    this.title = plan.ns
    shell(this, mats, { h: this.h, style, r, window: true, lampPower: plan.gone ? 6 : (55 + t.w * 1.5) * vibe.power })
    this.flow = flowMaterial(mats.time)
    this.fluid = plasmaMaterial(mats.time, 0.28)

    // painted parking marks, one for each place
    const k = new Kit(), n = capacity(plan.tier)
    for (let i = 0; i < n; i++) {
      const { u, v } = this.slot(i)
      for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        k.box('coated', u + x * 1.12, 0.004, v + z * 1.3, 0.34, 0.006, 0.05, { color: style.accent, k: 0.8, bevel: 0 })
        k.box('coated', u + x * 1.27, 0.004, v + z * 1.155, 0.05, 0.006, 0.34, { color: style.accent, k: 0.8, bevel: 0 })
      }
    }
    // conduit rails that carry each engine's feed line
    for (const u of t.cols) {
      k.box('metal', u, this.h - 0.3, t.d / 2, 0.42, 0.14, t.d - 1, { color: 0x2a3036, bevel: 0.03 })
      k.cyl('steel', u, this.h - 0.42, t.d / 2, 0.07, t.d - 1, { rx: Math.PI / 2, seg: 10, color: 0xb8744a })
    }
    k.build(mats, this.group)
    this.decor = dress(this, mats, plan.vibe, style, r)
    haze(this.group, mats, lampSteps(t.d).flatMap(z => (t.w > 18 ? [-t.w / 4, t.w / 4] : [0]).map(x => ({ x, y: this.h - 0.36, z, r0: 0.5, r1: 1.7, h: this.h - 0.6, color: new THREE.Color(style.light).multiplyScalar(plan.gone ? 0 : 0.045) }))))

    this.bank = new EngineBank(this.group, mats, n, this.h - 0.45, style.accent)
    this.trouble = new Trouble(mats.time, pointScale)
    this.group.add(this.trouble.smoke, this.trouble.sparks, this.extras)
    this.pods = Array(n).fill(null)
    this.plates = this.makePlates(n)
    this.baseLamps = this.lamps.length
    this.makeOutside(style.accent)
  }

  private slot(i: number) { return slotPosition(this.plan.tier, i, this.shift) }

  private makePlates(n: number) {
    const rows = Math.ceil(n / PLATE.cols), canvas = document.createElement('canvas')
    canvas.width = PLATE.w * PLATE.cols
    canvas.height = PLATE.h * rows
    const tex = new THREE.CanvasTexture(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 8
    const pos: number[] = [], uv: number[] = [], tilt = new THREE.Euler(-0.5, 0, 0), at = new THREE.Vector3()
    for (let i = 0; i < n; i++) {
      const s = this.slot(i), ry = facing(s.u)
      const q = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]
      for (const [x, y] of q) {
        at.set(x * 0.36, y * 0.126, 0.04).applyEuler(tilt).add(new THREE.Vector3(0, 1.06, 0.98)).applyAxisAngle(new THREE.Vector3(0, 1, 0), ry)
        pos.push(at.x + s.u, at.y, at.z + s.v)
        uv.push(((i % PLATE.cols) + (x + 1) / 2) / PLATE.cols, 1 - (Math.floor(i / PLATE.cols) + (1 - y) / 2) / rows)
      }
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })
    mat.color.setScalar(1.35)
    this.group.add(new THREE.Mesh(g, mat))
    return { canvas, tex, seen: Array<string>(n).fill('?') }
  }

  private drawPlate(i: number, id: string | null, p: Pod | undefined, reserved: boolean) {
    const key = p ? `${id}|${p.status}|${p.restarts}` : String(reserved)
    if (this.plates.seen[i] === key) return
    this.plates.seen[i] = key
    const c = this.plates.canvas.getContext('2d')!, x = (i % PLATE.cols) * PLATE.w, y = Math.floor(i / PLATE.cols) * PLATE.h
    c.save()
    c.translate(x, y)
    c.beginPath()
    c.rect(0, 0, PLATE.w, PLATE.h)
    c.clip()
    c.fillStyle = '#04080b'
    c.fillRect(0, 0, PLATE.w, PLATE.h)
    const write = (s: string, ty: number, size: number, color: string, weight = 600) => {
      c.font = `${weight} ${size}px ${FONT}`
      c.fillStyle = color
      while (s.length > 4 && c.measureText(s).width > PLATE.w - 40) s = s.slice(0, -2) + '…'
      c.fillText(s, 24, ty)
    }
    if (p) {
      const col = HEALTH_COLOR[p.health]
      c.fillStyle = col
      c.fillRect(8, 12, 6, PLATE.h - 24)
      const name = p.workload.split('/')[2] || p.name
      write(name, 40, 32, '#eaf6fb')
      write(p.name.startsWith(name + '-') ? p.name.slice(name.length + 1) : p.name, 66, 20, '#8fb0bd', 500)
      write(p.restarts ? `${p.status}  ↻ ${p.restarts}` : p.status, 96, 24, col)
    } else if (reserved) write('waiting for a pod', 62, 24, '#ffc15e')
    c.restore()
    this.plates.tex.needsUpdate = true
  }

  private makeOutside(accent: number) {
    // Everything is placed from the door, like the room itself: the corridor is at negative v.
    const v = -WALL - 0.36, k = new Kit(), { x, z, ry } = this.frame
    this.outside.position.set(x, 0, z)
    this.outside.rotation.y = ry
    k.box('metal', 0, 2.96, v, 2.66, 0.66, 0.1, { color: 0x2a3036, bevel: 0.03 })
    k.box('coated', 0, 2.61, v - 0.02, 2.66, 0.05, 0.1, { color: accent })
    k.build(this.mats, this.outside)
    this.sign.mesh.position.set(0, 2.97, v - 0.056)
    this.sign.mesh.rotation.y = Math.PI
    this.outside.add(this.sign.mesh)
    for (const inside of [false, true]) {
      const g = white(new THREE.CapsuleGeometry(0.07, 0.16, 4, 12)), m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ toneMapped: false }))
      m.rotation.z = Math.PI / 2
      m.visible = !this.plan.gone
      if (inside) m.position.set(0, 3.1, 0.3)
      else m.position.set(1.55, 2.5, v + 0.1)
      ;(inside ? this.group : this.outside).add(m)
      this.alarm.push(m)
    }
  }

  /** Brings the room in line with the cluster. */
  refresh(store: Store, nodes: string[]) {
    const slots = this.plan.slots.slots(), next: (EngineState | null)[] = [], sources: THREE.Vector3[] = []
    this.pods = this.pods.map((_, i) => slots.get(i) ?? null)
    this.engineTargets = []
    this.staticHums = []
    this.lamps.length = this.baseLamps
    this.posts = []
    let pods = 0
    this.broken = 0
    for (let i = 0; i < this.pods.length; i++) {
      const id = this.pods[i], p = id ? store.data.pods.get(id) : undefined, { u, v } = this.slot(i)
      this.drawPlate(i, id, p, slots.has(i))
      if (!slots.has(i)) { next.push(null); continue }
      this.post(u, v, 0.92)
      const load = p ? engineLoad(p) : 0, seed = ((hash(id ?? '') >>> 0) % 997) / 997
      next.push({ x: u, z: v, ry: facing(u), look: p?.health ?? 'done', rings: Math.min(MAX_RINGS, p?.containers?.length ?? 1), load, seed, node: new THREE.Color(nodeColor(p ? nodes.indexOf(p.node) : -1)), full: !!p })
      if (!p) continue
      pods++
      const pos = this.world(u, CORE_Y, v)
      this.engineTargets.push({ ref: `pods:${id}`, pos, radius: 0.95 })
      if (p.health === 'failing') { this.broken++; sources.push(new THREE.Vector3(u, 2.0, v)) }
      if (p.health !== 'done') {
        const look = LOOK[p.health]
        this.lamps.push({ pos: this.world(u - Math.sign(u) * 0.9, CORE_Y, v), color: new THREE.Color(look.color), power: 1.05 * look.glow, reach: 6, flicker: p.health === 'failing' ? () => (Math.random() > 0.35 ? 1 : 0.15) : undefined })
        this.staticHums.push({ pos, kind: p.health === 'failing' ? 'broken' : 'engine', level: () => 0.5 + load * 0.5, pitch: () => 0.8 + seed * 0.15 + load * 0.5 })
      }
    }
    this.hums = this.staticHums
    this.bank.set(next)
    this.trouble.set(sources)
    if (this.broken) this.lamp(0, 3.0, 0.6, 0xff2a14, 26, 9)
    if (this.broken) this.lamps[this.lamps.length - 1].flicker = beacon

    const hidden = [...store.data.pods.values()].filter(p => p.ns === this.plan.ns).length - pods
    this.subtitle = this.plan.gone ? 'Sealed: this namespace was deleted'  : !pods ? 'No pods' : `${pods} ${pods === 1 ? 'pod' : 'pods'}${this.broken ? `, ${this.broken} failing` : ''}`
    if (!this.plan.gone && this.plan.ns !== 'kube-system' && hidden > 0) this.subtitle += ` (${hidden} more do not fit)`
    this.sign.draw(this.title + this.subtitle, (c, w, h) => {
      c.fillStyle = css(this.accent)
      c.fillRect(0, 0, 0.07, h)
      text(c, this.plan.ns, 0.2, 0.19, 0.28, this.plan.gone ? '#6d7c84' : '#f2fafc', w - 0.3, 700)
      text(c, this.subtitle, 0.2, 0.41, 0.13, this.broken ? HEALTH_COLOR.failing : '#8fb8c6', w - 0.3, 500)
    })
    this.fitExtras(store)
    for (const d of this.displays) this.lamps.push({ pos: d.target.pos.clone().lerp(this.world(0, 2, this.d / 2), 0.12), color: new THREE.Color(0xbcd8ea), power: 9, reach: 9 })
    this.targets = [...this.engineTargets, ...this.extraTargets]
  }

  /** Services, ingresses and storage. Rebuilt only when one of them, or a connection, changes. */
  private fitExtras(store: Store) {
    const { ns, tier } = this.plan, t = TIERS[tier]
    const mine = <T extends { ns: string; created: number; name: string }>(m: Map<string, T>) => [...m].filter(([, o]) => o.ns === ns).sort((a, b) => a[1].created - b[1].created || (a[0] < b[0] ? -1 : 1))
    const services: [string, Service][] = mine(store.data.services).slice(0, Math.floor((t.w - 2.4) / 1.5))
    const allIngresses: [string, Ingress][] = mine(store.data.ingresses), ingresses = allIngresses.slice(0, 2)
    const claims: [string, Claim][] = mine(store.data.claims)
    const users = new Map<string, number[]>()
    this.pods.forEach((id, i) => { for (const c of (id && store.data.pods.get(id)?.claims) || []) users.set(c, [...(users.get(c) ?? []), i]) })
    const key = JSON.stringify([services, allIngresses, claims, [...users], this.pods])
    if (key === this.extrasKey) return
    this.extrasKey = key
    this.extras.traverse(o => { const m = o as THREE.Mesh; m.geometry?.dispose(); const x = (m.material as THREE.MeshBasicMaterial)?.map; if (x) { x.dispose(); (m.material as THREE.Material).dispose() } })
    this.extras.clear()
    this.extraTargets = []
    const k = new Kit(), strips = new Strips(), consoleU = new Map<string, number>(), busV = t.d - 1.75

    services.forEach(([id, s], i) => {
      const u = (i - (services.length - 1) / 2) * 1.5, v = t.d - 0.62
      consoleU.set(id, u)
      k.box('metal', u, 0.42, v, 1.2, 0.84, 0.62, { color: 0x30373d, bevel: 0.04 })
      k.box('coated', u, 0.45, v - 0.32, 1.06, 0.5, 0.03, { color: 0xb9c0c4, bevel: 0.012 })
      k.box('metal', u, 1.0, v - 0.06, 1.16, 0.4, 0.08, { color: 0x22272c, bevel: 0.02, rx: 0.45 })
      for (let j = 0; j < 5; j++) k.box('glow', u - 0.4 + j * 0.2, 0.25, v - 0.34, 0.1, 0.02, 0.012, { color: s.pods.length ? SERVICE : 0xff5a45, k: 1.8 })
      const sign = new Sign(1.06, 0.32, 260, 1.4)
      sign.draw('x', (c, w) => {
        text(c, s.name, 0.05, 0.095, 0.125, '#d8fff0', w - 0.1, 700)
        text(c, `${s.type}  ${s.ports.join(' ')}`, 0.05, 0.2, 0.066, '#7fcfb2', w - 0.1, 500)
        text(c, s.pods.length ? `${s.pods.length} ${s.pods.length === 1 ? 'pod' : 'pods'} connected` : 'no pods connected', 0.05, 0.275, 0.066, s.pods.length ? '#7fcfb2' : '#ff8a78', w - 0.1, 500)
      })
      sign.mesh.position.set(u, 1.018, v - 0.103)
      sign.mesh.rotation.set(0, Math.PI, 0)
      sign.mesh.rotateX(-0.45)
      this.extras.add(sign.mesh)
      this.extraTargets.push({ ref: `services:${id}`, pos: this.world(u, 0.95, v), radius: 0.62 })

      const bus = busV - i * 0.13, slots = s.pods.map(p => this.pods.indexOf(p)).filter(x => x >= 0)
      if (slots.length) strips.add([[u, v - 0.35], [u, bus]], SERVICE)
      const cols = new Map<number, number[]>()
      for (const slot of slots) { const p = this.slot(slot); cols.set(p.u, [...(cols.get(p.u) ?? []), p.v]) }
      for (const [cu, vs] of cols) {
        const lane = cu - Math.sign(cu) * (ENGINE_R + 0.42 + i * 0.1)
        strips.add([[u, bus], [lane, bus], [lane, Math.min(...vs) - 0.5]], SERVICE)
        for (const v of vs) strips.add([[lane, v - 0.5], [cu - Math.sign(cu) * 0.9, v - 0.5]], SERVICE)
      }
    })

    ingresses.forEach(([id, g], i) => {
      const side = i ? 1 : -1, u = side * (t.w / 2 - 0.12), v = t.d - 2.7
      k.at(new THREE.Matrix4().makeTranslation(u, 1.45, v).multiply(new THREE.Matrix4().makeRotationY((-side * Math.PI) / 2)), () => {
        k.add('metal', new THREE.TorusGeometry(0.92, 0.13, 10, 40), 0, 0, 0.12, { color: 0x4a535a })
        k.cyl('coated', 0, 0, 0.08, 0.84, 0.12, { rx: Math.PI / 2, seg: 40, color: 0xc4c0b6 })
        k.add('glow', new THREE.TorusGeometry(0.74, 0.018, 6, 48), 0, 0, 0.16, { color: OUTSIDE, k: 3 })
        for (let j = 0; j < 8; j++) k.box('steel', Math.cos((j * Math.PI) / 4) * 0.5, Math.sin((j * Math.PI) / 4) * 0.5, 0.16, 0.42, 0.07, 0.06, { rz: (j * Math.PI) / 4, bevel: 0.015 })
        k.cyl('steel', 0, 0, 0.18, 0.2, 0.12, { rx: Math.PI / 2, seg: 20 })
      })
      const sign = new Sign(1.7, 0.34, 220, 1.5)
      sign.draw('x', (c, w) => {
        text(c, `${g.tls ? 'https' : 'http'}://${g.hosts[0] ?? '*'}`, 0.06, 0.12, 0.13, '#ffe6c2', w - 0.12, 700)
        text(c, `Ingress ${g.name}`, 0.06, 0.255, 0.08, '#d9a765', w - 0.12, 500)
      })
      sign.mesh.position.set(u - side * 0.2, 2.68, v)
      sign.mesh.rotation.y = (-side * Math.PI) / 2
      this.extras.add(sign.mesh)
      this.extraTargets.push({ ref: `ingresses:${id}`, pos: this.world(u, 1.45, v), radius: 0.95 })
      const lane = t.d - 1.12 - i * 0.12
      for (const s of g.services) {
        const cu = consoleU.get(s)
        if (cu !== undefined) strips.add([[u - side * 0.3, v], [u - side * 0.75, v], [u - side * 0.75, lane], [cu, lane]], OUTSIDE)
      }
    })

    this.displays = hangDisplays(this, this.h, k, this.extras, allIngresses)
    for (const d of this.displays) this.extraTargets.push(d.target)

    const fluids: { u: number; v: number; level: number; color: THREE.Color }[] = []
    const perSide = Math.floor((t.w / 2 - 2.0) / 1.05)
    claims.slice(0, perSide * 2).forEach(([id, c], i) => {
      const side = i % 2 ? 1 : -1, u = side * (2.35 + Math.floor(i / 2) * 1.05), v = 0.85, bound = c.phase === 'Bound'
      const level = Math.min(1, Math.max(0.12, (Math.log2(Math.max(c.bytes, 1)) - 25) / 16)) * 1.56
      k.cyl('metal', u, 0.2, v, 0.44, 0.4, { seg: 24, color: 0x3a4249 })
      k.cyl('steel', u, 0.43, v, 0.42, 0.07, { seg: 24 })
      k.cyl('steel', u, 2.14, v, 0.42, 0.1, { seg: 24 })
      k.cyl('metal', u, 2.27, v, 0.34, 0.2, { r2: 0.18, seg: 24, color: 0x3a4249 })
      k.cyl('steel', u, 2.75, v, 0.05, 0.9, { seg: 10, color: 0xb8744a })
      for (let j = 0; j < 4; j++) k.cyl('steel', u + Math.cos(j * 1.571 + 0.785) * 0.38, 1.28, v + Math.sin(j * 1.571 + 0.785) * 0.38, 0.018, 1.66, { seg: 6 })
      fluids.push({ u, v, level, color: new THREE.Color(bound ? STORAGE : 0xffb443).multiplyScalar(0.8) })
      k.cyl('glow', u, 0.475 + level, v, 0.28, 0.012, { seg: 24, color: bound ? STORAGE : 0xffb443, k: 3 })
      const glass = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 1.64, 28, 1, true), this.mats.glass)
      glass.position.set(u, 1.28, v)
      this.extras.add(glass)
      this.extraTargets.push({ ref: `claims:${id}`, pos: this.world(u, 1.25, v), radius: 0.55 })
      for (const slot of users.get(id) ?? []) {
        const p = this.slot(slot), lane = p.u + Math.sign(p.u) * (ENGINE_R + 0.3), bus = 1.75 + (i % 5) * 0.12
        strips.add([[u, v + 0.45], [u, bus], [lane, bus], [lane, p.v + 0.4], [p.u + Math.sign(p.u) * 0.9, p.v + 0.4]], STORAGE)
      }
    })
    if (fluids.length) {
      const f = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.28, 0.28, 1, 24, 1, true), this.fluid, fluids.length)
      fluids.forEach((x, i) => { f.setMatrixAt(i, new THREE.Matrix4().makeScale(1, x.level, 1).setPosition(x.u, 0.47 + x.level / 2, x.v)); f.setColorAt(i, x.color) })
      this.extras.add(f)
    }
    k.build(this.mats, this.extras)
    const g = strips.geometry()
    if (g) this.extras.add(new THREE.Mesh(g, this.flow))
    this.extras.updateMatrixWorld(true)
  }

  /** The tick runs only while the room is drawn; the alarm outside runs with the corridor. */
  override update = (dt: number, t: number) => { this.bank.update(dt, t); this.decor(dt, t); this.signal(t) }
  signal(t: number) {
    const c = this.alarm[0].material.color
    if (this.broken) c.setRGB(9, 0.7, 0.3).multiplyScalar(beacon(t))
    else c.setRGB(0.25, 1.5, 0.75)
    this.alarm[1].material.color.copy(c)
  }
  get failing() { return this.broken }
  override dispose() { super.dispose(); this.sign.dispose(); this.outside.removeFromParent(); this.outside.traverse(o => (o as THREE.Mesh).geometry?.dispose()) }
}

const beacon = (t = performance.now() / 1000) => 0.12 + 0.88 * Math.pow(Math.max(0, Math.sin(t * 4.2)), 2)
const facing = (u: number) => (u > 0 ? -Math.PI / 2 : Math.PI / 2)

/** 0 to 1. Without metrics-server, engines idle at a steady middle speed. */
export function engineLoad(p: Pod): number {
  if (!p.cpuUse) return 0.35
  return Math.min(1, Math.sqrt(p.cpuUse / Math.max(p.cpuReq, 250)))
}

/** Flat light strips on the deck that follow right-angled paths. */
class Strips {
  private pos: number[] = []
  private uv: number[] = []
  private col: number[] = []
  add(path: Path, color: THREE.Color, width = 0.075) {
    let run = 0
    for (let i = 1; i < path.length; i++) {
      const [a, b] = [path[i - 1], path[i]], len = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (len < 0.01) continue
      const dx = (b[0] - a[0]) / len, dz = (b[1] - a[1]) / len, h = width / 2, ex = i < path.length - 1 ? h : 0
      const at = (s: number, o: number) => { this.pos.push(a[0] + dx * s - dz * o, 0.007, a[1] + dz * s + dx * o); this.uv.push(run + s, o / width + 0.5); this.col.push(color.r, color.g, color.b) }
      const s0 = i > 1 ? -h : 0, s1 = len + ex
      at(s0, -h); at(s0, h); at(s1, h); at(s0, -h); at(s1, h); at(s1, -h)
      run += len
    }
  }
  geometry() {
    if (!this.pos.length) return null
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
    return g
  }
}
