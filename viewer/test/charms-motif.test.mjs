// Counter Zone : les formules de motif des charms (toutes celles du jeu) et le liquide qui ballotte.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { build } from 'esbuild'
import * as THREE from 'three'

globalThis.THREE = THREE
const three = { name: 'three', setup(b) {
  b.onResolve({ filter: /^three$/ }, () => ({ path: 'three', namespace: 't' }))
  b.onLoad({ filter: /.*/, namespace: 't' }, () => ({ contents: 'module.exports = globalThis.THREE', loader: 'js' }))
} }
const charger = async (f) => {
  const { outputFiles } = await build({ entryPoints: [f], bundle: true, write: false, format: 'esm', platform: 'node', alias: { '@': './src' }, plugins: [three], logLevel: 'error' })
  return import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))
}
const { compilerFormule } = await charger('src/lib/materials/charm-expr.ts')
const { Liquide, centreDuLiquide } = await charger('src/lib/viewer/liquide.ts')

/** La référence : la même formule calculée par le moteur JavaScript (permis dans un test, pas sur le site). */
const F = { lerp: (a, b, t) => a + (b - a) * t, frac: (x) => x - Math.floor(x), pow: Math.pow, abs: Math.abs, sin: Math.sin, cos: Math.cos, clamp: (x, a, b) => Math.min(b, Math.max(a, x)), float2: (...a) => a, float3: (...a) => a }
test('toutes les formules du jeu qui dépendent du motif donnent la même chose que le moteur JavaScript', () => {
  const formules = JSON.parse(readFileSync('test/formules-charms.json', 'utf8')).filter((x) => /KeychainSeed/.test(x)).map((x) => x.replace(/\\n/g, '\n').replace(/\$KeychainSeed/g, 'S'))
  assert.ok(formules.length > 70)
  for (const src of formules) {
    const f = compilerFormule(src), ref = new Function('S', ...Object.keys(F), `let v0,v1,v2;\n${src}`)
    assert.ok(f, src)
    for (let s = 0; s <= 1; s += 1 / 64) [f(s)].flat().forEach((x, i) => assert.ok(Math.abs(x - [ref(s, ...Object.values(F))].flat()[i]) < 1e-9, `${src} à ${s}`))
  }
})
test('une formule inconnue ou dangereuse est refusée', () => {
  for (const x of ['return fetch(1);', 'return S.constructor;', 'return v9;', 'constructor = 1; return constructor(1);', 'return 1 2;', '']) assert.equal(compilerFormule(x), null, x)
})
test('le liquide se penche avec du retard, dépasse, puis se remet à plat', () => {
  const l = new Liquide(), q = new THREE.Quaternion(), droit = new THREE.Vector3(0, 1, 0), penche = new THREE.Vector3(0.6, 0.8, 0)
  l.avancer(0, droit, q)
  let max = 0
  for (let i = 1; i <= 600; i++) { l.avancer(i * 1000 / 60, penche, q); if (i === 1) assert.ok(l.haut.x < 0.1); max = Math.max(max, l.haut.x) }
  assert.ok(max > 0.68, String(max)); assert.ok(l.haut.distanceTo(penche) < 1e-3); assert.ok(l.agitation < 0.01)
})
test('tourner le charm sur lui-même secoue le liquide, sans rien casser', () => {
  const l = new Liquide(), droit = new THREE.Vector3(0, 1, 0)
  let max = 0
  for (let i = 0; i < 400; i++) { l.avancer(i * 16, droit, new THREE.Quaternion().setFromAxisAngle(droit, i < 40 ? i * 0.08 : 3.2)); max = Math.max(max, Math.hypot(l.haut.x, l.haut.z)) }
  assert.ok(max > 0.08 && max < 0.95, String(max)); assert.ok(l.haut.distanceTo(droit) < 1e-2)
})
test('sans os connu, le centre vient du réglage du matériau, ou du milieu du modèle', () => {
  const b = new THREE.Box3(new THREE.Vector3(-1, -3, -1).multiplyScalar(0.0254), new THREE.Vector3(2, 0, 1).multiplyScalar(0.0254))
  assert.ok(centreDuLiquide(undefined, [0, 0.6, -1.3, 0], b).distanceTo(new THREE.Vector3(0.6, -1.3, 0).multiplyScalar(0.0254)) < 1e-9)
  assert.ok(centreDuLiquide(undefined, [0, 9, 0], b).distanceTo(b.getCenter(new THREE.Vector3())) < 1e-9)
})
