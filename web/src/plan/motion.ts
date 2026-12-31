// How the player moves. Plain numbers without a browser, because the course
// generator runs the same code to prove that every jump can be made.
import { unplace } from './measure'

/** An upright box, turned by `ry`. `y0` and `y1` are heights above the deck: the player can stand on it or creep below it. */
export interface Box { x: number; z: number; ry: number; hx: number; hz: number; y0: number; y1: number }
/** A box that may move or throw the player up. */
export interface Solid extends Box {
  /** How far it moved since the last step. */
  dx?: number; dy?: number; dz?: number
  /** Upward speed it gives to whoever lands on it. */
  bounce?: number
  /** Throws the player to this point, whatever they do on the way. `up` is how far above both ends the arc rises. */
  fling?: { x: number; y: number; z: number; up: number }
  /** Ice: speed changes slowly. */
  slip?: boolean
  /** Number of the platform in its course, and which of its boxes this is where it has several. */
  pad?: number; part?: number
}
/** A column of air that carries the player up to `y1`. */
export interface Draft extends Box { pad: number }
export type Post = { x: number; z: number; r: number }
/** `abyss` is the height below which somebody has fallen. */
export interface World { walls: Solid[]; posts: Post[]; gaps: Box[]; roof: number; gravity?: number; drafts?: Draft[]; abyss?: number }
/** `f` is forward and `s` is right, from -1 to 1. `press` is true only in the step in which the key goes down. */
export interface Input { f: number; s: number; yaw: number; run: boolean; jump: boolean; press: boolean; creep: boolean }

export const R = 0.32, HEIGHT = 1.8, HEIGHT_LOW = 1.0
/** What a foot climbs without a jump, and what a jump that is slightly too low still reaches. */
const STEP = 0.3, LEDGE = 0.3
// A jump rises 1.08 m and lasts 0.8 s.
export const GRAVITY = 13.5, JUMP = 5.4, WALK = 4, RUN = 7, CREEP = 1.9
/** A jump still counts this long after leaving an edge, and when pressed this long before landing. */
const COYOTE = 0.14, BUFFER = 0.16
/** How fast a draught lifts, and how hard the player can steer while thrown. */
const LIFT = 6.5, STEER = 1.5
/** Below this somebody has fallen. */
export const ABYSS = -4

export class Body {
  feet = 0
  grounded = true
  /** 0 upright, 1 creeping. */
  low = 0
  /** What the player stands on, unless it is the deck. */
  on: Solid | null = null
  vx = 0; vy = 0; vz = 0
  /** Set for one step. `hit` is the speed of a landing. */
  hit = 0; jumped = false; bounced = false; climbed = 0
  /** The draught that carries the player. */
  draft: Draft | null = null
  /** Thrown by a launcher, until the next landing. */
  flung = false
  private air = 0
  private wish = Infinity
  private spent = false

  constructor(readonly pos: { x: number; z: number }) {}
  clone(): Body { return Object.assign(new Body({ x: this.pos.x, z: this.pos.z }), { ...this, pos: { x: this.pos.x, z: this.pos.z } }) }
  stand(feet = 0) { this.feet = feet; this.vx = this.vy = this.vz = this.air = 0; this.grounded = true; this.spent = false; this.wish = Infinity; this.on = this.draft = null; this.flung = false }

  step(dt: number, i: Input, w: World) {
    const { pos } = this, G = w.gravity ?? GRAVITY
    this.hit = this.climbed = 0
    this.jumped = this.bounced = false
    // A platform takes its passenger along.
    if (this.grounded && this.on) {
      const now = this.on.pad === undefined ? this.on : w.walls.find(b => b.pad === this.on!.pad && b.part === this.on!.part && b.pad !== undefined)
      if (now) { pos.x += now.dx ?? 0; pos.z += now.dz ?? 0; this.feet += now.dy ?? 0 }
    }
    // Stay low for as long as something is overhead.
    const creep = i.creep || (this.low > 0.05 && headroom(pos, w.walls, this.feet, w.roof) < this.feet + HEIGHT)
    this.low += Math.sign((creep ? 1 : 0) - this.low) * Math.min(Math.abs((creep ? 1 : 0) - this.low), dt * 6)
    const height = creep ? HEIGHT_LOW : HEIGHT, top = creep ? CREEP : i.run ? RUN : WALK, l = Math.max(1, Math.hypot(i.f, i.s))
    const sin = Math.sin(i.yaw), cos = Math.cos(i.yaw), ease = 1 - Math.exp(-dt * (this.grounded ? (this.on?.slip ? 1.6 : 11) : 4)), sx = (-sin * i.f + cos * i.s) / l, sz = (-cos * i.f - sin * i.s) / l
    if (this.flung) { this.vx += sx * STEER * dt; this.vz += sz * STEER * dt } else {
      this.vx += (sx * top - this.vx) * ease
      this.vz += (sz * top - this.vz) * ease
    }

    const n = Math.max(1, Math.ceil((Math.hypot(this.vx, this.vz) * dt) / 0.15)), step = this.grounded ? STEP : LEDGE
    const solid = w.walls.filter(b => b.y1 > this.feet + step && b.y0 < this.feet + height)
    const pit = this.feet < -0.3 ? w.gaps.find(g => inside(g, pos, 0.3)) : undefined
    for (let j = 0; j < n; j++) {
      pos.x += (this.vx * dt) / n
      pos.z += (this.vz * dt) / n
      if (pit) keepIn(pos, pit)
      collide(pos, solid, w.posts)
    }

    // A draught takes over from legs and gravity.
    this.draft = w.drafts?.find(d => this.feet > d.y0 - 0.1 && this.feet < d.y1 + 0.3 && inside(d, pos, 0.1)) ?? null
    if (this.draft) {
      this.grounded = this.flung = false
      this.on = null
      this.spent = true
      this.air += dt
      this.vy += (Math.max(-1, Math.min(LIFT, (this.draft.y1 - this.feet) * 2.4)) - this.vy) * (1 - Math.exp(-dt * 6))
      this.feet = Math.min(this.feet + this.vy * dt, headroom(pos, w.walls, this.feet, w.roof) - height)
      return
    }

    // up and down
    let ground = w.gaps.some(g => inside(g, pos)) ? -Infinity : 0, on: Solid | null = null
    for (const b of w.walls) if (b.y1 <= this.feet + step + 1e-3 && b.y1 > ground - (b.pad === undefined ? 0 : 1e-6) && inside(b, pos, 0.18)) { ground = b.y1; on = b }
    if (this.feet < -0.3) { ground = -Infinity; on = null }
    if (this.grounded && this.feet > ground + 0.02) this.grounded = false
    this.air = this.grounded ? 0 : this.air + dt
    this.wish = i.press ? 0 : this.wish + dt
    if ((i.jump || this.wish < BUFFER) && !this.spent && !creep && this.air < COYOTE && this.feet > -0.3) {
      this.vy = JUMP
      this.spent = this.jumped = true
      this.grounded = false
      this.wish = Infinity
    }
    if (this.grounded) {
      this.climbed = ground - this.feet
      this.feet = ground
      this.vy = 0
      this.on = on
      if (on?.bounce || on?.fling) this.launch(on, G)
      return
    }
    // The mean of old and new speed keeps the height of a jump the same at every frame rate.
    this.feet += (this.vy - (G * dt) / 2) * dt
    this.vy -= G * dt
    const lid = headroom(pos, w.walls, this.feet, w.roof) - height
    if (this.feet > lid && this.vy > 0) { this.feet = Math.max(ground, lid); this.vy = 0 }
    if (this.feet <= ground && this.vy <= 0) {
      this.hit = -this.vy
      this.feet = ground
      this.on = on
      this.spent = this.flung = false
      if (on?.bounce || on?.fling) this.launch(on, G)
      else { this.vy = 0; this.grounded = true }
    }
  }
  private launch(on: Solid, g: number) {
    this.vy = on.bounce ?? 0
    if (on.fling) {
      const { x, y, z, up } = on.fling, top = Math.max(this.feet, y) + up, t = flight(this.feet, y, up, g)
      this.vy = Math.sqrt(2 * g * (top - this.feet))
      this.vx = (x - this.pos.x) / t
      this.vz = (z - this.pos.z) / t
      this.flung = true
    }
    this.grounded = false
    this.bounced = this.spent = true
    this.wish = Infinity
  }

  /** Where the feet come down if nothing changes on the way, or null above an abyss. */
  landing(w: World): { x: number; y: number; z: number } | null {
    const p = { x: this.pos.x, z: this.pos.z }, dt = 1 / 30, G = w.gravity ?? GRAVITY
    let y = this.feet, vy = this.vy
    for (let t = 0; t < 4; t += dt) {
      const from = y
      p.x += this.vx * dt
      p.z += this.vz * dt
      y += (vy - (G * dt) / 2) * dt
      vy -= G * dt
      if (vy > 0) continue
      let best = w.gaps.some(g => inside(g, p)) ? -Infinity : 0
      for (const b of w.walls) if (b.y1 <= from + 0.05 && b.y1 > best && inside(b, p, 0.18)) best = b.y1
      if (y <= best) return { x: p.x, y: best, z: p.z }
    }
    return null
  }
}

/** Seconds that a throw from height `a` to height `b` takes. */
export const flight = (a: number, b: number, up: number, g: number) => { const top = Math.max(a, b) + up; return (Math.sqrt(2 * (top - a) / g) + Math.sqrt(2 * (top - b) / g)) }

const local = (b: Box, p: { x: number; z: number }) => unplace({ x: b.x, y: 0, z: b.z, ry: b.ry }, p.x, p.z)
export function inside(b: Box, p: { x: number; z: number }, margin = 0) {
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
