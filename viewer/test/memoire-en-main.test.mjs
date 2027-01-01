// Counter Zone : la mémoire de la vue en main (memoire-en-main.ts) : rien n'est rechargé pour rien, rien ne reste en trop.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'

const { outputFiles } = await build({ entryPoints: ['src/lib/viewer/memoire-en-main.ts'], bundle: true, write: false, format: 'esm', platform: 'node', alias: { '@': './src' }, logLevel: 'error', define: { 'import.meta.env': '{"BASE_URL":"/","VITE_ASSET_BASE":"https://x/"}' } })
const { Memoire } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))
const fin = () => new Promise((ok) => setTimeout(ok, 5))
const neuve = (places) => { const partis = [], charges = []; const m = new Memoire(places, (l) => partis.push(l.nom)); return { m, partis, charges, prendre: (k) => m.prendre(k, async () => { charges.push(k); return { nom: k } }) } }

test('revenir à une arme récente ne la recharge pas', async () => {
  const { prendre, charges, m } = neuve(3)
  for (const k of ['ak', 'couteau', 'ak', 'couteau']) { await prendre(k); m.montrer(k) }
  assert.deepEqual(charges, ['ak', 'couteau'])
})

test('au-delà des places, la plus ancienne part, jamais celle à l\'écran ni celle demandée', async () => {
  const { prendre, partis, m } = neuve(1)
  await prendre('a'); m.montrer('a')
  const b = prendre('b'); await fin()
  assert.deepEqual(partis, [])
  await b; m.montrer('b'); await fin()
  assert.deepEqual(partis, ['a'])
})

test('un chargement raté est retenté', async () => {
  const { m, prendre } = neuve(2)
  await assert.rejects(m.prendre('a', async () => { throw new Error('réseau') }))
  await fin()
  assert.equal((await prendre('a')).nom, 'a')
})

test('tout est libéré à la fermeture', async () => {
  const { prendre, partis, m } = neuve(3)
  await prendre('a'); await prendre('b'); m.montrer('b'); m.vider(); await fin()
  assert.deepEqual(partis.sort(), ['a', 'b'])
})
