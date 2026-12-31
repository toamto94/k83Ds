import * as THREE from 'three'
import { BloomEffect, EffectComposer, EffectPass, Pass, RenderPass, SMAAEffect, ToneMappingEffect, ToneMappingMode, VignetteEffect } from 'postprocessing'
import { N8AOPostPass } from 'n8ao'
import { AirEffect } from './air'
import { type Grade, GradeEffect } from './grade'
import { NEAR } from './kit'
import type { Materials } from './materials'
import { HoleCutter, type Hole } from './sites'

export type Quality = 'low' | 'medium' | 'high' | 'ultra'
/** `sun` is the size of the shadow map for sunlight, `rays` how finely its shafts are followed through the air. */
interface Level { scale: number; mirror: number; ao: 'Performance' | 'Medium' | 'High' | null; fullAo?: boolean; shadow: number; sun: number; rays: number; smaa: boolean }
const LEVELS: Record<Quality, Level> = {
  low: { scale: 0.75, mirror: 0, ao: null, shadow: 0, sun: 0, rays: 0, smaa: false },
  medium: { scale: 1, mirror: 0.35, ao: 'Performance', shadow: 1024, sun: 1024, rays: 0, smaa: true },
  high: { scale: 1.5, mirror: 0.5, ao: 'Medium', shadow: 2048, sun: 2048, rays: 0, smaa: true },
  ultra: { scale: 2, mirror: 0.75, ao: 'Medium', fullAo: true, shadow: 4096, sun: 4096, rays: 20, smaa: true },
}

/** Draws nothing. It asks the composer for the depth of the scene, which the holes for live sites need. */
class DepthTap extends Pass {
  depth: THREE.Texture | null = null
  constructor() { super('DepthTap'); this.needsSwap = false; this.needsDepthTexture = true }
  override setDepthTexture(t: THREE.Texture | null) { this.depth = t }
  override render() {}
}

/** Everything between the scene and the screen, with quality levels. */
export class Pipeline {
  readonly renderer: THREE.WebGLRenderer
  readonly pointScale = { value: 800 }
  quality: Quality = 'high'
  /** Extra resolution scale that automatic quality turns down before it changes the level. */
  private fine = 1
  private composer!: EffectComposer
  private tap!: DepthTap
  private grade!: GradeEffect
  air!: AirEffect
  private mood: Grade | null = null
  private cutter = new HoleCutter()
  private mirrorTarget: THREE.WebGLRenderTarget | null = null
  private mirrorCam = new THREE.PerspectiveCamera()

  constructor(canvas: HTMLCanvasElement, private scene: THREE.Scene, private camera: THREE.PerspectiveCamera) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'high-performance', stencil: false, depth: false })
    camera.layers.enable(NEAR)
    this.renderer.toneMapping = THREE.NoToneMapping
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    // Lights says when the shadows have to be drawn again.
    this.renderer.shadowMap.autoUpdate = false
    this.renderer.info.autoReset = false
  }

  setQuality(q: Quality, mats: Materials) {
    this.quality = q
    this.fine = 1
    const l = LEVELS[q]
    this.composer?.dispose()
    this.mirrorTarget?.dispose()
    this.mirrorTarget = null
    this.composer = new EffectComposer(this.renderer, { frameBufferType: THREE.HalfFloatType })
    this.composer.addPass(new RenderPass(this.scene, this.camera))
    this.composer.addPass((this.tap = new DepthTap()))
    if (l.ao) {
      const ao = new N8AOPostPass(this.scene, this.camera)
      ao.configuration.aoRadius = 0.9
      ao.configuration.distanceFalloff = 0.6
      ao.configuration.intensity = 3
      ao.configuration.halfRes = !l.fullAo
      ao.configuration.gammaCorrection = false
      ao.setQualityMode(l.ao)
      this.composer.addPass(ao)
    }
    const bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 1, luminanceSmoothing: 0.3, intensity: 0.75, radius: 0.72 })
    this.grade = new GradeEffect(this.mood)
    this.air = new AirEffect(this.camera, l.rays)
    mats.beams.value = l.rays ? 0 : 1
    const effects = [this.air, bloom, new ToneMappingEffect({ mode: ToneMappingMode.AGX }), this.grade, new VignetteEffect({ darkness: 0.42, offset: 0.28 })]
    this.composer.addPass(new EffectPass(this.camera, ...effects))
    if (l.smaa) this.composer.addPass(new EffectPass(this.camera, new SMAAEffect()))
    if (l.mirror) {
      this.mirrorTarget = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter })
      mats.mirror.tMirror.value = this.mirrorTarget.texture
    }
    mats.mirror.mirrorOn.value = l.mirror ? 1 : 0
    this.resize()
  }
  setGrade(g: Grade) { this.mood = g; this.grade.set(g) }
  get shadowSize() { return LEVELS[this.quality] }

  setFine(f: number) { this.fine = f; this.resize() }
  get fineScale() { return this.fine }

  resize() {
    const w = window.innerWidth, h = window.innerHeight, l = LEVELS[this.quality]
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, l.scale) * this.fine)
    this.composer.setSize(w, h)
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2())
    this.mirrorTarget?.setSize(Math.max(4, Math.round(size.x * l.mirror)), Math.max(4, Math.round(size.y * l.mirror)))
    this.pointScale.value = size.y / (2 * Math.tan((this.camera.fov * Math.PI) / 360))
  }

  /** `floorY` is the deck the player stands on, or null while the lift moves. */
  render(dt: number, mats: Materials, floors: THREE.Object3D[], floorY: number | null, holes: Hole[]) {
    this.renderer.info.reset()
    if (this.mirrorTarget) {
      mats.mirror.mirrorOn.value = floorY === null ? 0 : 1
      if (floorY !== null) this.renderMirror(mats, floors, floorY)
    }
    this.composer.render(dt)
    this.cutter.cut(this.renderer, this.camera, this.tap.depth, holes)
  }

  /** Renders the room as seen from below the deck, for the polished floor. */
  private renderMirror(mats: Materials, floors: THREE.Object3D[], y: number) {
    const cam = this.camera, m = this.mirrorCam
    cam.updateMatrixWorld()
    const eye = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld)
    const ahead = new THREE.Vector3(0, 0, -1).transformDirection(cam.matrixWorld).add(eye)
    m.position.set(eye.x, 2 * y - eye.y, eye.z)
    const up = new THREE.Vector3(0, 1, 0).transformDirection(cam.matrixWorld)
    m.up.set(up.x, -up.y, up.z)
    m.lookAt(ahead.x, 2 * y - ahead.y, ahead.z)
    m.near = cam.near
    m.far = cam.far
    m.updateMatrixWorld()
    m.projectionMatrix.copy(cam.projectionMatrix)
    mats.mirror.mirrorMatrix.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(m.projectionMatrix).multiply(m.matrixWorldInverse)

    // Cut away what lies below the deck (Lengyel's oblique near plane).
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -y - 0.002).applyMatrix4(m.matrixWorldInverse)
    const c = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant), p = m.projectionMatrix.elements
    const q = new THREE.Vector4((Math.sign(c.x) + p[8]) / p[0], (Math.sign(c.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14])
    c.multiplyScalar(2 / c.dot(q))
    p[2] = c.x; p[6] = c.y; p[10] = c.z + 1; p[14] = c.w

    const r = this.renderer, seen = floors.map(f => f.visible)
    floors.forEach(f => { f.visible = false })
    r.setRenderTarget(this.mirrorTarget)
    r.clear()
    r.render(this.scene, m)
    r.setRenderTarget(null)
    floors.forEach((f, i) => { f.visible = seen[i] })
  }
}
