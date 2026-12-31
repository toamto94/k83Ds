import type { Action } from './actions'
import type { Card } from './describe'
import type { ShipPlan } from './plan/ship'
import { outline, shaftFrame } from './plan/path'
import { CORRIDOR_W, type Frame, LIFT, place, POWER, POWER_FRAME, TIERS, WALL } from './plan/ship'

type Child = Node | string | null | false | undefined
/** Builds an element. Text always goes in as text, never as HTML. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v as EventListener)
    else if (k in e && k !== 'list') (e as unknown as Record<string, unknown>)[k] = v
    else e.setAttribute(k, String(v))
  }
  e.append(...kids.filter((k): k is Node | string => !!k))
  return e
}
function svg(tag: string, attrs: Record<string, string | number>, ...kids: Child[]) {
  const e = document.createElementNS('http://www.w3.org/2000/svg', tag)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v))
  e.append(...kids.filter((k): k is Node | string => !!k))
  return e
}

export interface Settings { quality: 'auto' | 'low' | 'medium' | 'high' | 'ultra'; volume: number; music: number; sensitivity: number; fps: boolean; code: string }
export interface MapRoom { id: string; name: string; note: string; color: string }
export interface Handlers { play: () => void; travel: (id: string) => void; closeMap: () => void; closeSite: () => void; settings: (s: Settings) => void }

/** Breaks a long name at a dash, the way namespaces are written. */
function split(name: string, max: number): string[] {
  if (name.length <= max) return [name]
  const at = [...name].map((c, i) => (c === '-' ? i + 1 : 0)).filter(Boolean).sort((a, b) => Math.abs(a - name.length / 2) - Math.abs(b - name.length / 2))[0]
  return at ? [name.slice(0, at), name.slice(at)] : [name]
}

export class UI {
  private title = h('b'); private sub = h('span')
  private offline = h('div', { className: 'offline', hidden: true, role: 'status' }, 'Connection to the cluster lost, trying again')
  private dot = h('div', { className: 'dot' })
  private aimTitle = h('b'); private aimSub = h('span'); private aimKey = h('span')
  private aimClick = h('span'); private aimSite = h('div', { hidden: true }, h('kbd', {}, 'Click'), this.aimClick)
  private aim = h('div', { className: 'aim', hidden: true }, this.aimTitle, h('div', {}, this.aimSub), h('div', {}, h('kbd', {}, 'E'), this.aimKey), this.aimSite)
  private hintKey = h('kbd'); private hintText = h('span')
  private hint = h('div', { className: 'tip', hidden: true }, this.hintKey, this.hintText)
  private runTime = h('b'); private runNote = h('span')
  private run = h('div', { className: 'run', hidden: true }, this.runTime, this.runNote)
  private cheer = h('div', { className: 'cheer', role: 'status' })
  private card = h('aside', { className: 'card', hidden: true })
  private toasts = h('div', { className: 'toasts', role: 'status' })
  private hud = h('div', { hidden: true }, h('div', { className: 'place' }, this.title, this.sub), this.dot, this.aim, this.hint, this.run, this.cheer, this.card,
    h('div', { className: 'keys' }, h('span', {}, h('kbd', {}, 'M'), 'Map'), h('span', {}, h('kbd', {}, 'Space'), 'Jump'), h('span', {}, h('kbd', {}, 'C'), 'Creep'), h('span', {}, h('kbd', {}, 'Shift'), 'Run'), h('span', {}, h('kbd', {}, 'Esc'), 'Menu')))
  private go = h('button', { className: 'go', disabled: true, onclick: () => this.on.play() }, 'Reading the cluster…')
  private code = h('input', { id: 'code', type: 'text', autocomplete: 'off', spellcheck: false, oninput: () => this.push() })
  private codeRow = h('div', { className: 'opts', hidden: true }, h('label', { htmlFor: 'code' }, 'Access code'), this.code)
  private push: () => void
  private intro = h('p', {}, 'This ship is your Kubernetes cluster. Every room is a namespace and every engine is a pod.')
  private sheet: HTMLElement
  private map = h('section', { className: 'map', hidden: true })
  private site = h('header', { className: 'site', hidden: true })
  private fade = h('div', { className: 'fade' })

  private rate = h('div', { className: 'rate', hidden: true })
  constructor(root: HTMLElement, private on: Handlers, s: Settings) {
    const quality = h('select', { id: 'quality', onchange: () => push() }, ...(['auto', 'low', 'medium', 'high', 'ultra'] as const).map(q => h('option', { value: q, selected: q === s.quality }, { auto: 'Automatic', low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra' }[q])))
    const range = (id: string, value: number, min: number, max: number) => h('input', { id, type: 'range', min, max, step: 0.05, value, oninput: () => push() })
    const volume = range('volume', s.volume, 0, 1), music = range('music', s.music, 0, 1), fps = h('input', { id: 'fps', type: 'checkbox', checked: s.fps, onchange: () => push() }), sens = range('sens', s.sensitivity, 0.3, 2.5)
    this.code.value = s.code
    const push = this.push = () => this.on.settings({ quality: quality.value as Settings['quality'], volume: +volume.value, music: +music.value, sensitivity: +sens.value, fps: fps.checked, code: this.code.value.trim() })
    const key = (k: string, what: string) => [h('span', {}, ...k.split(' ').map(x => h('kbd', {}, x))), h('span', {}, what)]
    this.sheet = h('section', { className: 'sheet' }, h('div', {},
      h('h1', {}, 'k83Ds'), this.intro, this.go, this.codeRow,
      h('div', { className: 'controls' }, ...key('W A S D', 'Walk'), ...key('Mouse', 'Look around'), ...key('Space', 'Jump'), ...key('C', 'Hold to creep'), ...key('E', 'Inspect, use the lift'), ...key('1 2 3', 'Act on the engine you inspect, where allowed'), ...key('Click', 'Open the site on a big display'), ...key('R', 'Start a parkour course again'), ...key('M', 'Map and fast travel'), ...key('Shift', 'Run')),
      h('div', { className: 'opts' }, h('label', { htmlFor: 'quality' }, 'Graphics'), quality, h('label', { htmlFor: 'volume' }, 'Volume'), volume, h('label', { htmlFor: 'music' }, 'Music'), music, h('label', { htmlFor: 'sens' }, 'Mouse speed'), sens, h('label', { htmlFor: 'fps' }, 'Show frame rate'), fps)))
    root.append(this.hud, this.offline, this.toasts, this.sheet, this.map, this.site, this.fade, this.rate)
  }

  ready() { if (this.go.disabled) { this.go.disabled = false; this.go.textContent = 'Board the ship'; this.go.focus() } }
  setPlaying(on: boolean) {
    this.sheet.hidden = on
    this.hud.hidden = !on
    if (!on) { this.go.textContent = 'Continue'; this.intro.textContent = 'Paused. The cluster keeps running, and so does the ship.' }
  }
  /** The code is asked for only where the installation allows actions. */
  setActing(on: boolean) { this.codeRow.hidden = !on }
  setPlace(title: string, sub: string) { if (this.title.textContent !== title) this.title.textContent = title; if (this.sub.textContent !== sub) this.sub.textContent = sub }
  /** The small line with the frame rate, or null to hide it. */
  setRate(s: string | null) { this.rate.hidden = s === null; if (s !== null) this.rate.textContent = s }
  setOnline(on: boolean) { this.offline.hidden = on }
  setAim(a: { title: string; sub: string; color: string; action: string; click?: string } | null) {
    this.aim.hidden = !a
    if (!a) return
    this.aim.style.setProperty('--c', a.color)
    this.aimTitle.textContent = a.title
    this.aimSub.textContent = a.sub
    this.aimKey.textContent = a.action
    this.aimSite.hidden = !a.click
    this.aimClick.textContent = a.click ?? ''
  }
  setHint(a: { key: string; text: string } | null) {
    this.hint.hidden = !a
    if (a) { this.hintKey.textContent = a.key; this.hintText.textContent = a.text }
  }
  /** The clock of a parkour course. */
  setRun(a: { time: string; note: string } | null) {
    this.run.hidden = !a
    if (!a) return
    this.runTime.textContent = a.time
    if (this.runNote.textContent !== a.note) this.runNote.textContent = a.note
  }
  /** Large words in the middle for a moment. */
  shout(title: string, sub = '') {
    const e = h('div', {}, h('b', {}, title), h('span', {}, sub))
    this.cheer.replaceChildren(e)
    setTimeout(() => e.remove(), sub ? 5000 : 1800)
  }
  /** `asking` is the action that waits for a yes. */
  setCard(c: Card | null, actions: Action[] = [], asking: Action | null = null) {
    this.card.hidden = !c
    if (!c) return
    this.card.style.setProperty('--c', c.color)
    const parts: Child[] = [
      h('div', { className: 'kind' }, c.kind), h('h2', {}, c.title), h('div', { className: 'state' }, c.state), h('p', { className: 'hint' }, c.hint),
      asking ? h('div', { className: 'ask', role: 'alertdialog' }, h('p', {}, asking.question), h('span', {}, h('kbd', {}, 'Enter'), 'Yes'), h('span', {}, h('kbd', {}, 'E'), 'No'))
        : !!actions.length && h('div', { className: 'acts' }, ...actions.map((a, i) => h('span', {}, h('kbd', {}, String(i + 1)), a.label))),
      h('dl', {}, ...c.rows.flatMap(([a, b]) => [h('dt', {}, a), h('dd', {}, b)])),
      ...(c.list ?? []).filter(l => l.items.length).flatMap(l => [h('h3', {}, l.title), h('ul', { style: 'padding:0' }, ...l.items.map(i => h('li', {}, h('b', { className: i.bad ? 'bad' : '' }, i.a), h('span', {}, i.b))))]),
      !asking && h('div', { className: 'shut' }, h('kbd', {}, 'E'), 'Close')]
    this.card.replaceChildren(...parts.filter((k): k is Node | string => !!k))
  }
  /** The bar above a site that the player uses. The site itself lies behind this layer. */
  setSite(s: { name: string; url: string } | null) {
    this.site.hidden = !s
    this.hud.hidden = !!s
    if (!s) return
    this.site.replaceChildren(h('div', {}, h('b', {}, s.name), h('span', {}, s.url)),
      h('a', { className: 'plain', href: s.url, target: '_blank', rel: 'noopener noreferrer' }, 'Open in a new tab'),
      h('button', { className: 'plain', onclick: () => this.on.closeSite() }, 'Back to the ship'))
  }
  toast(text: string, good = false) {
    const t = h('div', { className: good ? 'toast good' : 'toast' }, text)
    this.toasts.append(t)
    while (this.toasts.children.length > 3) this.toasts.firstChild!.remove()
    setTimeout(() => t.remove(), 9000)
  }
  async blink(fn: () => void) {
    this.fade.classList.add('on')
    await new Promise(r => setTimeout(r, 200))
    fn()
    setTimeout(() => this.fade.classList.remove('on'), 60)
  }

  get mapOpen() { return !this.map.hidden }
  closeMap() { this.map.hidden = true }
  /** The deck plan, drawn from the same numbers as the ship itself. */
  openMap(plan: ShipPlan, rooms: MapRoom[], me: { x: number; z: number; yaw: number; lower: boolean; here: string }, times: (ns: string) => string | null) {
    // The bow points to the right: ship z runs to the right and ship x runs up, so left and right on the
    // plan are left and right on the ship. Rooms keep their true place and angle, but every name is written level and sized to fit, whichever way its room is turned.
    const info = new Map(rooms.map(r => [r.id, r])), HALF = 63, seen: { x: number; y: number }[] = []
    const poly = (pts: { x: number; z: number }[]) => { for (const p of pts) seen.push({ x: p.z, y: -p.x }); return pts.map(p => `${p.z.toFixed(2)},${(-p.x).toFixed(2)}`).join(' ') }
    const corridor = plan.path.map((_, i) => outline(plan.path, i, CORRIDOR_W / 2).map(([x, z]) => ({ x, z })))
    const room = (id: string, f: Frame, w: number, depth: number) => {
      const r = info.get(id)
      if (!r) return null
      // Beyond this depth a room is drawn cut off, so that one huge namespace does not shrink the plan.
      const d = Math.min(depth, HALF), mid = place(f, 0, d / 2), fit = Math.min(w, d) * 0.94, lines = split(r.name, 11)
      const size = Math.min(3.2, Math.max(2.1, fit * 0.16), fit / Math.max(4, Math.max(...lines.map(l => l.length)) * 0.52)), small = Math.min(size * 0.62, fit / (r.note.length * 0.47)), top = -mid.x - ((lines.length - 1) * size * 1.1 + small * 1.5) / 2
      const go = () => this.on.travel(id)
      const g = svg('g', { class: id === me.here ? 'r here' : 'r', tabindex: 0, role: 'button', 'aria-label': `Go to ${r.name}, ${r.note}`, style: `--c:${r.color}` },
        svg('polygon', { points: poly([place(f, -w / 2, 0), place(f, w / 2, 0), place(f, w / 2, d), place(f, -w / 2, d)]) }),
        ...lines.map((l, i) => svg('text', { class: 'n', x: mid.z, y: top + i * size * 1.1 + size * 0.35, 'font-size': size.toFixed(2) }, l)), svg('text', { class: 's', x: mid.z, y: top + (lines.length - 1) * size * 1.1 + size * 0.35 + small * 1.6, 'font-size': small.toFixed(2) }, r.note),
        svg('title', {}, `${r.name}: ${r.note}`))
      g.addEventListener('click', go)
      g.addEventListener('keydown', e => { if ((e as KeyboardEvent).key === 'Enter') go() })
      return g
    }
    const off = CORRIDOR_W / 2 + WALL, lift = { x: off, y: 0, z: LIFT.z, ry: Math.PI / 2 }
    const halls = corridor.map(c => svg('polygon', { class: 'hall', points: poly(c) }))
    const shafts = plan.path.flatMap(c => {
      if (!c.shaft) return []
      const f = shaftFrame(c), { w, len, pads, ns } = c.shaft.course, side = Math.sin(f.ry) + 0.001 < 0 && Math.cos(f.ry) < 0 ? -1 : 1, mid = place(f, side * (w / 2 + 1.5 + 6 * Math.abs(Math.sin(f.ry))), len / 2), time = times(ns)
      return [svg('g', { class: time ? 'course won' : 'course' }, svg('polygon', { points: poly([place(f, -w / 2, 0), place(f, w / 2, 0), place(f, w / 2, len), place(f, -w / 2, len)]) }),
        svg('path', { d: pads.map((p, i) => { const q = place(f, p.u, p.v); return `${i ? 'L' : 'M'}${q.z.toFixed(2)} ${(-q.x).toFixed(2)}` }).join('') }),
        ...pads.slice(1, -1).map(p => { const q = place(f, p.u, p.v); return svg('circle', { cx: q.z, cy: -q.x, r: p.kind === 'rest' ? 1.3 : 0.7 }) }),
        svg('text', { class: 's', x: mid.z, y: -mid.x + 0.6, 'font-size': 2.1 }, time ?? 'Not completed'), svg('title', {}, `Parkour course to ${ns}`))]
    })
    const main = [...halls, ...shafts, room('bridge', { x: 0, y: 0, z: -WALL, ry: Math.PI }, 18, 16), room('power', POWER_FRAME, POWER.w, plan.powerDepth),
      svg('polygon', { class: 'hall', points: poly([place(lift, -1.6, 0), place(lift, 1.6, 0), place(lift, 1.6, 3.2), place(lift, -1.6, 3.2)]) }), svg('text', { class: 's', x: LIFT.z, y: -off - 1.2, 'font-size': 1.1 }, 'Lift'),
      ...plan.rooms.map(r => room(`room:${r.ns}`, r.frame, TIERS[r.tier].w, TIERS[r.tier].d))]
    // The lowest deck is drawn on its own, beyond everything that is in its way.
    const lw = 26, lx = -17, under = Math.max(off + 7, ...seen.filter(p => p.x < lx + lw + 3).map(p => 4 - p.y))
    const lower = room('lower', { x: under, y: 0, z: lx + lw / 2, ry: Math.PI / 2 }, lw, 20)
    const xs = seen.map(p => p.x), ys = seen.map(p => p.y), x0 = Math.min(...xs) - 1, y0 = Math.min(...ys) - 1, W = Math.max(...xs) + 1 - x0, H = Math.max(...ys) + 1 - y0
    const at = me.lower ? { x: lx + lw / 2, y: -under - 17 } : { x: me.z, y: -me.x }
    const s = svg('svg', { viewBox: `${x0} ${y0} ${W} ${H}`, preserveAspectRatio: 'xMidYMid meet', style: `min-width:${Math.round(W * 4.8)}px;min-height:${Math.round(H * 4.8)}px` },
      svg('path', { d: `M${LIFT.z} ${-off - 3.2} V${-under}`, stroke: '#ffffff40', 'stroke-width': 0.15, 'stroke-dasharray': '.6 .6' }), ...main, lower,
      svg('path', { d: 'M0 -1.9 L1.3 1.5 L0 .8 L-1.3 1.5Z', class: 'me', transform: `translate(${at.x} ${at.y}) rotate(${me.lower ? 180 : -90 - (me.yaw * 180) / Math.PI})` }))
    this.map.replaceChildren(
      h('header', {}, h('div', {}, h('h2', {}, 'Deck plan'), h('p', {}, 'Choose a room to go there. ', h('i', { className: 'mark' }), 'Parkour course with your best time')), h('button', { className: 'plain', onclick: () => this.on.closeMap() }, 'Close map')),
      h('div', { className: 'deck' },
        // The halls between the rooms are huge, so the drawing never shows all rooms at once. This list does.
        h('nav', { ariaLabel: 'Rooms' }, ...['bridge', 'power', 'lower', ...plan.rooms.map(r => `room:${r.ns}`)].flatMap(id => {
          const r = info.get(id), time = times(id.slice(5))
          return r ? [h('button', { className: id === me.here ? 'here' : '', onclick: () => this.on.travel(id) }, h('i', { style: `background:${r.color}` }), h('b', {}, r.name), h('span', {}, r.note), id.startsWith('room:') && time ? h('em', { title: 'Your best time on the course to this room' }, time) : '')] : []
        })),
        h('div', { className: 'scroll' }, s as unknown as Node)))
    this.map.hidden = false
    this.map.querySelector('.me')?.scrollIntoView({ block: 'center', inline: 'center' })
  }
}
