import { test } from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import * as THREE from 'three'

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

/** Les matrices d'une pose, chaque os sur son parent. */
const worlds = (p) => { const W = []; p.pose.forEach(([t, r], i) => { const m = new THREE.Matrix4().compose(new THREE.Vector3(...t), new THREE.Quaternion(...r), new THREE.Vector3(1, 1, 1)); W.push(p.parents[i] < 0 ? m : W[p.parents[i]].clone().multiply(m)) }); return W }

test('les dagues : chaque lame reste dans sa main pendant tout le passage, le reste ne change pas', async () => {
  const bras = (d) => ({ bones: ['root', 'wpn', 'arm_R', 'hand_R', 'arm_L', 'hand_L'], parents: [-1, 0, 0, 2, 0, 4], pose: [[[0, 0, 0], [0, 0, 0, 1], 1], [[0, 0, 0], [0, 0, 0, 1], 1], [[0, -5, 0], [0, 0, Math.sin(d / 2), Math.cos(d / 2)], 1], [[10, 0, 0], [0, 0, 0, 1], 1], [[0, 5, 0], [0, Math.sin(d), 0, Math.cos(d)], 1], [[10, 0, 0], [0, 0, 0, 1], 1]] })
  /** Les lames posées exactement dans les mains de cette pose (wpn est à l'origine). */
  const pose = (d) => { const viewmodel = bras(d), W = worlds(viewmodel), dans = (i) => { const t = new THREE.Vector3(), r = new THREE.Quaternion(); W[i].decompose(t, r, new THREE.Vector3()); return [t.toArray(), r.toArray(), 1] }
    return { clip: 'x', viewmodel, weapon: { skeleton: 'knife_push.vnmskel', bones: ['weapon', 'weapon_hand_l', 'weapon_hand_r'], parents: [-1, 0, 0], pose: [[[0, 0, 0], [0, 0, 0, 1], 1], dans(5), dans(3)] } } }
  const a = pose(0), b = pose(2), e = new Enchainement()
  e.poser(a, 0, true); e.commencer(0, 0.1)
  for (let t = 0; t <= 110; t += 5) {
    const p = e.poser(b, t, true), W = worlds(p.viewmodel), L = worlds(p.weapon).map((m) => W[1].clone().multiply(m)) // l'arme est accrochée à l'os wpn
    for (const [lame, main] of [[2, 3], [1, 5]]) {
      const x = new THREE.Vector3().setFromMatrixPosition(L[lame]).distanceTo(new THREE.Vector3().setFromMatrixPosition(W[main]))
      assert.ok(x < 1e-6, `${t} ms : ${x}`)
    }
  }
})
