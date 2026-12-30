import { describe, expect, it } from 'vitest'
import { rng } from '../src/plan/random'
import { BAR, bar, SONGS } from '../src/sound/score'
import { bell, clunk, echo, groan, landing, motor, step, type Motor, type Surface } from '../src/sound/synth'
import type { VibeName } from '../src/plan/ship'

const RATE = 8000
const peak = (d: Float32Array) => d.reduce((m, x) => Math.max(m, Math.abs(x)), 0)
const surfaces: Surface[] = ['deck', 'hollow', 'soft', 'glass', 'stone'], motors: Motor[] = ['engine', 'broken', 'generator', 'reactor', 'crane']

describe('single sounds', () => {
  const all: [string, Float32Array][] = [...surfaces.flatMap(s => [[`step ${s}`, step(RATE, s, 0)], [`landing ${s}`, landing(RATE, s)]] as [string, Float32Array][]), ['bolt', clunk(RATE, false)], ['slam', clunk(RATE, true)], ['groan', groan(RATE, 1)], ['bell', bell(RATE)]]
  it.each(all)('%s is loud enough, does not clip, and ends in silence', (_, d) => {
    expect(d.every(Number.isFinite)).toBe(true)
    expect(peak(d)).toBeGreaterThan(0.3)
    expect(peak(d)).toBeLessThanOrEqual(1)
    expect(Math.abs(d[d.length - 1])).toBeLessThan(1e-3)
  })
  it('steps vary', () => expect(step(RATE, 'deck', 0)).not.toEqual(step(RATE, 'deck', 1)))
})

it.each(motors)('%s loops without a seam', kind => {
  const d = motor(RATE, kind), jumps = d.slice(1).map((x, i) => Math.abs(x - d[i])).sort()
  expect(d.length).toBe(RATE * 4)
  expect(d.every(x => Number.isFinite(x) && Math.abs(x) <= 1)).toBe(true)
  // The step from the end back to the start is an ordinary one.
  expect(Math.abs(d[0] - d[d.length - 1])).toBeLessThanOrEqual(jumps[Math.floor(jumps.length * 0.998)])
})

it('an echo dies away', () => {
  const d = echo(RATE, 2, 9, 0.6, 0), power = (a: number, b: number) => d.slice(a * RATE, b * RATE).reduce((s, x) => s + x * x, 0)
  expect(power(0, 0.5)).toBeGreaterThan(power(1.5, 2) * 100)
})

describe.each(Object.keys(SONGS) as VibeName[])('music for %s', name => {
  it('stays in time and in a range that speakers can play', () => {
    const r = rng(name)
    for (const drive of [0, 1]) for (let n = 0; n < 32; n++) for (const x of bar(name, n, drive, r)) {
      expect(x.at).toBeGreaterThanOrEqual(0)
      expect(x.at).toBeLessThan(BAR)
      if (x.pitch) { expect(x.pitch).toBeGreaterThan(24); expect(x.pitch).toBeLessThan(96) }
    }
  })
  it('drives only on a course', () => {
    const voices = (drive: number) => new Set(Array.from({ length: 16 }, (_, n) => bar(name, n, drive, rng('x'))).flat().map(x => x.voice))
    expect(voices(0).has('kick')).toBe(false)
    expect(voices(1).has('kick')).toBe(true)
  })
})
