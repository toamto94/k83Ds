import * as THREE from 'three'
import { decalTexture } from './decals'
import { RANGE } from './kit'
import { NOISE } from './glsl'
import { leafTexture, makeTextures } from './textures'

/** Surfaces that Kit can put into one mesh. Colour comes from the vertices. */
export type Mat = 'coated' | 'metal' | 'steel' | 'rubber' | 'glow' | 'decal' | 'stone' | 'ice' | 'leaf' | 'melt'

/**
 * Wears a surface by the place of each pixel in its box: paint chips off along
 * the edges, dirt gathers beside them, and large plates get a groove and
 * rivets. One texture read, and no geometry, so whole walls cost little.
 * The value of `wear` says how much bare metal shows.
 */
function weather(m: THREE.MeshStandardMaterial, time: { value: number }, wear: number, kind?: 'RIVETS' | 'STONE' | 'ICE') {
  m.defines = { ...m.defines, WEAR: wear.toFixed(2), ...(kind ? { [kind]: '' } : {}) }
  m.onBeforeCompile = s => {
    s.uniforms.time = time
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float time; attribute vec4 inBox; attribute vec4 halfBox; varying vec3 vInBox; varying vec3 vHalfBox; varying vec3 vSpot;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvec4 spot = vec4(transformed, 1.0);\n#ifdef USE_INSTANCING\nspot = instanceMatrix * spot;\n#endif\nvSpot = (modelMatrix * spot).xyz;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vInBox = inBox.xyz * ${RANGE}.0; vHalfBox = halfBox.xyz * ${RANGE}.0;
        if (inBox.w > 0.0) { // plants and cables move in a draught
          float loose = inBox.w * ${RANGE}.0;
          transformed.xz += loose * 0.05 * vec2(sin(time * 0.9 + position.x * 1.3 + position.z * 0.7), cos(time * 0.73 + position.z * 1.1)) + min(loose, 1.0) * 0.012 * sin(time * 2.3 + position.xz * 5.0);
        }`)
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vInBox; varying vec3 vHalfBox; varying vec3 vSpot;
#ifdef ICE
${NOISE}
#endif
float pick(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }`)
      .replace('#include <metalnessmap_fragment>', `float metalnessFactor = metalness;
        vec3 inset = vHalfBox - abs(vInBox);
        float deepest = max(inset.x, max(inset.y, inset.z));
        // Distance to the closest edge of this side, and the size of the side.
        float rim = inset.x + inset.y + inset.z - deepest - min(inset.x, min(inset.y, inset.z));
        float big = max(vHalfBox.x, max(vHalfBox.y, vHalfBox.z)), side = vHalfBox.x + vHalfBox.y + vHalfBox.z - big - min(vHalfBox.x, min(vHalfBox.y, vHalfBox.z));
        if (big < 0.0005) { rim = 30.0; side = 0.0; }
        vec2 broad = texture2D(roughnessMap, vRoughnessMapUv * 0.23 + 0.37).rb;
        float reach = min(0.034, side * 0.3), dirt = broad.y * 0.6 + texelRoughness.b * 0.4;
        float relief = 0.0;
        float crevice = 1.0 - smoothstep(0.0, min(0.3, side * 0.7) + 0.001, rim);
        diffuseColor.rgb *= 1.0 - (0.1 + 0.42 * crevice) * smoothstep(0.35, 0.75, dirt + crevice * 0.12);
        roughnessFactor = min(1.0, roughnessFactor + 0.22 * smoothstep(0.45, 0.8, dirt));
        #ifdef RIVETS
        if (side > 1.55 && side < 29.0) {
          // Large plates are put together from smaller ones: seams, a few vents, and no two of quite the same tone.
          vec2 on = inset.x <= min(inset.y, inset.z) ? vInBox.zy : inset.y <= inset.z ? vInBox.xz : vInBox.xy;
          vec2 span = inset.x <= min(inset.y, inset.z) ? vHalfBox.zy : inset.y <= inset.z ? vHalfBox.xz : vHalfBox.xy;
          vec2 parts = max(floor(span * 2.0 / 1.9), 1.0), cell = span * 2.0 / parts, id = floor((on + span) / cell), in1 = on + span - id * cell;
          float dice = pick(id + floor(span * 7.0) + parts * 3.0);
          if (dice < 0.62) { // split once more
            bool wide = dice < 0.31; float at = (0.3 + 0.4 * fract(dice * 37.0)) * (wide ? cell.x : cell.y), p = wide ? in1.x : in1.y, s = step(at, p);
            if (wide) { in1.x -= at * s; cell.x = mix(at, cell.x - at, s); } else { in1.y -= at * s; cell.y = mix(at, cell.y - at, s); }
            dice = fract(dice * 91.0 + s * 0.37);
          }
          vec2 gap = min(in1, cell - in1);
          float near = min(gap.x, gap.y), px = fwidth(on.x) + fwidth(on.y), clear = 1.0 - smoothstep(0.012, 0.045, px);
          float seam = 1.0 - smoothstep(0.004, 0.011 + px * 0.5, near);
          float slats = step(0.86, dice) * step(0.14, near) * step(rim, 29.0);
          float slat = slats * smoothstep(0.25, 0.75, abs(fract(in1.y / 0.085) - 0.5) * 2.0);
          float screw = 1.0 - smoothstep(0.012, 0.018, length(gap - 0.055));
          relief += (screw * 0.004 - seam * 0.006 - slat * 0.012) * clear;
          diffuseColor.rgb *= (0.86 + 0.24 * fract(dice * 53.0)) * (1.0 - (seam * 0.6 + slat * 0.55 * clear) * (1.0 - smoothstep(0.05, 0.2, px)));
          diffuseColor.rgb *= 1.0 - 0.22 * (1.0 - smoothstep(0.0, 0.16, near)) * dirt;
          roughnessFactor = clamp(roughnessFactor + (fract(dice * 17.0) - 0.5) * 0.16, 0.05, 1.0);
        }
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
        float flaking = texelRoughness.r * 0.42 + broad.x * 0.3 + texture2D(roughnessMap, vRoughnessMapUv * 4.7).r * 0.28;
        float chip = smoothstep(0.66, 0.70, flaking + (1.0 - smoothstep(0.0, reach + 0.0001, rim)) * WEAR) * (1.0 - smoothstep(reach, reach * 1.6 + 0.0002, rim));
        #ifdef STONE
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.5 + 0.03, chip * 0.6);
        #elif defined(ICE)
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.96, 1.0), chip * 0.7);
        #else
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.42, 0.41, 0.4) * (0.6 + texelRoughness.r * 0.7), chip);
        metalnessFactor = mix(metalnessFactor, 0.95, chip);
        roughnessFactor = mix(roughnessFactor, 0.34, chip);
        #endif
        relief -= chip * 0.0012;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        // A second, finer grain, for close looks.
        normal = normalize(normal + tbn * vec3((texture2D(normalMap, vNormalMapUv * 5.3 + 0.21).xy * 2.0 - 1.0) * normalScale * 0.55, 0.0));
        {
          // Dust, sand or snow settles on what faces up.
          float up = (vec4(normal, 0.0) * viewMatrix).y;
          #ifdef STONE
          float lies = smoothstep(0.55, 0.95, up + (texelRoughness.b - 0.5) * 0.5) * 0.55;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.333))) * vec3(1.25, 1.12, 0.86) + 0.02, lies);
          #elif defined(ICE)
          float lies = smoothstep(0.45, 0.85, up + (texelRoughness.b - 0.5) * 0.6);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.58, 0.66), lies);
          roughnessFactor = mix(roughnessFactor, 0.8, lies);
          #elif defined(RIVETS)
          float lies = smoothstep(0.7, 1.0, up) * smoothstep(0.35, 0.7, dirt) * 0.3;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3, 0.28, 0.25), lies);
          roughnessFactor = mix(roughnessFactor, 0.95, lies);
          #endif
        }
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
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #ifdef ICE
        {
          // Light from behind comes through, and cracks and bubbles hang at some depth below the surface.
          vec3 look = normalize(vSpot - cameraPosition), side1 = normalize((vec4(normal, 0.0) * viewMatrix).xyz), inward = refract(look, side1, 0.76);
          float veil = 0.0;
          for (int i = 1; i < 4; i++) {
            vec3 q = vSpot + inward * float(i * i) * 0.13; q += (vnoise(q * 0.9) - 0.5) * 2.2;
            veil += smoothstep(0.02, 0.0, abs(vnoise(q * vec3(0.55, 0.9, 0.55) + float(i) * 9.0) - 0.5)) * (0.62 - float(i) * 0.14) + smoothstep(0.7, 0.95, vnoise(q * 9.0)) * 0.12;
          }
          veil += 0.55 * smoothstep(0.35, 0.8, fbm(vSpot * 0.35 + inward * 0.5));
          vec3 body = mix(vec3(0.015, 0.11, 0.2), vec3(0.42, 0.68, 0.82), clamp(veil, 0.0, 1.0));
          vec3 behind = (getIBLIrradiance(-normal) + getIBLIrradiance(normal) * 0.5) * RECIPROCAL_PI;
          float clear1 = 1.0 - smoothstep(0.45, 0.85, side1.y);
          reflectedLight.indirectDiffuse += behind * body * (0.5 + clear1 * 0.9);
          reflectedLight.directDiffuse *= mix(vec3(1.0), body * 1.3 + 0.25, clear1);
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
  stone: THREE.MeshStandardMaterial
  ice: THREE.MeshStandardMaterial
  leaf: THREE.MeshStandardMaterial
  melt: THREE.ShaderMaterial
  glass: THREE.MeshStandardMaterial
  floor: THREE.MeshStandardMaterial
  /** Set by the mirror; shared by every floor. */
  mirror = { tMirror: { value: null as THREE.Texture | null }, mirrorMatrix: { value: new THREE.Matrix4() }, mirrorOn: { value: 0 } }
  time = { value: 0 }
  /** Painted shafts of light, for quality levels that do not compute real ones. */
  beams = { value: 1 }

  constructor(aniso: number) {
    const t = makeTextures(aniso)
    const std = (m: ReturnType<typeof makeTextures>['deck'], metalness: number, roughness: number, normal: number) =>
      new THREE.MeshStandardMaterial({ ...m, metalness, roughness, normalScale: new THREE.Vector2(normal, normal), vertexColors: true })
    this.coated = std(t.coated, 0.25, 1, 0.5)
    this.metal = std(t.brushed, 0.85, 0.85, 0.5)
    this.steel = std(t.brushed, 1, 0.45, 0.25)
    this.rubber = std(t.coated, 0, 1.6, 0.6)
    weather(this.coated, this.time, 0.27, 'RIVETS')
    weather(this.metal, this.time, 0.2)
    weather(this.steel, this.time, 0)
    weather(this.rubber, this.time, 0)
    this.stone = std(t.stone, 0, 1, 1.1)
    weather(this.stone, this.time, 0.3, 'STONE')
    this.ice = std(t.stone, 0, 0.2, 0.35)
    weather(this.ice, this.time, 0.24, 'ICE')
    this.leaf = new THREE.MeshStandardMaterial({ map: leafTexture(aniso), alphaTest: 0.4, side: THREE.DoubleSide, vertexColors: true, metalness: 0, roughness: 0.55 })
    this.leaf.onBeforeCompile = s => {
      s.uniforms.time = this.time
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float time; attribute vec4 inBox;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float loose = inBox.w * ${RANGE}.0;
          transformed += loose * 0.05 * vec3(sin(time * 0.9 + position.x * 1.3 + position.z * 0.7), 0.0, cos(time * 0.73 + position.z * 1.1)) + min(loose, 1.0) * 0.014 * sin(time * 2.6 + position.yzx * 7.0);`)
      s.fragmentShader = s.fragmentShader
        // Leaves are round clusters: both sides of a card are lit like the outside of the cluster.
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);')
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          reflectedLight.indirectDiffuse += getIBLIrradiance(-normal) * RECIPROCAL_PI * diffuseColor.rgb * vec3(1.1, 1.0, 0.4) * 0.6;
          reflectedLight.directDiffuse *= 1.25;`)
    }
    this.melt = new THREE.ShaderMaterial({
      uniforms: { time: this.time }, vertexColors: true, toneMapped: false,
      vertexShader: 'varying vec3 vP; varying vec3 vC; varying float vUp; varying float vD; void main(){ vC=color.rgb; vUp=abs(normal.y); vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; vec4 mv=viewMatrix*w; vD=length(mv.xyz); gl_Position=projectionMatrix*mv; }',
      // Bright cracks between plates of crust that drift, and streams that run down.
      fragmentShader: `uniform float time; varying vec3 vP; varying vec3 vC; varying float vUp; varying float vD; ${NOISE}
        void main(){
          vec3 q=vUp>.5?vec3(vP.xz*.32+vec2(time*.05,0.),time*.05):vec3(vP.xz*1.3,vP.y*.28+time*.9);
          vec3 w=vec3(fbm(q),fbm(q+5.2),0.)*1.5; float n=fbm(q*1.6+w), vein=1.-smoothstep(0.,.16,abs(n-.48));
          float heat=clamp(vein*.9+smoothstep(.42,.75,n)*.55+(1.-vUp)*.12,0.,1.3);
          vec3 c=mix(vec3(.05,.012,.006),vec3(1.,.16,.02),smoothstep(0.,.5,heat)); c=mix(c,vec3(1.,.5,.12)*1.7,smoothstep(.6,1.3,heat));
          gl_FragColor=vec4(c*vC*1.25,1.);
        }`,
    })
    // Strong lamps are toned down more than faint lines, so that none of them glares.
    this.glow.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', 'outgoingLight /= 1.0 + 0.2 * max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b));\n#include <opaque_fragment>') }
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

/** A dark hall with light strips, for reflections until the first real picture is taken. */
export function makeEnvironment(renderer: THREE.WebGLRenderer): [THREE.WebGLCubeRenderTarget, THREE.WebGLCubeRenderTarget] {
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
  const g = new THREE.PMREMGenerator(renderer), t: [THREE.WebGLCubeRenderTarget, THREE.WebGLCubeRenderTarget] = [g.fromScene(s, 0.03), g.fromScene(s, 0.03)]
  g.dispose()
  s.traverse(o => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose() } })
  return t
}
