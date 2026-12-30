import type { Card } from './describe'
import type { ShipPlan } from './plan/ship'
import { CORRIDOR_W, LIFT, POWER, TIERS, WALL } from './plan/ship'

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

export interface Settings { quality: 'auto' | 'low' | 'medium' | 'high'; volume: number; sensitivity: number }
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
  private card = h('aside', { className: 'card', hidden: true })
  private toasts = h('div', { className: 'toasts', role: 'status' })
  private hud = h('div', { hidden: true }, h('div', { className: 'place' }, this.title, this.sub), this.dot, this.aim, this.card,
    h('div', { className: 'keys' }, h('span', {}, h('kbd', {}, 'M'), 'Map'), h('span', {}, h('kbd', {}, 'Shift'), 'Run'), h('span', {}, h('kbd', {}, 'Esc'), 'Menu')))
  private go = h('button', { className: 'go', disabled: true, onclick: () => this.on.play() }, 'Reading the cluster…')
  private intro = h('p', {}, 'This ship is your Kubernetes cluster. Every room is a namespace and every engine is a pod.')
  private sheet: HTMLElement
  private map = h('section', { className: 'map', hidden: true })
  private site = h('header', { className: 'site', hidden: true })
  private fade = h('div', { className: 'fade' })

  constructor(root: HTMLElement, private on: Handlers, s: Settings) {
    const quality = h('select', { id: 'quality', onchange: () => push() }, ...(['auto', 'low', 'medium', 'high'] as const).map(q => h('option', { value: q, selected: q === s.quality }, { auto: 'Automatic', low: 'Low', medium: 'Medium', high: 'High' }[q])))
    const range = (id: string, value: number, min: number, max: number) => h('input', { id, type: 'range', min, max, step: 0.05, value, oninput: () => push() })
    const volume = range('volume', s.volume, 0, 1), sens = range('sens', s.sensitivity, 0.3, 2.5)
    const push = () => this.on.settings({ quality: quality.value as Settings['quality'], volume: +volume.value, sensitivity: +sens.value })
    const key = (k: string, what: string) => [h('span', {}, ...k.split(' ').map(x => h('kbd', {}, x))), h('span', {}, what)]
    this.sheet = h('section', { className: 'sheet' }, h('div', {},
      h('h1', {}, 'k83Ds'), this.intro, this.go,
      h('div', { className: 'controls' }, ...key('W A S D', 'Walk'), ...key('Mouse', 'Look around'), ...key('E', 'Inspect, use the lift'), ...key('Click', 'Open the site on a big display'), ...key('M', 'Map and fast travel'), ...key('Shift', 'Run')),
      h('div', { className: 'opts' }, h('label', { htmlFor: 'quality' }, 'Graphics'), quality, h('label', { htmlFor: 'volume' }, 'Volume'), volume, h('label', { htmlFor: 'sens' }, 'Mouse speed'), sens)))
    root.append(this.hud, this.offline, this.toasts, this.sheet, this.map, this.site, this.fade)
  }

  ready() { if (this.go.disabled) { this.go.disabled = false; this.go.textContent = 'Board the ship'; this.go.focus() } }
  setPlaying(on: boolean) {
    this.sheet.hidden = on
    this.hud.hidden = !on
    if (!on) { this.go.textContent = 'Continue'; this.intro.textContent = 'Paused. The cluster keeps running, and so does the ship.' }
  }
  setPlace(title: string, sub: string) { if (this.title.textContent !== title) this.title.textContent = title; if (this.sub.textContent !== sub) this.sub.textContent = sub }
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
  setCard(c: Card | null) {
    this.card.hidden = !c
    if (!c) return
    this.card.style.setProperty('--c', c.color)
    this.card.replaceChildren(
      h('div', { className: 'kind' }, c.kind), h('h2', {}, c.title), h('div', { className: 'state' }, c.state), h('p', { className: 'hint' }, c.hint),
      h('dl', {}, ...c.rows.flatMap(([a, b]) => [h('dt', {}, a), h('dd', {}, b)])),
      ...(c.list ?? []).filter(l => l.items.length).flatMap(l => [h('h3', {}, l.title), h('ul', { style: 'padding:0' }, ...l.items.map(i => h('li', {}, h('b', { className: i.bad ? 'bad' : '' }, i.a), h('span', {}, i.b))))]),
      h('div', { className: 'shut' }, h('kbd', {}, 'E'), 'Close'))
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
  toast(text: string) {
    const t = h('div', { className: 'toast' }, text)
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
  openMap(plan: ShipPlan, rooms: MapRoom[], me: { x: number; z: number; yaw: number; lower: boolean }) {
    const info = new Map(rooms.map(r => [r.id, r])), X = (z: number) => z + 18, HALF = 63 // ship z runs to the right
    const depth = Math.max(16, ...plan.rooms.map(r => TIERS[r.tier].d), plan.powerDepth) + 4, W = plan.length + 20
    const room = (id: string, x: number, y: number, w: number, d: number) => {
      const r = info.get(id)
      if (!r) return null
      const lines = split(r.name, Math.floor((w - 1.6) / 0.8)), size = Math.min(2, (w - 1.6) / Math.max(4, Math.max(...lines.map(l => l.length)) * 0.5)), below = y + 2.3 + (lines.length - 1) * size * 1.1
      const go = () => this.on.travel(id)
      const g = svg('g', { class: 'r', tabindex: 0, role: 'button', 'aria-label': `Go to ${r.name}, ${r.note}`, style: `--c:${r.color}` },
        svg('rect', { x, y, width: w, height: d, rx: 0.5 }), ...lines.map((l, i) => svg('text', { class: 'n', x: x + 0.9, y: y + 2.3 + i * size * 1.1, 'font-size': size }, l)), svg('text', { class: 's', x: x + 0.9, y: below + 1.9, 'font-size': 1.25 }, r.note))
      g.addEventListener('click', go)
      g.addEventListener('keydown', e => { if ((e as KeyboardEvent).key === 'Enter') go() })
      return g
    }
    const c = CORRIDOR_W / 2, off = c + WALL, lx = -0.4, ly = off + 7, tall = Math.max(off + depth, ly + 26)
    const slab = (side: number, d: number) => (side > 0 ? off : -off - d)
    // Beyond this depth a room is drawn cut off, so that one huge namespace does not shrink the plan.
    const cut = (d: number) => Math.min(d, HALF)
    const at = me.lower ? { x: lx + 13, y: ly + 15 } : { x: X(me.z), y: me.x }
    const s = svg('svg', { viewBox: `-1 ${-off - depth} ${W + 2} ${off + depth + tall + 2}`, preserveAspectRatio: 'xMidYMid meet', style: `min-width:${Math.round(W * 7)}px` },
      svg('rect', { class: 'hall', x: X(0), y: -c, width: plan.length, height: 2 * c }),
      room('bridge', 1.7, -9, 16, 18), room('power', X(POWER.z0), slab(-1, cut(plan.powerDepth)), POWER.w, cut(plan.powerDepth)),
      svg('rect', { class: 'hall', x: X(LIFT.z) - 1.6, y: off, width: 3.2, height: 3.2 }), svg('text', { class: 's', x: X(LIFT.z) - 1, y: off + 2, 'font-size': 1.1 }, 'Lift'),
      ...plan.rooms.map(r => { const t = TIERS[r.tier]; return room(`room:${r.ns}`, X(r.z0), slab(r.side, cut(t.d)), t.w, cut(t.d)) }),
      svg('path', { d: `M${X(LIFT.z)} ${off + 3.2} V${ly}`, stroke: '#ffffff40', 'stroke-width': 0.15, 'stroke-dasharray': '.6 .6' }),
      room('lower', lx, ly, 26, 26),
      svg('path', { d: 'M0 -1.5 L1 1.2 L0 .6 L-1 1.2Z', fill: '#ffb14a', transform: `translate(${at.x} ${at.y}) rotate(${me.lower ? 0 : 90 - (me.yaw * 180) / Math.PI + 180})` }))
    this.map.replaceChildren(
      h('header', {}, h('div', {}, h('h2', {}, 'Deck plan'), h('p', {}, 'Choose a room to go there.')), h('button', { className: 'plain', onclick: () => this.on.closeMap() }, 'Close map')),
      h('div', { className: 'scroll' }, s as unknown as Node))
    this.map.hidden = false
  }
}
