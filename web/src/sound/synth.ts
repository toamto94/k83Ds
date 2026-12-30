// Struck, scraped and running things, computed as plain samples. No browser is needed, so tests can check them.
import { rng } from '../plan/random'

type R = () => number
/** What the player walks on. */
export type Surface = 'deck' | 'hollow' | 'soft' | 'glass' | 'stone'
interface Material {
  /** Frequencies that ring, in hertz, and how long the lowest one does. */
  modes: number[]; ring: number; loud: number
  /** The knock itself: a low thump, and grit between a shoe and the surface. */
  thump: number; low: number; grit: number; bright: number
}
const MATERIAL: Record<Surface, Material> = {
  deck: { modes: [172, 287, 451, 733, 1130, 1790, 2610], ring: 0.075, loud: 0.34, thump: 0.8, low: 68, grit: 0.3, bright: 0.34 },
  hollow: { modes: [121, 233, 389, 641, 1010, 1530, 2390, 3370], ring: 0.24, loud: 0.42, thump: 0.6, low: 82, grit: 0.24, bright: 0.4 },
  soft: { modes: [96, 151], ring: 0.03, loud: 0.12, thump: 0.75, low: 58, grit: 0.5, bright: 0.12 },
  glass: { modes: [612, 1043, 1711, 2540, 3890], ring: 0.13, loud: 0.26, thump: 0.5, low: 92, grit: 0.16, bright: 0.55 },
  stone: { modes: [205, 433, 911, 1480], ring: 0.026, loud: 0.3, thump: 0.75, low: 74, grit: 0.42, bright: 0.26 },
}

/** Scales to a peak and fades the last few milliseconds, so that nothing clicks. */
function finish(d: Float32Array, peak: number, rate: number): Float32Array {
  let m = 1e-9
  for (const x of d) m = Math.max(m, Math.abs(x))
  const out = Math.min(d.length, Math.floor(rate * 0.008))
  for (let i = 0; i < d.length; i++) d[i] *= (peak / m) * Math.min(1, (d.length - 1 - i) / out)
  return d
}
/** Adds one knock at `at` seconds. */
function knock(d: Float32Array, rate: number, at: number, m: Material, force: number, r: R) {
  const start = Math.floor(at * rate), detune = 0.94 + r() * 0.12
  for (const [i, f] of m.modes.entries()) {
    const w = (f * detune * (0.985 + r() * 0.03) * 2 * Math.PI) / rate, fall = Math.exp(-1 / (rate * m.ring * Math.pow(0.8, i) * (0.7 + r() * 0.6)))
    let a = (m.loud * force * (0.4 + r() * 0.6)) / (1 + i * 0.45)
    for (let k = start, p = 0; k < d.length && a > 1e-4; k++, p += w) { d[k] += Math.sin(p) * a * Math.min(1, (k - start) / 40); a *= fall }
  }
  let lp = 0, a = m.grit * force
  const fall = Math.exp(-1 / (rate * 0.018)), low = (m.low * 2 * Math.PI) / rate
  for (let k = start, p = 0, t = m.thump * force; k < d.length && k < start + rate * 0.3; k++) {
    lp += ((r() * 2 - 1) - lp) * m.bright
    d[k] += lp * a + Math.sin(p) * t * Math.min(1, (k - start) / 60)
    a *= fall
    t *= Math.exp(-1 / (rate * 0.045))
    p += low * (1 + 0.9 * Math.exp(-(k - start) / (rate * 0.02)))
  }
}

/** A step is a heel and a toe, never twice the same. */
export function step(rate: number, s: Surface, variant: number): Float32Array {
  const r = rng(`step ${s} ${variant}`), m = MATERIAL[s], d = new Float32Array(Math.floor(rate * (0.22 + m.ring * 2.4)))
  knock(d, rate, 0, m, 0.8, r)
  knock(d, rate, 0.055 + r() * 0.03, { ...m, thump: m.thump * 0.35, loud: m.loud * 0.7 }, 0.5, r)
  return finish(d, 0.5, rate)
}
export function landing(rate: number, s: Surface): Float32Array {
  const r = rng(`land ${s}`), m = MATERIAL[s], d = new Float32Array(Math.floor(rate * (0.45 + m.ring * 3)))
  const heavy = { ...m, low: m.low * 0.72, thump: m.thump * 1.9, ring: m.ring * 1.5 }
  knock(d, rate, 0, heavy, 1, r)
  knock(d, rate, 0.028, heavy, 0.7, r)
  knock(d, rate, 0.13, { ...m, thump: 0.1 }, 0.25, r)
  return finish(d, 0.8, rate)
}
/** A heavy bolt or a door that hits its frame. */
export function clunk(rate: number, heavy: boolean): Float32Array {
  const r = rng(`clunk ${heavy}`), d = new Float32Array(Math.floor(rate * (heavy ? 0.9 : 0.5)))
  const m: Material = heavy ? { modes: [58, 94, 143, 236, 377, 612], ring: 0.17, loud: 0.5, thump: 1.4, low: 44, grit: 0.35, bright: 0.12 } : { modes: [310, 520, 870, 1420, 2210, 3300], ring: 0.07, loud: 0.4, thump: 0.7, low: 90, grit: 0.4, bright: 0.45 }
  knock(d, rate, 0, m, 1, r)
  knock(d, rate, heavy ? 0.05 : 0.085, m, 0.55, r)
  return finish(d, 0.8, rate)
}
/** Steel under tension somewhere in the hull: it slips in small jerks that ring through the frame. */
export function groan(rate: number, variant: number): Float32Array {
  const r = rng(`groan ${variant}`), len = 2.6 + r() * 1.8, d = new Float32Array(Math.floor(rate * len)), base = 62 + r() * 60
  const modes = [1, 1.53, 2.31, 3.12, 4.7].map((k, i) => ({ w: (2 * Math.PI * base * k * (0.97 + r() * 0.06)) / rate, a: 1 / (1 + i * 0.7), x: 0, y: 0 }))
  const speed = 14 + r() * 14
  const bend = (r() - 0.5) * 1.6
  let next = 0
  for (let i = 0; i < d.length; i++) {
    const t = i / d.length, env = Math.sin(Math.PI * Math.min(1, t * 1.12)) ** 1.5
    let hit = 0
    if (i >= next) { hit = env * (0.5 + r() * 0.5); next = i + rate / (speed * (1 + bend * t) * (0.8 + r() * 0.4)) }
    for (const m of modes) { // a ringing filter for each part of the frame
      const w = m.w * (1 + 0.05 * bend * t), c = Math.cos(w), s = Math.sin(w), k = 1 - 1 / (rate * 0.11)
      const x = (m.x * c - m.y * s) * k + hit * m.a
      m.y = (m.x * s + m.y * c) * k
      m.x = x
      d[i] += m.y
    }
  }

  return finish(d, 0.6, rate)
}

const MOTOR = { engine: [58, 0.5, 0], broken: [41, 0.9, 1], generator: [46, 0.75, 0], reactor: [33, 0.55, 0], crane: [74, 0.8, 0] } as const
export type Motor = keyof typeof MOTOR
/** Four seconds of a running machine that loop without a seam: partials with whole cycles, plus filtered noise. */
export function motor(rate: number, kind: Motor): Float32Array {
  const [base, rough, stutter] = MOTOR[kind], r = rng(kind), len = 4, n = len * rate, d = new Float32Array(n)
  const parts = (kind === 'crane' ? [1, 2, 5.25, 7, 10.5, 14, 21] : [1, 2, 3, 4.5, 6, 9, 13.5]).map((m, i) => ({ f: Math.round(base * m * len) / len, a: [0.5, 0.32, 0.2, 0.12, 0.07, 0.035, 0.02][i], p: r() * 6.28 }))
  const grit = new Float32Array(n), raw = new Float32Array(n)
  let lp = 0
  for (let i = 0; i < n; i++) raw[i] = r() * 2 - 1
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < n; i++) { lp += (raw[i] - lp) * 0.06; grit[i] = lp }
  // Blades and teeth: a soft pulse that belongs to the machine, not to the noise.
  const teeth = kind === 'crane' ? 13 : 7.25
  for (let i = 0; i < n; i++) {
    const t = i / rate
    let s = 0
    for (const p of parts) s += Math.sin(t * p.f * 2 * Math.PI + p.p) * p.a
    s = s * 0.5 * (1 + 0.12 * Math.sin(t * 6 * Math.PI)) + grit[i] * rough * 1.4 * (0.75 + 0.5 * Math.pow(0.5 + 0.5 * Math.sin(t * teeth * 2 * Math.PI), 4))
    if (stutter) {
      const a = Math.sin(t * 2 * Math.PI * 2.25) * Math.sin(t * 2 * Math.PI * 0.75 + 1)
      s = s * (a > 0 ? 1.2 : 0.18) + (r() < 0.0011 ? (r() * 2 - 1) * 2.4 : 0)
    }
    d[i] = Math.max(-1, Math.min(1, s * 0.36))
  }
  return d
}

/** A struck bell at 220 Hz for the music, soft enough to sit behind everything else. */
export function bell(rate: number): Float32Array {
  const d = new Float32Array(Math.floor(rate * 3.2)), w = (2 * Math.PI * 220) / rate
  for (let i = 0; i < d.length; i++) {
    const t = i / rate, mod = 1.6 * Math.exp(-t * 5)
    d[i] = Math.min(1, t * 160) * (Math.sin(i * w + mod * Math.sin(i * w * 3.5)) * Math.exp(-t * 1.9) + 0.3 * Math.sin(i * w * 2.003) * Math.exp(-t * 3.1))
  }
  return finish(d, 0.7, rate)
}
/** The echo of a room: a few early reflections from the walls, then a tail that gets darker. */
export function echo(rate: number, seconds: number, size: number, dark: number, side: number): Float32Array {
  const r = rng(`echo ${size} ${side}`), d = new Float32Array(Math.floor(rate * seconds))
  for (let i = 0; i < 9; i++) { const at = Math.floor(rate * (0.004 + (size / 340) * (0.6 + i * 0.75 + r() * 0.5))); if (at < d.length) d[at] += (r() < 0.5 ? -1 : 1) * 0.62 * Math.pow(0.78, i) }
  let lp = 0
  const late = Math.floor((rate * size) / 340)
  for (let i = late; i < d.length; i++) {
    const t = (i - late) / (d.length - late)
    lp += ((r() * 2 - 1) - lp) * Math.max(0.03, (1 - t) ** 2 * dark)
    d[i] += lp * Math.pow(1 - t, 3) * 0.5 * Math.min(1, (i - late) / (rate * 0.02))
  }
  return d
}
