import * as THREE from 'three'

const SIZE = 256, FACES = 6

/**
 * Photographs the surroundings from where the player is, and lights every surface with that picture.
 * Metal then reflects the place it really stands in, and light that bounced off the walls reaches the
 * shadows. One side of the picture is taken per frame, and the new one fades in, so nothing is felt.
 */
export class Probe {
  private cube = new THREE.WebGLCubeRenderTarget(SIZE, { type: THREE.HalfFloatType })
  private cam: THREE.CubeCamera
  private pmrem: THREE.PMREMGenerator
  /** Mixes the new picture into the one that is shown, level by level. */
  private mix: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  private mixer: THREE.CubeCamera
  private at = new THREE.Vector3(1e9, 0, 0)
  private place: unknown = null
  /** The next side to photograph; past the last one, the picture is complete. */
  private face = FACES + 1
  private fade = 1
  private age = 0
  private now = true

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene, private shown: THREE.WebGLCubeRenderTarget, private fresh: THREE.WebGLCubeRenderTarget) {
    this.cam = new THREE.CubeCamera(0.1, 260, this.cube)
    this.cam.coordinateSystem = renderer.coordinateSystem
    this.cam.updateCoordinateSystem()
    this.mixer = new THREE.CubeCamera(1, 10, shown)
    this.pmrem = new THREE.PMREMGenerator(renderer)
    this.mix = new THREE.Mesh(new THREE.BoxGeometry(5, 5, 5), new THREE.ShaderMaterial({
      uniforms: { map: { value: fresh.texture }, k: { value: 1 }, lod: { value: 0 } }, transparent: true, side: THREE.BackSide, depthTest: false, depthWrite: false, toneMapped: false,
      vertexShader: 'varying vec3 vD; void main(){ vD=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      // A bad pixel here would spread over every surface.
      fragmentShader: 'uniform samplerCube map; uniform float k,lod; varying vec3 vD; void main(){ vec3 c=textureLod(map,vD,lod).rgb; if(!(dot(c,c)<1e9)) c=vec3(0.); gl_FragColor=vec4(c,k); }',
    }))
    this.mix.frustumCulled = false
    scene.environment = shown.texture
  }

  /** The next picture is taken at once, for example after a jump to another room. */
  reset() { this.now = true }

  /** `place` tells rooms apart: a new one asks for a new picture. */
  update(dt: number, eye: THREE.Vector3, place: unknown, mirrorOn: { value: number }) {
    this.age += dt
    const busy = this.face <= FACES
    if (this.now || (!busy && (place !== this.place || this.at.distanceToSquared(eye) > 100 || this.age > 20))) {
      this.at.copy(eye)
      this.place = place
      this.face = this.age = 0
      this.cam.position.copy(eye)
      this.cam.updateMatrixWorld(true)
    }
    const on = mirrorOn.value
    mirrorOn.value = 0
    do if (this.face <= FACES) this.step(); while (this.now && this.face <= FACES)
    mirrorOn.value = on
    if (this.fade < 1) {
      this.fade = this.now ? 1 : Math.min(1, this.fade + dt / 0.9)
      this.blend(this.fade === 1 ? 1 : 1 - Math.exp(-dt * 5))
    }
    this.now = false
  }
  private step() {
    const r = this.renderer
    if (this.face < FACES) {
      r.setRenderTarget(this.cube, this.face)
      r.clear()
      r.render(this.scene, this.cam.children[this.face] as THREE.PerspectiveCamera)
      r.setRenderTarget(null)
    } else {
      this.pmrem.fromCubemap(this.cube.texture, this.fresh)
      this.fade = 0
    }
    this.face++
  }
  private blend(k: number) {
    const r = this.renderer, auto = r.autoClear, { uniforms: u } = this.mix.material, { shown: t } = this
    u.k.value = k
    r.autoClear = false
    for (let lod = 0; lod < t.texture.mipmaps.length; lod++) {
      const size = t.width >> lod
      u.lod.value = lod
      this.mixer.activeMipmapLevel = lod
      t.viewport.set(0, 0, size, size)
      this.mixer.update(r, this.mix as unknown as THREE.Scene)
    }
    t.viewport.set(0, 0, t.width, t.height)
    r.autoClear = auto
  }
}
