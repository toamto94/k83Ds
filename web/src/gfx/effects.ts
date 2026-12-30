import * as THREE from 'three'
import { NOISE } from './glsl'

/** Space outside the windows, painted once into a cube texture. */
export function makeSky(renderer: THREE.WebGLRenderer): THREE.CubeTexture {
  const rt = new THREE.WebGLCubeRenderTarget(1024, { type: THREE.HalfFloatType })
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, toneMapped: false,
    vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: /* glsl */ `varying vec3 d; ${NOISE}
      vec3 stars(vec3 p, float scale, float cut){
        vec3 q=p*scale, i=floor(q), f=fract(q)-.5; float h=hash31(i);
        vec3 o=(vec3(hash31(i+7.),hash31(i+13.),hash31(i+29.))-.5)*.7;
        float b=smoothstep(cut,1.,h)*smoothstep(.12,.0,length(f-o));
        return b*mix(vec3(1.,.72,.5),vec3(.65,.8,1.),hash31(i+3.));
      }
      void main(){
        vec3 p=normalize(d);
        vec3 c=vec3(.0015,.002,.004);
        float band=exp(-pow(dot(p,normalize(vec3(.3,.85,.35)))*2.6,2.));
        float cloud=fbm(p*3.+fbm(p*2.)*1.4), dust=fbm(p*6.+4.);
        c+=band*pow(cloud,2.4)*mix(vec3(.10,.20,.42),vec3(.55,.24,.30),smoothstep(.35,.7,fbm(p*1.7+9.)))*1.1*smoothstep(.72,.35,dust);
        c+=stars(p,90.,.965)*7.+stars(p,190.,.975)*2.6*(1.+band*2.);
        // A gas giant ahead of the bridge.
        vec3 sun=normalize(vec3(.85,.35,-.25)), pc=normalize(vec3(-.42,-.06,-1.)); float R=.30;
        float b=dot(p,pc), det=b*b-(1.-R*R);
        if(b>0.&&det>0.){
          vec3 hit=p*(b-sqrt(det)), nrm=normalize(hit-pc);
          float lat=dot(nrm,normalize(vec3(.25,1.,.1)));
          float flow=fbm(vec3(lat*9.,nrm.x*1.4,nrm.z*1.4)+fbm(nrm*5.)*.7);
          vec3 s=mix(vec3(.62,.40,.25),vec3(.92,.80,.64),smoothstep(.3,.65,flow));
          s=mix(s,vec3(.36,.22,.18),smoothstep(.55,.8,fbm(vec3(lat*22.,nrm.xz*2.)))*.7);
          float day=max(dot(nrm,sun),0.);
          c=s*(day*2.2+.004)+vec3(.35,.6,1.)*pow(1.-max(dot(nrm,-p),0.),3.)*(day*1.6+.02);
        } else if(b>0.) c+=vec3(.25,.45,.9)*exp((det)/.004)*max(dot(normalize(p*b-pc),sun)+.25,0.)*.5;
        gl_FragColor=vec4(c,1.);
      }`,
  })
  const s = new THREE.Scene(), mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), mat)
  s.add(mesh)
  new THREE.CubeCamera(0.1, 100, rt).update(renderer, s)
  mesh.geometry.dispose()
  mat.dispose()
  return rt.texture as THREE.CubeTexture
}

/** The burning core inside an engine. One instance per engine, coloured by instanceColor. */
export function plasmaMaterial(time: { value: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { time }, toneMapped: false,
    vertexShader: /* glsl */ `varying vec3 vP; varying vec3 vC; varying float vF; varying float vS;
      void main(){
        vec4 p=vec4(position,1.); vec3 n=normal; vS=0.; vC=vec3(1.);
        #ifdef USE_INSTANCING
          vS=fract(instanceMatrix[3].x*.37+instanceMatrix[3].z*.71)*40.; p=instanceMatrix*p; n=mat3(instanceMatrix)*n;
        #endif
        #ifdef USE_INSTANCING_COLOR
          vC=instanceColor;
        #endif
        vec4 mv=modelViewMatrix*p; vP=position; vF=abs(dot(normalize(normalMatrix*n),normalize(-mv.xyz)));
        gl_Position=projectionMatrix*mv;
      }`,
    fragmentShader: /* glsl */ `uniform float time; varying vec3 vP; varying vec3 vC; varying float vF; varying float vS; ${NOISE}
      void main(){
        float a=vnoise(vec3(vP.x*7.,vP.y*5.-time*2.2,vP.z*7.+vS)), b=vnoise(vec3(vP.x*17.,vP.y*9.-time*5.,vP.z*17.+vS));
        float v=a*a*1.7+b*b*.8, core=pow(vF,2.);
        // Hot filaments in the middle, deep colour towards the edge.
        vec3 deep=vC*vC/max(max(vC.r,vC.g),max(vC.b,.001));
        gl_FragColor=vec4(deep*(.16+v*(.5+core*1.1))+vC*smoothstep(.55,1.15,v)*core*.9,1.);
      }`,
  })
}

/** Light that travels along strips on the deck; `uv.x` is metres along the strip. */
export function flowMaterial(time: { value: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { time }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, vertexColors: true,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: 'varying vec2 vU; varying vec3 vC; void main(){ vU=uv; vC=color; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: /* glsl */ `uniform float time; varying vec2 vU; varying vec3 vC;
      void main(){
        float edge=smoothstep(0.,.3,vU.y)*smoothstep(1.,.7,vU.y);
        float t=fract(vU.x*.28-time*.55), pulse=pow(t,7.)*smoothstep(1.,.97,t);
        gl_FragColor=vec4(vC*edge*(.22+pulse*2.4),1.);
      }`,
  })
}

/** Flat, see-through light: holograms and the haze below lamps. */
export function hazeMaterial(time: { value: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { time }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false, vertexColors: true,
    vertexShader: /* glsl */ `varying vec2 vU; varying vec3 vC; varying vec3 vN; varying vec3 vV;
      void main(){ vU=uv; vC=color; vec4 mv=modelViewMatrix*vec4(position,1.); vV=-mv.xyz; vN=normalMatrix*normal; gl_Position=projectionMatrix*mv; }`,
    fragmentShader: /* glsl */ `uniform float time; varying vec2 vU; varying vec3 vC; varying vec3 vN; varying vec3 vV;
      void main(){ float f=abs(dot(normalize(vN),normalize(vV))); float near=smoothstep(.3,2.5,length(vV));
        gl_FragColor=vec4(vC*pow(vU.y,2.)*f*f*near*(.92+.08*sin(time*1.3+vU.x*6.)),1.); }`,
  })
}

/** One thin layer of mist that drifts above the deck. */
export function mistMaterial(time: { value: number }, color: number, layer: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { time, tint: { value: new THREE.Color(color) }, layer: { value: layer } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false,
    vertexShader: 'varying vec2 vU; varying vec3 vP; varying float vD; void main(){ vU=uv; vP=position; vec4 mv=modelViewMatrix*vec4(position,1.); vD=length(mv.xyz); gl_Position=projectionMatrix*mv; }',
    fragmentShader: /* glsl */ `uniform float time,layer; uniform vec3 tint; varying vec2 vU; varying vec3 vP; varying float vD; ${NOISE}
      void main(){
        float n=vnoise(vec3(vP.xz*.55+vec2(time*.11,-time*.07)*(1.+layer*.4),layer*7.+time*.06))*.65+vnoise(vec3(vP.xz*1.6-time*.09,layer*3.+time*.1))*.35;
        vec2 e=smoothstep(vec2(0.),vec2(.12),vU)*smoothstep(vec2(1.),vec2(.88),vU);
        gl_FragColor=vec4(tint*smoothstep(.35,.85,n)*e.x*e.y*smoothstep(.6,3.,vD)*(1.-layer*.25),1.);
      }`,
  })
}

/** Smoke and sparks above broken engines. Every particle's path follows from its seed, so the CPU does nothing per frame. */
export class Trouble {
  readonly smoke: THREE.Points
  readonly sparks: THREE.Points
  constructor(time: { value: number }, scale: { value: number }) {
    const head = /* glsl */ `uniform float time,scale; attribute vec4 seed; varying float vA; varying float vR; varying float vR2;`
    const mat = (vertex: string, fragment: string, blending: THREE.Blending) => new THREE.ShaderMaterial({
      uniforms: { time, scale }, transparent: true, depthWrite: false, blending, toneMapped: false,
      vertexShader: `${head} void main(){ vec3 p=position; ${vertex} }`, fragmentShader: `varying float vA; varying float vR; varying float vR2; ${NOISE} void main(){ vec2 c=gl_PointCoord-.5; float r=length(c)*2.; ${fragment} }`,
    })
    const smoke = mat(`float life=2.6+seed.x*2.2, t=fract(time/life+seed.y);
      p+=vec3((seed.z-.5)*.5+sin(t*5.+seed.x*20.)*.18*t,t*2.1,(seed.w-.5)*.5+cos(t*4.+seed.y*20.)*.18*t);
      vA=smoothstep(0.,.15,t)*(1.-t)*.5; vR=seed.x*50.; vR2=t; vec4 mv=modelViewMatrix*vec4(p,1.);
      gl_PointSize=min(scale*(.35+t*1.25)/-mv.z,420.); gl_Position=projectionMatrix*mv;`,
    `float n=vnoise(vec3(c*4.,vR)); float a=vA*smoothstep(1.,.15,r+n*.55-.2); if(a<.004)discard; gl_FragColor=vec4(mix(vec3(.5,.13,.08),vec3(.17,.165,.17),smoothstep(0.,.3,vR2))*(.6+n*.6),a);`, THREE.NormalBlending)
    const sparks = mat(`float burst=.9+floor(seed.x*3.)*.7, t=fract(time/burst+floor(seed.y*3.)*.33)*burst, on=step(t,.55);
      float a=seed.z*6.283+floor(time/burst)*2.4, s=1.2+seed.w*2.6;
      p+=vec3(cos(a)*s*t,(.6+seed.y*2.6)*t-4.9*t*t,sin(a)*s*t); p.y=max(p.y,.02);
      vA=on*(1.-t/.55); vR=0.; vR2=0.; vec4 mv=modelViewMatrix*vec4(p,1.); gl_PointSize=on*clamp(scale*.035/-mv.z,1.5,9.); gl_Position=projectionMatrix*mv;`,
    `gl_FragColor=vec4(vec3(1.,.55,.16)*14.*vA*smoothstep(1.,0.,r),1.);`, THREE.AdditiveBlending)
    this.smoke = new THREE.Points(new THREE.BufferGeometry(), smoke)
    this.sparks = new THREE.Points(new THREE.BufferGeometry(), sparks)
    for (const p of [this.smoke, this.sparks]) { p.frustumCulled = false; p.visible = false }
  }
  /** Each source is the point where an engine breaks. */
  set(sources: THREE.Vector3[]) {
    const fill = (p: THREE.Points, each: number, dy: number) => {
      p.geometry.dispose()
      p.geometry = new THREE.BufferGeometry()
      p.visible = sources.length > 0
      const pos = new Float32Array(sources.length * each * 3), seed = new Float32Array(sources.length * each * 4)
      for (let i = 0; i < sources.length * each; i++) {
        const s = sources[Math.floor(i / each)]
        pos.set([s.x, s.y + dy, s.z], i * 3)
        seed.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4)
      }
      p.geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3))
      p.geometry.setAttribute('seed', new THREE.BufferAttribute(seed, 4))
    }
    fill(this.smoke, 26, 0.35)
    fill(this.sparks, 28, 0)
  }
}
