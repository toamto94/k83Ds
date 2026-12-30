// Every sound is synthesised, so there are no audio files to load or license.
import type * as THREE from 'three'
import type { Hum } from './ship/cell'

interface Voice { gain: GainNode; pan: PannerNode; src: AudioBufferSourceNode; hum: Hum | null }
/** The quiet background of a place: two notes and a breath of air. */
export interface Mood { notes: number[]; wave: 'sine' | 'triangle' | 'sawtooth'; air: number; level: number }
const VOICES = 7

export class Sound {
  private ctx: AudioContext | null = null
  private out!: GainNode
  private wet!: GainNode
  private noise!: AudioBuffer
  private loops!: Record<Hum['kind'], AudioBuffer>
  private voices: Voice[] = []
  private volume = 0.7
  private alarmAt = 0
  private mood: Mood | null = null
  private pad: { gain: GainNode; stop: () => void } | null = null

  start() {
    if (this.ctx) { void this.ctx.resume(); return }
    const c = (this.ctx = new AudioContext())
    this.out = new GainNode(c, { gain: this.volume })
    this.out.connect(new DynamicsCompressorNode(c, { threshold: -16, ratio: 5 })).connect(c.destination)
    this.noise = buffer(c, 3, () => Math.random() * 2 - 1)
    // the echo of a steel room
    const verb = new ConvolverNode(c, { buffer: buffer(c, 1.9, t => (Math.random() * 2 - 1) * Math.pow(1 - t / 1.9, 3.2), 2) })
    this.wet = new GainNode(c, { gain: 0.32 })
    this.wet.connect(verb).connect(this.out)
    this.loops = { engine: turbine(c, 58, 0.5, 0), broken: turbine(c, 41, 0.9, 1), generator: turbine(c, 46, 0.75, 0), reactor: turbine(c, 33, 0.55, 0) }
    this.ambience()
    for (let i = 0; i < VOICES; i++) {
      const gain = new GainNode(c, { gain: 0 }), pan = new PannerNode(c, { panningModel: 'equalpower', distanceModel: 'inverse', refDistance: 1.4, rolloffFactor: 1.7 })
      gain.connect(pan).connect(this.out)
      pan.connect(this.wet)
      this.voices.push({ gain, pan, src: new AudioBufferSourceNode(c), hum: null })
    }
  }
  setVolume(v: number) { this.volume = v; if (this.ctx) this.out.gain.setTargetAtTime(v, this.ctx.currentTime, 0.05) }
  suspend() { void this.ctx?.suspend() }

  private ambience() {
    const c = this.ctx!
    const air = new AudioBufferSourceNode(c, { buffer: this.noise, loop: true })
    air.connect(new BiquadFilterNode(c, { type: 'lowpass', frequency: 210, Q: 0.4 })).connect(new GainNode(c, { gain: 0.11 })).connect(this.out)
    air.start()
    for (const [f, g] of [[36.7, 0.05], [55.1, 0.028], [73.6, 0.014], [110.3, 0.006]]) {
      const o = new OscillatorNode(c, { frequency: f }), a = new GainNode(c, { gain: g }), l = new OscillatorNode(c, { frequency: 0.05 + Math.random() * 0.08 })
      l.connect(new GainNode(c, { gain: g * 0.5 })).connect(a.gain)
      o.connect(a).connect(this.out)
      o.start()
      l.start()
    }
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
      const o = new OscillatorNode(c, { type: m.wave, frequency: f, detune: cents }), g = new GainNode(c, { gain: 0.022 }), l = new OscillatorNode(c, { frequency: 0.06 + i * 0.04 + Math.random() * 0.05 }), a = new GainNode(c, { gain: 0.016 })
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
    const dist = (h: Hum) => Math.hypot(h.pos.x - e[12], h.pos.y - e[13], h.pos.z - e[14]) / (h.kind === 'engine' ? 1 : 2.2)
    const near = hums.map(h => ({ h, d: dist(h) })).filter(x => x.d < 16).sort((a, b) => a.d - b.d).slice(0, VOICES).map(x => x.h)
    for (const v of this.voices) if (v.hum && !near.includes(v.hum)) { v.gain.gain.setTargetAtTime(0, t, 0.12); v.src.stop(t + 0.6); v.hum = null }
    for (const h of near) {
      let v = this.voices.find(x => x.hum === h)
      if (!v) {
        v = this.voices.find(x => !x.hum)
        if (!v) continue
        v.hum = h
        v.src = new AudioBufferSourceNode(c, { buffer: this.loops[h.kind], loop: true })
        v.src.connect(v.gain)
        v.src.start(0, Math.random() * 2)
        v.pan.positionX.value = h.pos.x
        v.pan.positionY.value = h.pos.y
        v.pan.positionZ.value = h.pos.z
      }
      v.gain.gain.setTargetAtTime(h.level() * { engine: 0.5, broken: 0.75, generator: 0.85, reactor: 1.3 }[h.kind], t, 0.25)
      v.src.playbackRate.setTargetAtTime(h.pitch(), t, 0.3)
    }
  }

  private burst(type: BiquadFilterType, from: number, to: number, len: number, gain: number, q = 1, wet = 0.6) {
    const c = this.ctx
    if (!c || c.state !== 'running') return
    const t = c.currentTime, s = new AudioBufferSourceNode(c, { buffer: this.noise, loop: true }), f = new BiquadFilterNode(c, { type, frequency: from, Q: q }), g = new GainNode(c, { gain: 0 })
    f.frequency.exponentialRampToValueAtTime(to, t + len)
    g.gain.linearRampToValueAtTime(gain, t + Math.min(0.03, len * 0.2))
    g.gain.exponentialRampToValueAtTime(0.0001, t + len)
    s.connect(f).connect(g).connect(this.out)
    g.connect(new GainNode(c, { gain: wet })).connect(this.wet)
    s.start(t, Math.random() * 2)
    s.stop(t + len + 0.05)
  }
  private tone(f0: number, f1: number, len: number, gain: number, type: OscillatorType = 'sine', delay = 0) {
    const c = this.ctx
    if (!c || c.state !== 'running') return
    const t = c.currentTime + delay, o = new OscillatorNode(c, { type, frequency: f0 }), g = new GainNode(c, { gain: 0 })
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
  step(run: boolean) {
    const k = run ? 1.35 : 1
    this.tone(95 + Math.random() * 20, 46, 0.11, 0.17 * k)
    this.burst('bandpass', 1500 + Math.random() * 700, 600, 0.09, 0.09 * k, 1.4, 0.9)
    this.tone(410 + Math.random() * 160, 380, 0.16, 0.012 * k, 'triangle')
  }
  jump() { this.burst('bandpass', 700, 1500, 0.14, 0.05, 0.8); this.tone(120, 170, 0.1, 0.05) }
  bounce() { this.tone(150, 520, 0.32, 0.16, 'triangle'); this.burst('bandpass', 500, 1900, 0.25, 0.05, 0.9) }
  /** The two beats of platforms that take turns. */
  beat(which: number) { this.tone(which ? 330 : 247, which ? 330 : 247, 0.16, 0.07, 'triangle'); this.burst('highpass', 5200, 7000, 0.04, 0.03) }
  checkpoint() { for (const [i, f] of [523, 784].entries()) this.tone(f, f, 0.5, 0.08, 'triangle', i * 0.1) }
  finish() { for (const [i, f] of [392, 523, 659, 784, 1047].entries()) this.tone(f, f, 0.9, 0.08, 'triangle', i * 0.11) }
  /** `hard` is 0 to 1. */
  land(hard: number) { this.tone(105, 38, 0.18, 0.12 + hard * 0.25); this.burst('lowpass', 900, 250, 0.16, 0.08 + hard * 0.16) }
  fall() { this.burst('bandpass', 1600, 260, 0.9, 0.2, 0.8); this.tone(420, 90, 0.8, 0.05) }
  door(opening: boolean) {
    this.burst('bandpass', opening ? 500 : 1700, opening ? 2300 : 420, 0.42, 0.2, 0.9)
    this.tone(opening ? 62 : 84, opening ? 96 : 52, 0.4, 0.11, 'triangle')
    if (!opening) this.tone(90, 42, 0.16, 0.24, 'sine', 0.38)
  }
  click() { this.tone(980, 1240, 0.07, 0.045) }
  open() { this.tone(620, 930, 0.1, 0.05); this.tone(930, 1240, 0.13, 0.04, 'sine', 0.07) }
  liftStart() { this.tone(52, 104, 1.6, 0.16, 'sawtooth'); this.burst('lowpass', 200, 700, 1.4, 0.16) }
  liftStop() { this.tone(110, 40, 0.5, 0.26); this.tone(784, 784, 0.5, 0.05, 'sine', 0.25); this.tone(1046, 1046, 0.8, 0.05, 'sine', 0.45) }
  /** A pod just broke somewhere. */
  alarm() {
    const now = performance.now()
    if (now - this.alarmAt < 8000) return
    this.alarmAt = now
    for (let i = 0; i < 3; i++) { this.tone(660, 640, 0.24, 0.05, 'square', i * 0.5); this.tone(495, 480, 0.24, 0.05, 'square', i * 0.5 + 0.24) }
  }
}

function buffer(c: AudioContext, seconds: number, fn: (t: number) => number, channels = 1) {
  const b = c.createBuffer(channels, Math.floor(seconds * c.sampleRate), c.sampleRate)
  for (let k = 0; k < channels; k++) { const d = b.getChannelData(k); for (let i = 0; i < d.length; i++) d[i] = fn(i / c.sampleRate) }
  return b
}

/** Four seconds of a running machine that loop without a seam: partials with whole cycles, plus filtered noise. */
function turbine(c: AudioContext, base: number, rough: number, stutter: number) {
  const len = 4, n = len * c.sampleRate, out = c.createBuffer(1, n, c.sampleRate), d = out.getChannelData(0)
  const parts = [1, 2, 3, 4.5, 6, 9, 13.5].map((m, i) => ({ f: Math.round(base * m * len) / len, a: [0.5, 0.32, 0.2, 0.12, 0.07, 0.035, 0.02][i], p: Math.random() * 6.28 }))
  const grit = new Float32Array(n)
  let lp = 0
  for (let pass = 0; pass < 2; pass++) for (let i = 0; i < n; i++) { if (!pass) d[i] = Math.random() * 2 - 1; lp += (d[i] - lp) * 0.06; grit[i] = lp }
  for (let i = 0; i < n; i++) {
    const t = i / c.sampleRate
    let s = 0
    for (const p of parts) s += Math.sin(t * p.f * 6.28318 + p.p) * p.a
    s = s * 0.5 * (1 + 0.12 * Math.sin(t * 6.28318 * 3)) + grit[i] * rough * 1.4
    if (stutter) {
      const a = Math.sin(t * 6.28318 * 2.25) * Math.sin(t * 6.28318 * 0.75 + 1)
      s = s * (a > 0 ? 1.2 : 0.18) + (Math.random() < 0.0011 ? (Math.random() * 2 - 1) * 2.4 : 0)
    }
    d[i] = s * 0.36
  }
  return out
}
