import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import type { Ingress } from '../src/data/types'
import { cssMatrix, mayFrame, obstacle } from '../src/plan/site'

const me = new URL('http://localhost:8083/')
const site = (o: Partial<Ingress>): Ingress => ({ ns: 'shop', name: 'web', hosts: [], services: [], tls: false, created: 0, url: 'http://a.test/', code: 200, frame: ['*'], ...o })

describe('who may show a site', () => {
  it.each([
    [['*'], true], [[], false], [['http:'], true], [['https:'], false], [['http://localhost:8083'], true], [['localhost:*'], true],
    [['http://localhost'], false], [['https://localhost:8083'], false], [['http://other.test'], false],
  ])('%j -> %s', (rules, want) => expect(mayFrame(rules, me)).toBe(want))
  it('knows wildcards and default ports', () => {
    expect(mayFrame(['https://*.corp.test'], new URL('https://game.corp.test/'))).toBe(true)
    expect(mayFrame(['https://*.corp.test'], new URL('https://corp.test/'))).toBe(false)
    expect(mayFrame(['http://game.corp.test:80'], new URL('http://game.corp.test/'))).toBe(true)
  })
})

describe('what keeps a site off the display', () => {
  it('is nothing for a working, open site', () => expect(obstacle(site({}), me)).toBeNull())
  it.each<[string, Partial<Ingress>]>([
    ['no address', { url: undefined }], ['the game itself', { url: 'http://localhost:8083/' }], ['no answer', { code: undefined }],
    ['an error', { code: 503 }], ['a login elsewhere', { code: 302 }], ['frame rules', { frame: undefined }],
  ])('%s', (_, o) => expect(obstacle(site(o), me)).toBeTruthy())
  it('is an open site in an encrypted game', () => expect(obstacle(site({}), new URL('https://game.test/'))).toBeTruthy())
})

it('lays the page exactly over the display', () => {
  const cam = new THREE.PerspectiveCamera(68, 1600 / 900, 0.06, 400)
  cam.position.set(1, 1.7, 5)
  cam.rotation.set(0.1, 0.4, 0, 'YXZ')
  cam.updateMatrixWorld()
  const wall = new THREE.Matrix4().makeRotationY(0.3).setPosition(-1, 3, -4), w = 4, h = 2.25
  const m = cssMatrix(cam.projectionMatrix.clone().multiply(cam.matrixWorldInverse).multiply(wall).elements, w, h, 1280, 720, 1600, 900)
  for (const [px, py] of [[0, 0], [1280, 0], [1280, 720], [320, 500]]) {
    const css = new THREE.Vector4(px, py, 0, 1).applyMatrix4(new THREE.Matrix4().fromArray(m))
    const seen = new THREE.Vector3((px / 1280 - 0.5) * w, (0.5 - py / 720) * h, 0).applyMatrix4(wall).project(cam)
    expect(css.x / css.w).toBeCloseTo(((seen.x + 1) / 2) * 1600, 4)
    expect(css.y / css.w).toBeCloseTo(((1 - seen.y) / 2) * 900, 4)
  }
})
