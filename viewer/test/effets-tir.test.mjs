import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as THREE from 'three'
import { genreDe, trouverReperes } from '../src/lib/viewer/effets-tir.ts'

/** Un canon fin vers +z posé sur un boîtier, et sa culasse à droite (-x). */
const arme = (dx = 0) => { const p = []; const boite = (x, y, z, a, b, c) => { for (const i of [-1, 1]) for (const j of [-1, 1]) for (const k of [-1, -0.5, 0, 0.5, 1]) p.push(dx + x + i * a, y + j * b, z + k * c) }; boite(0, 0, 0, 0.02, 0.03, 0.2); boite(0, 0.02, 0.4, 0.006, 0.006, 0.2); boite(-0.02, 0.02, 0.05, 0.004, 0.008, 0.03); return p }
const attribut = (p) => new THREE.BufferAttribute(new Float32Array(p), 3)
const moyenne = (m, r) => { const s = [0, 0, 0]; for (const { g, v } of r) for (let k = 0; k < 3; k++) s[k] += m[g].position.getComponent(v, k) / r.length; return s }

test('le bout du canon, son axe et la fenêtre à droite', () => {
  const m = [{ position: attribut(arme()), os: (v) => (v >= 40 ? 'bolt' : 'arme') }], r = trouverReperes(m)
  const b = moyenne(m, r.bout), a = moyenne(m, r.arriere), f = moyenne(m, r.fenetre)
  assert.ok(Math.abs(b[2] - 0.6) < 0.01 && Math.abs(b[1] - 0.02) < 0.01); assert.ok(b[2] - a[2] > 0.05 && Math.abs(b[0] - a[0]) < 0.01); assert.ok(f[0] < -0.015 && Math.abs(f[2] - 0.05) < 0.04)
})
test('Dual Berettas : chaque pistolet a ses repères', () => {
  const n = arme().length / 3, m = [{ position: attribut([...arme(0.2), ...arme(-0.2)]), os: (v) => (v < n ? 'slide_L' : 'slide_R') }]
  assert.ok(moyenne(m, trouverReperes(m, 'L').bout)[0] > 0.15); assert.ok(moyenne(m, trouverReperes(m, 'R').bout)[0] < -0.15)
})
test('rien à tirer : pas de repères ; une arme inconnue tire comme un fusil', () => { assert.equal(trouverReperes([]), null); assert.equal(genreDe('weapon_inconnue').eclair, 1); assert.equal(genreDe('weapon_revolver').douille, null); assert.ok(genreDe('weapon_awp').attente > 0.3) })
