import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'

const { outputFiles } = await build({
  entryPoints: ['src/lib/viewer/enchainement.ts'], bundle: true, write: false, format: 'esm', platform: 'node', alias: { '@': './src' }, logLevel: 'error',
  define: { 'import.meta.env': '{"BASE_URL":"/","VITE_ASSET_BASE":"https://x/"}' },
})
globalThis.window ??= { location: { origin: 'https://x' } }
const { Enchainement, melangerCouteau, melangerPose } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))

const pose = (x) => ({ clip: 'c', viewmodel: { bones: ['a', 'b'], parents: [-1, 0], pose: [[[x, 0, 0], [0, 0, 0, 1], 1], [[0, x, 0], [0, 0, 0, 1], 1]] } })

test('une animation part de la pose en cours, sans saut, et finit exactement sur la sienne', () => {
  const e = new Enchainement(), x = (p) => p.viewmodel.pose[0][0][0]
  assert.equal(x(e.poser(pose(10), 0)), 10)
  e.commencer(1000, 0.2)
  assert.equal(x(e.poser(pose(0), 1000)), 10)
  const m = x(e.poser(pose(0), 1100)); assert.ok(m > 4 && m < 6)
  e.commencer(1100, 0.2) // relancée en plein passage (R et F très vite) : toujours sans saut
  assert.ok(Math.abs(x(e.poser(pose(0), 1100)) - m) < 1e-9)
  assert.equal(x(e.poser(pose(0), 1300)), 0)
  assert.equal(e.actif, false)
  e.commencer(2000, 0); assert.equal(x(e.poser(pose(7), 2000)), 7)
})

test('un os absent de la pose de départ prend sa place tout de suite', () => {
  const m = melangerPose({ bones: ['b'], parents: [-1], pose: [[[0, 4, 0], [0, 0, 0, 1], 1]] }, pose(2).viewmodel, 0.5)
  assert.deepEqual(m.pose.map((p) => p[0]), [[2, 0, 0], [0, 3, 0]])
})

test('un couteau qui tourne n\'emporte pas la main gauche, et reste dans la main droite', () => {
  const s = Math.SQRT1_2
  const p = (r, x) => ({ clip: 'c', viewmodel: { bones: ['root', 'hand_R', 'hand_L', 'wpn', 'wpnHand_L'], parents: [-1, 0, 0, 0, 3], pose: [[[0, 0, 0], [0, 0, 0, 1], 1], [[x, 0, 0], [0, 0, 0, 1], 1], [[0, 10, 0], [0, 0, 0, 1], 1], [[x + 1, 0, 0], r, 1], [[0, 0, 0], [0, 0, 0, 1], 1]] } })
  const m = melangerCouteau(p([0, 0, 0, 1], 0).viewmodel, p([0, 0, s, s], 4).viewmodel, 0.5)
  assert.deepEqual(m.pose[2][0], [0, 10, 0])
  assert.ok(Math.abs(m.pose[3][0][0] - m.pose[1][0][0] - 1) < 1e-6)
  assert.equal(melangerCouteau({ bones: ['root'], parents: [-1], pose: [[[0, 0, 0], [0, 0, 0, 1], 1]] }, p([0, 0, 0, 1], 0).viewmodel, 0.5).pose.length, 5)
})
