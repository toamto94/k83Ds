// What a big display shows for an ingress. Pure functions, so it can be tested.
import type { Ingress } from '../data/types'

/** Whether a page at `me` may embed a site, by the sources of a frame-ancestors rule. */
export function mayFrame(rules: string[], me: URL): boolean {
  return rules.some(r => {
    if (r === '*') return true
    const m = /^(?:([a-z][a-z0-9+.-]*):(?=\/\/|$))?(?:\/\/)?([^/:]*)(?::(\d+|\*))?/i.exec(r)
    if (!m) return false
    const [, scheme, host, port] = m, mine = me.protocol.slice(0, -1)
    if (scheme && scheme !== mine && !(scheme === 'http' && mine === 'https')) return false
    if (!host) return !!scheme
    if (host.startsWith('*.') ? !me.hostname.endsWith(host.slice(1)) : host !== '*' && host !== me.hostname) return false
    return port === '*' || (port || (mine === 'https' ? '443' : '80')) === (me.port || (mine === 'https' ? '443' : '80'))
  })
}

/** Why the live site cannot be on the display, or null when it is worth trying. */
export function obstacle(g: Ingress, me: URL): string | null {
  if (!g.url) return 'This ingress names no address that a browser could open'
  const url = new URL(g.url)
  if (url.origin === me.origin) return 'This site shares its address with the game'
  if (!g.code) return 'The game gets no answer from this site'
  if (g.code >= 400) return g.code === 401 || g.code === 403 ? `The site asks for a login (status ${g.code})` : `The site answers with an error (status ${g.code})`
  if (g.code >= 300) return 'The site sends visitors on to another address'
  if (!mayFrame(g.frame ?? [], me)) return 'This site does not allow other pages to show it'
  if (me.protocol === 'https:' && url.protocol === 'http:') return 'Browsers do not show an unencrypted site inside an encrypted page'
  return null
}

/** Column-major 4x4 matrix, like in three.js. */
type M4 = ArrayLike<number>
/**
 * The CSS matrix that lays a page of `pw` by `ph` pixels over a wall section.
 * `toClip` takes the section, centred on the origin and `w` by `h` metres, to
 * clip space.
 */
export function cssMatrix(toClip: M4, w: number, h: number, pw: number, ph: number, vw: number, vh: number): number[] {
  const m = toClip, out: number[] = []
  // Page pixels to metres: x -> x * w / pw - w / 2, y -> h / 2 - y * h / ph.
  const col = (c: number, k: number) => [0, 1, 3].map(r => m[c * 4 + r] * k)
  const x = col(0, w / pw), y = col(1, -h / ph), o = [0, 1, 3].map(r => m[r] * (-w / 2) + m[4 + r] * (h / 2) + m[12 + r])
  // Clip space to window pixels: X = (cx + cw) / 2 * vw, Y = (cw - cy) / 2 * vh.
  for (const [cx, cy, cw] of [x, y, null, o].map(v => v ?? [0, 0, 0])) out.push(((cx + cw) / 2) * vw, ((cw - cy) / 2) * vh, 0, cw)
  out[10] = 1
  return out
}
