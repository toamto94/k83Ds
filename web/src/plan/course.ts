// Parkour courses. Each is grown jump by jump: a platform is only kept if a
// simulated player, who moves with the code of the real one, can reach it.
import { place, type Frame } from './measure'
import { ABYSS, Body, type Box, type Draft, GRAVITY, type Input, JUMP, RUN, type Solid, WALK, type World } from './motion'
import { rng } from './random'

/** In the order in which a ship uses them. */
export const THEMES = ['hangar', 'garden', 'neon', 'void', 'relic', 'foundry', 'orrery', 'cryo', 'storm', 'freight'] as const
export type Theme = (typeof THEMES)[number]
export type PadKind = 'ledge' | 'rest' | 'solid' | 'beam' | 'mover' | 'bounce' | 'beat' | 'crumble' | 'vent' | 'cannon' | 'ice' | 'belt' | 'duct' | 'wheel'
/** A platform. `u` runs across the shaft, `v` along it, `y` is its top. Ledges and rests are checkpoints. */
export interface Pad {
  kind: PadKind; u: number; v: number; y: number; hu: number; hv: number; ry: number
  /** Swings by this much to both sides. With `snap` it stands still at both ends and moves quickly between them. */
  swing?: { u: number; v: number; y: number; period: number; phase: number; snap?: boolean }
  beat?: 0 | 1
  /** Several boxes that circle around u, v. */
  wheel?: { r: number; arms: number; period: number; phase: number }
  /** A vent lifts the player this high. */
  rise?: number
  /** A launcher throws the player to the next platform, in an arc that rises this far above both. */
  up?: number
  /** It gives way this long after somebody has landed on it, and grows back later. */
  hold?: number
  /** Part of a stretch that can be run through without stopping. */
  flow?: boolean
  /** Metres a second along the platform. */
  belt?: number
}
/** `pads` are in the order of the way: the first is the ledge at the entrance, the last the one at the exit. */
export interface Course {
  ns: string; theme: Theme; w: number; len: number; top: number; pads: Pad[]
  /** A hall that is far larger than the course needs, and the gravity in it. */
  vast?: boolean; gravity?: number
}

export const SHAFT_W = 14
export const BOUNCE = 10
/** Platforms of the two beats take turns. For a moment both are there. */
export const BEAT = { half: 1.9, both: 0.5 }
/** A platform that does not hold falls this long after somebody has landed on it, and is back later. */
export const HOLD = 1.5, BACK = 3
/** The tunnel on a platform with a duct: how long it is, and how high inside. */
export const DUCT = { hv: 1.2, h: 1.16 }
const THICK = 0.4, CYCLE = BEAT.half * 2, DT = 1 / 60, FLAT: Frame = { x: 0, y: 0, z: 0, ry: 0 }

export const isCheckpoint = (p: Pad) => p.kind === 'ledge' || p.kind === 'rest'
/** How long a beat platform stays from now on; 0 while it is gone. */
export function beatLeft(beat: 0 | 1, t: number) {
  const at = (((t - beat * BEAT.half) % CYCLE) + CYCLE) % CYCLE
  return Math.max(0, BEAT.half + BEAT.both - at)
}
export function padAt(p: Pad, t: number, part = 0): { u: number; v: number; y: number; there: boolean } {
  const s = p.swing, w = p.wheel
  if (w) { const a = (t / w.period + w.phase + part / w.arms) * Math.PI * 2; return { u: p.u + Math.cos(a) * w.r, v: p.v + Math.sin(a) * w.r, y: p.y, there: true } }
  let k = s ? Math.sin((t / s.period + s.phase) * Math.PI * 2) : 0
  if (s?.snap) { k = Math.max(-1, Math.min(1, k * 2.4)); k = (k * (3 - k * k)) / 2 }
  return { u: p.u + (s ? s.u * k : 0), v: p.v + (s ? s.v * k : 0), y: p.y + (s ? s.y * k : 0), there: p.beat === undefined || beatLeft(p.beat, t) > 0 }
}
/** When somebody landed on a platform that does not hold, by its number. */
export type Touched = Map<number, number>
export const fallen = (p: Pad, since: number | undefined, t: number) => p.hold !== undefined && since !== undefined && t - since > p.hold && t - since < p.hold + BACK
/** The platforms as boxes at time `t`, in the frame of the shaft. `before` is the time of the last step. */
export function solids(pads: Pad[], f: Frame, t: number, before = t, touched?: Touched, only?: (p: Pad) => boolean): Solid[] {
  const out: Solid[] = []
  pads.forEach((p, pad) => {
    if (only && !only(p)) return
    if (p.wheel) {
      for (let part = 0; part < p.wheel.arms; part++) {
        const a = padAt(p, t, part), o = padAt(p, before, part), q = place(f, a.u, a.v), was = place(f, o.u, o.v)
        out.push({ ...q, ry: f.ry + p.ry, hx: p.hu, hz: p.hv, y0: a.y - THICK, y1: a.y, dx: q.x - was.x, dz: q.z - was.z, pad, part })
      }
      return
    }
    const a = padAt(p, t)
    if (!a.there || fallen(p, touched?.get(pad), t)) return
    const o = p.swing ? padAt(p, before) : a, q = place(f, a.u, a.v), was = p.swing ? place(f, o.u, o.v) : q
    const box: Solid = { ...q, ry: f.ry + p.ry, hx: p.hu, hz: p.hv, y0: a.y - THICK, y1: a.y, dx: q.x - was.x, dz: q.z - was.z, dy: a.y - o.y, bounce: p.kind === 'bounce' ? BOUNCE : undefined, pad }
    if (p.kind === 'ice') box.slip = true
    if (p.belt) { box.dx = Math.sin(box.ry) * p.belt * (t - before); box.dz = Math.cos(box.ry) * p.belt * (t - before) }
    if (p.kind === 'cannon' && pads[pad + 1]) { const n = pads[pad + 1]; box.fling = { ...place(f, n.u, n.v), y: n.y, up: p.up ?? 3 } }
    out.push(box)
    if (p.kind === 'duct') out.push({ ...box, hz: DUCT.hv, y0: a.y + DUCT.h, y1: a.y + DUCT.h + 1.25, part: 1 },
      ...[-1, 1].map((e, n) => ({ ...box, ...place({ ...q, y: 0, ry: box.ry }, e * (p.hu - 0.06), 0), hx: 0.06, hz: DUCT.hv, y0: a.y, y1: a.y + DUCT.h, part: 2 + n })))
  })
  return out
}
const lively = (p: Pad) => !!(p.swing || p.wheel || p.beat !== undefined || p.belt || p.hold !== undefined)
/** The columns of air above vents. */
export const drafts = (pads: Pad[], f: Frame): Draft[] => pads.flatMap((p, pad) => (p.kind === 'vent' ? [{ ...place(f, p.u, p.v), ry: f.ry + p.ry, hx: p.hu * 0.85, hz: p.hv * 0.85, y0: p.y, y1: p.y + (p.rise ?? 7), pad }] : []))
/** The open pit below a course. */
export const pitOf = (c: { w: number; len: number }, f: Frame): Box => ({ ...place(f, 0, c.len / 2), ry: f.ry, hx: c.w / 2, hz: c.len / 2, y0: 0, y1: 0 })

/**
 * The height below which somebody has fallen who came as far as platform `pad`: well below everything near it.
 * But whoever can still reach the exit from `u`, `v` has not fallen. In a tower that works from far below the top.
 */
export function abyss(c: Course, pad: number, u: number, v: number, feet: number, vy: number): number {
  const exit = c.pads[c.pads.length - 1], G = c.gravity ?? GRAVITY, time = feet > exit.y ? (vy + Math.sqrt(vy * vy + 2 * G * (feet - exit.y))) / G : 0
  if (Math.hypot(Math.max(0, Math.abs(u - exit.u) - exit.hu), Math.max(0, exit.v - exit.hv - v)) <= RUN * time + 0.3) return ABYSS
  return Math.max(ABYSS, Math.min(...c.pads.slice(Math.max(0, pad - 2), pad + 4).map(p => p.y - (p.swing?.y ?? 0))) - 7)
}

// ---------------------------------------------------------------- the simulated player

const IDLE: Input = { f: 0, s: 0, yaw: 0, run: false, jump: false, press: false, creep: false }
const towards = (x: number, z: number) => Math.atan2(-x, -z)
/** Kinds that carry the player off at once. */
const flies = (p: Pad) => p.kind === 'bounce' || p.kind === 'cannon' || p.kind === 'vent'
/** Where the walkable part of a platform begins, seen from the way in, and where it ends. */
const entry = (p: Pad, s: number) => ({ u: Math.sin(p.ry) * s, v: Math.cos(p.ry) * s })
/** From the middle of a platform to its edge in the direction x, z. */
function reach(p: Pad, x: number, z: number) {
  const l = Math.hypot(x, z) || 1, c = Math.cos(p.ry), s = Math.sin(p.ry), a = Math.abs((x * c - z * s) / l), b = Math.abs((x * s + z * c) / l)
  return Math.min(a > 1e-6 ? p.hu / a : Infinity, b > 1e-6 ? p.hv / b : Infinity)
}

/**
 * Tries to get from platform i, where `b` stands (or bounces), to the next one.
 * It jumps `early` metres before the edge. Returns the time of arrival, or null.
 */
export function hop(all: Pad[], i: number, b: Body, t: number, early: number, gaps: Box[], gravity = GRAVITY): number | null {
  const A = all[i], B = all[i + 1], pads: Pad[] = []
  // Platforms far away cannot matter. Leaving them out keeps their numbers, and `forEach` skips the holes.
  all.forEach((p, n) => { if (Math.min(Math.hypot(p.u - A.u, p.v - A.v), Math.hypot(p.u - B.u, p.v - B.v)) < 13) pads[n] = p })
  const start = t, limit = t + 7, air = flies(A), up = drafts(pads, FLAT), touched: Touched = new Map([[i, t]])
  const still = solids(pads, FLAT, t, t, touched, p => !lively(p)), moves = pads.some(p => p && lively(p))
  let last = t, left = air
  const world = (now: number): World => ({ walls: moves ? [...still, ...solids(pads, FLAT, now, last, touched, lively)] : still, posts: [], gaps, roof: 999, gravity, drafts: up })
  /** The arm of a wheel to use: the one the player stands on, or the nearest. */
  let arm = 0
  const part = b.on?.part ?? 0, from = (now: number) => padAt(A, now, part)
  const time = () => { const h = b.feet - B.y , d = b.vy * b.vy + 2 * gravity * h; return Math.max(0.05, (b.vy + Math.sqrt(Math.max(0, d))) / gravity) }
  const goal = (now: number) => {
    if (!B.wheel) { const p = padAt(B, now); if (B.kind !== 'duct') return p; const e = entry(B, 0.75 - B.hv); return { ...p, u: p.u + e.u, v: p.v + e.v } }
    const ahead = now + (left ? time() : 0.75)
    if (!left) for (let n = 0, best = Infinity; n < B.wheel.arms; n++) { const p = padAt(B, ahead, n), d = Math.hypot(p.u - b.pos.x, p.v - b.pos.z); if (d < best) { best = d; arm = n } }
    return padAt(B, ahead, arm)
  }
  const tick = (input: Input) => { b.step(DT, input, world(t + DT)); last = t += DT }
  /** Walks towards a point, and slows down in front of it where the ground is slippery. */
  const walk = (x: number, z: number, creep = false): Input => {
    if (A.kind !== 'ice') return { ...IDLE, f: 1, yaw: towards(x, z), creep }
    const d = Math.hypot(x, z) || 1, v = Math.min(3, d * 1.6), wx = (x / d) * v - b.vx, wz = (z / d) * v - b.vz
    return { ...IDLE, f: Math.min(1, Math.hypot(wx, wz)), run: true, yaw: towards(wx, wz) }
  }
  if (A.kind === 'duct') {
    // Creep through to the far end.
    for (const end = t + 4; ;) {
      const e = entry(A, A.hv - 1.45), x = A.u + e.u - b.pos.x, z = A.v + e.v - b.pos.z
      if (Math.hypot(x, z) < 0.15) break
      if (t > end || !b.grounded) return null
      tick(walk(x, z, Math.abs((b.pos.x - A.u) * Math.sin(A.ry) + (b.pos.z - A.v) * Math.cos(A.ry)) < DUCT.hv + 0.5))
    }
  } else if (!air) for (const end = t + (A.kind === 'ice' ? 2 : 1.2); t < end;) {
    // Take a run-up from the far side of the platform.
    const a = from(t), to = goal(t), dx = to.u - a.u, dz = to.v - a.v, l = Math.hypot(dx, dz), far = Math.max(0, reach(A, -dx, -dz) - (A.kind === 'ice' ? 0.6 : 0.3))
    const gx = a.u - (dx / l) * far - b.pos.x, gz = a.v - (dz / l) * far - b.pos.z
    if (Math.hypot(gx, gz) < 0.15 || ((A.swing || A.wheel || A.belt || A.kind === 'ice') && Math.hypot(gx, gz) < 0.4)) break
    tick(walk(gx, gz))
    if (!b.grounded) return null
  }
  while (t < limit) {
    const a = from(t), to = goal(t), dx = to.u - b.pos.x, dz = to.v - b.pos.z, d = Math.hypot(dx, dz), speed = Math.hypot(b.vx, b.vz)
    const input: Input = { ...IDLE, yaw: towards(dx, dz) }
    if (!left) {
      const ex = b.pos.x - a.u, ez = b.pos.z - a.v, out = (ex * dx + ez * dz) / (d || 1)
      input.f = 1
      input.run = true
      if (reach(A, dx, dz) - out <= early) { input.jump = input.press = true; left = true }
      // Nobody waits on a platform that is about to fall.
      if (A.hold && left && t - start > A.hold - 0.4) return null
    } else if (A.kind === 'vent' && b.draft?.pad === i && b.feet < A.y + (A.rise ?? 7) - 0.75) {
      input.yaw = towards(A.u - b.pos.x, A.v - b.pos.z)
      input.f = Math.min(1, Math.hypot(A.u - b.pos.x, A.v - b.pos.z))
    } else if (!b.flung) {
      const want = d / time()
      input.f = speed < want * 1.02 ? 1 : 0
      input.run = want > WALK * 0.95
    }
    tick(input)
    if (left && B.kind === 'vent' && b.draft?.pad === i + 1) return t
    if (left && (b.bounced || b.grounded) && b.on?.pad === i + 1) {
      if (flies(B)) return t
      // Can it stop there?
      for (let n = 0; n < 24; n++) { const v = Math.hypot(b.vx, b.vz); tick(B.kind === 'ice' && v > 0.4 ? { ...IDLE, f: 1, run: true, yaw: towards(-b.vx, -b.vz) } : IDLE) }
      return b.on?.pad === i + 1 ? t : null
    }
    if (left && !b.jumped && !b.bounced && b.grounded) return null
    if (b.feet < Math.min(A.y - (A.swing?.y ?? 0), B.y) - 2.5 || b.feet < ABYSS) return null
  }
  return null
}

/** Seconds of a stretch before the edge in which a runner may jump. */
const RHYTHM = [0.03, 0.12]
/** Whether somebody who arrives on platform i at full speed can jump on to the next one without slowing down. */
export function strides(pads: Pad[], i: number, gaps: Box[], gravity = GRAVITY): boolean {
  const O = pads[i - 1], A = pads[i], B = pads[i + 1], walls = solids([A, B], FLAT, 0), l = Math.hypot(A.u - O.u, A.v - O.v), x = (A.u - O.u) / l, z = (A.v - O.v) / l
  return RHYTHM.every(late => {
    const far = Math.max(0, reach(A, x, z) - 0.4), b = new Body({ x: A.u - x * far * 0.6, z: A.v - z * far * 0.6 }), w: World = { walls, posts: [], gaps, roof: 999, gravity }
    b.stand(A.y)
    b.vx = x * RUN
    b.vz = z * RUN
    let left = false
    for (let t = 0; t < 4; t += DT) {
      const dx = B.u - b.pos.x, dz = B.v - b.pos.z, d = Math.hypot(dx, dz), ex = b.pos.x - A.u, ez = b.pos.z - A.v
      const jump: boolean = !left && reach(A, dx, dz) - (ex * dx + ez * dz) / d <= late * RUN
      b.step(DT, { ...IDLE, f: 1, run: true, yaw: towards(dx, dz), jump, press: jump }, w)
      left ||= jump
      if (left && b.grounded && !b.jumped) return b.on?.pad === 1
      if (b.feet < Math.min(A.y, B.y) - 1) return false
    }
    return false
  })
}

/** Whether a jump works with room to spare: also when it comes early, and often enough where platforms move or vanish. */
function fair(pads: Pad[], i: number, gaps: Box[], gravity?: number): boolean {
  if (pads[i].flow && pads[i + 1].flow && !strides(pads, i, gaps, gravity)) return false
  const A = pads[i], B = pads[i + 1], live = A.swing || B.swing || A.wheel || B.wheel || A.beat !== undefined || B.beat !== undefined
  const cycle = A.beat !== undefined || B.beat !== undefined ? CYCLE : Math.max(A.swing?.period ?? 0, B.swing?.period ?? 0, ...[A, B].map(p => (p.wheel ? p.wheel.period / p.wheel.arms : 0))), tries = live ? 16 : 1
  const works = (t: number, early: number) => {
    const a = padAt(A, t)
    if (!a.there) return false
    const b = new Body({ x: a.u, z: a.v })
    b.stand(a.y)
    if (A.kind === 'bounce') { b.vy = BOUNCE; b.grounded = false; const from = pads[i - 1], l = Math.hypot(A.u - from.u, A.v - from.v); b.vx = ((A.u - from.u) / l) * 3; b.vz = ((A.v - from.v) / l) * 3 }
    else b.on = solids(pads, FLAT, t).find(s => s.pad === i) ?? null
    if (A.kind === 'duct') { const e = entry(A, 0.75 - A.hv); b.pos.x += e.u; b.pos.z += e.v }
    return hop(pads, i, b, t, early, gaps, gravity) !== null
  }
  const early = flies(A) ? [0] : [0.05, A.kind === 'beam' ? 0.4 : 0.5]
  let row = 0, best = 0
  for (let n = 0; n < tries * 2 && best < 4; n++) {
    row = early.every(e => works((n / tries) * cycle, e)) ? row + 1 : 0
    if (!live) return row > 0
    best = Math.max(best, row)
    if (n === tries && !best) return false
  }
  return best >= 4
}

/**
 * Runs the whole course in one go, waiting where that is needed. Returns the time it takes, or null.
 * Platforms that nobody can wait on form a chain: if it breaks, the player starts it at another moment.
 */
export function complete(c: Course): number | null {
  const gaps = [pitOf(c, FLAT)], start = new Body({ x: 0, z: 0.6 }), end = c.pads.length - 1
  let tries = 400
  const run = (i: number, from: Body, at: number): { b: Body; t: number; i: number } | null => {
    const b = from.clone(), { hold } = c.pads[i]
    let t = at
    for (let wait = 0; wait <= 8; wait += 0.2) {
      if (tries-- < 0) return null
      const trial = b.clone(), then = hop(c.pads, i, trial, t, 0.2, gaps, c.gravity)
      if (then !== null) {
        const next = c.pads[i + 1]
        if (i + 1 === end || !(flies(next) || next.hold || next.kind === 'beat')) return { b: trial, t: then, i: i + 1 }
        const rest = run(i + 1, trial, then)
        if (rest) return rest
      }
      if (flies(c.pads[i]) || hold) return null
      for (let n = 0; n < 12; n++) { b.step(DT, IDLE, { walls: solids(c.pads, FLAT, t + DT, t), posts: [], gaps, roof: 999, gravity: c.gravity }); t += DT }
      if (!b.grounded || b.on?.pad !== i) return null
    }
    return null
  }
  start.stand(0)
  let now: { b: Body; t: number; i: number } | null = { b: start, t: 0, i: 0 }
  while (now && now.i < end) { tries = 400; now = run(now.i, now.b, now.t) }
  return now && now.t
}

// ---------------------------------------------------------------- the generator

type Range = [number, number]
interface Piece {
  kind: PadKind; hu: Range; hv: Range; gap: Range; dy: Range; turn?: number; lift?: boolean
  /** For vast halls: how far it swings along the way, across it, and upwards. */
  swing?: { along?: number; across?: number; y?: number; period: Range; snap?: boolean }
  /** Height of the lift of a vent, and of the arc of a launcher. */
  rise?: Range; up?: Range
  hold?: number; flow?: boolean
}
const P = {
  slab: { kind: 'solid', hu: [0.95, 1.25], hv: [0.95, 1.25], gap: [2, 2.9], dy: [0.1, 0.7] },
  small: { kind: 'solid', hu: [0.55, 0.7], hv: [0.55, 0.7], gap: [1.7, 2.4], dy: [0.2, 0.8] },
  wide: { kind: 'solid', hu: [1, 1.3], hv: [1, 1.3], gap: [3.2, 3.9], dy: [-0.7, 0.1] },
  beam: { kind: 'beam', hu: [0.2, 0.24], hv: [2.2, 3], gap: [1.6, 2.3], dy: [-0.3, 0.3], turn: 0.5 },
  crane: { kind: 'mover', hu: [1.15, 1.35], hv: [1.15, 1.35], gap: [1.9, 2.6], dy: [-0.1, 0.4], turn: 0.5 },
  lift: { kind: 'mover', hu: [1.15, 1.35], hv: [1.15, 1.35], gap: [1.7, 2.3], dy: [0.9, 1.3], lift: true },
  leaf: { kind: 'bounce', hu: [1.05, 1.25], hv: [1.05, 1.25], gap: [2, 2.8], dy: [-1.2, -0.3] },
  up: { kind: 'solid', hu: [1.05, 1.35], hv: [1.05, 1.35], gap: [2, 3.2], dy: [2, 2.7] },
  chain: { kind: 'bounce', hu: [1.15, 1.35], hv: [1.15, 1.35], gap: [2.4, 3.6], dy: [0.6, 1.5] },
  tile: { kind: 'beat', hu: [1, 1.2], hv: [1, 1.2], gap: [1.7, 2.4], dy: [0, 0.5] },
  // A runner lands on these at full speed and jumps right on.
  run: { kind: 'solid', hu: [1.1, 1.4], hv: [1.1, 1.4], gap: [3.3, 4.1], dy: [-0.3, 0.35], hold: HOLD, flow: true },
  dash: { kind: 'crumble', hu: [1.1, 1.35], hv: [1.1, 1.35], gap: [3.3, 4.1], dy: [-0.3, 0.35], hold: HOLD, flow: true },
  slide: { kind: 'ice', hu: [1.3, 1.6], hv: [1.3, 1.6], gap: [3, 3.9], dy: [-0.4, 0.2], hold: HOLD + 1, flow: true },
  rest: { kind: 'rest', hu: [1.5, 1.5], hv: [1.5, 1.5], gap: [2, 2.6], dy: [0, 0.5] },
  // Vast halls only.
  stone: { kind: 'solid', hu: [1.05, 1.5], hv: [1.05, 1.5], gap: [2.2, 3.1], dy: [0.3, 0.85] },
  land: { kind: 'solid', hu: [1.9, 2.2], hv: [1.9, 2.2], gap: [2.2, 3], dy: [0, 0.6] },
  plunge: { kind: 'solid', hu: [1.7, 2.1], hv: [1.7, 2.1], gap: [4.5, 6.5], dy: [-8, -5] },
  crumb: { kind: 'crumble', hu: [0.85, 1.1], hv: [0.85, 1.1], gap: [1.8, 2.6], dy: [0.1, 0.7], hold: HOLD },
  riser: { kind: 'mover', hu: [1.2, 1.5], hv: [1.2, 1.5], gap: [1.8, 2.3], dy: [0, 0.4], swing: { y: 2.6, period: [7, 8.5] } },
  pump: { kind: 'mover', hu: [1.15, 1.35], hv: [1.15, 1.35], gap: [1.7, 2.2], dy: [0, 0.4], swing: { y: 1.7, period: [5, 6], snap: true } },
  vent: { kind: 'vent', hu: [1.15, 1.3], hv: [1.15, 1.3], gap: [1.8, 2.4], dy: [0, 0.5], rise: [5, 8] },
  wheel: { kind: 'wheel', hu: [0.95, 1.1], hv: [0.95, 1.1], gap: [1.6, 2.1], dy: [0.1, 0.6] },
  ice: { kind: 'ice', hu: [1.5, 2], hv: [1.5, 2], gap: [2, 3], dy: [0, 0.7] },
  floe: { kind: 'ice', hu: [1.15, 1.35], hv: [1.15, 1.35], gap: [1.8, 2.5], dy: [0, 0.7] },
  cannon: { kind: 'cannon', hu: [1.15, 1.35], hv: [1.15, 1.35], gap: [1.8, 2.5], dy: [0, 0.5], up: [3, 5] },
  belt: { kind: 'belt', hu: [0.95, 1.1], hv: [2.6, 3.4], gap: [1.9, 2.6], dy: [0, 0.6], turn: 0.7 },
  duct: { kind: 'duct', hu: [0.85, 0.95], hv: [2.9, 3.1], gap: [1.7, 2.2], dy: [0, 0.4], turn: 0.7 },
  train: { kind: 'mover', hu: [1.35, 1.6], hv: [1.35, 1.6], gap: [1.8, 2.4], dy: [0, 0.6], swing: { across: 3.6, period: [7.5, 9] } },
  // Weak gravity only.
  float: { kind: 'solid', hu: [1.3, 1.9], hv: [1.3, 1.9], gap: [6, 9], dy: [0.9, 2.5] },
  speck: { kind: 'solid', hu: [0.7, 0.85], hv: [0.7, 0.85], gap: [5, 7.5], dy: [0.6, 2.1] },
  glide: { kind: 'solid', hu: [2, 2.5], hv: [2, 2.5], gap: [10.5, 13.5], dy: [-0.8, 0.8], hold: HOLD + 0.5, flow: true },
  far: { kind: 'solid', hu: [1.8, 2.3], hv: [1.8, 2.3], gap: [10, 12], dy: [-5, -2] },
  drift: { kind: 'mover', hu: [1.4, 1.9], hv: [1.4, 1.9], gap: [5.5, 8], dy: [0.5, 1.8], swing: { along: 1, across: 2.6, y: 1.1, period: [9, 12] } },
} satisfies Record<string, Piece>
type Name = keyof typeof P
/** What a course consists of, group by group. The groups between two rests are shuffled. */
const RECIPE: Record<'hangar' | 'garden' | 'neon', { warm: Name[]; one: Name[][]; two: Name[][]; end: Name[] }> = {
  hangar: { warm: ['slab', 'slab'], one: [['crane', 'slab'], ['small', 'small']], two: [['lift', 'wide'], ['crane', 'crane', 'slab'], ['run', 'run', 'run', 'run', 'slab']], end: ['wide'] },
  garden: { warm: ['slab', 'leaf', 'up'], one: [['small', 'slab'], ['leaf', 'up']], two: [['leaf', 'chain', 'up'], ['run', 'run', 'run', 'run', 'slab'], ['beam']], end: ['slab'] },
  neon: { warm: ['slab', 'tile', 'tile', 'slab'], one: [['small', 'small']], two: [['tile', 'tile', 'tile', 'tile', 'slab'], ['run', 'run', 'run', 'run', 'slab']], end: ['wide'] },
}
/** A hall far larger than its course: `w` across, up to `high`. The way winds through it, or climbs around its middle. */
interface Hall { w: number; high: number; gravity?: number; spiral?: number; parts: Name[][][] }
/** Groups of pieces between two rests are shuffled, except the first and the last of the course. */
const HALL: Record<Theme, Hall> = {
  hangar: { w: 40, high: 24, parts: [[['stone', 'crane', 'stone'], ['lift', 'wide'], ['run', 'run', 'run', 'run', 'stone']], [['crane', 'crane', 'stone'], ['lift', 'stone'], ['beam', 'stone']], [['run', 'run', 'run', 'run', 'run', 'stone'], ['crane', 'stone'], ['plunge']]] },
  garden: { w: 40, high: 26, parts: [[['stone', 'leaf', 'up'], ['small', 'stone'], ['leaf', 'up']], [['run', 'run', 'run', 'run', 'stone'], ['leaf', 'chain', 'up'], ['beam', 'stone']], [['leaf', 'chain', 'chain', 'up'], ['run', 'run', 'run', 'run', 'stone'], ['plunge']]] },
  neon: { w: 40, high: 24, parts: [[['stone', 'tile', 'tile', 'stone'], ['run', 'run', 'run', 'run', 'stone'], ['tile', 'tile', 'stone']], [['tile', 'tile', 'tile', 'tile', 'stone'], ['beam', 'small']], [['run', 'run', 'run', 'run', 'run', 'stone'], ['tile', 'tile', 'stone'], ['plunge']]] },
  void: { w: 64, high: 26, gravity: 4.6, parts: [[['float', 'drift', 'float'], ['speck', 'float'], ['glide', 'glide', 'glide', 'float']], [['drift', 'drift', 'float'], ['glide', 'glide', 'glide', 'glide', 'float'], ['speck', 'float'], ['far']]] },
  relic: { w: 40, high: 24, parts: [[['stone', 'crumb', 'crumb', 'stone'], ['riser', 'stone'], ['dash', 'dash', 'dash', 'dash', 'stone']], [['duct', 'stone'], ['crumb', 'crumb', 'stone'], ['riser', 'stone'], ['plunge', 'stone']], [['dash', 'dash', 'dash', 'dash', 'dash', 'dash', 'stone']]] },
  foundry: { w: 34, high: 60, spiral: 8.5, parts: [[['stone', 'pump', 'stone'], ['vent', 'stone'], ['run', 'run', 'run', 'stone']], [['pump', 'pump', 'stone'], ['vent', 'stone'], ['duct', 'stone']], [['vent', 'stone'], ['run', 'run', 'run', 'stone'], ['vent', 'stone']]] },
  orrery: { w: 60, high: 30, parts: [[['stone', 'wheel', 'stone'], ['small', 'stone'], ['wheel', 'stone']], [['wheel', 'wheel', 'stone'], ['vent', 'stone'], ['run', 'run', 'run', 'run', 'stone']], [['run', 'run', 'run', 'run', 'run', 'stone'], ['wheel', 'stone', 'wheel', 'stone'], ['plunge']]] },
  cryo: { w: 38, high: 28, parts: [[['ice', 'ice', 'floe'], ['vent', 'ice'], ['slide', 'slide', 'slide', 'slide', 'ice']], [['floe', 'floe', 'ice'], ['vent', 'ice'], ['crumb', 'crumb', 'ice']], [['slide', 'slide', 'slide', 'slide', 'slide', 'ice'], ['plunge']]] },
  storm: { w: 64, high: 40, parts: [[['stone', 'cannon', 'land'], ['run', 'run', 'run', 'run', 'stone'], ['cannon', 'land']], [['cannon', 'cannon', 'land'], ['tile', 'tile', 'stone'], ['crane', 'stone']], [['run', 'run', 'run', 'run', 'cannon', 'cannon', 'cannon', 'land']]] },
  freight: { w: 42, high: 22, parts: [[['stone', 'belt', 'belt', 'stone'], ['train', 'stone'], ['run', 'run', 'run', 'run', 'stone']], [['train', 'train', 'stone'], ['duct', 'stone'], ['belt', 'crane', 'stone']], [['riser', 'stone'], ['run', 'run', 'run', 'run', 'belt', 'stone'], ['plunge']]] },
}
/** Ideas of other places that later courses borrow. */
const GUESTS: Name[][] = [['crumb', 'crumb', 'stone'], ['vent', 'stone'], ['wheel', 'stone'], ['cannon', 'land'], ['pump', 'stone'], ['belt', 'belt', 'stone'], ['tile', 'tile', 'stone'], ['leaf', 'up'], ['run', 'run', 'run', 'run', 'stone'], ['floe', 'floe', 'stone'], ['train', 'stone'], ['duct', 'stone']]
const LEDGE = 1.3

/**
 * Builds the course that leads to a namespace. It depends on nothing but the name, the theme and `later`.
 * A later course is always vast, and borrows ideas of other themes.
 */
export function makeCourse(ns: string, theme: Theme, later = false): Course {
  for (let k = 0; ; k++) {
    const r = rng(`course ${theme} ${ns} ${k}`), c = later || !(theme in RECIPE) ? vast(ns, theme, r, later) : attempt(ns, theme as keyof typeof RECIPE, r)
    if (c && complete(c) !== null) return c
    if (k > 40) throw new Error(`no course for ${ns}`)
  }
}

/** The next direction of a stretch for running: a gentle bend that stays clear of the walls. */
function curve(pads: Pad[], limit: number, r: () => number) {
  const A = pads[pads.length - 1], O = pads[pads.length - 2], was = Math.atan2(A.u - O.u, A.v - O.v), aim = A.u / limit > 0.35 ? -0.7 : A.u / limit < -0.35 ? 0.7 : was
  return was + Math.max(-0.45, Math.min(0.45, aim - was)) + (r() - 0.5) * 0.4
}
/** Whether somebody could leap to the exit from below the last part of a tower. */
function shortcut(pads: Pad[]): boolean {
  const z = pads[pads.length - 1], top = Math.max(...pads.map(p => p.y))
  return pads.slice(1, -1).some(p => { const h = p.y + (p.swing?.y ?? 0); return h < top * 0.8 && Math.hypot(Math.max(0, Math.abs(p.u) - p.hu - z.hu), z.v - z.hv - p.v - p.hv) < ((JUMP + Math.sqrt(JUMP * JUMP + 2 * GRAVITY * h)) / GRAVITY) * RUN })
}

function vast(ns: string, theme: Theme, r: () => number, later: boolean): Course | null {
  const hall = HALL[theme], { gravity } = hall, G = gravity ?? GRAVITY, mix = <T>(l: T[]) => l.map(x => ({ x, k: r() })).sort((a, b) => a.k - b.k).map(q => q.x), pick = ([a, b]: Range) => a + r() * (b - a)
  const guests = later && !gravity ? mix(GUESTS) : [], names: Name[] = []
  hall.parts.forEach((p, i) => {
    const [head, ...more] = p, tail = more.some(g => g[0] === 'plunge') ? more.splice(more.findIndex(g => g[0] === 'plunge'), 1) : []
    if (i) names.push('rest')
    // An idea from elsewhere takes the place of one of its own.
    const own = guests.length ? more.find(g => !g.some(n => 'flow' in P[n])) : undefined
    names.push(...head, ...mix(own ? [...more.filter(g => g !== own), guests[i]] : more).flat(), ...tail.flat())
  })
  const pads: Pad[] = [{ kind: 'ledge', u: 0, v: LEDGE, y: 0, hu: 2.5, hv: LEDGE, ry: 0 }], limit = hall.w / 2 - 3.5
  const pit: Box[] = [{ x: 0, z: 200, ry: 0, hx: hall.w / 2, hz: 200, y0: 0, y1: 0 }], centre = 2 * LEDGE + 3 + (hall.spiral ?? 0)
  let side: 1 | -1 = r() < 0.5 ? 1 : -1, beat: 0 | 1 = 0, bend = 0.5 + r() * 0.4
  const way: 1 | -1 = side
  /** Beyond the climb of a tower the way leads out to the exit, far from the lower rounds. */
  let leave = false
  const grow = (q: Piece, left: number): boolean => {
    const A = pads[pads.length - 1], was = { rise: A.rise, up: A.up }
    // In a spiral the way always turns to the same side. Otherwise it swings from one end of the hall to the other.
    if (Math.abs(A.u) > limit * bend && Math.sign(A.u) === side) { side = side > 0 ? -1 : 1; bend = 0.4 + r() * 0.45 }
    for (let n = 0; n < 50; n++) {
      let turn: number
      if (leave) turn = Math.max(-0.9, Math.min(0.9, Math.atan2(-A.u, 12))) + (r() - 0.5) * (0.3 + n * 0.03)
      else if (q.flow && A.flow && !hall.spiral) turn = curve(pads, limit, r)
      else if (hall.spiral) {
        const x = A.u, z = A.v - centre, l = Math.hypot(x, z) || 1, pull = Math.max(-0.8, Math.min(0.8, (l - hall.spiral) * 0.22))
        turn = Math.atan2((-z * way) / l - (x / l) * pull, (x * way) / l - (z / l) * pull) + (r() - 0.5) * 0.5
        if (pads.length < 3) turn = way * pick([0.3, 1])
      } else if (left < 4) turn = Math.max(-1.3, Math.min(1.3, Math.atan2(-A.u, (left + 1) * 4.5) + (r() - 0.5) * (0.5 + n * 0.02)))
      else turn = side * pick([0.45, q.turn ? 1.05 : 1.35]) * (n % 8 === 7 ? -1 : 1)
      const x = Math.sin(turn), z = Math.cos(turn), p: Pad = { kind: q.kind, u: 0, v: 0, y: 0, hu: pick(q.hu), hv: pick(q.hv), ry: q.turn || q.flow ? turn : q.kind === 'solid' || q.kind === 'crumble' || q.kind === 'ice' ? (r() - 0.5) * 0.6 : 0 }
      let gap = pick(q.gap), base = A.y + (A.swing?.snap || (A.swing && A.swing.y > 1.5) ? A.swing.y : 0), dy = pick(q.dy)
      if (A.kind === 'vent') { const rise = pick(P.vent.rise as Range); A.rise = rise + 1.4; base = A.y + rise; dy = 0 }
      if (A.kind === 'cannon') { gap = pick([13, 21]); A.up = pick(P.cannon.up as Range); dy = pick([-3, 7]); p.hu = Math.max(p.hu, 1.5); p.hv = Math.max(p.hv, 1.5) }
      if (base + dy > hall.high) dy = A.kind === 'cannon' ? -pick([2, 9]) : A.kind === 'vent' ? 0 : -Math.abs(dy) - r() * 0.8
      if (q.swing || q.lift || q.kind === 'mover') {
        const s = q.swing ?? (q.lift ? { y: 1.1, period: [5.2, 6.4] as Range } : { across: 1.9, period: [5.2, 6.4] as Range }), a = s.along ?? 0, c = s.across ?? 0
        p.swing = { u: z * c + x * a, v: -x * c + z * a, y: s.y ?? 0, period: pick(s.period), phase: r(), ...(q.swing?.snap ? { snap: true } : {}) }
        if (!q.swing?.across) dy += p.swing.y
      }
      if (q.hold) p.hold = q.hold
      if (q.flow) p.flow = true
      if (q.kind === 'wheel') p.wheel = { r: 2.9 + r() * 0.8, arms: 3, period: (8.5 + r() * 2) * (r() < 0.5 ? 1 : -1), phase: r() }
      if (q.kind === 'beat') p.beat = beat
      if (q.kind === 'belt') p.belt = (r() < 0.5 ? 1 : -1) * (1.8 + r() * 0.8)
      p.y = Math.max(0.4 + (p.swing?.y ?? 0), base + dy)
      const d = reach(A, x, z) + (A.wheel?.r ?? 0) + gap + reach(p, x, z) + (p.wheel?.r ?? 0)
      p.u = A.u + x * d
      p.v = A.v + z * d
      const out = reach(p, 1, 0) + Math.abs(p.swing?.u ?? 0) + (p.wheel?.r ?? 0), back = reach(p, 0, 1) + Math.abs(p.swing?.v ?? 0) + (p.wheel?.r ?? 0)
      if (Math.abs(p.u) + out > hall.w / 2 - 1.5 || p.v - back < LEDGE * 2 + 1 || !clear(pads, p, gravity)) continue
      pads.push(p)
      if (fair(pads, pads.length - 2, pit, gravity)) { if (q.kind === 'beat') beat = beat ? 0 : 1; return true }
      pads.pop()
    }
    Object.assign(A, was)
    return false
  }
  const rest: Piece = gravity ? { ...P.rest, hu: [1.9, 1.9], hv: [1.9, 1.9], gap: [5, 7], dy: [0, 1.5] } : P.rest
  for (let i = 0, back = 0; i < names.length; i++) {
    const n = names[i]
    if (grow(n === 'rest' ? rest : P[n], names.length - 1 - i)) continue
    // A dead end: take the last few platforms away and try another way.
    if (++back > 12) return null
    const cut = Math.min(i, 1 + (back % 3))
    pads.length -= cut
    i -= cut + 1
    beat = pads[pads.length - 1].beat === 0 ? 1 : 0
  }

  // The last leap, down to the exit, from wherever the way has ended.
  for (let n = 0; ; n++) {
    const A = pads[pads.length - 1], far = Math.max(...pads.slice(0, -1).map(p => p.v + Math.hypot(p.hu, p.hv) + Math.abs(p.swing?.v ?? 0) + (p.wheel?.r ?? 0))) + 1, fall = (JUMP + Math.sqrt(JUMP * JUMP + 2 * G * A.y)) / G, most = fall * RUN * 0.66
    for (let d = most; d > 2; d -= 0.5) {
      const v = d * d > A.u * A.u ? A.v + reach(A, 0, 1) + Math.sqrt(d * d - A.u * A.u) + LEDGE : 0
      if (v < far + LEDGE || v < A.v + 3) continue
      pads.push({ kind: 'ledge', u: 0, v, y: 0, hu: 2.5, hv: LEDGE + 0.2, ry: 0 })
      const z = pads[pads.length - 1]
      if (!(hall.spiral && shortcut(pads)) && clear(pads.slice(0, -1), z, gravity) && fair(pads, pads.length - 2, pit, gravity))
        return { ns, theme, w: hall.w, len: z.v + z.hv, top: Math.max(...pads.map(p => p.y + (p.swing?.y ?? 0) + (p.kind === 'bounce' ? 3.8 : p.kind === 'vent' ? (p.rise ?? 0) : p.kind === 'cannon' ? (p.up ?? 0) + 7 : 0))), pads, vast: true, ...(gravity ? { gravity } : {}) }
      pads.pop()
    }
    leave = !!hall.spiral
    if (n > 9 || !grow(gravity ? P.float : hall.spiral ? P.run : P.stone, 0)) return null
  }
}

function attempt(ns: string, theme: keyof typeof RECIPE, r: () => number): Course | null {
  const { warm, one, two, end } = RECIPE[theme], mix = (l: Name[][]) => l.map(x => ({ x, k: r() })).sort((a, b) => a.k - b.k).flatMap(q => q.x)
  const names: Name[] = [...warm, ...mix(one), 'rest', ...mix(two), ...end]
  const pads: Pad[] = [{ kind: 'ledge', u: 0, v: LEDGE, y: 0, hu: 2.5, hv: LEDGE, ry: 0 }], pick = ([a, b]: Range) => a + r() * (b - a)
  const pit: Box[] = [{ x: 0, z: 100, ry: 0, hx: SHAFT_W / 2, hz: 100, y0: 0, y1: 0 }]
  let side: 1 | -1 = r() < 0.5 ? 1 : -1, beat: 0 | 1 = 0
  const grow = (q: Piece, centre = false): boolean => {
    const A = pads[pads.length - 1]
    for (let n = 0; n < 40; n++) {
      // The way winds from one wall to the other, so that the whole shaft is used.
      if (Math.abs(A.u) > 2.4) side = A.u > 0 ? -1 : 1
      else if (n % 8 === 7) side = side > 0 ? -1 : 1
      const turn = q.flow && A.flow ? curve(pads, 4, r) : (centre ? (A.u > 0 ? -1 : 1) : side) * pick([q.turn || centre ? 0.2 : 0.55, q.turn ?? (centre ? 0.9 : 1.45)]), x = Math.sin(turn), z = Math.cos(turn)
      const p: Pad = { kind: q.kind, u: 0, v: 0, y: 0, hu: pick(q.hu), hv: pick(q.hv), ry: q.kind === 'beam' || q.flow ? turn : q.kind === 'solid' ? (r() - 0.5) * 0.5 : 0 }
      let gap = pick(q.gap), y = A.y + pick(q.dy)
      if (y > 8.5) y = A.y - Math.abs(pick(q.dy)) - r()
      p.y = Math.max(q.kind === 'bounce' ? 0.3 : 0.2, y)
      if (q.kind === 'mover') {
        const s = q.lift ? { u: 0, v: 0, y: 1.1 } : { u: z * 1.9, v: -x * 1.9, y: 0 }
        p.swing = { ...s, period: 5.2 + r() * 1.2, phase: r() }
        if (q.lift) gap = Math.min(gap, 2.3)
      }
      if (q.hold) p.hold = q.hold
      if (q.flow) p.flow = true
      if (q.kind === 'beat') { p.beat = beat }
      const d = reach(A, x, z) + gap + reach(p, x, z)
      p.u = A.u + x * d
      p.v = A.v + z * d
      if (Math.abs(p.u) + reach(p, 1, 0) + Math.abs(p.swing?.u ?? 0) > SHAFT_W / 2 - 0.7 || (centre && Math.abs(p.u) > 1.6)) continue
      if (!clear(pads, p)) continue
      pads.push(p)
      if (fair(pads, pads.length - 2, pit)) { if (q.kind === 'beat') beat = beat ? 0 : 1; return true }
      pads.pop()
    }
    return false
  }
  for (const n of names) if (!grow(P[n])) return null
  for (let n = 0; Math.abs(pads[pads.length - 1].u) > 1.6; n++) if (n > 3 || (!grow(P.slab, true) && !grow(P.slab))) return null

  // The last leap, down to the exit.
  const A = pads[pads.length - 1], fall = (JUMP + Math.sqrt(JUMP * JUMP + 2 * GRAVITY * A.y)) / GRAVITY
  for (let gap = Math.min(7, fall * RUN * 0.68); gap > 2; gap -= 0.4) {
    pads.push({ kind: 'ledge', u: 0, v: A.v + reach(A, 0, 1) + gap + LEDGE + 0.2, y: 0, hu: 2.5, hv: LEDGE + 0.2, ry: 0 })
    if (clear(pads.slice(0, -1), pads[pads.length - 1]) && fair(pads, pads.length - 2, pit)) {
      const z = pads[pads.length - 1]
      return { ns, theme, w: SHAFT_W, len: z.v + z.hv, top: Math.max(...pads.map(p => p.y + (p.swing?.y ?? 0) + (p.kind === 'bounce' ? 3.8 : 0))), pads }
    }
    pads.pop()
  }
  return null
}

const slim = (p: Pad) => p.kind === 'beam' || p.kind === 'belt' || p.kind === 'duct'
/** Whether a new platform keeps away from the others and from the jumps between them. */
function clear(pads: Pad[], p: Pad, gravity = GRAVITY): boolean {
  const size = (q: Pad) => Math.hypot(q.hu, q.hv) + Math.hypot(q.swing?.u ?? 0, q.swing?.v ?? 0) + (q.wheel?.r ?? 0) / 0.85, samples = (q: Pad) => {
    const s = q.swing
    // One that travels far counts as a row of places.
    if (s && Math.hypot(s.u, s.v) > 2.4) return [-1, -0.5, 0, 0.5, 1].map(k => ({ u: q.u + s.u * k, v: q.v + s.v * k, r: Math.hypot(q.hu, q.hv) * 0.9 }))
    // And so does a long platform.
    const n = slim(q) ? 5 : 1
    return Array.from({ length: n }, (_, i) => { const s = n > 1 ? ((i / (n - 1)) * 2 - 1) * q.hv : 0; return { u: q.u + Math.sin(q.ry) * s, v: q.v + Math.cos(q.ry) * s, r: q.kind === 'beam' ? 0.7 : slim(q) ? 1.2 : size(q) * 0.85 } })
  }
  const mine = samples(p)
  return pads.every((q, i) => {
    const next = pads[i + 1], last = !next, tall = q.kind === 'bounce' ? 5.8 : q.kind === 'vent' ? (q.rise ?? 7) + 3 : q.kind === 'cannon' ? 9 : gravity < 9 ? 6 : 3.2 + (q.swing && q.swing.y > 1.5 ? q.swing.y : 0)
    if (!last && samples(q).some(a => mine.some(b => Math.hypot(a.u - b.u, a.v - b.v) < a.r + b.r + 0.5)) && p.y < q.y + tall && p.y > q.y - 3 - (q.swing && q.swing.y > 1.5 ? q.swing.y : 0)) return false
    if (!next) return true
    for (let k = 0; k <= 1; k += 0.125) {
      const u = q.u + (next.u - q.u) * k, v = q.v + (next.v - q.v) * k
      if (mine.some(b => Math.hypot(u - b.u, v - b.v) < b.r + 0.6) && p.y < Math.max(q.y, next.y) + tall && p.y > Math.min(q.y, next.y) - 0.6) return false
    }
    return true
  })
}
