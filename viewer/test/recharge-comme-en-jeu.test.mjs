import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'

globalThis.window ??= { location: { origin: 'https://x' } }
const { outputFiles } = await build({
  entryPoints: ['src/lib/viewer/armes-en-main.ts'], bundle: true, write: false, format: 'esm', platform: 'node', alias: { '@': './src' }, logLevel: 'error',
  define: { 'import.meta.env': '{"BASE_URL":"/","VITE_ASSET_BASE":"https://x/"}' },
})
const { Chargeur } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))
const attendre = (ms) => new Promise((r) => setTimeout(r, ms))

test('on ne recharge ni un chargeur plein, ni pendant une recharge', async () => {
  const c = new Chargeur()
  c.regler(30, 0.1)
  assert.equal(c.peutRecharger, false)
  c.tirer(0); c.tirer(200)
  assert.equal(c.balles, 28)
  assert.equal(c.peutRecharger, true)
  c.recharger(300, [[20, 0]], () => {})
  assert.equal(c.peutRecharger, false)
  assert.equal(c.tirer(310), 'attends')
  await attendre(40)
  assert.equal(c.balles, 30)
  assert.equal(c.peutRecharger, false)
})

test('une recharge arrêtée ne rend pas les balles, et on peut recommencer', async () => {
  const c = new Chargeur()
  c.regler(5); c.tirer(0)
  c.recharger(10, [[20, 1], [40, 1]], () => {})
  c.annuler()
  await attendre(60)
  assert.equal(c.balles, 4)
  assert.equal(c.peutRecharger, true)
  c.regler(0)
  assert.equal(c.peutRecharger, true)
})
