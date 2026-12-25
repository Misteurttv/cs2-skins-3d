import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// Les commandes et l'index que la vue « En main » du site utilise doivent rester présents.
test('la vue intégrée sait tirer et recharger', () => {
  const s = readFileSync(new URL('../src/hooks/use-embed-commands.ts', import.meta.url), 'utf8')
  assert.match(s, /case 'cs3d:attack'/)
  assert.match(s, /case 'cs3d:reload'/)
})
