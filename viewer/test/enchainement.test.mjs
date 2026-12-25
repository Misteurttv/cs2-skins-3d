import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Enchainement, melangerPose } from '../src/lib/viewer/enchainement.ts'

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
