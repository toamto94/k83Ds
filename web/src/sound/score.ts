// The music: a slow, hypnotic drift without drums. A few tones return on loops of different lengths, so the
// pattern always feels familiar and never quite repeats. Nothing in it starts sharply, which leaves every
// sharp sound to the footsteps.
import { BEAT } from '../plan/course'
import type { VibeName } from '../plan/ship'

/** Tiles on the beat change once a bar, and the music breathes at the same speed. */
export const BAR = BEAT.half
/** `drone` is the ground, `glass` a tone from far away, `choir` a distant breath, `throb` a swell that urges the player on. */
export interface Note { at: number; pitch: number; len: number; loud: number; voice: 'drone' | 'glass' | 'choir' | 'throb' }
interface Song {
  /** MIDI note. Every place shares it, so that walking from one to the next only changes the light. */
  root: number
  /** Half steps above the root for the tones that return. */
  tones: number[]
  /** Pairs above the low root that take turns below everything. */
  ground: [number, number][]
  bright: number
}
const D = 62
export const SONGS: Record<VibeName, Song> = {
  hangar: { root: D, tones: [0, 7, 2, 10, 3], ground: [[0, 7], [-4, 3]], bright: 0.4 },
  garden: { root: D, tones: [7, 2, 6, 11, 14], ground: [[0, 7], [2, 6]], bright: 0.7 },
  relic: { root: D, tones: [0, 1, 7, 4, 8], ground: [[0, 7], [1, 8]], bright: 0.3 },
  neon: { root: D, tones: [0, 10, 5, 9, 14], ground: [[0, 7], [-2, 5]], bright: 0.75 },
  cryo: { root: D, tones: [12, 7, 14, 9, 16], ground: [[0, 7], [-5, 2]], bright: 0.85 },
  void: { root: D, tones: [0, 7, 14, 5, 12], ground: [[0, 7], [-7, 0]], bright: 0.55 },
  orrery: { root: D, tones: [4, 7, 11, 2, 14], ground: [[0, 7], [-3, 4]], bright: 0.65 },
  storm: { root: D, tones: [0, 3, 10, 7, 14], ground: [[0, 7], [-2, 3]], bright: 0.6 },
  freight: { root: D, tones: [0, 5, 7, 3, 10], ground: [[0, 5], [-2, 7]], bright: 0.35 },
  foundry: { root: D, tones: [0, 3, 6, -5, 8], ground: [[0, 6], [-4, 0]], bright: 0.2 },
}
/** Length of each loop in quarters of a bar. They share no factor, so it takes hours until all meet again. */
const LOOPS = [17, 23, 29, 31, 37], GROUND = 6, CHOIR = 11

/** The notes of bar `n`, timed in seconds from its start. `drive` is 0 in a room and 1 on a course. */
export function bar(name: VibeName, n: number, drive: number): Note[] {
  const s = SONGS[name], out: Note[] = [], beat = BAR / 4, ground = s.ground[Math.floor(n / GROUND / 2) % s.ground.length]
  if (n % GROUND === 0) for (const p of ground) out.push({ at: 0, pitch: s.root - 24 + p, len: BAR * (GROUND + 3), loud: 1, voice: 'drone' })
  LOOPS.forEach((every, i) => {
    for (let q = 0; q < 4; q++) if ((n * 4 + q + i * 13) % every === 5) out.push({ at: q * beat, pitch: s.root + s.tones[i] + (i % 2 ? 12 : 0), len: 6 + i * 0.7, loud: 0.75 - i * 0.07, voice: 'glass' })
  })
  if (n % CHOIR === 4) for (const p of [ground[0] + 12, ground[1] + 12]) out.push({ at: 0, pitch: s.root - 12 + p, len: BAR * 6, loud: 0.8, voice: 'choir' })
  // On a course a low swell rises and falls once a bar, over three tones against the four bars of a phrase.
  if (drive >= 0.5) out.push({ at: 0, pitch: s.root - 12 + [0, 0, ground[1]][n % 3], len: BAR * 0.95, loud: 0.8, voice: 'throb' })
  return out
}
