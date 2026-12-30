import * as THREE from 'three'

export const FONT = '"Saira Semi Condensed", "Arial Narrow", sans-serif'

/** A lit sign or screen that is drawn with canvas 2D. It is redrawn only when its text changes. */
export class Sign {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>
  private canvas = document.createElement('canvas')
  private texture = new THREE.CanvasTexture(this.canvas)
  private last = ''
  constructor(w: number, h: number, private px = 200, brightness = 1.6) {
    this.canvas.width = Math.round(w * px)
    this.canvas.height = Math.round(h * px)
    this.texture.colorSpace = THREE.SRGBColorSpace
    this.texture.anisotropy = 8
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: this.texture, toneMapped: false }))
    this.mesh.material.color.setScalar(brightness)
  }
  draw(key: string, fn: (c: CanvasRenderingContext2D, w: number, h: number) => void) {
    if (key === this.last) return
    this.last = key
    const c = this.canvas.getContext('2d')!
    c.save()
    c.scale(this.px, this.px)
    const w = this.canvas.width / this.px, h = this.canvas.height / this.px
    c.fillStyle = '#04080b'
    c.fillRect(0, 0, w, h)
    fn(c, w, h)
    c.restore()
    this.texture.needsUpdate = true
  }
  dispose() { this.texture.dispose(); this.mesh.geometry.dispose(); this.mesh.material.dispose() }
}

/** Text that shrinks to its box. Sizes are metres, like the sign. */
export function text(c: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color: string, max: number, weight = 600, align: CanvasTextAlign = 'left') {
  // Canvas rounds very small fonts, so draw at 100 times the size.
  c.save()
  c.translate(x, y)
  c.scale(0.01, 0.01)
  c.font = `${weight} ${size * 100}px ${FONT}`
  c.textAlign = align
  c.textBaseline = 'middle'
  c.fillStyle = color
  const w = c.measureText(s).width
  if (w > max * 100) {
    const k = Math.max(0.62, (max * 100) / w)
    c.scale(k, k)
    while (s.length > 3 && c.measureText(s).width * k > max * 100) s = s.slice(0, -2) + '…'
  }
  c.fillText(s, 0, 0)
  c.restore()
}
