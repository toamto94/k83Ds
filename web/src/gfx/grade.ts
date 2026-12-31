import * as THREE from 'three'
import { BlendFunction, Effect } from 'postprocessing'

/** Colour of a place: `tint` for the light parts, `depth` for the shadows. */
export interface Grade { tint: [number, number, number]; depth: [number, number, number]; saturation: number }

/** The last touch on the picture: colour, a little contrast, and fine grain that also hides banding in dark walls. */
export class GradeEffect extends Effect {
  private want: Grade = { tint: [1, 1, 1], depth: [0, 0, 0], saturation: 1 }
  constructor(start: Grade | null) {
    super('GradeEffect', /* glsl */ `uniform vec3 tint; uniform vec3 depth; uniform float saturation; uniform float roll;
      void mainImage(const in vec4 c, const in vec2 uv, out vec4 o){
        // The tone curve is a soft one that keeps detail in bright lamps. Contrast and colour come back here.
        vec3 x=clamp(c.rgb,0.,1.); x=mix(pow(x,vec3(1.24)),x*x*(3.-2.*x),.42);
        float l=dot(x,vec3(.2126,.7152,.0722));
        x=max(mix(vec3(l),x,saturation*1.14),0.)*tint;
        x+=depth*(1.-smoothstep(0.,.35,l));
        vec2 at=gl_FragCoord.xy+roll*vec2(113.,71.);
        float grain=fract(52.9829189*fract(dot(at,vec2(.06711056,.00583715))))+fract(52.9829189*fract(dot(at.yx+31.,vec2(.06711056,.00583715))))-1.;
        x+=grain*(.002+.009*sqrt(max(l,0.))*(1.-l));
        o=vec4(max(x,0.),c.a);
      }`, { blendFunction: BlendFunction.SRC, uniforms: new Map<string, THREE.Uniform>([['tint', new THREE.Uniform(new THREE.Vector3(1, 1, 1))], ['depth', new THREE.Uniform(new THREE.Vector3())], ['saturation', new THREE.Uniform(1)], ['roll', new THREE.Uniform(0)]]) })
    if (start) { this.want = start; this.ease(1) }
  }
  set(g: Grade) { this.want = g }
  override update(_r: THREE.WebGLRenderer, _b: THREE.WebGLRenderTarget, dt = 0.016) {
    this.ease(1 - Math.exp(-dt * 2))
    const roll = this.uniforms.get('roll')!
    roll.value = (roll.value + 1) % 64
  }
  private ease(k: number) {
    const u = this.uniforms, v = (n: string) => u.get(n)!.value as THREE.Vector3
    v('tint').lerp(to.set(...this.want.tint), k)
    v('depth').lerp(to.set(...this.want.depth), k)
    const s = u.get('saturation')!
    s.value += (this.want.saturation - s.value) * k
  }
}
const to = new THREE.Vector3()
