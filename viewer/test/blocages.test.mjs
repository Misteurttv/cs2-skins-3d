import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inspectionBloquee as b } from '../src/lib/viewer/blocages.ts'

test('F ne coupe pas le geste tant que le jeu le bloque', () => {
  assert.equal(b('inspect', 'lookat01_butterfly', 0.1), true)
  assert.equal(b('inspect', 'lookat01_butterfly', 0.66), true)
  assert.equal(b('inspect', 'lookat01_butterfly', 0.68), false)
  assert.equal(b('secret', 'lookat02_butterfly', 0.9), true)
  assert.equal(b('inspect', 'lookat01_m9', 0.01), false)
  assert.equal(b('inspect', 'lookat01_m9', 0.35), false)
  assert.equal(b('tir', 'shoot1_awp', 1.2), true)
  assert.equal(b('coup', 'light_miss1_m9', 0.3), false)
  assert.equal(b('sortie', 'draw_m9', 0), false)
  assert.equal(b(null, '', 0), false)
})
