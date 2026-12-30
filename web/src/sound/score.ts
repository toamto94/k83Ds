// The music: written bar by bar from a few chords for each kind of place. Calm in rooms, driving on a course.
import { BEAT } from '../plan/course'
import type { VibeName } from '../plan/ship'

/** Tiles on the beat change once a bar, so the music runs at their speed: 126 beats a minute. */
export const BAR = BEAT.half
export interface Note { at: number; pitch: number; len: number; loud: number; voice: 'pad' | 'bell' | 'bass' | 'kick' | 'hat' }
interface Song { root: number; scale: number[]; chords: number[][]; bass: number[]; bright: number }

const MINOR = [0, 2, 3, 5, 7, 10], OPEN = [0, 2, 5, 7, 9], OLD = [0, 1, 5, 7, 8]
/** Chords are half steps above the root (a MIDI note). Each lasts two bars. */
export const SONGS: Record<VibeName, Song> = {
  hangar: { root: 57, scale: MINOR, chords: [[0, 3, 7], [-4, 0, 3], [3, 7, 10], [-2, 2, 5]], bass: [0, -4, 3, -2], bright: 0.5 },
  garden: { root: 55, scale: OPEN, chords: [[0, 4, 7], [5, 9, 12], [-3, 0, 4], [5, 7, 12]], bass: [0, 5, -3, 5], bright: 0.75 },
  relic: { root: 48, scale: OLD, chords: [[0, 7, 12], [1, 8, 13], [0, 5, 12], [-2, 5, 10]], bass: [0, 1, 0, -2], bright: 0.4 },
  neon: { root: 50, scale: MINOR, chords: [[0, 3, 7, 10], [-4, 0, 3, 7], [-2, 2, 5, 9], [-5, -2, 2, 5]], bass: [0, -4, -2, -5], bright: 0.85 },
  cryo: { root: 60, scale: OPEN, chords: [[0, 7, 14], [-3, 4, 12], [-5, 2, 9], [-3, 5, 12]], bass: [0, -3, -5, -3], bright: 0.6 },
  foundry: { root: 52, scale: MINOR, chords: [[0, 7, 12], [0, 3, 8], [-2, 5, 10], [0, 7, 10]], bass: [0, 0, -2, 0], bright: 0.35 },
}

/** The notes of bar `n`, timed in seconds from its start. `drive` is 0 in a room and 1 on a course. */
export function bar(name: VibeName, n: number, drive: number, r: () => number): Note[] {
  const s = SONGS[name], at = Math.floor(n / 2) % s.chords.length, chord = s.chords[at], out: Note[] = [], beat = BAR / 4
  if (n % 2 === 0) for (const p of chord) out.push({ at: 0, pitch: s.root + p, len: BAR * 2.1, loud: 0.5, voice: 'pad' })
  const high = s.root + (s.root < 54 ? 24 : 12)
  if (drive < 0.5) { // now and then a few notes, with long rests
    if (r() < 0.42) for (let i = 0, t = Math.floor(r() * 4), k = 1 + Math.floor(r() * 3); i < k && t < 4; i++, t += 1 + Math.floor(r() * 2)) out.push({ at: t * beat, pitch: high + s.scale[Math.floor(r() * s.scale.length)], len: 2, loud: 0.3 + r() * 0.25, voice: 'bell' })
    return out
  }
  for (let i = 0; i < 8; i++) if (i % 2 === 0 || r() < 0.55) out.push({ at: (i * beat) / 2, pitch: s.root - 24 + s.bass[at] + (i === 6 ? 12 : 0) + (s.root < 54 ? 12 : 0), len: beat * 0.42, loud: i % 4 ? 0.55 : 0.8, voice: 'bass' })
  for (let i = 0; i < 4; i++) out.push({ at: i * beat, pitch: 0, len: 0.2, loud: i % 2 ? 0.55 : 0.8, voice: 'kick' }, { at: (i + 0.5) * beat, pitch: 0, len: 0.05, loud: 0.5, voice: 'hat' })
  // The chord runs up and down in eighths, with gaps so that it does not tire.
  const run = [0, 1, 2, 1, 0, 2, 1, 2]
  if (n % 8 > 1) for (let i = 0; i < 8; i++) if ((i * 5 + n) % 7 > 1) out.push({ at: (i * beat) / 2, pitch: high + chord[run[(i + n) % 8] % chord.length], len: 1, loud: i % 4 ? 0.26 : 0.4, voice: 'bell' })
  return out
}
