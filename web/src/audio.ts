// Every sound is synthesised, so there are no audio files to load or license.
import type * as THREE from 'three'
import type { VibeName } from './plan/ship'
import type { Hum } from './ship/cell'
import { BAR, bar, type Note, SONGS } from './sound/score'
import { bell, clunk, echo, groan, landing, motor, type Motor, step, type Surface } from './sound/synth'

interface Voice { gain: GainNode; pan: PannerNode; src: AudioBufferSourceNode; hum: Hum | null }
/** The quiet background of a place: two notes and a breath of air. */
export interface Mood { notes: number[]; wave: 'sine' | 'triangle' | 'sawtooth'; air: number; level: number }
/** How a place echoes. */
export type Space = 'cabin' | 'hall' | 'shaft'
const SPACES: Record<Space, { seconds: number; size: number; dark: number; wet: number }> = {
  cabin: { seconds: 0.8, size: 3.5, dark: 0.45, wet: 0.35 }, hall: { seconds: 2, size: 9, dark: 0.6, wet: 0.42 }, shaft: { seconds: 3.8, size: 17, dark: 0.5, wet: 0.62 },
}
const VOICES = 8, STEPS = 5
const MOTOR_LEVEL: Record<Motor, number> = { engine: 0.5, broken: 0.75, generator: 0.85, reactor: 1.3, crane: 0.7 }
interface Shot { at?: THREE.Vector3; gain?: number; rate?: number; wet?: number; delay?: number }

export class Sound {
  private ctx: AudioContext | null = null
  private out!: GainNode
  private wet!: GainNode
  private tune!: GainNode
  private far!: GainNode
  private bus: GainNode | null = null
  private noise!: AudioBuffer
  private motors!: Record<Motor, AudioBuffer>
  private made = new Map<string, AudioBuffer>()
  private rooms: { verb: ConvolverNode; gain: GainNode }[] = []
  private space: Space | null = null
  private rush!: { gain: GainNode; tone: BiquadFilterNode }
  private voices: Voice[] = []
  private volume = 0.7
  private music = 0.5
  private alarmAt = 0
  private groanAt = 0
  private lastStep = -1
  private mood: Mood | null = null
  private pad: { gain: GainNode; stop: () => void } | null = null
  private song: VibeName | null = null
  private drive = 0
  private count = 0
  private nextBar = 0

  start() {
    if (this.ctx) { void this.ctx.resume(); return }
    const c = (this.ctx = new AudioContext())
    this.out = new GainNode(c, { gain: this.volume })
    // Below 30 Hz speakers only waste power.
    this.out.connect(new BiquadFilterNode(c, { type: 'highpass', frequency: 30, Q: 0.5 })).connect(new DynamicsCompressorNode(c, { threshold: -12, ratio: 6, attack: 0.004, release: 0.2 })).connect(c.destination)
    this.noise = this.buffer(Float32Array.from({ length: c.sampleRate * 3 }, () => Math.random() * 2 - 1))
    this.wet = new GainNode(c)
    // Two echoes, so that one place can fade into the next.
    for (let i = 0; i < 2; i++) {
      const verb = new ConvolverNode(c), gain = new GainNode(c, { gain: 0 })
      this.wet.connect(verb).connect(gain).connect(this.out)
      this.rooms.push({ verb, gain })
    }
    this.tune = new GainNode(c, { gain: this.music * 1.3 })
    // The thump of a step lies below 100 Hz and its body around 250 Hz. The music makes room there.
    const clear = new BiquadFilterNode(c, { type: 'peaking', frequency: 250, Q: 0.7, gain: -7 })
    this.tune.connect(new BiquadFilterNode(c, { type: 'highpass', frequency: 62, Q: 0.5 })).connect(clear).connect(this.out)
    // Its own space, far larger than any room: an echo that wanders from side to side, and a long tail.
    const far = new ConvolverNode(c, { buffer: this.buffer(echo(c.sampleRate, 6.5, 40, 0.35, 0), echo(c.sampleRate, 6.5, 40, 0.35, 1)) })
    this.far = new GainNode(c)
    const back = new GainNode(c, { gain: 0.5 }), left = new DelayNode(c, { delayTime: BAR * 0.375 }), right = new DelayNode(c, { delayTime: BAR * 0.375 })
    this.far.connect(far).connect(new GainNode(c, { gain: 0.9 })).connect(this.tune)
    this.far.connect(left).connect(new BiquadFilterNode(c, { type: 'lowpass', frequency: 1500 })).connect(right).connect(back).connect(left)
    left.connect(new StereoPannerNode(c, { pan: -0.7 })).connect(new GainNode(c, { gain: 0.4 })).connect(this.tune)
    right.connect(new StereoPannerNode(c, { pan: 0.7 })).connect(new GainNode(c, { gain: 0.4 })).connect(this.tune)
    this.motors = Object.fromEntries((Object.keys(MOTOR_LEVEL) as Motor[]).map(k => [k, this.buffer(motor(c.sampleRate, k))])) as Record<Motor, AudioBuffer>
    this.ambience()
    for (let i = 0; i < VOICES; i++) {
      const gain = new GainNode(c, { gain: 0 }), pan = new PannerNode(c, { panningModel: 'equalpower', distanceModel: 'inverse', refDistance: 1.4, rolloffFactor: 1.7 })
      gain.connect(pan).connect(this.out)
      pan.connect(new GainNode(c, { gain: 0.5 })).connect(this.wet)
      this.voices.push({ gain, pan, src: new AudioBufferSourceNode(c), hum: null })
    }
    this.groanAt = c.currentTime + 12
    this.setSpace(this.space ?? 'hall', true)
  }
  setVolume(v: number, music: number) {
    this.volume = v
    this.music = music
    if (!this.ctx) return
    this.out.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05)
    this.tune.gain.setTargetAtTime(music * 1.3, this.ctx.currentTime, 0.05)
  }
  suspend() { void this.ctx?.suspend() }

  private buffer(...channels: Float32Array[]) {
    const c = this.ctx!, b = c.createBuffer(channels.length, channels[0].length, c.sampleRate)
    channels.forEach((d, i) => b.copyToChannel(d as Float32Array<ArrayBuffer>, i))
    return b
  }
  /** Computed when first needed, then kept. */
  private take(key: string, make: (rate: number) => Float32Array) {
    let b = this.made.get(key)
    if (!b) this.made.set(key, (b = this.buffer(make(this.ctx!.sampleRate))))
    return b
  }

  private ambience() {
    const c = this.ctx!
    const air = new AudioBufferSourceNode(c, { buffer: this.noise, loop: true })
    air.connect(new BiquadFilterNode(c, { type: 'lowpass', frequency: 210, Q: 0.4 })).connect(new GainNode(c, { gain: 0.1 })).connect(this.out)
    air.start()
    for (const [f, g] of [[36.7, 0.018], [55.1, 0.016], [73.6, 0.012], [110.3, 0.006]]) {
      const o = new OscillatorNode(c, { frequency: f }), a = new GainNode(c, { gain: g }), l = new OscillatorNode(c, { frequency: 0.05 + Math.random() * 0.08 })
      l.connect(new GainNode(c, { gain: g * 0.5 })).connect(a.gain)
      o.connect(a).connect(this.out)
      o.start()
      l.start()
    }
    // Air that rushes past the ears in a jump or a fall.
    const wind = new AudioBufferSourceNode(c, { buffer: this.noise, loop: true })
    this.rush = { gain: new GainNode(c, { gain: 0 }), tone: new BiquadFilterNode(c, { type: 'bandpass', frequency: 400, Q: 0.6 }) }
    wind.connect(this.rush.tone).connect(this.rush.gain).connect(this.out)
    wind.start(0, 1)
  }

  // ---------------------------------------------------------------- places

  /** Changes the echo. */
  setSpace(s: Space, now = false) {
    if (s === this.space && !now) return
    this.space = s
    const c = this.ctx
    if (!c) return
    const p = SPACES[s], [next, last] = [this.rooms[1], this.rooms[0]]
    this.rooms = [next, last]
    next.verb.buffer = this.echoOf(s)
    next.gain.gain.setTargetAtTime(p.wet, c.currentTime, now ? 0.01 : 0.25)
    last.gain.gain.setTargetAtTime(0, c.currentTime, 0.25)
  }
  private echoes = new Map<Space, AudioBuffer>()
  private echoOf(s: Space) {
    let b = this.echoes.get(s)
    const p = SPACES[s], rate = this.ctx!.sampleRate
    if (!b) this.echoes.set(s, (b = this.buffer(echo(rate, p.seconds, p.size, p.dark, 0), echo(rate, p.seconds, p.size, p.dark, 1))))
    return b
  }

  /** Fades from the background of one place to that of the next. */
  setMood(m: Mood | null) {
    const c = this.ctx
    if (!c || c.state !== 'running' || m === this.mood) return
    this.mood = m
    if (this.pad) { this.pad.gain.gain.setTargetAtTime(0, c.currentTime, 0.7); this.pad.stop(); this.pad = null }
    if (!m) return
    const gain = new GainNode(c, { gain: 0 }), soft = new BiquadFilterNode(c, { type: 'lowpass', frequency: 420 }), src: AudioScheduledSourceNode[] = []
    gain.connect(this.out)
    gain.connect(this.wet)
    soft.connect(gain)
    for (const [i, f] of m.notes.entries()) for (const cents of [-6, 5]) {
      const o = new OscillatorNode(c, { type: m.wave, frequency: f, detune: cents }), g = new GainNode(c, { gain: 0.014 }), l = new OscillatorNode(c, { frequency: 0.06 + i * 0.04 + Math.random() * 0.05 }), a = new GainNode(c, { gain: 0.01 })
      l.connect(a).connect(g.gain)
      o.connect(g).connect(soft)
      src.push(o, l)
    }
    const air = new AudioBufferSourceNode(c, { buffer: this.noise, loop: true })
    air.connect(new BiquadFilterNode(c, { type: 'bandpass', frequency: m.air, Q: 0.7 })).connect(new GainNode(c, { gain: 0.05 })).connect(gain)
    src.push(air)
    for (const s of src) s.start()
    gain.gain.setTargetAtTime(m.level, c.currentTime, 1.2)
    this.pad = { gain, stop: () => { for (const s of src) s.stop(c.currentTime + 4); setTimeout(() => gain.disconnect(), 5000) } }
  }

  // ---------------------------------------------------------------- music

  /** Chooses the music. `drive` is 1 on a course and 0 elsewhere. */
  setSong(name: VibeName, drive: number) {
    if (name !== this.song) {
      this.song = name
      this.count = 0
      // What still sounds from the last place sinks away.
      const old = this.bus
      if (old) { old.gain.setTargetAtTime(0, this.ctx!.currentTime, 1.6); setTimeout(() => old.disconnect(), 12000) }
      this.bus = null
    }
    this.drive = drive
  }
  private play() {
    const c = this.ctx!, t = c.currentTime
    if (!this.song || this.music < 0.01) return
    if (this.nextBar < t - 0.2) this.nextBar = t + 0.1
    if (t < this.nextBar - 0.25) return
    for (const n of bar(this.song, this.count, this.drive)) this.note(n, Math.max(t, this.nextBar + n.at), SONGS[this.song].bright)
    this.count++
    this.nextBar += BAR
  }
  private note(n: Note, t: number, bright: number) {
    const c = this.ctx!, f = 440 * Math.pow(2, (n.pitch - 69) / 12), g = new GainNode(c, { gain: 0 }), end = t + n.len
    if (!this.bus) { this.bus = new GainNode(c); this.bus.connect(this.tune); this.bus.connect(this.far) }
    /** Up, then down, both without a corner that could be heard as a beat. */
    const swell = (top: number, rise: number) => {
      const up = Float32Array.from({ length: 33 }, (_, i) => top * (0.5 - 0.5 * Math.cos((i / 32) * Math.PI))), down = Float32Array.from(up).reverse()
      g.gain.setValueCurveAtTime(up, t, n.len * rise)
      g.gain.setValueCurveAtTime(down, t + n.len * rise + 0.001, n.len * (1 - rise) - 0.002)
    }
    const osc = (type: OscillatorType, frequency: number, detune: number, to: AudioNode) => { const o = new OscillatorNode(c, { type, frequency, detune }); o.connect(to); o.start(t); o.stop(end); return o }
    const slow = (hz: number, depth: number, to: AudioParam) => { const d = new GainNode(c, { gain: depth }); d.connect(to); osc('sine', hz, 0, d) }
    g.connect(this.bus)
    if (n.voice === 'glass') { // two tones that beat against each other, with a faint overtone
      swell(n.loud * 0.05, 0.22)
      for (const cents of [-5, 4]) slow(0.13 + Math.random() * 0.1, 5, osc('sine', f, cents, g).detune)
      const over = new GainNode(c, { gain: 0.05 + bright * 0.16 })
      over.connect(g)
      osc('sine', f * 3.003, 0, over)
      return
    }
    if (n.voice === 'choir') { // a voice without words: three resonances of an open "ah"
      swell(n.loud * 0.07, 0.45)
      const mouth = new GainNode(c)
      for (const [hz, a] of [[620, 1], [1080, 0.5], [2500, 0.12 + bright * 0.1]]) mouth.connect(new BiquadFilterNode(c, { type: 'bandpass', frequency: hz, Q: 7 })).connect(new GainNode(c, { gain: a })).connect(g)
      for (const cents of [-11, 2, 9]) slow(4.1 + Math.random(), 7, osc('sawtooth', f, cents, mouth).detune)
      return
    }
    const low = n.voice === 'throb', soft = new BiquadFilterNode(c, { type: 'lowpass', frequency: low ? 340 : 230 + bright * 260, Q: 1.5 })
    soft.connect(g)
    swell(n.loud * (low ? 0.07 : 0.04), low ? 0.5 : 0.4)
    if (!low) slow(0.07, 90 + bright * 120, soft.frequency) // the light in it moves
    for (const cents of [-6, 5]) osc('sawtooth', f, cents, soft)
  }

  // ---------------------------------------------------------------- every frame

  /** Gives the few voices to the closest machines. */
  update(camera: THREE.Camera, hums: Hum[]) {
    const c = this.ctx
    if (!c || c.state !== 'running') return
    const e = camera.matrixWorld.elements, L = c.listener, t = c.currentTime
    if (L.positionX) {
      const v: [AudioParam, number][] = [[L.positionX, e[12]], [L.positionY, e[13]], [L.positionZ, e[14]], [L.forwardX, -e[8]], [L.forwardY, -e[9]], [L.forwardZ, -e[10]], [L.upX, e[4]], [L.upY, e[5]], [L.upZ, e[6]]]
      for (const [p, x] of v) p.setTargetAtTime(x, t, 0.02)
    } else {
      L.setPosition(e[12], e[13], e[14])
      L.setOrientation(-e[8], -e[9], -e[10], e[4], e[5], e[6])
    }
    const dist = (h: Hum) => Math.hypot(h.pos.x - e[12], h.pos.y - e[13], h.pos.z - e[14]) / (h.kind === 'engine' || h.kind === 'broken' ? 1 : 2.2)
    const near = hums.map(h => ({ h, d: dist(h) })).filter(x => x.d < 16).sort((a, b) => a.d - b.d).slice(0, VOICES).map(x => x.h)
    for (const v of this.voices) if (v.hum && !near.includes(v.hum)) { v.gain.gain.setTargetAtTime(0, t, 0.12); v.src.stop(t + 0.6); v.hum = null }
    for (const h of near) {
      let v = this.voices.find(x => x.hum === h)
      const fresh = !v
      if (!v) {
        v = this.voices.find(x => !x.hum)
        if (!v) continue
        v.hum = h
        v.src = new AudioBufferSourceNode(c, { buffer: this.motors[h.kind], loop: true })
        v.src.connect(v.gain)
        v.src.start(0, Math.random() * 2)
      }
      for (const [p, x] of [[v.pan.positionX, h.pos.x], [v.pan.positionY, h.pos.y], [v.pan.positionZ, h.pos.z]] as const) if (fresh) p.setValueAtTime(x, t); else if (Math.abs(p.value - x) > 0.01) p.setTargetAtTime(x, t, 0.03)
      v.gain.gain.setTargetAtTime(h.level() * MOTOR_LEVEL[h.kind], t, h.kind === 'crane' ? 0.08 : 0.25)
      v.src.playbackRate.setTargetAtTime(h.pitch(), t, h.kind === 'crane' ? 0.1 : 0.3)
    }
    this.play()
    if (t > this.groanAt) { // the hull works, far away and never twice in the same place
      this.groanAt = t + (this.space === 'shaft' ? 9 : 22) * (0.7 + Math.random())
      const a = Math.random() * 6.283, k = Math.floor(Math.random() * 4)
      this.shot(this.take(`groan ${k}`, r => groan(r, k)), { at: { x: e[12] + Math.cos(a) * 9, y: e[13] + 4, z: e[14] + Math.sin(a) * 9 } as THREE.Vector3, gain: this.space === 'shaft' ? 1.1 : 0.6, rate: 0.8 + Math.random() * 0.5, wet: 2.2 })
    }
  }
  /** `speed` in metres a second; the air is only heard off the ground. */
  motion(speed: number, flying: boolean) {
    const c = this.ctx
    if (!c || c.state !== 'running') return
    const k = flying ? Math.min(1, speed / 14) : 0
    this.rush.gain.gain.setTargetAtTime(k * k * 0.5, c.currentTime, flying ? 0.12 : 0.05)
    this.rush.tone.frequency.setTargetAtTime(280 + k * 900, c.currentTime, 0.1)
  }

  // ---------------------------------------------------------------- single sounds

  private shot(b: AudioBuffer, o: Shot = {}) {
    const c = this.ctx!, t = c.currentTime + (o.delay ?? 0), s = new AudioBufferSourceNode(c, { buffer: b, playbackRate: o.rate ?? 1 }), g = new GainNode(c, { gain: o.gain ?? 1 })
    let end: AudioNode = s.connect(g)
    if (o.at) end = end.connect(new PannerNode(c, { panningModel: 'equalpower', distanceModel: 'inverse', refDistance: 2.2, rolloffFactor: 1.2, positionX: o.at.x, positionY: o.at.y, positionZ: o.at.z }))
    end.connect(this.out)
    end.connect(new GainNode(c, { gain: o.wet ?? 0.8 })).connect(this.wet)
    s.start(t)
  }
  private get on() { return this.ctx?.state === 'running' }
  private burst(type: BiquadFilterType, from: number, to: number, len: number, gain: number, q = 1, wet = 0.6, at?: THREE.Vector3, delay = 0) {
    if (!this.on) return
    const c = this.ctx!, t = c.currentTime + delay, s = new AudioBufferSourceNode(c, { buffer: this.noise, loop: true }), f = new BiquadFilterNode(c, { type, frequency: from, Q: q }), g = new GainNode(c, { gain: 0 })
    f.frequency.setValueAtTime(from, t)
    f.frequency.exponentialRampToValueAtTime(to, t + len)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(gain, t + Math.min(0.03, len * 0.2))
    g.gain.exponentialRampToValueAtTime(0.0001, t + len)
    let end: AudioNode = s.connect(f).connect(g)
    if (at) end = end.connect(new PannerNode(c, { panningModel: 'equalpower', distanceModel: 'inverse', refDistance: 2.2, rolloffFactor: 1.2, positionX: at.x, positionY: at.y, positionZ: at.z }))
    end.connect(this.out)
    end.connect(new GainNode(c, { gain: wet })).connect(this.wet)
    s.start(t, Math.random() * 2)
    s.stop(t + len + 0.05)
  }
  private tone(f0: number, f1: number, len: number, gain: number, type: OscillatorType = 'sine', delay = 0) {
    if (!this.on) return
    const c = this.ctx!, t = c.currentTime + delay, o = new OscillatorNode(c, { type, frequency: f0 }), g = new GainNode(c, { gain: 0 })
    o.frequency.setValueAtTime(f0, t)
    o.frequency.exponentialRampToValueAtTime(f1, t + len)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(gain, t + 0.012)
    g.gain.exponentialRampToValueAtTime(0.0001, t + len)
    o.connect(g).connect(this.out)
    g.connect(this.wet)
    o.start(t)
    o.stop(t + len + 0.05)
  }
  /** Bells in the key of the place. */
  private ring(steps: number[], every: number, gain: number) {
    if (!this.on) return
    const root = SONGS[this.song ?? 'hangar'].root, b = this.take('bell', bell)
    steps.forEach((s, i) => this.shot(b, { rate: Math.pow(2, (root - 57 + (root < 54 ? 24 : 12) + s) / 12), gain, delay: i * every, wet: 0.7 }))
  }

  step(run: boolean, on: Surface) {
    if (!this.on) return
    let v = Math.floor(Math.random() * STEPS)
    if (v === this.lastStep) v = (v + 1) % STEPS
    this.lastStep = v
    this.shot(this.take(`step ${on} ${v}`, r => step(r, on, v)), { gain: (run ? 0.62 : 0.42) * (0.85 + Math.random() * 0.3), rate: 0.93 + Math.random() * 0.14 })
  }
  jump() { this.burst('bandpass', 500, 1300, 0.16, 0.07, 0.8); this.burst('lowpass', 500, 160, 0.09, 0.14) }
  bounce() { this.tone(110, 440, 0.34, 0.2, 'triangle'); this.tone(112, 446, 0.4, 0.08, 'sine', 0.05); this.burst('bandpass', 500, 1900, 0.3, 0.07, 0.9) }
  /** A launcher fires. */
  launch() { this.tone(70, 300, 0.5, 0.26, 'triangle'); this.burst('lowpass', 180, 90, 0.35, 0.5); this.burst('bandpass', 400, 2600, 0.9, 0.16, 0.7) }
  /** A column of air takes hold. */
  lift() { this.burst('bandpass', 320, 1500, 1.4, 0.2, 0.6); this.tone(98, 196, 1, 0.05) }
  /** A stone starts to give way. */
  crack() { this.burst('bandpass', 900, 300, 0.12, 0.3, 1.4); this.burst('lowpass', 420, 120, 0.7, 0.24, 0.7) }
  /** Tiles changed places. This is also where the music on such a course gets its time from. */
  beat(which: number) {
    if (!this.on) return
    this.tone(which ? 440 : 293.7, which ? 440 : 293.7, 0.16, 0.05, 'triangle')
    this.burst('highpass', 5200, 7000, 0.04, 0.03)
    const t = this.ctx!.currentTime
    // Moves the next bar to the closest change of the tiles.
    this.nextBar -= this.nextBar - t - Math.round((this.nextBar - t) / BAR) * BAR
  }
  checkpoint() { this.ring([0, 7, 12], 0.09, 0.3) }
  finish() { this.ring([0, 3, 7, 12, 15, 19], 0.1, 0.28); this.ring([0, 7, 12], 0, 0.12) }
  /** `hard` is 0 to 1. */
  land(hard: number, on: Surface) { if (this.on) this.shot(this.take(`land ${on}`, r => landing(r, on)), { gain: 0.25 + hard * 0.6, rate: 1.12 - hard * 0.2 + Math.random() * 0.06, wet: 0.7 + hard }) }
  fall() { this.burst('bandpass', 1600, 260, 0.9, 0.2, 0.8); this.tone(300, 70, 0.8, 0.05) }
  door(opening: boolean, at: THREE.Vector3) {
    if (!this.on) return
    const p = { x: at.x, y: at.y + 1.2, z: at.z } as THREE.Vector3, bolt = this.take('bolt', r => clunk(r, false)), slam = this.take('slam', r => clunk(r, true))
    if (opening) {
      this.shot(bolt, { at: p, gain: 0.6 })
      this.burst('highpass', 2600, 5200, 0.34, 0.16, 0.5, 0.6, p, 0.06) // air escapes
      this.burst('bandpass', 260, 620, 0.42, 0.34, 2.5, 0.6, p, 0.08) // the leaves roll
      this.shot(slam, { at: p, gain: 0.32, rate: 1.35, delay: 0.42 })
    } else {
      this.burst('bandpass', 620, 260, 0.4, 0.34, 2.5, 0.6, p)
      this.shot(slam, { at: p, gain: 0.75, delay: 0.34 })
      this.shot(bolt, { at: p, gain: 0.45, rate: 0.85, delay: 0.42 })
    }
  }
  click() { this.tone(980, 1240, 0.07, 0.045) }
  open() { this.tone(620, 930, 0.1, 0.05); this.tone(930, 1240, 0.13, 0.04, 'sine', 0.07) }
  liftStart() {
    if (!this.on) return
    this.shot(this.take('bolt', r => clunk(r, false)), { gain: 0.4 })
    this.tone(52, 104, 1.6, 0.1, 'sawtooth')
    this.burst('lowpass', 200, 700, 1.4, 0.16)
  }
  liftStop() {
    if (!this.on) return
    this.shot(this.take('slam', r => clunk(r, true)), { gain: 0.6 })
    this.ring([12, 7], 0.18, 0.25)
  }
  /** A pod just broke somewhere. */
  alarm() {
    const now = performance.now()
    if (now - this.alarmAt < 8000) return
    this.alarmAt = now
    for (let i = 0; i < 3; i++) { this.tone(660, 640, 0.24, 0.05, 'square', i * 0.5); this.tone(495, 480, 0.24, 0.05, 'square', i * 0.5 + 0.24) }
  }
}
