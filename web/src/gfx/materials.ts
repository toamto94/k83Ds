import * as THREE from 'three'
import { decalTexture } from './decals'
import { RANGE } from './kit'
import { makeTextures } from './textures'

/** Surfaces that Kit can put into one mesh. Colour comes from the vertices. */
export type Mat = 'coated' | 'metal' | 'steel' | 'rubber' | 'glow' | 'decal'

/**
 * Wears a surface by the place of each pixel in its box: paint chips off along
 * the edges, dirt gathers beside them, and large plates get a groove and
 * rivets. One texture read, and no geometry, so whole walls cost little.
 * The value of `wear` says how much bare metal shows.
 */
function weather(m: THREE.MeshStandardMaterial, time: { value: number }, wear: number, rivets: boolean) {
  m.defines = { ...m.defines, WEAR: wear.toFixed(2), ...(rivets ? { RIVETS: '' } : {}) }
  m.onBeforeCompile = s => {
    s.uniforms.time = time
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float time; attribute vec4 inBox; attribute vec4 halfBox; varying vec3 vInBox; varying vec3 vHalfBox;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vInBox = inBox.xyz * ${RANGE}.0; vHalfBox = halfBox.xyz * ${RANGE}.0;
        if (inBox.w > 0.0) { // plants and cables move in a draught
          float loose = inBox.w * ${RANGE}.0;
          transformed.xz += loose * 0.05 * vec2(sin(time * 0.9 + position.x * 1.3 + position.z * 0.7), cos(time * 0.73 + position.z * 1.1)) + min(loose, 1.0) * 0.012 * sin(time * 2.3 + position.xz * 5.0);
        }`)
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vInBox; varying vec3 vHalfBox;')
      .replace('#include <metalnessmap_fragment>', `float metalnessFactor = metalness;
        vec3 inset = vHalfBox - abs(vInBox);
        float deepest = max(inset.x, max(inset.y, inset.z));
        // Distance to the closest edge of this side, and the size of the side.
        float rim = inset.x + inset.y + inset.z - deepest - min(inset.x, min(inset.y, inset.z));
        float big = max(vHalfBox.x, max(vHalfBox.y, vHalfBox.z)), side = vHalfBox.x + vHalfBox.y + vHalfBox.z - big - min(vHalfBox.x, min(vHalfBox.y, vHalfBox.z));
        if (big < 0.0005) { rim = 30.0; side = 0.0; }
        vec2 broad = texture2D(roughnessMap, vRoughnessMapUv * 0.23 + 0.37).rb;
        float reach = min(0.045, side * 0.3), dirt = broad.y * 0.6 + texelRoughness.b * 0.4;
        float relief = 0.0;
        float crevice = 1.0 - smoothstep(0.0, min(0.3, side * 0.7) + 0.001, rim);
        diffuseColor.rgb *= 1.0 - (0.1 + 0.42 * crevice) * smoothstep(0.35, 0.75, dirt + crevice * 0.12);
        roughnessFactor = min(1.0, roughnessFactor + 0.22 * smoothstep(0.45, 0.8, dirt));
        #ifdef RIVETS
        if (side > 0.24 && side < 29.0) {
          float fine = 1.0 - smoothstep(0.004, 0.012, fwidth(rim));
          float groove = 1.0 - smoothstep(0.0025, 0.005, abs(rim - 0.052));
          float along = dot(vInBox, step(vec3(deepest - 0.00001), inset));
          float turn = length(vec2((fract(along / 0.24) - 0.5) * 0.24, rim - 0.085));
          float head = 1.0 - smoothstep(0.008, 0.0125, turn);
          relief = (head * 0.004 - groove * 0.004) * fine;
          diffuseColor.rgb *= 1.0 - (groove * 0.6 + (1.0 - smoothstep(0.012, 0.021, turn)) * (1.0 - head) * 0.4) * fine;
        }
        #endif
        float flaking = texelRoughness.r * 0.62 + broad.x * 0.38;
        float chip = smoothstep(0.66, 0.70, flaking + (1.0 - smoothstep(0.0, reach + 0.0001, rim)) * WEAR) * (1.0 - smoothstep(reach, reach * 1.6 + 0.0002, rim));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.41, 0.4) * (0.6 + texelRoughness.r * 0.7), chip);
        metalnessFactor = mix(metalnessFactor, 0.95, chip);
        roughnessFactor = mix(roughnessFactor, 0.34, chip);
        relief -= chip * 0.0012;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        #ifdef RIVETS
        {
          vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition), r1 = cross(py, normal), r2 = cross(normal, px);
          float det = dot(px, r1);
          vec3 bent = abs(det) * normal - sign(det) * (dFdx(relief) * r1 + dFdy(relief) * r2);
          // On the thinnest triangles nothing is left to divide by. One such pixel would blacken the picture through the bloom.
          float size = length(bent);
          if (size > 1e-9) normal = bent / size;
        }
        #endif`)
      .replace('#include <opaque_fragment>', `if (!(dot(outgoingLight, outgoingLight) < 1e6)) outgoingLight = diffuseColor.rgb * 0.1;
        #include <opaque_fragment>`)
  }
}

export class Materials {
  coated: THREE.MeshStandardMaterial
  metal: THREE.MeshStandardMaterial
  steel: THREE.MeshStandardMaterial
  rubber: THREE.MeshStandardMaterial
  glow = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })
  decal: THREE.MeshStandardMaterial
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
    weather(this.coated, this.time, 0.27, true)
    weather(this.metal, this.time, 0.2, false)
    weather(this.steel, this.time, 0, false)
    weather(this.rubber, this.time, 0, false)
    this.decal = new THREE.MeshStandardMaterial({ map: decalTexture(aniso), vertexColors: true, metalness: 0.1, roughness: 0.6, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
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
