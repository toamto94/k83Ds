// The winding main corridor: where it bends, which rooms open off it and what lies in the way.
import type { Course } from './course'
import { rng } from './random'
import { CORRIDOR_W, DOOR, type Frame, LIFT, place, POWER, POWER_FRAME, WALL } from './measure'

export type ObstacleKind = 'gap' | 'crawl' | 'climb'
/** Something to jump over, creep through or climb. `at` is measured along the section. */
export interface Obstacle { kind: ObstacleKind; at: number; len: number; mirror: 1 | -1 }
/** A tall broken shaft with a parkour course, in the middle of a section. */
export interface Shaft { at: number; course: Course }
/** A straight piece of corridor that starts at x, z and runs in the direction `th` (0 is +z, growing towards +x).
 * Side 1 is towards +x at `th` 0, which is the left hand of someone who walks away from the bridge. */
export interface Section { x: number; z: number; th: number; len: number; look: number; obstacle: Obstacle | null; shaft?: Shaft; doors: { s: number; side: 1 | -1 }[] }
/** `course` is the parkour course that leads to the room. */
export interface Room { seed: string; w: number; d: number; course?: Course }
type P = [number, number]

export const OBSTACLE_LEN: Record<ObstacleKind, number> = { gap: 2.5, crawl: 2.4, climb: 3.6 }
const ORDER: ObstacleKind[] = ['gap', 'crawl', 'climb']
const HALF = CORRIDOR_W / 2, SPACE = 0.25, FAR = 260, MAX_HEADING = 1.13
/** Half a door with its frame, and a bit of wall. */
const JAMB = DOOR.w / 2 + 0.6

/** The part of a section that is not plain corridor. */
export const span = (c: Section): { at: number; len: number } | null => (c.shaft ? { at: c.shaft.at, len: c.shaft.course.len } : c.obstacle)
/** The frame of a shaft: u runs across it to side 1, v along it. */
export const shaftFrame = (c: Section): Frame => ({ ...along(c, c.shaft!.at), y: 0, ry: c.th })

/** A point `s` metres along a section and `off` metres to side 1. */
export function along(c: { x: number; z: number; th: number }, s: number, off = 0): { x: number; z: number } {
  return { x: c.x + Math.sin(c.th) * s + Math.cos(c.th) * off, z: c.z + Math.cos(c.th) * s - Math.sin(c.th) * off }
}
/** The reverse of `along`. */
export function onSection(c: Section, x: number, z: number): { s: number; off: number } {
  const dx = x - c.x, dz = z - c.z
  return { s: dx * Math.sin(c.th) + dz * Math.cos(c.th), off: dx * Math.cos(c.th) - dz * Math.sin(c.th) }
}
/** How far a wall `off` metres to side 1 is cut back (or extended) at the start and end of section i, so that walls meet at a bend. */
export function mitre(path: Section[], i: number, off: number): { from: number; to: number } {
  const before = i ? path[i].th - path[i - 1].th : 0, after = i < path.length - 1 ? path[i + 1].th - path[i].th : 0
  return { from: off * Math.tan(before / 2), to: path[i].len - off * Math.tan(after / 2) }
}
/** The four corners of a section. */
export function outline(path: Section[], i: number, half = HALF): P[] {
  const l = mitre(path, i, -half), r = mitre(path, i, half), c = path[i]
  return [along(c, l.from, -half), along(c, l.to, -half), along(c, r.to, half), along(c, r.from, half)].map(p => [p.x, p.z])
}
export function roomOutline(f: Frame, w: number, d: number, grow = 0): P[] {
  return [place(f, -w / 2 - grow, 0), place(f, -w / 2 - grow, d + grow), place(f, w / 2 + grow, d + grow), place(f, w / 2 + grow, 0)].map(p => [p.x, p.z])
}
/** Whether two convex shapes overlap (separating axes). */
export function overlap(a: P[], b: P[]): boolean {
  for (const poly of [a, b]) for (let i = 0; i < poly.length; i++) {
    const [x0, z0] = poly[i], [x1, z1] = poly[(i + 1) % poly.length], nx = z1 - z0, nz = x0 - x1
    const range = (q: P[]) => { const d = q.map(p => p[0] * nx + p[1] * nz); return [Math.min(...d), Math.max(...d)] }
    const [a0, a1] = range(a), [b0, b1] = range(b)
    if (a1 <= b0 + 1e-6 || b1 <= a0 + 1e-6) return false
  }
  return true
}

/**
 * Lays the corridor out room by room. A room's place depends only on the rooms
 * before it. The way straight ahead of the last section is always kept free, so
 * there is always somewhere to go on.
 */
export function layOut(rooms: Room[], powerDepth: number): { sections: Section[]; frames: Frame[] } {
  const first: Section = { x: 0, z: 0, th: 0, len: 0, look: 0, obstacle: null, doors: [{ s: POWER.z0 + POWER.w / 2, side: -1 }, { s: LIFT.z, side: 1 }] }
  const sections = [first], frames: Frame[] = []
  const taken: P[][] = [
    roomOutline({ x: 0, y: 0, z: -WALL, ry: Math.PI }, 18, 16, SPACE),
    // Room for twelve generators, so that a new node seldom moves anything.
    roomOutline(POWER_FRAME, POWER.w, Math.max(powerDepth, 41), SPACE),
    roomOutline({ x: HALF + WALL, y: 0, z: LIFT.z, ry: Math.PI / 2 }, LIFT.size, LIFT.size, SPACE),
  ]
  const strip = (c: { x: number; z: number; th: number }, a: number, b: number): P[] => [along(c, a, -HALF - WALL + 0.05), along(c, b, -HALF - WALL + 0.05), along(c, b, HALF + WALL - 0.05), along(c, a, HALF + WALL - 0.05)].map(p => [p.x, p.z])
  const halls: P[][] = [] // finished sections
  const frameAt = (c: Section, s: number, side: 1 | -1): Frame => ({ ...along(c, s, side * (HALF + WALL)), y: 0, ry: c.th + (side * Math.PI) / 2 })
  const busy = (c: Section) => Math.max(1.5, ...c.doors.map(d => d.s + JAMB), (o => (o ? o.at + o.len + 0.8 : 0))(span(c)))
  /** The first free place for a door beside `c`, from `from` on. */
  const site = (c: Section, side: 1 | -1, room: Room, from: number, reach: number, ...extra: (P[] | undefined)[]) => {
    for (let s = from; s <= from + reach; s += 0.5) {
      const o = roomOutline(frameAt(c, s, side), room.w, room.d, SPACE)
      if (![...taken, ...halls, ...extra.filter(x => !!x)].some(t => overlap(o, t))) return s
    }
    return null
  }

  const shaftBox = (c: Section): P[] => { const f = shaftFrame(c), { w, len } = c.shaft!.course; return roomOutline(f, w + 1, len, 0) }

  let quota = 0
  for (const room of rooms) {
    const r = rng(`path ${room.seed}`), cur = sections[sections.length - 1], like: 1 | -1 = r() < 0.5 ? 1 : -1, best: { cost: number; go: () => void }[] = []
    const open = (c: Section, s: number, side: 1 | -1) => { c.doors.push({ s, side }); const f = frameAt(c, s, side); frames.push(f); taken.push(roomOutline(f, room.w, room.d, SPACE)) }

    // Beside the current section, while it has not got too many doors.
    if (quota > 0 && !room.course) {
      const o = span(cur), from = (o ? o.at + o.len : 0) + 0.8 + JAMB, last = Math.max(...cur.doors.map(d => d.s))
      for (const side of [1, -1] as const) {
        const s = site(cur, side, room, from, 40)
        if (s !== null && s < last + 14) best.push({ cost: Math.max(0, s - last) + (side === like ? 0 : 2), go: () => { quota--; open(cur, s, side) } })
      }
    }
    // Otherwise after a bend.
    if (!best.length) {
      const n = sections.length, r3 = r(), kind = !room.course && r3 < 0.6 ? ORDER[(n - 1) % 3] : null
      const turns = [0.5, 0.72, 0.95].flatMap(a => [a, -a]).map(a => a + (r() - 0.5) * 0.14), jitter = turns.map(() => r() * 4), mirror = r() < 0.5 ? 1 : -1, many = room.course ? 0 : 1 + Math.floor(r() * 2.6)
      const end = busy(cur)
      for (let e = 0; e < (room.course ? 20 : 14) || !best.length; e += 1.5) [...turns, 0].forEach((turn, i) => {
        const th = cur.th + turn, t = HALF * Math.tan(Math.abs(turn) / 2)
        if (Math.abs(th) > MAX_HEADING || (!turn && (best.length || e < 6))) return
        const len = end + t + e, p = along(cur, len), next: Section = { ...p, th, len: 0, look: n, obstacle: kind && { kind, at: t + 1.2, len: OBSTACLE_LEN[kind], mirror }, shaft: room.course && { at: t + 1.6, course: room.course }, doors: [] }
        if (taken.some(o => overlap(strip(next, 0, FAR), o)) || halls.some(o => overlap(strip(next, 1, FAR), o))) return
        const o = span(next), from = Math.max(t + JAMB, o ? o.at + o.len + 0.8 + JAMB : 0), hall = strip(cur, 0, len), pit = room.course && shaftBox(next)
        if (pit && [...taken, ...halls, hall].some(o => overlap(pit, o))) return
        for (const side of [1, -1] as const) {
          const s = site(next, side, room, from, 30, hall, pit)
          if (s !== null) best.push({
            cost: e * 1.2 + s - (o?.len ?? 0) + (jitter[i] ?? 0) + (side === like ? 0 : 2) + Math.max(0, Math.abs(th) - 0.7) * 8,
            go: () => { cur.len = len; halls.push(hall); if (pit) taken.push(pit); sections.push(next); quota = many; open(next, s, side) },
          })
        }
      })
    }
    best.sort((a, b) => a.cost - b.cost)[0].go()
  }
  const end = sections[sections.length - 1]
  end.len = busy(end) + 2.4
  return { sections, frames }
}
