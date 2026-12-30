// Parkour courses. Each is grown jump by jump: a platform is only kept if a
// simulated player, who moves with the code of the real one, can reach it.
import { place, type Frame } from './measure'
import { ABYSS, Body, type Box, GRAVITY, type Input, JUMP, RUN, type Solid, WALK, type World } from './motion'
import { rng } from './random'

export const THEMES = ['hangar', 'garden', 'neon'] as const
export type Theme = (typeof THEMES)[number]
export type PadKind = 'ledge' | 'rest' | 'solid' | 'beam' | 'mover' | 'bounce' | 'beat'
/** A platform. `u` runs across the shaft, `v` along it, `y` is its top. Ledges and rests are checkpoints. */
export interface Pad {
  kind: PadKind; u: number; v: number; y: number; hu: number; hv: number; ry: number
  /** Swings by this much to both sides. */
  swing?: { u: number; v: number; y: number; period: number; phase: number }
  beat?: 0 | 1
}
/** `pads` are in the order of the way: the first is the ledge at the entrance, the last the one at the exit. */
export interface Course { ns: string; theme: Theme; w: number; len: number; top: number; pads: Pad[] }

export const SHAFT_W = 14
export const BOUNCE = 10
/** Platforms of the two beats take turns. For a moment both are there. */
export const BEAT = { half: 1.9, both: 0.5 }
const THICK = 0.4, CYCLE = BEAT.half * 2, DT = 1 / 60, FLAT: Frame = { x: 0, y: 0, z: 0, ry: 0 }

export const isCheckpoint = (p: Pad) => p.kind === 'ledge' || p.kind === 'rest'
/** How long a beat platform stays from now on; 0 while it is gone. */
export function beatLeft(beat: 0 | 1, t: number) {
  const at = (((t - beat * BEAT.half) % CYCLE) + CYCLE) % CYCLE
  return Math.max(0, BEAT.half + BEAT.both - at)
}
export function padAt(p: Pad, t: number): { u: number; v: number; y: number; there: boolean } {
  const s = p.swing, k = s ? Math.sin((t / s.period + s.phase) * Math.PI * 2) : 0
  return { u: p.u + (s ? s.u * k : 0), v: p.v + (s ? s.v * k : 0), y: p.y + (s ? s.y * k : 0), there: p.beat === undefined || beatLeft(p.beat, t) > 0 }
}
/** The platforms as boxes at time `t`, in the frame of the shaft. `before` is the time of the last step. */
export function solids(pads: Pad[], f: Frame, t: number, before = t): Solid[] {
  const out: Solid[] = []
  pads.forEach((p, pad) => {
    const a = padAt(p, t)
    if (!a.there) return
    const o = p.swing ? padAt(p, before) : a, q = place(f, a.u, a.v), was = p.swing ? place(f, o.u, o.v) : q
    out.push({ ...q, ry: f.ry + p.ry, hx: p.hu, hz: p.hv, y0: a.y - THICK, y1: a.y, dx: q.x - was.x, dz: q.z - was.z, dy: a.y - o.y, bounce: p.kind === 'bounce' ? BOUNCE : undefined, pad })
  })
  return out
}
/** The open pit below a course. */
export const pitOf = (c: { w: number; len: number }, f: Frame): Box => ({ ...place(f, 0, c.len / 2), ry: f.ry, hx: c.w / 2, hz: c.len / 2, y0: 0, y1: 0 })

// ---------------------------------------------------------------- the simulated player

const IDLE: Input = { f: 0, s: 0, yaw: 0, run: false, jump: false, press: false, creep: false }
const towards = (x: number, z: number) => Math.atan2(-x, -z)
/** From the middle of a platform to its edge in the direction x, z. */
function reach(p: Pad, x: number, z: number) {
  const l = Math.hypot(x, z) || 1, c = Math.cos(p.ry), s = Math.sin(p.ry), a = Math.abs((x * c - z * s) / l), b = Math.abs((x * s + z * c) / l)
  return Math.min(a > 1e-6 ? p.hu / a : Infinity, b > 1e-6 ? p.hv / b : Infinity)
}

/**
 * Tries to get from platform i, where `b` stands (or bounces), to the next one.
 * It jumps `early` metres before the edge. Returns the time of arrival, or null.
 */
export function hop(pads: Pad[], i: number, b: Body, t: number, early: number, gaps: Box[]): number | null {
  const A = pads[i], B = pads[i + 1], limit = t + 5, air = A.kind === 'bounce'
  let last = t, left = air
  const world = (now: number): World => ({ walls: solids(pads, FLAT, now, last), posts: [], gaps, roof: 99 })
  // Take a run-up from the far side of the platform.
  if (!air) for (const end = t + 1.2; t < end;) {
    const a = padAt(A, t), to = padAt(B, t), dx = to.u - a.u, dz = to.v - a.v, l = Math.hypot(dx, dz), far = Math.max(0, reach(A, -dx, -dz) - 0.3)
    const gx = a.u - (dx / l) * far - b.pos.x, gz = a.v - (dz / l) * far - b.pos.z
    if (Math.hypot(gx, gz) < 0.15 || (A.swing && Math.hypot(gx, gz) < 0.4)) break
    b.step(DT, { ...IDLE, f: 1, yaw: towards(gx, gz) }, world(t + DT))
    last = t += DT
    if (!b.grounded) return null
  }
  while (t < limit) {
    const a = padAt(A, t), to = padAt(B, t), dx = to.u - b.pos.x, dz = to.v - b.pos.z, d = Math.hypot(dx, dz), speed = Math.hypot(b.vx, b.vz)
    const input: Input = { ...IDLE, yaw: towards(dx, dz) }
    if (!left) {
      const ex = b.pos.x - a.u, ez = b.pos.z - a.v, out = (ex * dx + ez * dz) / (d || 1)
      input.f = 1
      input.run = true
      if (reach(A, dx, dz) - out <= early) { input.jump = input.press = true; left = true }
    } else {
      const h = b.feet - to.y, time = Math.max(0.05, (b.vy + Math.sqrt(Math.max(0, b.vy * b.vy + 2 * GRAVITY * h))) / GRAVITY), want = d / time
      input.f = speed < want * 1.02 ? 1 : 0
      input.run = want > WALK * 0.95
    }
    b.step(DT, input, world(t + DT))
    last = t += DT
    if (left && (b.bounced || b.grounded) && b.on?.pad === i + 1) {
      if (B.kind === 'bounce') return t
      // Can it stop there?
      for (let n = 0; n < 24; n++) { b.step(DT, IDLE, world(t + DT)); last = t += DT }
      return b.on?.pad === i + 1 ? t : null
    }
    if (left && !b.jumped && !b.bounced && b.grounded) return null
    if (b.feet < Math.min(A.y, B.y) - 2.5 || b.feet < ABYSS) return null
  }
  return null
}

/** Whether a jump works with room to spare: also when it comes early, and often enough where platforms move or vanish. */
function fair(pads: Pad[], i: number, gaps: Box[]): boolean {
  const A = pads[i], B = pads[i + 1], live = A.swing || B.swing || A.beat !== undefined || B.beat !== undefined
  const cycle = A.beat !== undefined || B.beat !== undefined ? CYCLE : Math.max(A.swing?.period ?? 0, B.swing?.period ?? 0), tries = live ? 16 : 1
  const works = (t: number, early: number) => {
    const a = padAt(A, t)
    if (!a.there) return false
    const b = new Body({ x: a.u, z: a.v })
    b.stand(a.y)
    if (A.kind === 'bounce') { b.vy = BOUNCE; b.grounded = false; const from = pads[i - 1], l = Math.hypot(A.u - from.u, A.v - from.v); b.vx = ((A.u - from.u) / l) * 3; b.vz = ((A.v - from.v) / l) * 3 }
    else b.on = solids(pads, FLAT, t).find(s => s.pad === i) ?? null
    return hop(pads, i, b, t, early, gaps) !== null
  }
  const early = A.kind === 'bounce' ? [0] : [0.05, A.kind === 'beam' ? 0.4 : 0.5]
  let row = 0, best = 0
  for (let n = 0; n < tries * 2 && best < 4; n++) {
    row = early.every(e => works((n / tries) * cycle, e)) ? row + 1 : 0
    if (!live) return row > 0
    best = Math.max(best, row)
  }
  return best >= 4
}

/** Runs the whole course in one go, waiting where that is needed. Returns the time it takes, or null. */
export function complete(c: Course): number | null {
  const gaps = [pitOf(c, FLAT)], body = new Body({ x: 0, z: 0.6 })
  let b = body, t = 0
  b.stand(0)
  for (let i = 0; i < c.pads.length - 1; i++) {
    let done = false
    for (let wait = 0; wait <= 8 && !done; wait += 0.2) {
      const trial = b.clone(), at = hop(c.pads, i, trial, t, 0.2, gaps)
      if (at !== null) { b = trial; t = at; done = true; break }
      if (c.pads[i].kind === 'bounce') return null
      for (let n = 0; n < 12; n++) { b.step(DT, IDLE, { walls: solids(c.pads, FLAT, t + DT, t), posts: [], gaps, roof: 99 }); t += DT }
      if (!b.grounded || b.on?.pad !== i) return null
    }
    if (!done) return null
  }
  return t
}

// ---------------------------------------------------------------- the generator

type Range = [number, number]
interface Piece { kind: PadKind; hu: Range; hv: Range; gap: Range; dy: Range; turn?: number; lift?: boolean }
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
  rest: { kind: 'rest', hu: [1.5, 1.5], hv: [1.5, 1.5], gap: [2, 2.6], dy: [0, 0.5] },
} satisfies Record<string, Piece>
type Name = keyof typeof P
/** What a course consists of, group by group. The groups between two rests are shuffled. */
const RECIPE: Record<Theme, { warm: Name[]; one: Name[][]; two: Name[][]; end: Name[] }> = {
  hangar: { warm: ['slab', 'slab'], one: [['crane', 'slab'], ['small', 'small']], two: [['lift', 'wide'], ['crane', 'crane', 'slab'], ['beam']], end: ['wide'] },
  garden: { warm: ['slab', 'leaf', 'up'], one: [['small', 'slab'], ['leaf', 'up']], two: [['leaf', 'chain', 'up'], ['small', 'wide'], ['beam']], end: ['slab'] },
  neon: { warm: ['slab', 'tile', 'tile', 'slab'], one: [['small', 'small']], two: [['tile', 'tile', 'tile', 'tile', 'slab'], ['beam', 'small']], end: ['wide'] },
}
const LEDGE = 1.3

/** Builds the course that leads to a namespace. It depends on nothing but the name and the theme. */
export function makeCourse(ns: string, theme: Theme): Course {
  for (let k = 0; ; k++) {
    const c = attempt(ns, theme, rng(`course ${theme} ${ns} ${k}`))
    if (c && complete(c) !== null) return c
    if (k > 400) throw new Error(`no course for ${ns}`)
  }
}

function attempt(ns: string, theme: Theme, r: () => number): Course | null {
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
      const turn = (centre ? (A.u > 0 ? -1 : 1) : side) * pick([q.turn || centre ? 0.2 : 0.55, q.turn ?? (centre ? 0.9 : 1.45)]), x = Math.sin(turn), z = Math.cos(turn)
      const p: Pad = { kind: q.kind, u: 0, v: 0, y: 0, hu: pick(q.hu), hv: pick(q.hv), ry: q.kind === 'beam' ? turn : q.kind === 'solid' ? (r() - 0.5) * 0.5 : 0 }
      let gap = pick(q.gap), y = A.y + pick(q.dy)
      if (y > 8.5) y = A.y - Math.abs(pick(q.dy)) - r()
      p.y = Math.max(q.kind === 'bounce' ? 0.3 : 0.2, y)
      if (q.kind === 'mover') {
        const s = q.lift ? { u: 0, v: 0, y: 1.1 } : { u: z * 1.9, v: -x * 1.9, y: 0 }
        p.swing = { ...s, period: 5.2 + r() * 1.2, phase: r() }
        if (q.lift) gap = Math.min(gap, 2.3)
      }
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

/** Whether a new platform keeps away from the others and from the jumps between them. */
function clear(pads: Pad[], p: Pad): boolean {
  const size = (q: Pad) => Math.hypot(q.hu, q.hv) + Math.hypot(q.swing?.u ?? 0, q.swing?.v ?? 0), samples = (q: Pad) => {
    // A long platform counts as a row of small ones.
    const n = q.kind === 'beam' ? 5 : 1
    return Array.from({ length: n }, (_, i) => { const s = n > 1 ? ((i / (n - 1)) * 2 - 1) * q.hv : 0; return { u: q.u + Math.sin(q.ry) * s, v: q.v + Math.cos(q.ry) * s, r: q.kind === 'beam' ? 0.7 : size(q) * 0.85 } })
  }
  const mine = samples(p)
  return pads.every((q, i) => {
    const next = pads[i + 1], last = !next, tall = q.kind === 'bounce' ? 5.8 : 3.2
    if (!last && samples(q).some(a => mine.some(b => Math.hypot(a.u - b.u, a.v - b.v) < a.r + b.r + 0.5)) && p.y < q.y + tall && p.y > q.y - 3) return false
    if (!next) return true
    for (let k = 0; k <= 1; k += 0.125) {
      const u = q.u + (next.u - q.u) * k, v = q.v + (next.v - q.v) * k
      if (mine.some(b => Math.hypot(u - b.u, v - b.v) < b.r + 0.6) && p.y < Math.max(q.y, next.y) + tall && p.y > Math.min(q.y, next.y) - 0.6) return false
    }
    return true
  })
}
