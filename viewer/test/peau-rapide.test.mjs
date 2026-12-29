// Counter Zone : le calcul rapide de la peau (firstperson.ts) donne la même chose que le calcul simple, point par point.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { build } from 'esbuild'

globalThis.window ??= { location: { origin: 'https://x' } }
globalThis.THREE = THREE
/** Le même three des deux côtés (celui du test). */
const three = { name: 'three', setup(b) {
  b.onResolve({ filter: /^three$/ }, () => ({ path: 'three', namespace: 't' }))
  b.onLoad({ filter: /.*/, namespace: 't' }, () => ({ contents: 'module.exports = globalThis.THREE', loader: 'js' }))
} }
const { outputFiles } = await build({
  entryPoints: ['src/lib/viewer/firstperson.ts'], bundle: true, write: false, format: 'esm', platform: 'node', alias: { '@': './src' }, plugins: [three], logLevel: 'error',
  define: { 'import.meta.env': '{"BASE_URL":"/","VITE_ASSET_BASE":"https://x/"}' },
})
const { SkinnedGeometry } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))

let g = 7
const alea = () => ((g = Math.imul(g ^ (g >>> 13), 1597334677) + 12345 | 0) >>> 0) / 4294967296
function geometrie(points, sommets, os) {
  const P = [], N = [], T = [], J = [], W = []
  const src = Array.from({ length: points }, (_, i) => {
    const n = new THREE.Vector3(alea() - .5, alea() - .5, alea() - .5).normalize(), t = new THREE.Vector3(alea() - .5, alea() - .5, alea() - .5).normalize()
    const w = i % 17 === 0 ? [0, 0, 0, 0] : [alea(), alea(), alea(), 0], s = w.reduce((a, b) => a + b) || 1
    return { p: [alea(), alea() * .5, alea()], n: n.toArray(), t: [...t.toArray(), i % 2 ? 1 : -1], j: [0, 1, 2, 3].map(() => Math.floor(alea() * os)), w: w.map((x) => x / s) }
  })
  for (let v = 0; v < sommets; v++) { const s = src[v < points ? v : Math.floor(alea() * points)]; P.push(...s.p); N.push(...s.n); T.push(...s.t); J.push(...s.j); W.push(...s.w) }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); geo.setAttribute('tangent', new THREE.Float32BufferAttribute(T, 4))
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(J, 4)); geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(W, 4))
  return geo
}
const pose = (os) => Array.from({ length: os }, () => new THREE.Matrix4().compose(new THREE.Vector3(alea(), alea(), alea()), new THREE.Quaternion(alea(), alea(), alea(), alea()).normalize(), new THREE.Vector3(1, 1, 1)))
/** Le calcul simple, écrit autrement : la somme des matrices pondérées. */
function attendu(geo, skin) {
  const at = (n) => geo.getAttribute(n), out = { p: [], n: [], t: [] }
  for (let v = 0; v < at('position').count; v++) {
    const m = new Array(16).fill(0); let total = 0
    for (let k = 0; k < 4; k++) { const w = at('skinWeight').getComponent(v, k); total += w; skin[at('skinIndex').getComponent(v, k)].elements.forEach((x, i) => { m[i] += x * w }) }
    const M = total > 0 ? new THREE.Matrix4().fromArray(m) : new THREE.Matrix4(), L = new THREE.Matrix3().setFromMatrix4(M)
    out.p.push(...new THREE.Vector3().fromBufferAttribute(at('position'), v).applyMatrix4(M).toArray())
    for (const [c, n] of [['n', 'normal'], ['t', 'tangent']]) out[c].push(...new THREE.Vector3().fromBufferAttribute(at(n), v).applyMatrix3(L).normalize().toArray())
  }
  return out
}
test('la peau calculée une fois par point est la même que point par point, sur plusieurs poses', () => {
  const geo = geometrie(400, 2400, 30), depart = geo.clone(), peau = new SkinnedGeometry(geo)
  for (let i = 0; i < 4; i++) {
    const skin = pose(30), a = attendu(depart, skin)
    peau.pose(skin)
    for (const [c, n, s] of [['p', 'position', 3], ['n', 'normal', 3], ['t', 'tangent', 4]]) {
      const x = geo.getAttribute(n)
      for (let v = 0; v < x.count; v++) for (let k = 0; k < 3; k++) assert.ok(Math.abs(x.array[v * s + k] - a[c][v * 3 + k]) < 2e-5, `${n} ${v}`)
    }
    for (let v = 0; v < 2400; v++) assert.ok(new THREE.Vector3().fromBufferAttribute(geo.getAttribute('position'), v).distanceTo(geo.boundingSphere.center) <= geo.boundingSphere.radius + 1e-6)
    assert.equal(geo.getAttribute('tangent').getW(1), depart.getAttribute('tangent').getW(1))
  }
})
