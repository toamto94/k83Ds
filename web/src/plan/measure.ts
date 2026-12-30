// Fixed sizes, and the step between ship coordinates and those of one room. All sizes are metres.
export const CORRIDOR_W = 5
export const CORRIDOR_H = 3.5
export const WALL = 0.3 // between the corridor and a room; the door leaves run inside it
export const LOWER_Y = -14
export const DOOR = { w: 2.2, h: 2.6 }
export const LIFT = { z: 5, size: 3.2 }
export const POWER = { z0: 2, w: 17 }

export interface Frame { x: number; y: number; z: number; ry: number }
export const POWER_FRAME: Frame = { x: -(CORRIDOR_W / 2 + WALL), y: 0, z: POWER.z0 + POWER.w / 2, ry: -Math.PI / 2 }
/** Room coordinates to ship coordinates. */
export function place(f: Frame, u: number, v: number): { x: number; z: number } {
  const c = Math.cos(f.ry), s = Math.sin(f.ry)
  return { x: f.x + u * c + v * s, z: f.z - u * s + v * c }
}

/** Ship coordinates to room coordinates. */
export function unplace(f: Frame, x: number, z: number): { u: number; v: number } {
  const c = Math.cos(f.ry), s = Math.sin(f.ry), dx = x - f.x, dz = z - f.z
  return { u: dx * c - dz * s, v: dx * s + dz * c }
}
