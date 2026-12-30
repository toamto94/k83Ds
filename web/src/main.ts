import '@fontsource/saira-semi-condensed/latin-500.css'
import '@fontsource/saira-semi-condensed/latin-600.css'
import '@fontsource/saira-semi-condensed/latin-700.css'
import '@fontsource/saira-semi-condensed/latin-800.css'
import './style.css'
import { demo } from './data/demo'
import { connect, Store } from './data/store'
import { Game } from './game'
import { h, type Settings } from './ui'

const query = new URLSearchParams(location.search)
const defaults: Settings = { quality: 'auto', volume: 0.7, music: 0.5, sensitivity: 1, fps: false, code: '' }

function settings(): Settings {
  try { return { ...defaults, ...(JSON.parse(localStorage.getItem('k83ds') ?? '{}') as Partial<Settings>) } } catch { return defaults }
}

async function main() {
  const ui = document.getElementById('ui')!
  // Signs are painted with this font, so it has to be there first.
  await Promise.allSettled([500, 600, 700].map(w => document.fonts.load(`${w} 20px "Saira Semi Condensed"`)))
  const store = new Store()
  let game: Game
  try {
    game = new Game(document.getElementById('view') as HTMLCanvasElement, ui, store, settings())
  } catch (e) {
    console.error(e)
    ui.replaceChildren(h('section', { className: 'sheet' }, h('div', {}, h('h1', {}, 'k83Ds'), h('p', {}, 'The ship needs WebGL 2, and this browser could not start it. Turn on hardware acceleration in the browser settings, or try another browser.'))))
    return
  }
  if (query.has('demo')) demo(store, Number(query.get('demo')) || 4)
  else connect(store, on => game.ui.setOnline(on))
  if (query.has('debug')) Object.assign(window, { game })
  else {
    let last = performance.now()
    const loop = (now: number) => { requestAnimationFrame(loop); game.frame((now - last) / 1000); last = now }
    requestAnimationFrame(loop)
  }
}
void main()
