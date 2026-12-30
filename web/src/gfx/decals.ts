// Paint on the walls: numbers, arrows and notes to a crew that is long gone.
import * as THREE from 'three'
import { FONT } from './signs'

const NOTES = ['SERVICE HATCH', 'NO STEP', 'KEEP CLEAR', 'COOLANT LINE', 'HIGH VOLTAGE', 'DRAIN BEFORE SERVICE', 'MIND THE GAP', 'K83 STARSHIP'] as const
export type Decal = (typeof NOTES)[number] | 'warning' | 'arrow' | 'stripes' | 'code' | `${number}`
const SIZE = 1024, ROW = 64
/** Left, bottom, right and top in pixels from the bottom left. */
const spots = new Map<Decal, [number, number, number, number]>()
NOTES.forEach((t, i) => spots.set(t, [4, i * ROW + 4, 508, (i + 1) * ROW - 4]))
for (let i = 0; i < 10; i++) spots.set(`${i}`, [(i % 5) * 200 + 4, 520 + Math.floor(i / 5) * 252, (i % 5) * 200 + 196, 520 + Math.floor(i / 5) * 252 + 244])
spots.set('warning', [516, 4, 764, 252])
spots.set('arrow', [772, 4, 1020, 252])
spots.set('stripes', [516, 260, 1020, 316])
spots.set('code', [516, 324, 1020, 508])

export function decalSpot(d: Decal): [number, number, number, number] { return spots.get(d)!.map(x => x / SIZE) as [number, number, number, number] }
export const NOTE_NAMES: readonly Decal[] = NOTES

/** White paint with worn spots; the colour comes from the vertices. */
export function decalTexture(aniso: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas'), c = canvas.getContext('2d')!
  canvas.width = canvas.height = SIZE
  c.translate(0, SIZE)
  const area = (d: Decal, fn: (w: number, h: number) => void) => { const [x0, y0, x1, y1] = spots.get(d)!; c.save(); c.translate(x0, -y1); fn(x1 - x0, y1 - y0); c.restore() }
  c.fillStyle = c.strokeStyle = '#fff'
  c.textBaseline = 'middle'
  for (const t of NOTES) area(t, (w, h) => {
    c.font = `700 ${h * 0.7}px ${FONT}`
    c.fillRect(0, h * 0.12, 6, h * 0.76)
    c.fillText(t, 18, h * 0.54, w - 24)
  })
  for (let i = 0; i < 10; i++) area(`${i}`, (w, h) => { c.font = `800 ${h * 1.1}px ${FONT}`; c.textAlign = 'center'; c.fillText(`${i}`, w / 2, h * 0.55, w); c.textAlign = 'left' })
  area('warning', (w, h) => {
    c.lineWidth = 20
    c.lineJoin = 'round'
    c.beginPath(); c.moveTo(w / 2, 22); c.lineTo(w - 16, h - 28); c.lineTo(16, h - 28); c.closePath(); c.stroke()
    c.beginPath(); c.moveTo(w * 0.54, h * 0.32); c.lineTo(w * 0.38, h * 0.62); c.lineTo(w * 0.5, h * 0.62); c.lineTo(w * 0.45, h * 0.82); c.lineTo(w * 0.62, h * 0.53); c.lineTo(w * 0.5, h * 0.53); c.closePath(); c.fill()
  })
  area('arrow', (_, h) => { for (let i = 0; i < 3; i++) { const x = 20 + i * 70; c.beginPath(); c.moveTo(x, 30); c.lineTo(x + 34, 30); c.lineTo(x + 84, h / 2); c.lineTo(x + 34, h - 30); c.lineTo(x, h - 30); c.lineTo(x + 50, h / 2); c.closePath(); c.fill() } })
  area('stripes', (w, h) => { c.beginPath(); c.rect(0, 0, w, h); c.clip(); for (let x = -h; x < w; x += 56) { c.beginPath(); c.moveTo(x, h); c.lineTo(x + h, 0); c.lineTo(x + h + 28, 0); c.lineTo(x + 28, h); c.closePath(); c.fill() } })
  area('code', (w, h) => { for (let x = 0, i = 0; x < w * 0.62; i++) { const b = 3 + ((i * 7919) % 5) * 2.4; c.fillRect(x, 0, b, h * 0.68); x += b + 3 + ((i * 104729) % 4) * 2 } c.font = `600 ${h * 0.22}px ${FONT}`; c.fillText('K83-0417-DS', 0, h * 0.86) })
  // worn away in places
  c.globalCompositeOperation = 'destination-out'
  for (let i = 0; i < 2600; i++) {
    const a = (i * 0.61803) % 1, b = (i * 0.75488) % 1, q = (i * 0.5698) % 1
    c.globalAlpha = 0.25 + q * 0.6
    c.beginPath()
    c.ellipse(a * SIZE, -b * SIZE, 0.6 + q * q * q * 9, 0.6 + q * q * 2.4, q * 6, 0, 7)
    c.fill()
  }
  const t = new THREE.CanvasTexture(canvas)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = aniso
  return t
}
