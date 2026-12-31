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

/**
 * The burning core inside an engine. One instance per engine, coloured by
 * instanceColor. A few steps through the cylinder give the plasma depth.
 */
export function plasmaMaterial(time: { value: number }, radius: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { time, radius: { value: radius } }, toneMapped: false,
    vertexShader: /* glsl */ `varying vec3 vP; varying vec3 vEye; varying vec3 vC; varying float vS;
      void main(){
        mat4 m=modelMatrix; vS=0.; vC=vec3(1.);
        #ifdef USE_INSTANCING
          m=modelMatrix*instanceMatrix; vS=fract(instanceMatrix[3].x*.37+instanceMatrix[3].z*.71)*40.;
        #endif
        #ifdef USE_INSTANCING_COLOR
          vC=instanceColor;
        #endif
        vec3 to=cameraPosition-m[3].xyz;
        vEye=vec3(dot(to,m[0].xyz)/max(dot(m[0],m[0]),1e-6),dot(to,m[1].xyz)/max(dot(m[1],m[1]),1e-6),dot(to,m[2].xyz)/max(dot(m[2],m[2]),1e-6));
        vP=position; gl_Position=projectionMatrix*viewMatrix*m*vec4(position,1.);
      }`,
    fragmentShader: /* glsl */ `uniform float time,radius; varying vec3 vP; varying vec3 vEye; varying vec3 vC; varying float vS; ${NOISE}
      void main(){
        vec3 d=normalize(vP-vEye); float flat2=max(dot(d.xz,d.xz),.02);
        float chord=clamp(-2.*dot(vP.xz,d.xz)/flat2,0.,radius*2.6), glow=0., hot=0.;
        for(int i=0;i<5;i++){
          vec3 q=vP+d*chord*(float(i)+.5)/5.;
          float r=length(q.xz)/radius, a=q.y*2.6-time*.9+vS, c=cos(a), s=sin(a);
          vec3 w=vec3(mat2(c,-s,s,c)*q.xz/radius*2.1,q.y*2.4-time*1.7+vS);
          float n=vnoise(w+vnoise(w*2.3+time*.4)*1.1);
          // threads that wind around the axis
          glow+=pow(smoothstep(.34,.9,n),1.6)*(1.2-r*.6); hot+=exp(-r*r*14.)*(.25+n*1.2);
        }
        glow*=chord/radius*.24; hot*=chord/radius*.13;
        float top=max(vC.r,max(vC.g,max(vC.b,.001))); vec3 deep=vC*pow(vC/top,vec3(.8));
        float rim=pow(max(0.,1.-abs(dot(normalize(vec3(vP.x,0.,vP.z)),-d))),4.);
        gl_FragColor=vec4(deep*(.03+glow*1.1+hot*.35)+mix(vC,vec3(top),.6)*hot*hot*1.0+(deep*.3+.05)*rim,1.);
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

/** Air that rushes upwards in a column. */
export function gustMaterial(time: { value: number }, color: THREE.ColorRepresentation): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { time, tint: { value: new THREE.Color(color) } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false,
    vertexShader: 'varying vec2 vU; varying vec3 vP; varying float vD; void main(){ vU=uv; vP=position; vec4 mv=modelViewMatrix*vec4(position,1.); vD=length(mv.xyz); gl_Position=projectionMatrix*mv; }',
    fragmentShader: /* glsl */ `uniform float time; uniform vec3 tint; varying vec2 vU; varying vec3 vP; varying float vD; ${NOISE}
      void main(){
        float n=vnoise(vec3(vU.x*26.,vP.y*.55-time*4.2,3.))*.7+vnoise(vec3(vU.x*60.,vP.y*.9-time*6.,9.))*.3;
        gl_FragColor=vec4(tint*pow(smoothstep(.42,.95,n),1.5)*smoothstep(0.,.06,vU.y)*smoothstep(1.,.55,vU.y)*(.12+.88*smoothstep(1.5,5.,vD)),1.);
      }`,
  })
}

/** One thin layer of mist that drifts above the deck. */
export function mistMaterial(time: { value: number }, color: number, layer: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { time, tint: { value: new THREE.Color(color) }, layer: { value: layer } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, toneMapped: false,
    vertexShader: 'varying vec2 vU; varying vec3 vP; varying float vD; void main(){ vU=uv; vP=position; vec4 mv=modelViewMatrix*vec4(position,1.); vD=length(mv.xyz); gl_Position=projectionMatrix*mv; }',
    fragmentShader: /* glsl */ `uniform float time,layer; uniform vec3 tint; varying vec2 vU; varying vec3 vP; varying float vD; ${NOISE}
      void main(){
        vec3 q=vec3(vP.xz*.16+vec2(time*.03,-time*.02)*(1.+layer*.4),layer*7.+time*.03);
        float n=fbm(q+fbm(q*1.7+3.)*1.3);
        vec2 e=smoothstep(vec2(0.),vec2(.12),vU)*smoothstep(vec2(1.),vec2(.88),vU);
        gl_FragColor=vec4(tint*smoothstep(.3,.8,n)*.7*e.x*e.y*smoothstep(.6,5.,vD)*(1.-layer*.25),1.);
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

/** A shaft of sunlight that falls in through a hole: where it starts, how far it goes, and its half width and height. */
export interface Beam { from: THREE.Vector3; along: THREE.Vector3; rx: number; ry: number; side: THREE.Vector3; color: THREE.Color }
/** Joins all beams into one mesh. */
export function beams(list: Beam[], mats: { time: { value: number }; beams: { value: number } }): THREE.Mesh {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], col: number[] = [], N = 20, up = new THREE.Vector3(0, 1, 0)
  for (const b of list) for (let i = 0; i < N; i++) for (const [j, end] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) {
    const a = ((i + j) / N) * Math.PI * 2, out = b.side.clone().multiplyScalar(Math.cos(a) * b.rx).addScaledVector(up, Math.sin(a) * b.ry), p = b.from.clone().addScaledVector(b.along, end).addScaledVector(out, end ? 1.25 : 1)
    pos.push(p.x, p.y, p.z)
    const axis = b.along.clone().normalize(), n = b.side.clone().multiplyScalar(Math.cos(a) / b.rx).addScaledVector(up, Math.sin(a) / b.ry)
    n.addScaledVector(axis, -n.dot(axis)).normalize()
    nor.push(n.x, n.y, n.z)
    uv.push((i + j) / N, 1 - end)
    col.push(b.color.r, b.color.g, b.color.b)
  }
  const g = new THREE.BufferGeometry()
  for (const [name, a, n] of [['position', pos, 3], ['normal', nor, 3], ['uv', uv, 2], ['color', col, 3]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(a, n))
  const m = hazeMaterial(mats.time)
  m.uniforms.on = mats.beams
  // Soft where it comes through the hole, too.
  m.fragmentShader = m.fragmentShader.replace('pow(vU.y,2.)*f*f', 'on*pow(vU.y,2.)*smoothstep(1.,.82,vU.y)*f*f*f*1.25').replace('uniform float time;', 'uniform float time,on;')
  return new THREE.Mesh(g, m)
}

/** What floats in the air of a place. `fall` is metres a second, upward if negative. */
export interface Air { color: number; amount: number; size: number; fall: number; bright: number }
/** Specks around the player. They repeat in a box that travels along, so a few hundred fill the whole ship. */
export class Motes {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>
  private want: Air = { color: 0xffffff, amount: 0, size: 1, fall: 0, bright: 0 }
  private drop = 0
  constructor(time: { value: number }, scale: { value: number }, count = 420) {
    const g = new THREE.BufferGeometry(), seed = new Float32Array(count * 4)
    for (let i = 0; i < seed.length; i++) seed[i] = Math.random()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3))
    g.setAttribute('seed', new THREE.BufferAttribute(seed, 4))
    const m = new THREE.ShaderMaterial({
      uniforms: { time, scale, drop: { value: 0 }, amount: { value: 0 }, size: { value: 1 }, tint: { value: new THREE.Color(0) } },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      vertexShader: /* glsl */ `uniform float time,scale,drop,amount,size; attribute vec4 seed; varying float vA;
        void main(){
          const vec3 B=vec3(13.,8.,13.);
          vec3 p=seed.xyz*B; p.y-=drop*(.6+seed.w*.8);
          p+=vec3(sin(time*(.21+seed.w*.2)+seed.x*40.),.35*sin(time*.33+seed.z*30.),cos(time*(.17+seed.w*.2)+seed.y*40.))*.45;
          p=mod(p-cameraPosition,B)-B*.5+cameraPosition;
          vec4 mv=viewMatrix*vec4(p,1.); float d=-mv.z;
          vA=step(seed.w,amount)*smoothstep(.35,1.4,d)*smoothstep(6.4,3.5,length(mv.xyz))*(.45+.55*sin(time*(.5+seed.x)+seed.y*30.));
          gl_PointSize=clamp(scale*size*(.006+.008*seed.x*seed.z)/max(d,.1),1.2,9.); gl_Position=projectionMatrix*mv;
          if(vA<=0.) gl_Position=vec4(2.,2.,2.,1.);
        }`,
      fragmentShader: 'uniform vec3 tint; varying float vA; void main(){ float r=length(gl_PointCoord-.5)*2.; gl_FragColor=vec4(tint*vA*smoothstep(1.,.1,r),1.); }',
    })
    this.points = new THREE.Points(g, m)
    this.points.frustumCulled = false
  }
  set(a: Air) { this.want = a }
  update(dt: number) {
    const u = this.points.material.uniforms, k = 1 - Math.exp(-dt * 1.5), w = this.want
    this.drop += w.fall * dt
    u.drop.value = this.drop
    u.amount.value += (w.amount - u.amount.value) * k
    u.size.value += (w.size - u.size.value) * k
    ;(u.tint.value as THREE.Color).lerp(tmp.set(w.color).multiplyScalar(w.bright), k)
  }
}
const tmp = new THREE.Color()

/** A ring of dust where the player lands. */
export class Puff {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>
  private age = 9
  constructor(scale: { value: number }) {
    const n = 34, g = new THREE.BufferGeometry(), seed = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) seed.set([(i + Math.random() * 0.7) / n, Math.random(), Math.random()], i * 3)
    g.setAttribute('position', new THREE.BufferAttribute(seed, 3))
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      uniforms: { scale, age: { value: 9 }, force: { value: 0 }, tint: { value: new THREE.Color(0xb8c0c6) } }, transparent: true, depthWrite: false, toneMapped: false,
      vertexShader: /* glsl */ `uniform float scale,age,force; varying float vA; varying float vR;
        void main(){ float a=position.x*6.283, life=.45+position.y*.4, t=min(age/life,1.), go=1.-pow(1.-t,3.);
          vec3 p=vec3(cos(a),0.,sin(a))*(.22+go*(.35+position.z*.7)*force); p.y=.05+go*.16*position.y*force;
          vA=(1.-t)*(1.-t)*.3*force; vR=position.z*40.; vec4 mv=modelViewMatrix*vec4(p,1.); gl_PointSize=min(scale*(.1+go*.3)/-mv.z,260.); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `uniform vec3 tint; varying float vA; varying float vR; ${NOISE} void main(){ vec2 c=gl_PointCoord-.5; float n=vnoise(vec3(c*5.,vR)), a=vA*smoothstep(1.,.1,length(c)*2.+n*.5-.2); if(a<.004)discard; gl_FragColor=vec4(tint*(.35+n*.3),a); }`,
    }))
    this.points.frustumCulled = false
    this.points.visible = false
  }
  at(p: THREE.Vector3, feet: number, force: number, color: number) {
    this.points.position.set(p.x, p.y + feet, p.z)
    this.points.material.uniforms.force.value = force
    ;(this.points.material.uniforms.tint.value as THREE.Color).set(color)
    this.age = 0
  }
  update(dt: number) { this.age += dt; this.points.visible = this.age < 0.9; this.points.material.uniforms.age.value = this.age }
}

/** A planet lit by a sun that stands at `sun`: land, seas or bands of gas, with a rim of air. */
export function planetMaterial(time: { value: number }, sun: THREE.Vector3, tint: number, gas: boolean, seed: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { time, sun: { value: sun }, tint: { value: new THREE.Color(tint) }, seed: { value: seed } }, toneMapped: false,
    vertexShader: 'varying vec3 vP; varying vec3 vW; varying vec3 vN; void main(){ vP=normalize(position); vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; vN=normalize(mat3(modelMatrix)*normal); gl_Position=projectionMatrix*viewMatrix*w; }',
    fragmentShader: /* glsl */ `uniform float time,seed; uniform vec3 sun,tint; varying vec3 vP; varying vec3 vW; varying vec3 vN; ${NOISE}
      void main(){
        vec3 n=normalize(vN), v=normalize(cameraPosition-vW), l=normalize(sun-vW), p=vP+seed; vec3 c; float spec=0.;
        ${gas ? `float flow=fbm(vec3(vP.y*7.+fbm(p*3.+time*.01)*1.6,p.xz*.7)); c=mix(tint*.45,mix(tint,vec3(1.,.93,.82),.55),smoothstep(.25,.75,flow)); c*=.8+.4*fbm(vec3(vP.y*26.,p.xz*2.));`
    : `float h=fbm(p*2.2+fbm(p*3.1)*.6), land=smoothstep(.47,.5,h); c=mix(tint*vec3(.10,.2,.42),mix(tint*.75,vec3(.62,.52,.4),fbm(p*7.)),land); c=mix(c,vec3(.9),smoothstep(.72,.86,abs(vP.y)+h*.2)); spec=(1.-land)*pow(max(dot(n,normalize(l+v)),0.),50.);
           float cloud=smoothstep(.48,.72,fbm(p*3.4+vec3(time*.006,0.,0.)+fbm(p*6.)*.7)); c=mix(c,vec3(.95),cloud*.85); spec*=1.-cloud;`}
        float day=smoothstep(-.08,.35,dot(n,l))*max(dot(n,l)+.08,0.), rim=pow(1.-max(dot(n,v),0.),3.);
        c=c*(day*2.6+.012)+spec*1.4+mix(tint,vec3(.5,.75,1.),.6)*rim*(day*1.8+.02);
        gl_FragColor=vec4(c,1.);
      }`,
  })
}

/** The face of a sun, with grains that boil and spots, and the crown around it on a card that always faces the player. */
export function makeSun(time: { value: number }, radius: number): THREE.Group {
  const ball = new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 32), new THREE.ShaderMaterial({
    uniforms: { time }, toneMapped: false,
    vertexShader: 'varying vec3 vP; varying vec3 vN; varying vec3 vV; void main(){ vP=normalize(position); vec4 mv=modelViewMatrix*vec4(position,1.); vN=normalMatrix*normal; vV=-mv.xyz; gl_Position=projectionMatrix*mv; }',
    fragmentShader: `uniform float time; varying vec3 vP; varying vec3 vN; varying vec3 vV; ${NOISE}
      void main(){ float m=max(dot(normalize(vN),normalize(vV)),0.), g=fbm(vP*9.+fbm(vP*14.+time*.05)*1.4+time*.02), spot=smoothstep(.62,.72,fbm(vP*2.6+4.));
        vec3 c=mix(vec3(1.,.28,.04),vec3(1.,.78,.4),smoothstep(.25,.7,g))*(.5+1.*pow(m,.6)); gl_FragColor=vec4(c*c*(1.-spot*.7)*1.5,1.); }`,
  }))
  const crown = new THREE.Mesh(new THREE.PlaneGeometry(radius * 7, radius * 7), new THREE.ShaderMaterial({
    uniforms: { time }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
    vertexShader: 'varying vec2 vU; void main(){ vU=(uv-.5)*7.; vec4 mv=modelViewMatrix*vec4(0.,0.,0.,1.); mv.xy+=position.xy; gl_Position=projectionMatrix*mv; }',
    fragmentShader: `uniform float time; varying vec2 vU; ${NOISE}
      void main(){ float r=length(vU); vec2 d=vU/max(r,.001); float ray=fbm(vec3(d*3.2,time*.05-r*.35)), k=smoothstep(3.5,1.,r); gl_FragColor=vec4(vec3(1.,.5,.16)*k*k*k*(.18+ray*ray*1.5)*step(.9,r),1.); }`,
  }))
  const g = new THREE.Group()
  g.add(ball, crown)
  return g
}
