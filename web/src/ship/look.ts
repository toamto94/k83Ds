import type { Health } from '../data/types'
import { hash } from '../plan/random'

export const NODE_COLORS = [0x29b6ff, 0xffa426, 0x7dff5a, 0xff4fa0, 0xa98bff, 0xffe14a, 0x2dffd0, 0xff6b4a, 0x5a7dff, 0xd0ff3a, 0xff8ae6, 0x9fe8ff]
export const nodeColor = (index: number) => (index < 0 ? 0x334048 : NODE_COLORS[index % NODE_COLORS.length])
export const css = (c: number) => '#' + c.toString(16).padStart(6, '0')
export const HEALTH_COLOR: Record<Health, string> = { ok: '#5fd6ff', starting: '#ffc15e', degraded: '#ff9a3d', failing: '#ff5a45', done: '#8aa0ab', terminating: '#c3a4ff' }

const ACCENTS = [0xd8662a, 0x2f7f9e, 0xc9a227, 0x4d8a57, 0xa8443c, 0x5c6fb0, 0x8a5a9c, 0x3f8f86]
const PANELS = [0xb9c0c4, 0xa7b1b8, 0xc4c0b6, 0x9da9a6]
const LIGHTS = [0xd9ecff, 0xffe9cf, 0xe6f4ff, 0xfff3e2]
/** Every namespace keeps its own colours. */
export function roomStyle(ns: string) {
  const h = hash(ns) >>> 0
  return { accent: ACCENTS[h % ACCENTS.length], panel: PANELS[(h >>> 4) % PANELS.length], lower: 0x3c454c, light: LIGHTS[(h >>> 8) % LIGHTS.length] }
}
