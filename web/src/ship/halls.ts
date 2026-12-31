// The fixed parts of the ship: corridor, bridge, power hall, lift and the control plane deck.
import * as THREE from 'three'
import { controlPlanePart, type Store } from '../data/store'
import type { Health, Pod } from '../data/types'
import { flowMaterial, plasmaMaterial } from '../gfx/effects'
import { Kit } from '../gfx/kit'
import type { Materials } from '../gfx/materials'
import { Sign, text } from '../gfx/signs'
import { rng } from '../plan/random'
import { along, mitre, onSection, outline, type Section, span } from '../plan/path'
import { CORRIDOR_H, CORRIDOR_W, DOOR, LIFT, LOWER_Y, POWER, POWER_FRAME, powerSlot, type ShipPlan, WALL } from '../plan/ship'
import { Cell, TALL } from './cell'
import { haze, LOOK, white } from './engine'
import { CORRIDOR, css, HEALTH_COLOR, nodeColor } from './look'
import { Shaft } from './shaft'
import { ceiling, deck, lampSteps, shell, SHIP, type Style, wall } from './shell'

const GiB = 2 ** 30

export class Corridor extends Cell {
  private lines = new THREE.Group()
  private key = ''
  private flow: THREE.ShaderMaterial
  private shape: [number, number][][]
  private parts: THREE.Group[] = []
  readonly shafts: Shaft[] = []
  private own: { lamps: Cell['lamps']; hums: Cell['hums'] }
  /** Shafts of an older corridor that did not change are taken over from `old`. */
  constructor(readonly path: Section[], mats: Materials, old: Shaft[] = []) {
    super('corridor', { x: 0, y: 0, z: 0, ry: 0 }, CORRIDOR_W, 0)
    this.title = 'Main corridor'
    this.flow = flowMaterial(mats.time)
    this.flow.side = THREE.DoubleSide
    this.shape = path.map((_, i) => outline(path, i))
    this.roof = CORRIDOR_H - 0.3
    path.forEach((c, i) => this.section(c, i, mats))
    path.forEach((c, i) => {
      if (!c.shaft) return
      const s = old.find(o => o.key === Shaft.keyOf(c) && o.number === this.shafts.length) ?? new Shaft(c, this.shafts.length, mats)
      this.shafts.push(s)
      this.parts[i].add(s.group)
      this.floors.push(...s.floors)
      this.walls.push(...s.walls)
      this.gaps.push(s.pit)
    })
    this.group.add(this.lines)
    this.own = { lamps: this.lamps, hums: this.hums }
    this.collect()
  }
  private collect() {
    this.lamps = [...this.own.lamps, ...this.shafts.flatMap(s => s.lamps)]
    this.hums = [...this.own.hums, ...this.shafts.flatMap(s => s.hums)]
  }

  private section(c: Section, i: number, mats: Materials) {
    const { path } = this, part = new THREE.Group(), H = CORRIDOR_H, W = CORRIDOR_W / 2, st = CORRIDOR[c.look % CORRIDOR.length], r = rng(`corridor ${i}`), last = i === path.length - 1
    this.group.add(part)
    this.parts.push(part)
    // Walls are cut into chunks between doors so that distant parts can be culled.
    for (const s of [-1, 1] as const) {
      const ends = mitre(path, i, s * W)
      for (const [from, to] of c.shaft ? [[ends.from, c.shaft.at], [c.shaft.at + c.shaft.course.len, ends.to]] : [[ends.from, ends.to]]) {
      const at = c.doors.filter(d => d.side === s && d.s > from && d.s < to).map(d => d.s).sort((a, b) => a - b), cuts = [from, ...at.slice(1).map((d, j) => (d + at[j]) / 2), to]
      for (let j = 0; j < cuts.length - 1; j++) {
        const a = cuts[j], b = cuts[j + 1], door = at[j] as number | undefined, k = new Kit(), len = b - a, p = along(c, s > 0 ? a : b, s * W)
        k.move(p.x, 0, p.z, c.th - (s * Math.PI) / 2, () => wall(k, len, H, st, r, { doors: door === undefined ? [] : [s > 0 ? door - a : b - door] }))
        k.build(mats, part)
        for (const [x, y] of door === undefined ? [[a, b]] : [[a, door - DOOR.w / 2], [door + DOOR.w / 2, b]]) this.block(c, s * (W - 0.05), (x + y) / 2, 0.2, (y - x) / 2)
      }
      }
    }
    // The straight part of deck and ceiling ends where the inner wall of a bend ends. A wedge fills the rest.
    const l = mitre(path, i, -W), q = mitre(path, i, W), a = Math.max(l.from, q.from), b = Math.min(l.to, q.to), runs = c.shaft ? [[a, c.shaft.at], [c.shaft.at + c.shaft.course.len, b]] : [[a, b]]
    const roof = new Kit(), base = along(c, 0)
    roof.move(base.x, 0, base.z, c.th, () => { for (const [v0, v1] of runs) for (let v = v0; v < v1 - 0.01; v += 18) ceiling(roof, CORRIDOR_W, v, Math.min(v1, v + 18), H, { ...st, lower: new THREE.Color(st.lower).lerp(new THREE.Color(0x9aa3a8), 0.35) }, r) })
    // Beams hide the ends of the pipes at a bend.
    roof.move(base.x, 0, base.z, c.th, () => { for (const v of [...(i ? [a] : []), ...(last ? [] : [b])]) roof.box('metal', 0, H - 0.25, v, CORRIDOR_W, 0.5, 0.2, { color: st.rib ?? 0x3a4249, bevel: 0.05 }) })
    if (!last) this.bend(roof, i, st)
    roof.build(mats, part)
    const floor = (v0: number, v1: number) => {
      const g = new THREE.Group()
      g.position.set(c.x, 0, c.z)
      g.rotation.y = c.th
      this.floors.push(deck(mats, g, CORRIDOR_W, v0, v1, st.floor))
      part.add(g)
    }
    for (const [v0, v1] of runs) floor(v0, v1)
    if (!last) this.wedge(mats, part, path[i + 1], b, st)

    const k = new Kit(), spots: Parameters<typeof haze>[2] = [], arches: number[] = []
    for (const [v0, v1] of runs) {
      if (v1 - v0 < 1.4) continue
      const n = Math.max(1, Math.round((v1 - v0) / 5))
      for (let j = 0; j < n; j++) {
        const v = v0 + ((j + 0.5) * (v1 - v0)) / n, p = along(c, v)
        k.move(p.x, 0, p.z, c.th, () => {
          k.box('metal', 0, H - 0.2, 0, 0.9, 0.12, 1.5, { color: 0x3a4249, bevel: 0.03 })
          k.box('glow', 0, H - 0.268, 0, 0.62, 0.02, 1.3, { color: st.light, k: 6 })
        })
        this.lamps.push({ pos: new THREE.Vector3(p.x, H - 0.35, p.z), color: new THREE.Color(st.light), power: 26, reach: 10, key: true })
        spots.push({ x: p.x, y: H - 0.28, z: p.z, r0: 0.45, r1: 1.3, h: H - 0.4, color: new THREE.Color(st.light).multiplyScalar(0.03) })
        if (j) arches.push(v - (v1 - v0) / n / 2)
      }
    }
    // Frames that roll a little further with every step make the corridor look wrung out.
    arches.filter(v => c.doors.every(d => Math.abs(d.s - v) > DOOR.w / 2 + 0.5)).forEach((v, j) => {
      const p = along(c, v)
      k.move(p.x, 0, p.z, c.th, () => twistedArch(k, (i * 3 + j) * 0.21, st))
    })
    k.build(mats, part, false)
    haze(part, mats, spots)

    if (!i) { // the wall with the door to the bridge
      const e = new Kit()
      e.move(-W, 0, 0, 0, () => wall(e, CORRIDOR_W, H, st, r, { doors: [W] }))
      e.build(mats, part)
      for (const s of [-1, 1]) this.block(c, s * (W + DOOR.w / 2) / 2, -0.07, (W - DOOR.w / 2) / 2, 0.22)
    }
    if (last) { // a window at the far end
      const e = new Kit(), p = along(c, c.len, W), at = along(c, c.len)
      e.move(p.x, 0, p.z, c.th + Math.PI, () => wall(e, CORRIDOR_W, H, st, r, { window: { from: 0.6, to: CORRIDOR_W - 0.6, y0: 1, y1: 2.8 } }))
      e.build(mats, part)
      const pane = new THREE.Mesh(new THREE.PlaneGeometry(CORRIDOR_W - 1.2, 1.8), mats.glass)
      pane.position.set(at.x, 1.9, at.z)
      pane.rotation.y = c.th + Math.PI
      part.add(pane)
      this.block(c, 0, c.len - 0.05, W, 0.25)
    }
  }
  private block(c: Section, x: number, s: number, hx: number, hs: number) { this.walls.push({ ...along(c, s, x), ry: c.th, hx, hz: hs, y0: 0, y1: TALL }) }

  /** The joint after section i: pillars in both corners, and a lamp above. */
  private bend(k: Kit, i: number, st: Style) {
    const { path } = this, c = path[i], W = CORRIDOR_W / 2, turn = path[i + 1].th - c.th
    if (Math.abs(turn) < 0.01) return
    const inner = turn > 0 ? 1 : -1
    for (const s of [-1, 1]) {
      const p = along(c, mitre(path, i, s * W).to, s * W), rad = s === inner ? 0.34 : 0.26
      k.cyl('metal', p.x, CORRIDOR_H / 2, p.z, rad, CORRIDOR_H, { seg: 14, color: st.rib ?? 0x4a535a })
      for (const y of [0.35, 1.18, 2.7]) k.cyl('coated', p.x, y, p.z, rad + 0.025, 0.07, { seg: 14, color: st.accent })
      this.posts.push({ x: p.x, z: p.z, r: rad })
    }
    const p = along(c, c.len, inner * 0.25)
    k.add('metal', new THREE.TorusGeometry(0.85, 0.1, 10, 40), p.x, CORRIDOR_H - 0.16, p.z, { rx: Math.PI / 2, color: 0x3a4249 })
    k.add('glow', new THREE.TorusGeometry(0.85, 0.04, 8, 40), p.x, CORRIDOR_H - 0.25, p.z, { rx: Math.PI / 2, color: st.accent, k: 3.5 })
    this.lamps.push({ pos: new THREE.Vector3(p.x, CORRIDOR_H - 0.5, p.z), color: new THREE.Color(st.light), power: 14, reach: 8 })
  }
  /** Fills the wedge between two straight parts, above and below. */
  private wedge(mats: Materials, part: THREE.Group, next: Section, end: number, st: Style) {
    const c = this.path[this.path.indexOf(next) - 1], W = CORRIDOR_W / 2, turn = next.th - c.th, s = turn > 0 ? 1 : -1, t = c.len - end
    if (t < 0.01) return
    const pts = [along(c, end, s * W), along(c, end, -s * W), along(c, c.len + t, -s * W), along(next, t, -s * W)]
    const fan = (y: number, up: boolean) => {
      const g = new THREE.BufferGeometry(), pos: number[] = [], order = (s > 0) === up ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]
      for (const n of order) pos.push(pts[n].x, y, pts[n].z)
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
      g.computeVertexNormals()
      return g
    }
    const k = new Kit()
    k.add('coated', fan(CORRIDOR_H - 0.03, false), 0, 0, 0, { color: st.lower })
    k.build(mats, part, false)
    const g = fan(0, true), p = g.attributes.position, uv: number[] = [], col: number[] = [], tint = new THREE.Color(st.floor ?? 0x9e9e9e)
    for (let i = 0; i < p.count; i++) { uv.push(p.getX(i) * 0.5, p.getZ(i) * 0.5); col.push(tint.r, tint.g, tint.b) }
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    const m = new THREE.Mesh(g, mats.floor)
    m.receiveShadow = true
    part.add(m)
    this.floors.push(m)
  }

  /** The shaft around a point, or null. */
  shaftAt(x: number, z: number) { return this.shafts.find(s => s.holds(x, z)) ?? null }
  override contains(x: number, z: number) {
    return !!this.shaftAt(x, z) || this.shape.some(q => {
      const side = q.map(([ax, az], i) => { const [bx, bz] = q[(i + 1) % 4]; return (bx - ax) * (z - az) - (bz - az) * (x - ax) })
      return side.every(v => v >= 0) || side.every(v => v <= 0)
    })
  }

  /** One supply line per node runs along the deck from the power hall. */
  refresh(nodes: string[]) {
    const key = nodes.join()
    if (key === this.key) return
    this.key = key
    this.lines.traverse(o => (o as THREE.Mesh).geometry?.dispose())
    this.lines.clear()
    const pos: number[] = [], uv: number[] = [], col: number[] = [], tint = new THREE.Color()
    nodes.slice(0, 12).forEach((_, i) => {
      const s = i % 2 ? 1 : -1, x = s * (1.55 + Math.floor(i / 2) * 0.1), w = 0.03
      let run = 0
      tint.set(nodeColor(i))
      this.path.forEach((c, j) => {
        const l = mitre(this.path, j, x - w), r = mitre(this.path, j, x + w), o = span(c), first = POWER.z0 + POWER.w / 2, end = j === this.path.length - 1 ? 0.4 : 0
        // The lines dive below the deck wherever something is in the way.
        const parts: [number, number, number, number][] = o ? [[l.from, r.from, o.at - 0.5, o.at - 0.5], [o.at + o.len + 0.5, o.at + o.len + 0.5, l.to - end, r.to - end]] : [[j ? l.from : first, j ? r.from : first, l.to - end, r.to - end]]
        for (const [l0, r0, l1, r1] of parts) {
          const a = along(c, l0, x - w), b = along(c, r0, x + w), d = along(c, l1, x - w), e = along(c, r1, x + w)
          for (const [p, u, v] of [[a, l0, 0], [b, r0, 1], [e, r1, 1], [a, l0, 0], [e, r1, 1], [d, l1, 0]] as const) { pos.push(p.x, 0.007, p.z); uv.push(run + u, v); col.push(tint.r, tint.g, tint.b) }
        }
        run += c.len
      })
    })
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    this.lines.add(new THREE.Mesh(g, this.flow))
  }

  /** Puts something that belongs to the corridor into the part where it stands. */
  attach(o: THREE.Object3D) {
    this.parts[this.partAt(o.position.x, o.position.z)].add(o)
  }
  private partAt(x: number, z: number) {
    const far = (c: Section) => { const { s, off } = onSection(c, x, z); return Math.hypot(s - Math.max(0, Math.min(c.len, s)), off) }
    return this.path.reduce((best, c, i) => (far(c) < far(this.path[best]) ? i : best), 0)
  }
  /**
   * Has the shafts ready that somebody at x, z sees now or soon, and takes away those far behind.
   * At most one is built at a time, a little in every frame, unless `now` is set.
   */
  prepare(x: number, z: number, now = false) {
    const at = this.partAt(x, z), far = (s: Shaft) => Math.abs(this.path.findIndex(c => c.shaft?.course === s.course) - at - 0.1)
    let changed = false
    for (const s of this.shafts) if (s.built && far(s) > 3) { s.drop(); changed = true }
    for (const s of this.shafts.filter(s => !s.built && far(s) < 2.5).sort((a, b) => far(a) - far(b))) {
      const urgent = now ? far(s) < 1.5 : far(s) < 0.5
      if (s.work(urgent ? 1e9 : 3)) changed = true
      if (!urgent) break
    }
    if (changed) this.collect()
  }
  /** False where the corridor is hidden, so that its doors can be left out, too. */
  shows(x: number, z: number) { return this.parts[this.partAt(x, z)].visible }
  /** Hides the parts behind the third bend, which nobody can see from x, z. */
  cull(x: number, z: number) {
    const at = this.partAt(x, z)
    for (const step of [-1, 1]) for (let i = at, bends = 0; this.path[i]; i += step) {
      this.parts[i].visible = bends < 3
      // Little can be seen through a shaft: the openings to the corridor are small.
      if (i !== at && this.path[i].shaft) bends++
      if (this.path[i + step] && Math.abs(this.path[i + step].th - this.path[i].th) > 0.2) bends++
    }
    // A hall is larger than the walls around it, so from outside only the closest one on each side may show.
    const c = this.path[at], o = c.shaft && span(c), { s } = onSection(c, x, z), inside = o && this.shaftAt(x, z)
    for (const q of this.shafts) {
      const i = this.path.findIndex(p => p.shaft?.course === q.course)
      q.group.visible = i === at || (!inside && (o && s > o.at + o.len ? i === at + 1 : i === at - 1 || (!o && i === at + 1)))
    }
  }

  /** The same distance along another corridor, for a player who stands in this one while it is rebuilt. */
  carry(x: number, z: number, to: Corridor) {
    let before = 0, best = { d: Infinity, s: 0, off: 0 }
    for (const c of this.path) {
      const { s, off } = onSection(c, x, z), t = Math.min(c.len, Math.max(0, s)), d = Math.hypot(s - t, off)
      if (d < best.d) best = { d, s: before + t, off }
      before += c.len
    }
    let left = best.s
    const c = to.path.find(p => (left <= p.len ? true : ((left -= p.len), false))) ?? to.path[to.path.length - 1], o = span(c)
    left = Math.min(Math.max(left, 1), c.len - 1)
    if (o && left > o.at - 0.6 && left < o.at + o.len + 0.6) left = o.at - 0.6
    return along(c, left, Math.max(-1.6, Math.min(1.6, best.off)))
  }
}

/** The upper part of an eight-sided frame, turned by `roll`. */
function twistedArch(k: Kit, roll: number, st: Style) {
  const at = (i: number) => { const a = (i * Math.PI) / 4 + roll; return [Math.cos(a) * 2.45, 1.75 + Math.sin(a) * 1.72] }
  for (let i = 0; i < 8; i++) {
    const [x0, y0] = at(i), [x1, y1] = at(i + 1), len = Math.hypot(x1 - x0, y1 - y0), x = (x0 + x1) / 2, y = (y0 + y1) / 2, rz = Math.atan2(y1 - y0, x1 - x0)
    if (Math.min(y0, y1) < 1.15) continue
    k.box('metal', x, y, 0, len + 0.08, 0.2, 0.34, { rz, color: st.rib ?? 0x4a535a, bevel: 0.05 })
    k.box('glow', x + Math.sin(rz) * 0.105, y - Math.cos(rz) * 0.105, 0, len * 0.7, 0.012, 0.05, { rz, color: i % 2 ? st.accent : st.light, k: 2.6 })
  }
}

export class Bridge extends Cell {
  private dots: THREE.InstancedMesh
  private stars: { r: number; a: number; y: number; s: number; w: number; color: THREE.Color; node: number }[] = []
  private hubs: THREE.InstancedMesh
  private left = new Sign(3.4, 1.7, 200, 1.35)
  private right = new Sign(3.4, 1.7, 200, 1.35)
  private spin = new THREE.Group()
  constructor(mats: Materials) {
    super('bridge', { x: 0, y: 0, z: -WALL, ry: Math.PI }, 18, 16)
    this.title = 'Bridge'
    this.subtitle = 'Overview of the whole cluster'
    const h = 5.2
    shell(this, mats, { h, style: { ...SHIP, light: 0xcfe6ff }, r: rng('bridge'), window: true, lampPower: 34, lanes: [-4.6, 4.6] })
    const k = new Kit()
    // projector table
    k.cyl('metal', 0, 0.2, 7.5, 1.75, 0.4, { r2: 1.55, seg: 40, color: 0x30373d })
    k.cyl('coated', 0, 0.62, 7.5, 1.3, 0.44, { r2: 1.62, seg: 40, color: 0x3c454c })
    k.cyl('steel', 0, 0.87, 7.5, 1.72, 0.07, { seg: 48 })
    k.cyl('rubber', 0, 0.9, 7.5, 1.45, 0.03, { seg: 48, color: 0x07090b })
    k.add('glow', new THREE.TorusGeometry(1.5, 0.016, 6, 80), 0, 0.915, 7.5, { rx: Math.PI / 2, color: 0x4fc8ff, k: 4 })
    k.add('glow', new THREE.TorusGeometry(1.77, 0.02, 6, 80), 0, 0.05, 7.5, { rx: Math.PI / 2, color: 0x4fc8ff, k: 1.6 })
    this.post(0, 7.5, 1.8)
    // flight stations in front of the window
    for (const u of [-5.2, 0, 5.2]) {
      k.box('metal', u, 0.42, 14.1, 3.6, 0.84, 0.9, { color: 0x30373d, bevel: 0.06 })
      k.box('coated', u, 0.95, 13.9, 3.7, 0.08, 1.1, { color: 0x4a535a, bevel: 0.03, rx: 0.12 })
      for (let i = 0; i < 26; i++) k.box('glow', u - 1.5 + (i % 13) * 0.25, 1.005 + (i > 12 ? 0.022 : 0), 13.62 + (i > 12 ? 0.18 : 0), 0.13, 0.012, 0.07, { color: [0x4fc8ff, 0xffb14a, 0x7dffb0, 0xeaf6ff][(i * 7) % 4], k: (i * 5) % 3 ? 0.9 : 0.15, rx: 0.12 })
      this.wall(u - 1.85, 13.4, u + 1.85, 14.7)
      // chair
      k.cyl('steel', u, 0.25, 12.4, 0.06, 0.5)
      k.cyl('metal', u, 0.03, 12.4, 0.36, 0.06, { seg: 20, color: 0x30373d })
      k.box('rubber', u, 0.55, 12.4, 0.62, 0.14, 0.6, { color: 0x2a2320, bevel: 0.06 })
      k.box('rubber', u, 1.0, 12.08, 0.6, 0.85, 0.14, { color: 0x2a2320, bevel: 0.06, rx: 0.12 })
      for (const s of [-1, 1]) k.box('metal', u + s * 0.36, 0.76, 12.4, 0.07, 0.06, 0.46, { color: 0x4a535a })
      this.post(u, 12.3, 0.4)
    }
    // frames of the two wall screens
    for (const s of [-1, 1]) k.box('metal', s * 8.72, 2.35, 7.5, 0.14, 1.95, 3.66, { color: 0x15181b, bevel: 0.04 })
    k.build(mats, this.group)
    ;[this.left, this.right].forEach((sign, i) => {
      const s = i ? 1 : -1
      sign.mesh.position.set(s * 8.63, 2.35, 7.5)
      sign.mesh.rotation.y = (-s * Math.PI) / 2
      this.group.add(sign.mesh)
      this.lamp(s * 7.6, 2.4, 7.5, 0x59b8e6, 5, 5)
    })
    const cone = haze(this.group, mats, [{ x: 0, y: 3.5, z: 7.5, r0: 2.3, r1: 1.4, h: 2.6, color: new THREE.Color(0x2f9fe0).multiplyScalar(0.09) }])
    // Haze is brightest at its upper end; the projector should be brightest at the table.
    const uv = cone.geometry.attributes.uv
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i))
    this.lamp(0, 1.8, 7.5, 0x4fc8ff, 14, 8)
    const dot = white(new THREE.IcosahedronGeometry(0.034, 1)), hub = white(new THREE.OctahedronGeometry(0.11, 0))
    this.dots = new THREE.InstancedMesh(dot, mats.glow, 600)
    this.hubs = new THREE.InstancedMesh(hub, mats.glow, 24)
    for (const m of [this.dots, this.hubs]) { m.count = 0; m.frustumCulled = false; this.spin.add(m) }
    this.dots.setColorAt(0, new THREE.Color())
    this.hubs.setColorAt(0, new THREE.Color())
    this.spin.position.set(0, 2.05, 7.5)
    this.group.add(this.spin)
    this.targets.push({ ref: 'cluster:cluster', pos: this.world(0, 1.7, 7.5), radius: 1.1 })
    this.update = (dt, t) => this.tick(dt, t)
  }

  /** The hologram: each node is a star, its pods circle around it. */
  refresh(store: Store, plan: ShipPlan) {
    const count = new Map<string, number>()
    this.stars = [...store.data.pods.values()].slice(0, 600).map(p => {
      const node = plan.nodes.indexOf(p.node), i = count.get(p.node) ?? 0
      count.set(p.node, i + 1)
      const shell = Math.floor(i / 14)
      return { r: 0.24 + shell * 0.09, a: i * 2.399, y: ((i * 0.618) % 1) - 0.5, s: 0.9 - shell * 0.12, w: p.health === 'failing' ? 1.9 : 1, node, color: new THREE.Color(HEALTH_COLOR[p.health]).multiplyScalar(p.health === 'done' ? 0.4 : 1.9) }
    })
    this.dots.count = this.stars.length
    this.hubs.count = Math.min(24, plan.nodes.length)
    for (let i = 0; i < this.hubs.count; i++) this.hubs.setColorAt(i, new THREE.Color(nodeColor(i)).multiplyScalar(store.data.nodes.get(plan.nodes[i])?.ready ? 3 : 0.15))
    this.stars.forEach((s, i) => this.dots.setColorAt(i, s.color))
    this.dots.instanceColor!.needsUpdate = this.hubs.instanceColor!.needsUpdate = true

    const pods = [...store.data.pods.values()], by = (h: Health) => pods.filter(p => p.health === h).length, c = store.cluster
    const rows: [string, string, string][] = [
      ['Nodes', `${[...store.data.nodes.values()].filter(n => n.ready).length} of ${store.data.nodes.size} ready`, '#5fd6ff'], ['Rooms', `${store.data.namespaces.size} namespaces`, '#5fd6ff'],
      ['Running', `${by('ok')} pods`, HEALTH_COLOR.ok], ['Starting', `${by('starting')} pods`, HEALTH_COLOR.starting], ['Degraded', `${by('degraded')} pods`, HEALTH_COLOR.degraded], ['Failing', `${by('failing')} pods`, HEALTH_COLOR.failing],
    ]
    this.left.draw(JSON.stringify([rows, c?.version]), (g, w) => {
      text(g, c?.name || 'Kubernetes cluster', 0.14, 0.2, 0.24, '#f2fafc', w - 1.3, 700)
      text(g, c?.version ?? '', w - 0.14, 0.2, 0.15, '#8fb8c6', 1.1, 500, 'right')
      rows.forEach(([a, b, col], i) => {
        const y = 0.5 + i * 0.2
        g.fillStyle = col
        g.fillRect(0.14, y - 0.055, 0.035, 0.11)
        text(g, a, 0.27, y, 0.145, '#bcd3dc', 1, 500)
        text(g, b, 1.35, y, 0.145, '#f2fafc', w - 1.5, 600)
      })
    })
    const ev = [...store.data.events.values()].sort((a, b) => b.last - a.last).slice(0, 5)
    this.right.draw(JSON.stringify(ev.map(e => [e.object, e.reason])), (g, w) => {
      text(g, 'Recent warnings', 0.14, 0.2, 0.2, '#f2fafc', w - 0.3, 700)
      if (!ev.length) text(g, 'None in the last 15 minutes', 0.14, 0.5, 0.14, '#8fb8c6', w - 0.3, 500)
      ev.forEach((e, i) => {
        text(g, e.reason, 0.14, 0.5 + i * 0.235, 0.135, HEALTH_COLOR.starting, 1.15, 600)
        text(g, `${e.ns ? e.ns + ' / ' : ''}${e.object}`, 1.35, 0.5 + i * 0.235, 0.125, '#bcd3dc', w - 1.5, 500)
      })
    })
  }
  private m = new THREE.Matrix4()
  private tick(_: number, t: number) {
    const n = Math.max(1, this.hubs.count), R = n === 1 ? 0 : Math.min(0.95, 0.42 + n * 0.09)
    const hub = (i: number): [number, number, number] => (i < 0 ? [0, 0.72, 0] : [Math.cos((i / n) * 6.283 + t * 0.08) * R, Math.sin(t * 0.5 + i * 1.7) * 0.07, Math.sin((i / n) * 6.283 + t * 0.08) * R])
    for (let i = 0; i < this.hubs.count; i++) { this.m.makeRotationY(t * 0.6).setPosition(...hub(i)); this.hubs.setMatrixAt(i, this.m) }
    this.stars.forEach((s, i) => {
      const [x, y, z] = hub(Math.min(s.node, 23)), a = s.a + t * s.s * 0.5
      this.m.makeScale(s.w, s.w, s.w).setPosition(x + Math.cos(a) * s.r, y + s.y * 0.36, z + Math.sin(a) * s.r)
      this.dots.setMatrixAt(i, this.m)
    })
    this.dots.instanceMatrix.needsUpdate = this.hubs.instanceMatrix.needsUpdate = true
  }
}

/** Every node is a generator. Its colour marks the engines it feeds. */
export class PowerHall extends Cell {
  private gens: { name: string; rotor: THREE.Object3D; core: THREE.InstancedMesh; sign: Sign; speed: number; angle: number }[] = []
  private load = new Map<string, { ready: boolean; load: number }>()
  constructor(plan: ShipPlan, mats: Materials) {
    super('power', POWER_FRAME, POWER.w, plan.powerDepth)
    this.title = 'Power hall'
    const h = 6.6, st = { ...SHIP, accent: 0xc9a227, light: 0xffe9cf }
    shell(this, mats, { h, style: st, r: rng('power'), window: true, lampPower: 85, lanes: [0] })
    haze(this.group, mats, lampSteps(this.d).map(z => ({ x: 0, y: h - 0.36, z, r0: 0.5, r1: 2, h: h - 0.6, color: new THREE.Color(st.light).multiplyScalar(0.05) })))
    plan.nodes.forEach((name, i) => {
      const { u, v } = powerSlot(i), g = new THREE.Group(), k = new Kit(), tint = new THREE.Color(nodeColor(i))
      g.position.set(u, 0, v)
      g.rotation.y = u > 0 ? -Math.PI / 2 : Math.PI / 2
      const lathe = (p: [number, number][]) => new THREE.LatheGeometry(p.map(q => new THREE.Vector2(...q)), 44)
      k.cyl('metal', 0, 0.14, 0, 2.0, 0.28, { seg: 12, color: 0x30373d })
      k.add('steel', lathe([[0, 0.28], [1.6, 0.28], [1.66, 0.4], [1.66, 0.85], [1.5, 1.0], [1.5, 1.2], [1.1, 1.4], [0, 1.4]]))
      k.add('steel', lathe([[0, 3.7], [1.1, 3.7], [1.5, 3.9], [1.5, 4.3], [1.3, 4.5], [0.7, 4.9], [0.4, 5.0], [0, 5.0]]))
      k.cyl('coated', 0, 1.1, 0, 1.52, 0.16, { seg: 44, color: st.accent })
      k.cyl('steel', 0, 5.7, 0, 0.3, 1.5, { seg: 20, color: 0xb8744a })
      for (let j = 0; j < 6; j++) {
        const a = (j * Math.PI) / 3 + Math.PI / 6
        k.box('metal', Math.cos(a) * 1.42, 2.55, Math.sin(a) * 1.42, 0.2, 2.6, 0.32, { ry: -a, color: 0x3a4249, bevel: 0.05 })
        k.box('glow', Math.cos(a) * 1.53, 2.55, Math.sin(a) * 1.53, 0.012, 2.0, 0.04, { ry: -a, color: tint, k: 2.6 })
        k.tube('steel', [[Math.cos(a + 0.5) * 1.5, 0.7, Math.sin(a + 0.5) * 1.5], [Math.cos(a + 0.5) * 1.95, 0.8, Math.sin(a + 0.5) * 1.95], [Math.cos(a + 0.5) * 1.95, 0.2, Math.sin(a + 0.5) * 1.95]], 0.08, { color: 0xc27a4c, seg: 12, tension: 0.4 })
      }
      for (const y of [1.44, 3.68]) k.add('glow', new THREE.TorusGeometry(1.12, 0.022, 6, 60), 0, y, 0, { rx: Math.PI / 2, color: tint, k: 3 })
      k.box('metal', 0, 0.65, 2.12, 0.3, 1.0, 0.2, { color: 0x3a4249, bevel: 0.04 })
      k.box('metal', 0, 1.5, 2.1, 1.96, 1.06, 0.1, { color: 0x15181b, bevel: 0.03, rx: -0.2 })
      k.build(mats, g)
      const rk = new Kit()
      for (const y of [1.9, 2.55, 3.2]) {
        rk.add('steel', new THREE.TorusGeometry(0.95, 0.075, 10, 48), 0, y, 0, { rx: Math.PI / 2 })
        for (let j = 0; j < 12; j++) rk.box('metal', Math.cos((j * Math.PI) / 6) * 0.98, y, Math.sin((j * Math.PI) / 6) * 0.98, 0.3, 0.36, 0.14, { ry: (-j * Math.PI) / 6, color: 0x7d878d, bevel: 0.03 })
      }
      const rotor = new THREE.Group()
      rk.build(mats, rotor)
      const core = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.62, 0.62, 2.3, 28, 1, true), plasmaMaterial(mats.time, 0.62), 1)
      core.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 2.55, 0))
      core.setColorAt(0, tint)
      core.frustumCulled = false
      const sign = new Sign(1.84, 0.94, 240, 1.35)
      sign.mesh.position.set(0, 1.511, 2.153)
      sign.mesh.rotation.x = -0.2
      g.add(rotor, core, sign.mesh)
      this.group.add(g)
      this.post(u, v, 2.05)
      this.gens.push({ name, rotor, core, sign, speed: 0, angle: i })
      this.targets.push({ ref: `nodes:${name}`, pos: this.world(u, 2, v), radius: 1.9 })
      this.lamp(u - Math.sign(u) * 2.3, 2.6, v, tint, 14, 8)
      this.hums.push({ pos: this.world(u, 2, v), kind: 'generator', level: () => (this.load.get(name)?.ready ? 0.6 + this.load.get(name)!.load * 0.4 : 0), pitch: () => 0.85 + (this.load.get(name)?.load ?? 0) * 0.35 })
    })
    this.update = dt => {
      for (const g of this.gens) {
        const l = this.load.get(g.name), want = l?.ready ? 0.8 + l.load * 7 : 0
        g.speed += (want - g.speed) * (1 - Math.exp(-dt * 0.8))
        g.angle += g.speed * dt
        g.rotor.rotation.y = g.angle
      }
    }
  }
  refresh(store: Store, plan: ShipPlan) {
    this.subtitle = `${plan.nodes.length} ${plan.nodes.length === 1 ? 'node' : 'nodes'}`
    this.gens.forEach((g, i) => {
      const n = store.data.nodes.get(g.name)
      if (!n) return
      const live = !!store.cluster?.metrics && n.cpuUse > 0, cpu = (live ? n.cpuUse : n.cpuReq) / Math.max(1, n.cpu), mem = (live ? n.memUse : n.memReq) / Math.max(1, n.mem)
      this.load.set(g.name, { ready: n.ready, load: Math.min(1, cpu) })
      g.core.setColorAt(0, new THREE.Color(nodeColor(i)).multiplyScalar(n.ready ? 1.1 + cpu * 1.6 : 0.03))
      g.core.instanceColor!.needsUpdate = true
      const state = !n.ready ? 'Not ready' : n.cordoned ? 'Cordoned' : n.pressure?.length ? n.pressure[0] : 'Ready', col = !n.ready ? HEALTH_COLOR.failing : state === 'Ready' ? '#7dffb0' : HEALTH_COLOR.starting
      const bars: [string, number, string][] = [
        [live ? 'CPU used' : 'CPU requested', cpu, `${Math.round(cpu * 100)} %`], [live ? 'Memory used' : 'Memory requested', mem, `${((live ? n.memUse : n.memReq) / GiB).toFixed(1)} of ${(n.mem / GiB).toFixed(0)} GiB`], ['Pods', n.pods / Math.max(1, n.maxPods), `${n.pods} of ${n.maxPods}`],
      ]
      g.sign.draw(JSON.stringify([state, bars]), (c, w) => {
        c.fillStyle = css(nodeColor(i))
        c.fillRect(0, 0, w, 0.03)
        text(c, n.name, 0.08, 0.15, 0.15, '#f2fafc', w - 0.65, 700)
        text(c, state, w - 0.08, 0.15, 0.1, col, 0.55, 600, 'right')
        if (n.controlPlane) text(c, 'control plane node', 0.08, 0.275, 0.075, '#8fb8c6', w - 0.2, 500)
        bars.forEach(([a, f, b], j) => {
          const y = 0.42 + j * 0.185
          text(c, a, 0.08, y, 0.08, '#bcd3dc', 0.8, 500)
          text(c, b, w - 0.08, y, 0.08, '#f2fafc', 0.8, 600, 'right')
          c.fillStyle = '#16252d'
          c.fillRect(0.08, y + 0.058, w - 0.16, 0.035)
          c.fillStyle = f > 0.9 ? HEALTH_COLOR.failing : css(nodeColor(i))
          c.fillRect(0.08, y + 0.058, (w - 0.16) * Math.min(1, f), 0.035)
        })
      })
    })
  }
}

const PARTS = [
  { key: 'etcd', name: 'etcd', job: 'The memory of the cluster', u: -8, v: 9 },
  { key: 'kube-scheduler', name: 'Scheduler', job: 'Chooses a node for each pod', u: 8, v: 9 },
  { key: 'kube-controller-manager', name: 'Controller manager', job: 'Keeps reality in line with the plan', u: 0, v: 23.5 },
]
/** The lowest deck: the API server as the main reactor, with the other control plane parts around it. */
export class ControlDeck extends Cell {
  private cores: { mesh: THREE.InstancedMesh; key: string }[] = []
  private spinners: { o: THREE.Object3D; axis: 'x' | 'y' | 'z'; speed: number; key: string }[] = []
  private signs = new Map<string, Sign>()
  private health = new Map<string, Health>()
  private arm!: THREE.Group
  constructor(mats: Materials) {
    super('lower', { x: CORRIDOR_W / 2 + WALL * 2 + LIFT.size, y: LOWER_Y, z: LIFT.z, ry: Math.PI / 2 }, 26, 28)
    this.title = 'Control plane'
    this.subtitle = 'The lowest deck'
    const h = 9.2, C = 14, st = { accent: 0xa8443c, panel: 0x8f9aa1, lower: 0x2c343a, light: 0xbfe0ff }
    shell(this, mats, { h, style: st, r: rng('control-plane'), lampPower: 130, lanes: [-7.5, 7.5] })
    haze(this.group, mats, lampSteps(28).flatMap(z => [-7.5, 7.5].map(x => ({ x, y: h - 0.36, z, r0: 0.6, r1: 2.8, h: h - 0.6, color: new THREE.Color(st.light).multiplyScalar(0.05) }))))
    const k = new Kit(), lathe = (p: [number, number][], n = 64) => new THREE.LatheGeometry(p.map(q => new THREE.Vector2(...q)), n)
    k.move(0, 0, C, 0, () => {
      k.cyl('metal', 0, 0.18, 0, 4.0, 0.36, { seg: 16, color: 0x2a3036 })
      k.add('steel', lathe([[0, 0.36], [3.3, 0.36], [3.4, 0.5], [3.4, 1.1], [3.0, 1.35], [3.0, 1.6], [2.3, 2.0], [1.7, 2.05], [0, 2.05]]))
      k.add('steel', lathe([[0, 7.0], [1.7, 7.0], [2.3, 7.05], [3.0, 7.5], [3.0, 8.1], [2.4, 8.6], [1.6, 9.2], [0, 9.2]]))
      k.cyl('coated', 0, 1.48, 0, 3.03, 0.18, { seg: 64, color: st.accent })
      for (const y of [2.1, 6.95]) k.add('glow', new THREE.TorusGeometry(1.75, 0.035, 8, 90), 0, y, 0, { rx: Math.PI / 2, color: 0x6fd8ff, k: 5 })
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 + Math.PI / 8, x = Math.cos(a), z = Math.sin(a)
        k.box('metal', x * 2.5, 4.5, z * 2.5, 0.3, 5.3, 0.45, { ry: -a, color: 0x3a4249, bevel: 0.07 })
        k.box('steel', x * 2.68, 4.5, z * 2.68, 0.06, 4.6, 0.16, { ry: -a })
        k.tube('steel', [[x * 3.1, 0.9, z * 3.1], [x * 3.75, 1.0, z * 3.75], [x * 3.75, 0.3, z * 3.75]], 0.13, { color: 0xc27a4c, seg: 14, tension: 0.4 })
      }
      // guard rail
      for (let i = 0; i < 40; i++) { const a = (i * Math.PI) / 20; k.cyl('steel', Math.cos(a) * 4.5, 0.52, Math.sin(a) * 4.5, 0.025, 1.04, { seg: 6 }) }
      for (const y of [0.55, 1.04]) k.add('steel', new THREE.TorusGeometry(4.5, 0.032, 8, 96), 0, y, 0, { rx: Math.PI / 2 })
    })
    this.post(0, C, 4.62)
    for (const p of PARTS) {
      const du = p.u, dv = p.v - C, l = Math.hypot(du, dv)
      k.cyl('metal', p.u, 0.15, p.v, 1.9, 0.3, { seg: 12, color: 0x2a3036 })
      k.add('glow', new THREE.TorusGeometry(1.86, 0.018, 6, 64), p.u, 0.305, p.v, { rx: Math.PI / 2, color: 0x6fd8ff, k: 1.8 })
      this.post(p.u, p.v, 1.95)
      const a = Math.atan2(-dv, du) // trunk line to the reactor
      k.box('metal', (du / l) * (l + 2.2) / 2, 0.07, C + ((dv / l) * (l + 2.2)) / 2, l - 5.6, 0.14, 0.7, { ry: a, color: 0x2a3036, bevel: 0.03 })
      k.box('glow', (du / l) * (l + 2.2) / 2, 0.145, C + ((dv / l) * (l + 2.2)) / 2, l - 5.8, 0.012, 0.08, { ry: a, color: 0x6fd8ff, k: 1.6 })
      k.cyl('steel', p.u, h - 1.4, p.v, 0.22, 2.8, { seg: 16, color: 0xb8744a })
    }
    // etcd: a vault of memory rods
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5, x = -8 + Math.cos(a) * 0.95, z = 9 + Math.sin(a) * 0.95
      k.cyl('metal', x, 2.1, z, 0.17, 3.5, { seg: 10, color: 0x4a535a })
      for (let j = 0; j < 9; j++) k.cyl('glow', x, 0.75 + j * 0.34, z, 0.176, 0.035, { seg: 10, color: 0x6fd8ff, k: (i * 3 + j * 5) % 4 ? 1.5 : 0.2 })
    }
    k.cyl('steel', -8, 0.45, 9, 1.3, 0.3, { seg: 40 })
    k.cyl('steel', -8, 4.0, 9, 1.3, 0.35, { seg: 40 })
    // scheduler: a loading arm above a ring of cradles
    k.cyl('steel', 8, 0.8, 9, 0.55, 1.0, { r2: 0.4, seg: 28 })
    for (let i = 0; i < 6; i++) { const a = (i * Math.PI) / 3; k.box('metal', 8 + Math.cos(a) * 1.35, 0.55, 9 + Math.sin(a) * 1.35, 0.5, 0.5, 0.5, { ry: -a, color: 0x4a535a, bevel: 0.05 }); k.box('glow', 8 + Math.cos(a) * 1.35, 0.81, 9 + Math.sin(a) * 1.35, 0.3, 0.02, 0.3, { ry: -a, color: 0xffb14a, k: 1.3 }) }
    // controller manager: a gyroscope
    k.cyl('steel', 0, 0.7, 23.5, 0.8, 0.8, { r2: 0.3, seg: 28 })
    k.build(mats, this.group)

    const core = (key: string, r: number, len: number, u: number, y: number, v: number) => {
      const m = new THREE.InstancedMesh(new THREE.CylinderGeometry(r, r, len, 40, 1, true), plasmaMaterial(mats.time, r), 1)
      m.setMatrixAt(0, new THREE.Matrix4().makeTranslation(u, y, v))
      m.setColorAt(0, new THREE.Color(0))
      m.frustumCulled = false
      this.group.add(m)
      this.cores.push({ mesh: m, key })
    }
    core('kube-apiserver', 1.25, 5, 0, 4.5, C)
    core('etcd', 0.42, 3.3, -8, 2.2, 9)
    core('kube-controller-manager', 0.34, 0.9, 0, 2.6, 23.5)
    const spinner = (key: string, axis: 'x' | 'y' | 'z', speed: number, u: number, y: number, v: number, fill: (k: Kit) => void) => {
      const o = new THREE.Group(), kk = new Kit()
      fill(kk)
      kk.build(mats, o)
      o.position.set(u, y, v)
      this.group.add(o)
      this.spinners.push({ o, axis, speed, key })
      return o
    }
    const coil = (R: number, n: number) => (kk: Kit) => {
      kk.add('steel', new THREE.TorusGeometry(R, 0.09, 10, 72), 0, 0, 0, { rx: Math.PI / 2 })
      for (let i = 0; i < n; i++) { const a = (i * 2 * Math.PI) / n; kk.box('metal', Math.cos(a) * R, 0, Math.sin(a) * R, 0.38, 0.5, 0.34, { ry: -a, color: 0x7d878d, bevel: 0.05 }); kk.box('glow', Math.cos(a) * (R + 0.2), 0, Math.sin(a) * (R + 0.2), 0.012, 0.26, 0.05, { ry: -a, color: 0x6fd8ff, k: 3 }) }
    }
    spinner('kube-apiserver', 'y', 0.7, 0, 3.2, C, coil(1.85, 10))
    spinner('kube-apiserver', 'y', -0.95, 0, 4.5, C, coil(1.85, 14))
    spinner('kube-apiserver', 'y', 0.7, 0, 5.8, C, coil(1.85, 10))
    const hoop = (R: number) => (kk: Kit) => { kk.add('steel', new THREE.TorusGeometry(R, 0.06, 10, 60)); for (const s of [-1, 1]) kk.cyl('steel', s * R, 0, 0, 0.11, 0.3, { rz: Math.PI / 2, seg: 14 }) }
    spinner('kube-controller-manager', 'y', 0.9, 0, 2.6, 23.5, hoop(1.3))
    spinner('kube-controller-manager', 'x', 1.3, 0, 2.6, 23.5, hoop(1.08))
    spinner('kube-controller-manager', 'z', 1.7, 0, 2.6, 23.5, hoop(0.86))
    this.arm = spinner('kube-scheduler', 'y', 0.55, 8, 1.3, 9, kk => {
      kk.cyl('steel', 0, 0.2, 0, 0.32, 0.5, { seg: 24 })
      kk.box('coated', 0.3, 0.95, 0, 0.26, 1.4, 0.26, { rz: -0.35, color: 0xd8a02a, bevel: 0.05 })
      kk.cyl('steel', 0.55, 1.62, 0, 0.17, 0.36, { rx: Math.PI / 2, seg: 18 })
      kk.box('coated', 0.98, 1.38, 0, 1.0, 0.2, 0.2, { rz: -0.5, color: 0xd8a02a, bevel: 0.04 })
      kk.cyl('steel', 1.36, 0.92, 0, 0.09, 0.5, { seg: 14 })
      for (const s of [-1, 1]) kk.box('metal', 1.36, 0.6, s * 0.13, 0.12, 0.26, 0.05, { color: 0x4a535a })
      kk.box('glow', 1.36, 0.64, 0, 0.05, 0.05, 0.14, { color: 0xffb14a, k: 4 })
    })

    const label = (key: string, u: number, v: number, ry: number) => {
      const post = new Kit()
      post.move(u, 0, v, ry, () => { post.box('metal', 0, 0.55, 0, 0.14, 1.1, 0.12, { color: 0x3a4249 }); post.box('metal', 0, 1.42, 0, 2.06, 0.82, 0.08, { color: 0x15181b, bevel: 0.03 }) })
      post.build(mats, this.group)
      const s = new Sign(1.96, 0.72, 240, 1.4)
      s.mesh.position.set(u + Math.sin(ry) * 0.045, 1.42, v + Math.cos(ry) * 0.045)
      s.mesh.rotation.y = ry
      this.group.add(s.mesh)
      this.signs.set(key, s)
    }
    label('kube-apiserver', 0, C - 5, Math.PI)
    label('etcd', -5.7, 7.2, Math.PI * 0.8)
    label('kube-scheduler', 5.7, 7.2, -Math.PI * 0.8)
    label('kube-controller-manager', 3.0, 22.3, Math.PI * 0.75)
    this.lamp(0, 4.5, C - 3.3, 0x4fb8ff, 80, 16)
    this.lamp(-3.2, 3, C + 3, 0x4fb8ff, 40, 12)
    this.lamp(3.2, 3, C + 3, 0x4fb8ff, 40, 12)
    this.lamp(-6.2, 2.4, 8, 0x6fd8ff, 14, 7)
    this.lamp(6.2, 2.4, 8, 0xffb14a, 14, 7)
    this.hums.push({ pos: this.world(0, 3, C), kind: 'reactor', level: () => 1, pitch: () => 1 })
    this.update = (dt, t) => {
      for (const s of this.spinners) if (this.health.get(s.key) !== 'failing') s.o.rotation[s.axis] += s.speed * dt
      // The arm rests at each cradle, so it looks like it is placing something.
      if (this.health.get('kube-scheduler') !== 'failing') { const step = t * 0.4, i = Math.floor(step), f = Math.min(1, (step - i) * 2.2); this.arm.rotation.y = -(i + f * f * (3 - 2 * f)) * (Math.PI / 3) }
    }
  }

  refresh(store: Store) {
    const found = new Map<string, [string, Pod]>()
    for (const [id, p] of store.data.pods) { const part = controlPlanePart(p); if (part && (!found.has(part) || p.health !== 'ok')) found.set(part, [id, p]) }
    const c = store.cluster
    this.targets = []
    const all = [{ key: 'kube-apiserver', name: 'API server', job: 'Everything goes through here', u: 0, v: 14 }, ...PARTS]
    for (const p of all) {
      const pod = found.get(p.key)
      const check = p.key === 'etcd' ? c?.checks?.find(x => x.name === 'etcd') : undefined
      // Managed clusters hide these pods, but the API server still answers for itself and etcd.
      const health: Health = p.key === 'kube-apiserver' ? (c?.apiReady ? 'ok' : 'failing') : pod ? pod[1].health : check ? (check.ok ? 'ok' : 'failing') : 'ok'
      this.health.set(p.key, health)
      const state = p.key === 'kube-apiserver' ? (c?.apiReady ? `Ready, ${c.version}` : 'Not ready') : pod ? pod[1].status : check ? (check.ok ? 'Healthy' : 'Not healthy') : 'Run by your provider'
      this.signs.get(p.key)!.draw(state, (g, w) => {
        text(g, p.name, 0.1, 0.17, 0.22, '#f2fafc', w - 0.2, 700)
        text(g, p.job, 0.1, 0.36, 0.105, '#8fb8c6', w - 0.2, 500)
        text(g, state, 0.1, 0.56, 0.13, HEALTH_COLOR[health], w - 0.2, 600)
      })
      this.targets.push({ ref: pod ? `pods:${pod[0]}` : 'cluster:cluster', pos: this.world(p.u, 2.4, p.v), radius: p.key === 'kube-apiserver' ? 3.2 : 1.7 })
      for (const x of this.cores) if (x.key === p.key) { x.mesh.setColorAt(0, new THREE.Color(health === 'ok' ? 0x45b8ff : LOOK[health].color).multiplyScalar(2.1)); x.mesh.instanceColor!.needsUpdate = true }
    }
  }
}

/** The shaft with its cabin. The cabin is open towards both decks; fixed doors close the shaft. */
export class Lift extends Cell {
  readonly cabin = new THREE.Group()
  y = 0
  moving = false
  private goal = 0
  private speed = 0
  constructor(mats: Materials) {
    super('lift', { x: CORRIDOR_W / 2 + WALL, y: 0, z: LIFT.z, ry: Math.PI / 2 }, LIFT.size, LIFT.size)
    this.title = 'Lift'
    const S = LIFT.size, h = 2.9, k = new Kit(), st = SHIP
    // cabin
    k.box('metal', 0, -0.08, S / 2, S - 0.1, 0.16, S - 0.06, { color: 0x4a535a })
    k.box('rubber', 0, 0.004, S / 2, S - 0.7, 0.02, S - 0.7, { color: 0x1c2023 })
    k.box('metal', 0, h + 0.06, S / 2, S - 0.1, 0.12, S - 0.06, { color: 0x30373d })
    k.box('glow', 0, h - 0.01, S / 2, 1.5, 0.02, 1.5, { color: st.light, k: 5 })
    for (const s of [-1, 1]) {
      k.box('coated', s * (S / 2 - 0.08), h / 2, S / 2, 0.08, h, S - 0.2, { color: 0xb9c0c4 })
      k.box('coated', s * (S / 2 - 0.13), 0.45, S / 2, 0.04, 0.7, S - 0.4, { color: 0x3c454c })
      k.cyl('steel', s * (S / 2 - 0.2), 1.0, S / 2, 0.025, S - 0.7, { rx: Math.PI / 2, seg: 10 })
      k.box('glow', s * (S / 2 - 0.11), 2.45, S / 2, 0.02, 0.03, S - 0.5, { color: st.light, k: 2.4 })
      for (const v of [0.12, S - 0.12]) k.box('metal', s * (S / 2 - 0.12), h / 2, v, 0.18, h, 0.18, { color: 0x4a535a, bevel: 0.04 })
    }
    k.box('metal', S / 2 - 0.2, 1.4, 1.0, 0.1, 0.5, 0.3, { color: 0x15181b })
    k.box('glow', S / 2 - 0.255, 1.5, 1.0, 0.01, 0.12, 0.12, { color: 0x4fc8ff, k: 2.5 })
    k.box('glow', S / 2 - 0.255, 1.3, 1.0, 0.01, 0.12, 0.12, { color: 0xffb14a, k: 2.5 })
    k.build(mats, this.cabin)
    this.group.add(this.cabin)
    // shaft
    const top = 3.4, H = top - LOWER_Y
    for (const [v, ry] of [[-0.02, 0], [S + 0.02, Math.PI]] as const) k.move(0, 0, v, ry, () => {
      const gaps = ry ? [LOWER_Y, LOWER_Y + DOOR.h] : [0, DOOR.h], w = S / 2 - DOOR.w / 2
      for (const s of [-1, 1]) k.box('metal', s * (DOOR.w / 2 + w / 2), top - H / 2, -0.05, w, H, 0.1, { color: 0x23282d, bevel: 0 })
      for (const [a, b] of [[LOWER_Y, gaps[0]], [gaps[1], top]]) if (b - a > 0.1) k.box('metal', 0, (a + b) / 2, -0.05, DOOR.w, b - a, 0.1, { color: 0x23282d, bevel: 0 })
      for (let y = LOWER_Y + 1.5; y < top; y += 2) if (y < gaps[0] - 0.4 || y > gaps[1] + 0.3) {
        k.box('coated', 0, y, 0.0, S - 0.7, 0.9, 0.05, { color: 0x59636a })
        k.box('glow', 0, y + 0.72, 0.0, S - 1.2, 0.05, 0.03, { color: 0xffb14a, k: 3.5 })
      }
    })
    k.build(mats, this.group)
    this.wall(-S / 2 - 0.1, 0, -S / 2 + 0.2, S)
    this.wall(S / 2 - 0.2, 0, S / 2 + 0.1, S)
    for (const v of [0, S]) { this.wall(-S / 2, v - 0.15, -DOOR.w / 2, v + 0.15); this.wall(DOOR.w / 2, v - 0.15, S / 2, v + 0.15) }
    this.targets.push({ ref: 'lift', pos: this.world(0, 1.4, S / 2), radius: 1.2 })
    this.lamp(0, 2.6, S / 2, st.light, 14, 7, true)
  }
  call(deck: 'main' | 'lower') { const g = deck === 'main' ? 0 : LOWER_Y; if (g !== this.goal) { this.goal = g; this.moving = true } }
  jump(deck: 'main' | 'lower') { this.goal = this.y = deck === 'main' ? 0 : LOWER_Y; this.moving = false; this.speed = 0; this.settle() }
  get at(): 'main' | 'lower' | null { return this.moving ? null : this.goal === 0 ? 'main' : 'lower' }
  /** Called every frame. `hold` keeps the lift waiting until its doors are shut. */
  step(dt: number, hold: boolean) {
    if (!this.moving) return
    if (!hold) {
      const left = Math.abs(this.goal - this.y), v = Math.min(3.4, Math.sqrt(2 * 1.6 * left) + 0.05)
      this.speed = Math.min(v, this.speed + dt * 1.6)
      this.y += Math.sign(this.goal - this.y) * Math.min(left, this.speed * dt)
      if (Math.abs(this.goal - this.y) < 0.002) { this.y = this.goal; this.moving = false; this.speed = 0 }
    }
    this.settle()
  }
  private settle() {
    this.cabin.position.y = this.y
    this.lamps[0].pos.y = this.y + 2.6
    this.targets[0].pos.y = this.y + 1.4
  }
}
