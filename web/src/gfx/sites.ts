import * as THREE from 'three'
import { obstacle, cssMatrix } from '../plan/site'
import type { Display, Screen } from '../ship/display'

/** The height a website believes its window has. The width follows from the shape of the display. */
const PAGE_H = 720
const pageW = (d: Display) => Math.round((PAGE_H * d.w) / d.h)
const KEEP = 8 // seconds that a site stays loaded after the player has left
const RETRY = 20

interface Site { url: string; reach: 'asking' | 'yes' | 'no'; asked: number; width: number; frame: HTMLIFrameElement | null; ready: boolean; fade: number; unseen: number }

/**
 * Live websites on the big displays. WebGL cannot draw a website, so each one
 * is an iframe behind the canvas, bent into the place of its display, and the
 * canvas is made transparent there wherever nothing stands in front.
 */
export class Sites {
  /** The site that the player has opened to use it with the mouse. */
  using: string | null = null
  private sites = new Map<string, Site>()
  private me = new URL(location.href)
  constructor(private root: HTMLElement) {
    // Pages may take the keyboard while they load. Walking must go on.
    addEventListener('blur', () => { const a = document.activeElement; if (!this.using && a instanceof HTMLIFrameElement) { a.blur(); window.focus() } })
  }

  screen(d: Display): Screen {
    const why = obstacle(d.ingress, this.me), s = this.sites.get(d.id)
    if (why) return { live: false, note: why, click: 'Click to open it' }
    if (s?.ready) return { live: true, note: '', click: '' }
    return { live: false, note: s?.reach === 'no' ? 'Your browser cannot reach this address' : 'Connecting', click: 'Click to open it' }
  }
  live(id: string) { return !!this.sites.get(id)?.ready }

  /** Loads, places and drops sites. Returns the holes to cut into the picture. */
  update(dt: number, displays: Display[], camera: THREE.PerspectiveCamera): Hole[] {
    const now = performance.now() / 1000, holes: Hole[] = [], seen = new Set<string>()
    for (const d of displays) {
      const url = obstacle(d.ingress, this.me) ? null : d.ingress.url!
      let s = this.sites.get(d.id)
      if (s && (s.url !== url || s.width !== pageW(d))) { this.drop(d.id); s = undefined }
      if (url) {
        seen.add(d.id)
        if (!s) this.sites.set(d.id, (s = { url, reach: 'asking', asked: -Infinity, width: pageW(d), frame: null, ready: false, fade: 0, unseen: 0 }))
        s.unseen = 0
        if (s.reach !== 'yes' && now - s.asked > RETRY) this.ask(s, now)
        if (s.ready) s.fade = Math.min(1, s.fade + dt * 1.6)
      }
      d.show(this.screen(d))
      if (!s?.frame) continue
      if (this.using === d.id) { this.spread(s); continue }
      const local = camera.matrixWorldInverse.clone().multiply(d.matrix)
      const m = cssMatrix(camera.projectionMatrix.clone().multiply(local).elements, d.w, d.h, s.width, PAGE_H, innerWidth, innerHeight)
      s.frame.style.transform = `matrix3d(${m.map(x => x.toFixed(9)).join()})`
      s.frame.style.visibility = 'visible'
      if (s.fade > 0) holes.push({ display: d, fade: s.fade })
    }
    for (const [id, s] of this.sites) if (!seen.has(id)) {
      if (s.frame) s.frame.style.visibility = 'hidden'
      if ((s.unseen += dt) > KEEP) this.drop(id)
    }
    return holes
  }

  /** Hands the mouse and the keyboard to a site, in front of the game. */
  use(id: string | null) {
    const old = this.using && this.sites.get(this.using)?.frame
    if (old) { old.inert = true; old.blur() }
    this.using = id
    const site = id ? this.sites.get(id) : undefined, f = site?.frame
    this.root.classList.toggle('use', !!f)
    if (site && f) { f.inert = false; f.style.visibility = 'visible'; this.spread(site); f.focus() }
    for (const s of this.sites.values()) if (f && s.frame && s.frame !== f) s.frame.style.visibility = 'hidden'
  }
  private spread(s: Site) {
    const top = 72, k = Math.min((innerWidth - 48) / s.width, (innerHeight - top - 24) / PAGE_H)
    s.frame!.style.transform = `translate(${(innerWidth - s.width * k) / 2}px, ${top}px) scale(${k})`
  }

  /** The browser hides the answer of another site, but tells whether there was one. */
  private ask(s: Site, now: number) {
    s.asked = now
    fetch(s.url, { mode: 'no-cors', cache: 'no-store', credentials: 'omit', signal: AbortSignal.timeout(6000) }).then(() => {
      if (s.reach === 'yes' || ![...this.sites.values()].includes(s)) return
      s.reach = 'yes'
      const f = (s.frame = document.createElement('iframe'))
      f.title = s.url
      // No allow-top-navigation: a site must not replace the game. No allow-modals: a dialog would stop it.
      f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox')
      f.referrerPolicy = 'no-referrer'
      f.inert = true
      f.width = String(s.width)
      f.height = String(PAGE_H)
      f.style.visibility = 'hidden'
      f.addEventListener('load', () => { s.ready = true })
      f.src = s.url
      this.root.append(f)
    }, () => { s.reach = 'no' })
  }
  private drop(id: string) {
    this.sites.get(id)?.frame?.remove()
    this.sites.delete(id)
    if (this.using === id) this.use(null)
  }
}

export interface Hole { display: Display; fade: number }

/** Makes the finished picture see-through where a display with a live site is visible. */
export class HoleCutter {
  private scene = new THREE.Scene()
  /** Transparent materials leave their own alpha behind, but the picture itself is solid. */
  private solid = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
    blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.ZeroFactor,
    vertexShader: 'void main(){ gl_Position=vec4(position.xy,0.,1.); }', fragmentShader: 'void main(){ gl_FragColor=vec4(0.,0.,0.,1.); }',
  }))
  private pool: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>[] = []

  constructor() { this.solid.frustumCulled = false; this.solid.renderOrder = -1; this.scene.add(this.solid) }

  cut(renderer: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera, depth: THREE.Texture | null, holes: Hole[]) {
    if (!depth) holes = []
    while (this.pool.length < holes.length) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), cutter())
      m.matrixAutoUpdate = false
      m.frustumCulled = false
      this.pool.push(m)
      this.scene.add(m)
    }
    this.pool.forEach((m, i) => {
      m.visible = i < holes.length
      if (!m.visible) return
      const { display: d, fade } = holes[i], u = m.material.uniforms
      m.matrix.copy(d.matrix).scale(new THREE.Vector3(d.w, d.h, 1))
      m.matrixWorldNeedsUpdate = true
      u.depth.value = depth
      u.fade.value = fade
      u.range.value.set(camera.near, camera.far)
    })
    const auto = renderer.autoClear
    renderer.setRenderTarget(null)
    renderer.autoClear = false
    renderer.render(this.scene, camera)
    renderer.autoClear = auto
  }
}

function cutter() {
  return new THREE.ShaderMaterial({
    uniforms: { depth: { value: null }, fade: { value: 0 }, range: { value: new THREE.Vector2() } },
    transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
    // Scales down what is there, colour and alpha alike, as the canvas is premultiplied.
    blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    vertexShader: 'varying float vZ; void main(){ vec4 p=modelViewMatrix*vec4(position,1.); vZ=-p.z; gl_Position=projectionMatrix*p; }',
    fragmentShader: /* glsl */ `uniform sampler2D depth; uniform float fade; uniform vec2 range; varying float vZ;
      float clear(vec2 o){
        float d=texture2D(depth,(gl_FragCoord.xy+o)/vec2(textureSize(depth,0))).r;
        float z=range.x*range.y/(range.y-d*(range.y-range.x));
        return step(vZ-.03-vZ*.004,z);
      }
      void main(){ gl_FragColor=vec4(0.,0.,0.,fade*.25*(clear(vec2(.5,.2))+clear(vec2(-.2,.5))+clear(vec2(-.5,-.2))+clear(vec2(.2,-.5)))); }`,
  })
}
