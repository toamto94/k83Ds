import type { Health } from '../data/types'
import { hash } from '../plan/random'
import type { VibeName } from '../plan/ship'
import type { Mood } from '../audio'
import type { Air } from '../gfx/effects'
import type { Grade } from '../gfx/grade'
import type { Motif, Style } from './shell'

export const NODE_COLORS = [0x29b6ff, 0xffa426, 0x7dff5a, 0xff4fa0, 0xa98bff, 0xffe14a, 0x2dffd0, 0xff6b4a, 0x5a7dff, 0xd0ff3a, 0xff8ae6, 0x9fe8ff]
export const nodeColor = (index: number) => (index < 0 ? 0x334048 : NODE_COLORS[index % NODE_COLORS.length])
export const css = (c: number) => '#' + c.toString(16).padStart(6, '0')
export const HEALTH_COLOR: Record<Health, string> = { ok: '#5fd6ff', starting: '#ffc15e', degraded: '#ff9a3d', failing: '#ff5a45', done: '#8aa0ab', terminating: '#c3a4ff' }

/** What a room is like. Red light and flicker are left to pods that fail, so no look uses them. */
export interface Vibe {
  accents: number[]; panels: number[]; lower: number; lights: number[]; dark: number; rib: number; second: number; floor: number
  motif?: Motif; lean: number; ceiling?: Style['ceiling']; lamp?: Style['lamp']
  /** Extra height, lamp power, and mist above the deck. */
  lift: number; power: number; mist?: number
  mood: Mood; air: Air; grade: Grade
}
/** Halls and corridor. */
export const PLAIN: { air: Air; grade: Grade } = { air: { color: 0xc8d8e6, amount: 0.35, size: 0.8, fall: 0.03, bright: 0.5 }, grade: { tint: [1, 1, 1], depth: [0, 0.004, 0.01], saturation: 1.04 } }
export const VIBE: Record<VibeName, Vibe> = {
  hangar: { accents: [0xd8662a, 0x2f7f9e, 0xc9a227], panels: [0xb9c0c4, 0xa7b1b8, 0xc4c0b6], lower: 0x3c454c, lights: [0xd9ecff, 0xfff3e2], dark: 0x23282d, rib: 0x4a535a, second: 0xffe9cf, floor: 0x9e9e9e, lean: 0, lift: 0.3, power: 1, mood: { notes: [73.4, 110], wave: 'triangle', air: 210, level: 0.5 }, air: { color: 0xc8d8e6, amount: 0.45, size: 0.9, fall: 0.04, bright: 0.55 }, grade: { tint: [1.01, 1, 0.99], depth: [0, 0.004, 0.012], saturation: 1.04 } },
  garden: { accents: [0x4d8a57, 0x7fa650, 0x3f8f86], panels: [0xdfe6dc, 0xd3dfd2], lower: 0x3b4d40, lights: [0xf4ffe0, 0xfff6d8], dark: 0x1f2a22, rib: 0xc8d2c6, second: 0xe9a8ff, floor: 0x8c9a86, motif: 'planter', lean: 0.03, ceiling: 'arches', lamp: 'ring', lift: 0.6, power: 1.15, mist: 0x0a140c, mood: { notes: [293.7, 440], wave: 'sine', air: 900, level: 0.35 }, air: { color: 0xe6ffa8, amount: 0.8, size: 1.5, fall: -0.09, bright: 0.9 }, grade: { tint: [1, 1.015, 0.97], depth: [0.004, 0.01, 0.004], saturation: 1.1 } },
  relic: { accents: [0xc9a227, 0xb88a3a], panels: [0x9a8c74, 0x8a8272], lower: 0x4a4236, lights: [0xffdca6, 0xffd08a], dark: 0x241f18, rib: 0x6e614c, second: 0xffc14a, floor: 0x9a8d78, motif: 'glyph', lean: 0.05, ceiling: 'arches', lamp: 'ring', lift: 1.2, power: 0.75, mist: 0x120d06, mood: { notes: [73.4, 110], wave: 'sine', air: 150, level: 0.9 }, air: { color: 0xffd890, amount: 1, size: 1.1, fall: 0.05, bright: 0.8 }, grade: { tint: [1.03, 1, 0.94], depth: [0.012, 0.007, 0], saturation: 1 } },
  neon: { accents: [0xff3fb4, 0x35d6ff, 0xb26bff], panels: [0x3a3550, 0x2b3348], lower: 0x1b1a28, lights: [0xc9b8ff, 0xa8d4ff], dark: 0x100f18, rib: 0x2a2838, second: 0x35d6ff, floor: 0x55506e, motif: 'neon', lean: 0.12, ceiling: 'beams', lamp: 'bars', lift: 0.4, power: 0.6, mood: { notes: [73.4, 110], wave: 'sawtooth', air: 300, level: 0.28 }, air: { color: 0xb8a0ff, amount: 0.4, size: 1, fall: -0.03, bright: 0.8 }, grade: { tint: [1.02, 0.98, 1.05], depth: [0.008, 0, 0.022], saturation: 1.14 } },
  cryo: { accents: [0x5fb0d8, 0x7f9fe0], panels: [0xd8e8f0, 0xc6dcea], lower: 0x5a7286, lights: [0xbfe4ff, 0xcfeaff], dark: 0x1a2630, rib: 0x9cb6c6, second: 0x59c4ff, floor: 0xa8c4d6, motif: 'frost', lean: 0.02, lamp: 'bars', lift: 0.2, power: 0.9, mist: 0x24404f, mood: { notes: [440, 587.3], wave: 'sine', air: 1500, level: 0.22 }, air: { color: 0xe8f6ff, amount: 1, size: 1.7, fall: 0.42, bright: 0.8 }, grade: { tint: [0.96, 1, 1.05], depth: [0, 0.008, 0.018], saturation: 0.95 } },
  void: { accents: [0xe8eef4, 0x4f8fff], panels: [0xcfd6dc, 0xb8c2cc], lower: 0x2a323c, lights: [0xe6f0ff, 0xd4e6ff], dark: 0x12161c, rib: 0x5a6672, second: 0x5fa8ff, floor: 0x8e98a4, lean: 0.02, lamp: 'bars', lift: 0.9, power: 0.95, mood: { notes: [55, 82.4], wave: 'sine', air: 90, level: 0.6 }, air: { color: 0xbcd4ff, amount: 0.7, size: 1.2, fall: 0, bright: 0.7 }, grade: { tint: [0.98, 1, 1.04], depth: [0, 0.002, 0.012], saturation: 1.06 } },
  orrery: { accents: [0xd8a548, 0xc07a3c], panels: [0x33456e, 0x2c3c5e], lower: 0x1a2440, lights: [0xffe2b0, 0xffd89a], dark: 0x0e1322, rib: 0x9a7a44, second: 0xffc45a, floor: 0x5c6684, motif: 'glyph', lean: 0, ceiling: 'arches', lamp: 'ring', lift: 1.1, power: 0.9, mood: { notes: [146.8, 220], wave: 'sine', air: 240, level: 0.5 }, air: { color: 0xffe0a0, amount: 0.8, size: 1.3, fall: -0.02, bright: 0.9 }, grade: { tint: [1.02, 1, 0.99], depth: [0.004, 0.003, 0.018], saturation: 1.08 } },
  storm: { accents: [0x2fd8c0, 0x8f6bff], panels: [0x4a5a66, 0x3e4e5c], lower: 0x1e2a32, lights: [0xc8fff4, 0xb8f0ff], dark: 0x0f171c, rib: 0x3a4a54, second: 0x46ffe0, floor: 0x5e6e78, motif: 'neon', lean: 0.06, ceiling: 'beams', lamp: 'bars', lift: 0.6, power: 0.8, mist: 0x0a2a28, mood: { notes: [98, 146.8], wave: 'triangle', air: 620, level: 0.5 }, air: { color: 0x9affea, amount: 0.7, size: 1.2, fall: -0.3, bright: 1 }, grade: { tint: [0.98, 1.02, 1.01], depth: [0, 0.01, 0.014], saturation: 1.08 } },
  freight: { accents: [0x5f8f3a, 0xc9582a, 0x2f6fa8], panels: [0x8a9484, 0x98988a], lower: 0x3a4238, lights: [0xf2ffe0, 0xfff4d0], dark: 0x1c211a, rib: 0x4a5244, second: 0xffd23a, floor: 0x808478, lean: 0, ceiling: 'beams', lift: 0.3, power: 1, mood: { notes: [65.4, 98], wave: 'triangle', air: 180, level: 0.6 }, air: { color: 0xe8e0c0, amount: 0.6, size: 1, fall: 0.05, bright: 0.55 }, grade: { tint: [1.02, 1.01, 0.96], depth: [0.006, 0.006, 0.002], saturation: 1.02 } },
  foundry: { accents: [0xb8744a, 0xc98a2a], panels: [0x7a5a48, 0x6a6058], lower: 0x3a2c26, lights: [0xffc890, 0xffd6a8], dark: 0x1c1512, rib: 0x54443a, second: 0xff9a3a, floor: 0x7a6a5e, motif: 'furnace', lean: 0.04, ceiling: 'beams', lift: 0.8, power: 0.85, mist: 0x140a04, mood: { notes: [36.7, 73.4], wave: 'sawtooth', air: 120, level: 0.7 }, air: { color: 0xff9a40, amount: 0.6, size: 1.3, fall: -0.5, bright: 2.2 }, grade: { tint: [1.04, 1, 0.93], depth: [0.014, 0.005, 0], saturation: 1.05 } },
}

/** Every namespace keeps its own colours. */
export function roomStyle(ns: string, vibe: VibeName): Style & { accent: number; light: number } {
  const h = hash(ns) >>> 0, v = VIBE[vibe], pick = (a: number[], by: number) => a[(h >>> by) % a.length]
  return { accent: pick(v.accents, 0), panel: pick(v.panels, 4), lower: v.lower, light: pick(v.lights, 8), dark: v.dark, rib: v.rib, second: v.second, floor: v.floor, motif: v.motif, lean: v.lean, ceiling: v.ceiling, lamp: v.lamp }
}

/** The parts of the corridor differ a little, too. */
export const CORRIDOR: Style[] = [
  { accent: 0xd8662a, panel: 0xb9c0c4, lower: 0x3c454c, light: 0xd9ecff },
  { accent: 0x2f7f9e, panel: 0x8f9ca6, lower: 0x2c363e, light: 0xb8dcff, rib: 0x5d6c78, lean: 0.06 },
  { accent: 0xc9a227, panel: 0xb0a690, lower: 0x453d32, light: 0xffe0b4, dark: 0x25211b, rib: 0x5e5546, lean: 0.03 },
  { accent: 0x7a5fc0, panel: 0x6d6c84, lower: 0x26253a, light: 0xcfc4ff, dark: 0x16151f, rib: 0x45435c, second: 0x7fd8ff, motif: 'neon', lean: 0.1 },
  { accent: 0x4d8a57, panel: 0xc2ccc0, lower: 0x35443a, light: 0xeaffdf, second: 0xe9a8ff, motif: 'planter', lean: 0.03 },
]
