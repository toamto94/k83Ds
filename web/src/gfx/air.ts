import * as THREE from 'three'
import { BlendFunction, Effect, EffectAttribute } from 'postprocessing'
import { NOISE } from './glsl'

export const GLOWS = 9
/** Light that comes from far away, through windows and holes: where it goes, its colour and its strength. */
export interface Sun { way: THREE.Vector3; color: THREE.Color; power: number; /** Metres around the player that get shadows. */ reach: number; /** Turns a place in the ship into one in a box from -1 to 1 that holds all the air. Without it, the light crosses empty space and its rays stay unseen. */ air?: THREE.Matrix4 }
/** The air of a place: how much it glows around lamps, and a sea of fog below the height `top`. */
export interface Haze { glow: number; sea?: { color: THREE.Color; top: number; soft: number; thick: number } }

/** The box of air in a place that is `w` wide and `d` deep. */
export const airBox = (place: THREE.Object3D, w: number, y0: number, y1: number, d: number) =>
  place.matrixWorld.clone().multiply(new THREE.Matrix4().makeTranslation(0, (y0 + y1) / 2, d / 2)).multiply(new THREE.Matrix4().makeScale(w / 2, (y1 - y0) / 2, d / 2)).invert()

/**
 * Air that catches light. How much light a line of sight collects around a point lamp has an exact
 * formula, so soft halos that respect everything in front of them cost no stepping through the air.
 * Only sunlight, which needs its shadow, is followed in steps, and only at the highest quality.
 */
export class AirEffect extends Effect {
  private want: Haze = { glow: 0.02 }
  constructor(private view: THREE.PerspectiveCamera, steps: number) {
    const u = new Map<string, THREE.Uniform>([
      ['eye', new THREE.Uniform(new THREE.Vector3())], ['ahead', new THREE.Uniform(new THREE.Vector3())], ['right', new THREE.Uniform(new THREE.Vector3())], ['above', new THREE.Uniform(new THREE.Vector3())],
      ['lamp', new THREE.Uniform(Array.from({ length: GLOWS }, () => new THREE.Vector4()))], ['shine', new THREE.Uniform(Array.from({ length: GLOWS }, () => new THREE.Vector3()))],
      ['glow', new THREE.Uniform(0)], ['now', new THREE.Uniform(0)], ['roll', new THREE.Uniform(0)], ['sea', new THREE.Uniform(new THREE.Vector4(-20, 5, 0, 0))], ['seaColor', new THREE.Uniform(new THREE.Vector3())],
      ['sunMap', new THREE.Uniform(null)], ['sunMatrix', new THREE.Uniform(new THREE.Matrix4())], ['airBox', new THREE.Uniform(new THREE.Matrix4())], ['sunColor', new THREE.Uniform(new THREE.Vector3())], ['sunWay', new THREE.Uniform(new THREE.Vector3(0, -1, 0))],
    ])
    super('AirEffect', /* glsl */ `
      uniform vec3 eye,ahead,right,above,seaColor,sunColor,sunWay; uniform vec4 lamp[${GLOWS}]; uniform vec3 shine[${GLOWS}]; uniform float glow,now,roll; uniform vec4 sea;
      ${steps ? 'uniform highp sampler2DShadow sunMap; uniform mat4 sunMatrix,airBox;' : ''} ${NOISE}
      float wisps(vec3 q){ return .3+1.5*smoothstep(.2,.8,fbm(q+fbm(q*2.1)*1.2)); }
      void mainImage(const in vec4 c, const in vec2 uv, const in float depth, out vec4 o){
        vec2 p=uv*2.-1.; vec3 d=ahead+right*p.x+above*p.y; float l=length(d); d/=l;
        float far=min(-getViewZ(depth)*l,240.); vec3 x=c.rgb, add=vec3(0.);
        for(int i=0;i<${GLOWS};i++){
          if(lamp[i].w<=0.) continue;
          vec3 q=lamp[i].xyz-eye; float b=dot(q,d), h2=max(dot(q,q)-b*b,.012), h=sqrt(h2);
          float edge=max(1.-h2/(lamp[i].w*lamp[i].w),0.);
          add+=shine[i]*(atan((far-b)/h)+atan(b/h))/h*edge*edge;
        }
        float drift=.72+.56*vnoise(eye*.12+d*min(far,14.)*.32+vec3(0.,-now*.05,now*.07));
        x+=add*glow*drift;
        ${steps ? /* glsl */ `if(sunColor.x+sunColor.y+sunColor.z>0.){
          vec3 bo=(airBox*vec4(eye,1.)).xyz, bd=(airBox*vec4(d,0.)).xyz, out3=(1.-bo*sign(bd))/(abs(bd)+1e-5);
          float reach=max(min(min(far,60.),min(out3.x,min(out3.y,out3.z))),0.), part=reach/${steps}., at=part*fract(52.9829189*fract(dot(gl_FragCoord.xy+roll,vec2(.06711056,.00583715)))), lit=0.;
          for(int i=0;i<${steps};i++){
            vec4 s=sunMatrix*vec4(eye+d*at,1.); s.xyz/=s.w;
            float inside=step(max(abs(s.x-.5),abs(s.y-.5)),.5)*step(s.z,1.);
            lit+=inside*texture(sunMap,vec3(s.xy,s.z-.002))*exp(-at*.02);
            at+=part;
          }
          float turn=dot(d,sunWay);
          x+=sunColor*lit*part*(.5+1.6*pow(max(-turn,0.),4.)+.25*max(turn,0.))*drift;
        }` : ''}
        if(sea.z>0.){
          // Fog whose density doubles again and again on the way down, summed up along the line of sight.
          float k=d.y/sea.y, start=exp(clamp((sea.x-eye.y)/sea.y,-20.,3.)), sum=abs(k*far)<.01?far:(1.-exp(clamp(-k*far,-20.,20.)))/k;
          float thick=1.-exp(-min(start*sea.z*max(sum,0.),30.));
          float wave=far<239.||d.y<0.?wisps(vec3((eye.xz+d.xz*min(far,(eye.y-sea.x)/max(-d.y,.05)))*.055+now*.02,now*.03)):1.;
          x=mix(x,seaColor*wave,clamp(thick,0.,1.));
        }
        o=vec4(x,c.a);
      }`, { blendFunction: BlendFunction.SRC, attributes: EffectAttribute.DEPTH, uniforms: u })
  }
  set(h: Haze) { this.want = h }
  /** After a jump, the air of the last place is gone at once. */
  reset() { this.uniforms.get('sea')!.value.z = 0; this.fresh = true }
  private fresh = true
  lights(list: { light: THREE.PointLight | THREE.SpotLight; lamp: { pos: THREE.Vector3 } | null }[]) {
    const at = this.uniforms.get('lamp')!.value as THREE.Vector4[], shine = this.uniforms.get('shine')!.value as THREE.Vector3[]
    list.forEach(({ light: l, lamp }, i) => { const p = lamp?.pos ?? l.position; at[i].set(p.x, p.y, p.z, l.intensity > 0.01 ? l.distance : 0); shine[i].set(l.color.r, l.color.g, l.color.b).multiplyScalar(l.intensity * (l instanceof THREE.SpotLight ? 0.3 : 1)) })
  }
  sun(l: THREE.DirectionalLight, way: THREE.Vector3, air?: THREE.Matrix4) {
    const u = this.uniforms, map = l.shadow.map?.depthTexture ?? null, on = map && air && l.intensity > 0.01
    if (air) u.get('airBox')!.value = air
    u.get('sunMap')!.value = map
    u.get('sunMatrix')!.value = l.shadow.matrix
    ;(u.get('sunWay')!.value as THREE.Vector3).copy(way)
    ;(u.get('sunColor')!.value as THREE.Vector3).set(l.color.r, l.color.g, l.color.b).multiplyScalar(on ? l.intensity * 0.0022 : 0)
  }
  override update(_r: THREE.WebGLRenderer, _b: THREE.WebGLRenderTarget, dt = 0.016) {
    const u = this.uniforms, v = (n: string) => u.get(n)!.value as THREE.Vector3, e = this.view.matrixWorld.elements, tan = Math.tan((this.view.fov * Math.PI) / 360), k = this.fresh ? 1 : 1 - Math.exp(-dt * 2), s = this.want.sea, sea = u.get('sea')!.value as THREE.Vector4
    this.fresh = false
    v('eye').setFromMatrixPosition(this.view.matrixWorld)
    v('ahead').set(-e[8], -e[9], -e[10])
    v('right').set(e[0], e[1], e[2]).multiplyScalar(tan * this.view.aspect)
    v('above').set(e[4], e[5], e[6]).multiplyScalar(tan)
    u.get('now')!.value += dt
    // Another pattern every frame: at 60 frames a second the eye sees none.
    u.get('roll')!.value = (u.get('roll')!.value + 5.588238) % 357.6
    u.get('glow')!.value += (this.want.glow - u.get('glow')!.value) * k
    if (s) { sea.x = s.top; sea.y = s.soft; sea.z += (s.thick - sea.z) * k; v('seaColor').set(s.color.r, s.color.g, s.color.b) } else sea.z = 0
  }
}
