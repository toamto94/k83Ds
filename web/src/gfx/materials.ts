import * as THREE from 'three'
import { makeTextures } from './textures'

/** Surfaces that Kit can put into one mesh. Colour comes from the vertices. */
export type Mat = 'coated' | 'metal' | 'steel' | 'rubber' | 'glow'

export class Materials {
  coated: THREE.MeshStandardMaterial
  metal: THREE.MeshStandardMaterial
  steel: THREE.MeshStandardMaterial
  rubber: THREE.MeshStandardMaterial
  glow = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })
  glass: THREE.MeshStandardMaterial
  floor: THREE.MeshStandardMaterial
  /** Set by the mirror; shared by every floor. */
  mirror = { tMirror: { value: null as THREE.Texture | null }, mirrorMatrix: { value: new THREE.Matrix4() }, mirrorOn: { value: 0 } }
  time = { value: 0 }

  constructor(aniso: number) {
    const t = makeTextures(aniso)
    const std = (m: ReturnType<typeof makeTextures>['deck'], metalness: number, roughness: number, normal: number) =>
      new THREE.MeshStandardMaterial({ ...m, metalness, roughness, normalScale: new THREE.Vector2(normal, normal), vertexColors: true })
    this.coated = std(t.coated, 0.25, 1, 0.5)
    this.metal = std(t.brushed, 0.85, 0.85, 0.5)
    this.steel = std(t.brushed, 1, 0.45, 0.25)
    this.rubber = std(t.coated, 0, 1.6, 0.6)
    this.glass = new THREE.MeshStandardMaterial({ color: 0x9fc4cc, metalness: 0, roughness: 0.05, transparent: true, opacity: 0.05, fog: false, depthWrite: false, envMapIntensity: 1.6 })
    this.floor = std(t.deck, 0.45, 1, 0.8)
    this.floor.onBeforeCompile = s => {
      Object.assign(s.uniforms, this.mirror)
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nuniform mat4 mirrorMatrix; varying vec4 vMirror;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvMirror = mirrorMatrix * modelMatrix * vec4(transformed, 1.0);')
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D tMirror; uniform float mirrorOn; varying vec4 vMirror;')
        // The mirror image replaces the environment map. Rough spots read a
        // blurred mip level, and the normal map bends the lookup.
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          if (mirrorOn > 0.0) {
            vec3 bend = normal - normalize(vNormal);
            vec2 at = vMirror.xy / vMirror.w + bend.xy * 0.06;
            float rough = material.roughness, lod = rough * 6.5;
            vec2 px = exp2(lod) * 0.6 / vec2(textureSize(tMirror, 0));
            vec3 seen = 0.25 * (textureLod(tMirror, at + px * vec2(1., .4), lod).rgb + textureLod(tMirror, at + px * vec2(-.4, 1.), lod).rgb
              + textureLod(tMirror, at + px * vec2(-1., -.4), lod).rgb + textureLod(tMirror, at + px * vec2(.4, -1.), lod).rgb);
            float facing = saturate(dot(normal, normalize(vViewPosition)));
            float fresnel = mix(0.09, 1.0, pow(1.0 - facing, 5.0)) * (1.0 - rough * 0.55);
            reflectedLight.indirectSpecular = mix(reflectedLight.indirectSpecular, min(seen, vec3(12.0)) * fresnel, mirrorOn);
          }`)
    }
  }
}

/** A dark hall with light strips, used for reflections on metal and glass. */
export function makeEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const s = new THREE.Scene()
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: THREE.ColorRepresentation, k = 1, side: THREE.Side = THREE.FrontSide) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side }))
    m.position.set(x, y, z)
    s.add(m)
  }
  box(20, 9, 30, 0, 2.5, 0, 0x2b333b, 0.5, THREE.BackSide)
  box(20, 0.1, 30, 0, -1.9, 0, 0x15181c, 0.5)
  for (let z = -12; z <= 12; z += 6) {
    box(5, 0.1, 1.1, 0, 6.8, z, 0xdfeeff, 9)
    box(0.1, 0.25, 4, 9.8, 4.6, z, 0xbfe3ff, 6)
    box(0.1, 0.25, 4, -9.8, 4.6, z, 0xffd9b0, 5)
    box(0.6, 8, 0.5, 9.6, 2, z + 3, 0x050607)
    box(0.6, 8, 0.5, -9.6, 2, z + 3, 0x050607)
  }
  const g = new THREE.PMREMGenerator(renderer), t = g.fromScene(s, 0.03).texture
  g.dispose()
  s.traverse(o => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose() } })
  return t
}
