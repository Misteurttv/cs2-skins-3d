import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'

const { outputFiles } = await build({
  entryPoints: ['src/lib/viewer/bras-hors-champ.ts'], bundle: true, write: false, format: 'esm', platform: 'node', alias: { '@': './src' }, logLevel: 'error',
  define: { 'import.meta.env': '{"BASE_URL":"/","VITE_ASSET_BASE":"https://x/"}' },
})
globalThis.window ??= { location: { origin: 'https://x' } }
const { rangerBras } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))
const pose = (g, d) => ({ bones: ['armUpperShoulder_L', 'hand_L', 'armUpperShoulder_R', 'hand_R'], parents: [-1, 0, -1, 2], pose: [g, [0, 0, 0], d, [0, 0, 0]].map((t) => [t, [0, 0, 0, 1], 1]) })
const milieu = [20, 0, 0]

test('deux mains à l\'écran : rien ne change', () => { const p = pose(milieu, milieu); assert.equal(rangerBras(p), p) })
test('une main sortie par le bas ou de son côté : son bras seul descend', () => {
  for (const g of [[20, 0, -25], [20, 50, 0], [-3, 0, 0]]) {
    const r = rangerBras(pose(g, milieu)); assert.ok(Math.abs(r.pose[0][0][2] - (g[2] - 14)) < 1e-9); assert.deepEqual(r.pose[2][0], milieu)
  }
})
test('une main sortie par le haut ou de l\'autre côté : le bras reste', () => {
  for (const g of [[20, 0, 40], [20, -50, 0]]) { const p = pose(g, milieu); assert.equal(rangerBras(p), p) }
})
test('avec un FOV plus large, une main encore visible ne fait pas descendre son bras', () => {
  const p = pose([20, 0, -13], milieu)
  assert.notEqual(rangerBras(p, 68), p); assert.equal(rangerBras(p, 90), p)
  assert.ok(rangerBras(pose([20, 0, -40], milieu), 90).pose[0][0][2] < -54)
})
