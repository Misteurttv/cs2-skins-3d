import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import ts from 'typescript'

// La classe Chargeur seule (sans three.js) : elle est extraite du fichier et transpilée.
const src = readFileSync(new URL('../src/lib/viewer/armes-en-main.ts', import.meta.url), 'utf8')
const bout = src.slice(src.indexOf('/** Un morceau d'))
const { Chargeur, tranche } = await import('data:text/javascript,' + encodeURIComponent(ts.transpileModule(bout, { compilerOptions: { module: 'esnext', target: 'es2022' } }).outputText))

test('le chargeur se vide, respecte la cadence, puis se recharge', async () => {
  const c = new Chargeur()
  c.regler(2, 0.1)
  assert.equal(c.tirer(0), 'oui')
  assert.equal(c.tirer(50), 'attends')
  assert.equal(c.tirer(100), 'oui')
  assert.equal(c.tirer(300), 'vide')
  let plein = 0
  c.recharger(1000, [[14, 0]], () => plein++)
  assert.equal(c.tirer(1001), 'attends')
  await new Promise((r) => setTimeout(r, 40))
  assert.deepEqual([plein, c.balles], [1, 2])
  c.regler(5); c.tirer(0); c.recharger(0, [[14, 0]], () => plein++); c.annuler()
  await new Promise((r) => setTimeout(r, 40))
  assert.deepEqual([plein, c.balles], [1, 4]) // recharge annulée (arme ressortie) : rien n'est remis
  c.regler(0)
  for (let i = 0; i < 50; i++) assert.equal(c.tirer(i), 'oui') // sans chargeur : illimité
})

test('un fusil à pompe : cartouche par cartouche, et le tir arrête la recharge', async () => {
  const c = new Chargeur(); c.regler(4)
  c.tirer(0); c.tirer(1); c.tirer(2)
  c.recharger(10, [[5, 1], [15, 1], [200, 1]], () => {})
  await new Promise((r) => setTimeout(r, 60))
  assert.equal(c.balles, 3)
  assert.equal(c.tirer(80), 'oui')
  await new Promise((r) => setTimeout(r, 200))
  assert.equal(c.balles, 2)
})

test('un morceau de clip garde la bonne partie du mouvement', () => {
  const piste = { bones: ['a'], parents: [-1], tracks: [[Array.from({ length: 11 }, (_, i) => [i, 0, 0]).flat(), [0, 0, 0, 1]]] }
  const t = tranche({ clip: 'x', duration: 2, frames: 11, viewmodel: piste }, 0.2, 0.5)
  assert.deepEqual([t.frames, t.duration, t.viewmodel.tracks[0][0][0], t.viewmodel.tracks[0][0].at(-3), t.viewmodel.tracks[0][1].length], [4, 0.6, 2, 5, 4])
})
