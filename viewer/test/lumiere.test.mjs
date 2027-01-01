import assert from 'node:assert/strict'
import { test } from 'node:test'
import { lumiereDeLaPhoto } from '../src/lib/embed/lumiere.ts'
import { DEFAULT_LIGHTING as D } from '../src/lib/viewer/viewer-options.ts'

test('sans décor : la lumière du studio', () => {
  for (const v of [null, undefined, {}]) assert.deepEqual(lumiereDeLaPhoto(v, D), { exposure: D.exposure, key: D.key, keyColor: D.keyColor, rim: D.rim, rimColor: D.rimColor, ambient: D.ambient })
})
test('valeurs hors limites ou abîmées : bornées ou ignorées', () => {
  const l = lumiereDeLaPhoto({ clarte: 50, lampe: -4, reflets: 'x', couleur: 'red;', couleurContre: '#12AB34' }, D)
  assert.equal(l.exposure, D.exposure * 1.4); assert.equal(l.key, D.key * 0.3); assert.equal(l.ambient, D.ambient); assert.equal(l.keyColor, D.keyColor); assert.equal(l.rimColor, '#12AB34')
})
