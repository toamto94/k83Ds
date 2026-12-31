import { describe, expect, it } from 'vitest'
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
  const notes = (drive: number, bars = 200) => Array.from({ length: bars }, (_, n) => bar(name, n, drive).map(x => ({ ...x, at: x.at + n * BAR }))).flat()
  it('stays in a range that speakers can play', () => { for (const x of notes(1)) { expect(x.pitch).toBeGreaterThan(30); expect(x.pitch).toBeLessThan(96) } })
  it('starts at once and never falls silent', () => {
    expect(bar(name, 0, 0).length).toBeGreaterThan(0)
    let end = 0
    for (const x of notes(0).filter(x => x.voice === 'drone')) { if (x.at > 0) expect(x.at).toBeLessThan(end - 2); end = x.at + x.len }
  })
  it('stays sparse and slow, so that it leaves room for the steps', () => {
    for (const drive of [0, 1]) {
      const all = notes(drive)
      expect(Math.min(...all.map(x => x.len))).toBeGreaterThan(1.7)
      expect(all.length / 200).toBeLessThan(3)
    }
  })
  it('urges on only on a course', () => {
    expect(notes(0).some(x => x.voice === 'throb')).toBe(false)
    expect(notes(1).some(x => x.voice === 'throb')).toBe(true)
  })
})
