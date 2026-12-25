// node outils-cz/test-sons.mjs : vérifie le choix des sons (sans le jeu).
import assert from 'node:assert/strict'
import { ARMES_EN_MAIN } from '../pipeline/lib/animations.mjs'
import { SONS_DE_TIR, catalogueDeSons, pistesDe, reglagesDuJeu, sonsDuClip } from '../pipeline/lib/sons.mjs'

const clip = { m_events: [
  { _class: 'CNmSoundEvent', m_flStartTime: { m_flValue: 1.25 }, m_name: 'Weapon_AK47.Clipin' },
  { _class: 'CNmSoundEvent', m_flStartTime: { m_flValue: 0.4 }, m_name: 'Weapon_AK47.Clipout' },
  { _class: 'CNmParticleEvent', m_flStartTime: { m_flValue: 0 }, m_tags: 'muzzleflash' },
] }
assert.deepEqual(sonsDuClip(clip), { sons: [[0.4, 'Weapon_AK47.Clipout'], [1.25, 'Weapon_AK47.Clipin']], eclairs: [0] })
assert.deepEqual(sonsDuClip(null), { sons: [], eclairs: [] })
const cat = catalogueDeSons([{ 'Weapon_AK47.Single': { base: 'modele', volume: 0.9 }, modele: { vsnd_files: ['sounds/weapons/ak47/ak47_01.vsnd', 'sounds/weapons/ak47/ak47_distant.vsnd'], vsnd_files_distant: ['sounds/x.vsnd'] }, boucle: { base: 'boucle' } }, null])
assert.deepEqual(pistesDe(cat, 'weapon_ak47.SINGLE').pistes, { vsnd_files: ['sounds/weapons/ak47/ak47_01.vsnd'] })
assert.deepEqual(pistesDe(cat, 'boucle').pistes, {})
assert.equal(pistesDe(cat, 'inconnu'), null)
assert.deepEqual(reglagesDuJeu({ weapon_ak47: { m_iMaxClip1: 30, m_flCycleTime: 0.1, m_aShootSounds: { WEAPON_SOUND_SINGLE: 'A', WEAPON_SOUND_EMPTY: 'B', WEAPON_SOUND_SINGLE_ACCURATE: 'C' } } }, 'weapon_ak47'), { tirs: ['A'], vides: ['B'], chargeur: 30, cadence: 0.1 })
assert.equal(reglagesDuJeu(null, 'weapon_ak47'), null)
assert.deepEqual(Object.keys(SONS_DE_TIR).sort(), Object.keys(ARMES_EN_MAIN).sort())
console.log('sons : tous les tests passent')
