import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'

globalThis.window ??= { location: { origin: 'https://x' } }
const { outputFiles } = await build({
  entryPoints: ['src/lib/viewer/deux-pistolets.ts'], bundle: true, write: false, format: 'esm', platform: 'node', alias: { '@': './src' }, logLevel: 'error',
  define: { 'import.meta.env': '{"BASE_URL":"/","VITE_ASSET_BASE":"https://x/"}' },
})
const { DeuxPistolets } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64'))

test('chaque pistolet finit son recul', () => {
  const r = [0, 0, 0, 1], os = ['weapon', 'slide_l', 'slide_r']
  const clip = (nom, i) => ({ clip: nom, duration: 1, frames: 2, viewmodel: { bones: ['root'], parents: [-1], tracks: [[[0, 0, 0], r]] }, weapon: { skeleton: 's', bones: os, parents: [-1, 0, 0], tracks: os.map((_, k) => [k === i ? [4, 0, 0, 0, 0, 0] : [0, 0, 0], r]) } })
  const pose = (l, d) => ({ clip: 'x', viewmodel: { bones: ['root'], parents: [-1], pose: [[[0, 0, 0], r, 1]] }, weapon: { skeleton: 's', bones: os, parents: [-1, 0, 0], pose: [0, l, d].map((x) => [[x, 0, 0], r, 1]) } })
  const d = new DeuxPistolets(), g = clip('shoot_left1_elite', 1), dr = clip('shoot_right1_elite', 2)
  d.commencer(g, 0); d.commencer(dr, 500)
  const p = d.poser(pose(0, 4), dr, 500, pose(0, 0)).weapon.pose.map((x) => x[0][0])
  assert.deepEqual(p, [0, 2, 4])
  assert.equal(d.poser(pose(0, 1), dr, 1001, pose(0, 0)).weapon.pose[1][0][0], 0)
  d.commencer(g, 2000); d.commencer({ ...g, clip: 'reload_elite' }, 2100); d.commencer(dr, 2200)
  assert.equal(d.poser(pose(0, 1), dr, 2200, pose(0, 0)).weapon.pose[1][0][0], 0)
})
