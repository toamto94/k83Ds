// All surfaces are computed at start-up, so the game ships no image files.
import * as THREE from 'three'

const SIZE = 512
type Surface = { r: number; g: number; b: number; rough: number; height: number }

/** Tileable value noise: x and y in 0..1, repeating `period` times. */
function makeNoise(seed: number) {
  const table = new Float32Array(4096)
  let a = seed
  for (let i = 0; i < 4096; i++) { a = (Math.imul(a, 1664525) + 1013904223) | 0; table[i] = (a >>> 8) / 16777216 }
  const at = (x: number, y: number) => table[(Math.imul(x, 73) + Math.imul(y, 1031)) & 4095]
  return (x: number, y: number, px: number, py = px) => {
    x *= px; y *= py
    const xi = Math.floor(x), yi = Math.floor(y)
    let fx = x - xi, fy = y - yi
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy)
    const x0 = ((xi % px) + px) % px, x1 = (x0 + 1) % px, y0 = ((yi % py) + py) % py, y1 = (y0 + 1) % py
    const p = at(x0, y0), q = at(x1, y0), r = at(x0, y1), s = at(x1, y1)
    return p + (q - p) * fx + (r - p) * fy + (p - q - r + s) * fx * fy
  }
}
const n = makeNoise(7), n2 = makeNoise(991)
const fbm = (x: number, y: number, p: number) => n(x, y, p) * 0.5 + n(x, y, p * 2) * 0.25 + n(x, y, p * 4) * 0.15 + n2(x, y, p * 8) * 0.1
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }
/** Distance to the nearest line of a grid with `k` cells, in tile units. */
const line = (x: number, k: number) => { const f = (x * k) % 1; return Math.min(f, 1 - f) / k }

/** Fine scratches along x that start and end. */
const hair = (x: number, y: number, along: number, across: number, rare: number) => (n2(x, y, along, across) > rare ? smooth(0.5, 0.75, n(x, y, 7)) : 0)

export interface Maps { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture }

/** Where paint flakes off, and where dirt gathers. The noise travels to the wear shader in the unused channels of the roughness map. */
let wear: Uint8Array | null = null
function wearNoise() {
  if (wear) return wear
  wear = new Uint8Array(SIZE * SIZE * 2)
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const u = x / SIZE, v = y / SIZE, i = (y * SIZE + x) * 2
    wear[i] = 255 * (n2(u, v, 9) * 0.34 + n(u, v, 23) * 0.3 + n2(u, v, 61) * 0.22 + n(u, v, 150) * 0.14)
    wear[i + 1] = 255 * (n(u, v, 3) * 0.45 + n2(u, v, 7) * 0.3 + n(u, v, 40, 5) * 0.25)
  }
  return wear
}

function bake(fn: (x: number, y: number) => Surface, bump: number, aniso: number): Maps {
  const h = new Float32Array(SIZE * SIZE)
  const col = new Uint8Array(SIZE * SIZE * 4), rough = new Uint8Array(SIZE * SIZE * 4), nor = new Uint8Array(SIZE * SIZE * 4)
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const i = y * SIZE + x, s = fn(x / SIZE, y / SIZE)
    h[i] = s.height
    col.set([s.r * 255, s.g * 255, s.b * 255, 255].map(v => Math.min(255, Math.max(0, v))), i * 4)
    rough.set([255, Math.min(255, Math.max(8, s.rough * 255)), 255, 255], i * 4)
  }
  const w = wearNoise()
  for (let i = 0; i < SIZE * SIZE; i++) { rough[i * 4] = w[i * 2]; rough[i * 4 + 2] = w[i * 2 + 1] }
  const m = SIZE - 1
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const dx = (h[y * SIZE + ((x + 1) & m)] - h[y * SIZE + ((x - 1) & m)]) * bump
    const dy = (h[((y + 1) & m) * SIZE + x] - h[((y - 1) & m) * SIZE + x]) * bump
    const l = 1 / Math.hypot(dx, dy, 1)
    nor.set([(-dx * l * 0.5 + 0.5) * 255, (-dy * l * 0.5 + 0.5) * 255, (l * 0.5 + 0.5) * 255, 255], (y * SIZE + x) * 4)
  }
  const tex = (d: Uint8Array<ArrayBuffer>, srgb = false) => {
    const t = new THREE.DataTexture(d, SIZE, SIZE)
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.magFilter = THREE.LinearFilter
    t.minFilter = THREE.LinearMipmapLinearFilter
    t.generateMipmaps = true
    t.anisotropy = aniso
    if (srgb) t.colorSpace = THREE.SRGBColorSpace
    t.needsUpdate = true
    return t
  }
  return { map: tex(col, true), normalMap: tex(nor), roughnessMap: tex(rough) }
}

export function makeTextures(aniso: number) {
  /** Coated hull panels: orange peel, stains that run down, scuffed edges. */
  const coated = bake((x, y) => {
    const dirt = fbm(x, y, 4), run = n(x, y, 40, 2) * n2(x, y, 5, 3), scratch = Math.max(hair(x, y, 5, 200, 0.94), hair(y, x, 4, 170, 0.955))
    const v = 0.9 + (dirt - 0.5) * 0.1 - smooth(0.42, 0.8, run) * 0.08 - scratch * 0.07
    return { r: v, g: v, b: v * 0.99, rough: 0.4 + (dirt - 0.5) * 0.4 - scratch * 0.1 + run * 0.1, height: n2(x, y, 170) * 0.05 + n(x, y, 60) * 0.05 - scratch * 0.12 }
  }, 1.4, aniso)
  /** Brushed bare metal. */
  const brushed = bake((x, y) => {
    const brush = n(x, y, 4, 256) * 0.6 + n2(x, y, 9, 128) * 0.4, dirt = fbm(x, y, 3)
    const v = 0.8 + (brush - 0.5) * 0.07 - smooth(0.55, 0.85, dirt) * 0.14
    return { r: v, g: v, b: v, rough: 0.55 + (brush - 0.5) * 0.14 + (dirt - 0.5) * 0.4, height: brush * 0.07 }
  }, 1.2, aniso)
  /** Deck plates: 1 m tiles with seams, screws and worn paths. */
  const deck = bake((x, y) => {
    const seam = Math.min(line(x, 2), line(y, 2)), groove = 1 - smooth(0.002, 0.007, seam)
    const cx = ((x * 2) % 1) - 0.5, cy = ((y * 2) % 1) - 0.5
    const screw = 1 - smooth(0.012, 0.017, Math.hypot(Math.abs(cx) - 0.44, Math.abs(cy) - 0.44))
    const wear = fbm(x, y, 5), smudge = fbm(x + 0.37, y + 0.11, 9), tile = n2(Math.floor(x * 2) / 2 + 0.1, Math.floor(y * 2) / 2 + 0.1, 16)
    const v = 0.5 + (tile - 0.5) * 0.1 + (wear - 0.5) * 0.08 - groove * 0.35 + screw * 0.12
    return { r: v, g: v, b: v * 1.02, rough: 0.3 + (smudge - 0.5) * 0.24 + (wear - 0.5) * 0.12 + groove * 0.4, height: -groove * 1.4 + screw * 0.7 + n2(x, y, 200) * 0.05 }
  }, 1.6, aniso)
  /** Old stone: layers, pits and cracks. */
  const stone = bake((x, y) => {
    const body = fbm(x, y, 4), layer = n(x + body * 0.05, y, 3, 26), pit = smooth(0.66, 0.82, n2(x, y, 47)), warp = n2(x, y, 6) * 0.09
    const crack = (1 - smooth(0.0, 0.018, Math.abs(fbm(x + warp, y - warp, 3) - 0.5))) * smooth(0.4, 0.62, n2(x, y, 3)), grit = n2(x, y, 180) * 0.6 + n(x, y, 90) * 0.4
    const v = 0.78 + (body - 0.5) * 0.42 + (layer - 0.5) * 0.12 + (grit - 0.5) * 0.14 - pit * 0.16 - crack * 0.34
    return { r: v, g: v * 0.985, b: v * 0.96, rough: 0.84 + (grit - 0.5) * 0.2, height: body * 2.2 + layer * 0.5 + grit * 0.2 - pit * 0.8 - crack * 1.3 }
  }, 1.5, aniso)
  return { coated, brushed, deck, stone }
}

/** Leaves with a see-through ground: on the left half a twig full of leaves, on the right one long frond. */
export function leafTexture(aniso: number): THREE.DataTexture {
  const canvas = document.createElement('canvas'), c = canvas.getContext('2d')!, S = 512
  canvas.width = S * 2
  canvas.height = S
  let a = 5
  const r = () => { a = (Math.imul(a, 1664525) + 1013904223) | 0; return (a >>> 8) / 16777216 }
  const leaf = (x: number, y: number, l: number, w: number, turn: number, light: number) => {
    c.save()
    c.translate(x, y)
    c.rotate(turn)
    const g = c.createLinearGradient(0, -w, 0, w), tone = (k: number) => `rgb(${[0.86, 1, 0.72].map(v => Math.round(Math.min(1, v * k) * 255)).join()})`
    g.addColorStop(0, tone(light * 0.82)); g.addColorStop(0.49, tone(light)); g.addColorStop(0.51, tone(light * 0.66)); g.addColorStop(1, tone(light * 0.88))
    c.fillStyle = g
    c.beginPath(); c.moveTo(0, 0); c.bezierCurveTo(l * 0.25, -w, l * 0.7, -w * 0.8, l, 0); c.bezierCurveTo(l * 0.7, w * 0.8, l * 0.25, w, 0, 0); c.fill()
    c.strokeStyle = tone(light * 1.2)
    c.lineWidth = 1.2
    c.beginPath(); c.moveTo(0, 0); c.lineTo(l * 0.96, 0)
    for (let i = 1; i < 6; i++) for (const e of [-1, 1]) { c.moveTo(l * i * 0.14, 0); c.lineTo(l * (i * 0.14 + 0.13), e * w * 0.5) }
    c.stroke()
    c.restore()
  }
  c.save()
  c.beginPath(); c.rect(0, 0, S, S); c.clip()
  c.strokeStyle = '#6b5a3c'
  for (let i = 0; i < 11; i++) { const t = r() * 6.3, d = 120 + r() * 90; c.lineWidth = 4; c.beginPath(); c.moveTo(S / 2, S / 2); c.quadraticCurveTo(S / 2 + Math.cos(t + 0.4) * d * 0.5, S / 2 + Math.sin(t + 0.4) * d * 0.5, S / 2 + Math.cos(t) * d, S / 2 + Math.sin(t) * d); c.stroke() }
  for (let i = 0; i < 95; i++) { const t = r() * 6.3, d = Math.sqrt(r()) * 172; leaf(S / 2 + Math.cos(t) * d, S / 2 + Math.sin(t) * d, 52 + r() * 34, 13 + r() * 8, t + (r() - 0.5) * 1.8, 0.42 + (i / 95) * 0.5 + r() * 0.1) }
  c.restore()
  for (let y = S - 20, i = 0; y > 30; y -= 13, i++) { const l = Math.sin(Math.min(1, (S - y) / S * 1.15 + 0.12) * Math.PI) * 190 + 20; for (const e of [-1, 1]) leaf(S * 1.5, y, l, 11, -Math.PI / 2 + e * 1.05, 0.6 + r() * 0.3) }
  c.strokeStyle = '#a8c47a'
  c.lineWidth = 7
  c.beginPath(); c.moveTo(S * 1.5, S); c.lineTo(S * 1.5, 24); c.stroke()
  // The colour behind the leaves bleeds into their rims, so it has to be green, too.
  const d = c.getImageData(0, 0, S * 2, S)
  for (let i = 0; i < d.data.length; i += 4) if (d.data[i + 3] < 8) d.data.set([110, 135, 85, 0], i)
  const t = new THREE.DataTexture(new Uint8Array(d.data), S * 2, S)
  t.flipY = true
  t.colorSpace = THREE.SRGBColorSpace
  t.magFilter = THREE.LinearFilter
  t.minFilter = THREE.LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = aniso
  t.needsUpdate = true
  return t
}
