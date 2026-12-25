// node outils-cz/test-animations.mjs : vérifie le choix des animations en main (sans le jeu).
import assert from 'node:assert/strict'
import { ARMES_EN_MAIN, animationsEnMain, clipsArme, clipsCouteau, clipsDans, clipsGants } from '../pipeline/lib/animations.mjs'

const jeu = new Set([
  'animation/anims/viewmodel/knife/knife_karambit/idle1_karambit.vnmclip_c',
  'animation/anims/viewmodel/knife/knife_karambit/lookat01_karambit.vnmclip_c',
  'animation/anims/viewmodel/knife/knife_karambit/lookat02_karambit.vnmclip_c',
  'animation/anims/viewmodel/knife/knife_karambit/draw_karambit.vnmclip_c',
  'animation/anims/viewmodel/knife/knife_karambit/light_miss1_karambit.vnmclip_c',
  'animation/anims/viewmodel/knife/knife_karambit/sous/lookat09_karambit.vnmclip_c',
  'animation/anims/viewmodel/knife/knife_m9/idle_m9.vnmclip_c',
  'animation/anims/viewmodel/knife/knife_m9/lookat01_m9.vnmclip_c',
  'animation/anims/viewmodel/gloves/gloves_deploy.vnmclip_c',
  'animation/anims/viewmodel/gloves/gloves_lookat.vnmclip_c',
  'models/weapons/knife.vmdl_c',
])
const clips = animationsEnMain(jeu)
assert.equal(clips.length, 10)
const k = clipsDans(clips, 'animation/anims/viewmodel/knife/knife_karambit/')
assert.deepEqual(k, ['draw_karambit', 'idle1_karambit', 'light_miss1_karambit', 'lookat01_karambit', 'lookat02_karambit'])
assert.deepEqual(clipsCouteau(k, 'karambit', 'lookat01_karambit'), { sortie: 'draw_karambit', rares: ['lookat02_karambit'] })
// Un couteau sans sortie ni inspect rare : rien, sans erreur.
const m9 = clipsDans(clips, 'animation/anims/viewmodel/knife/knife_m9/')
assert.deepEqual(clipsCouteau(m9, 'm9', 'lookat01_m9'), { sortie: null, rares: [] })
const g = clipsGants(clips)
assert.equal(g.sortie, 'animation/anims/viewmodel/gloves/gloves_deploy.vnmclip')
assert.equal(g.regard, 'animation/anims/viewmodel/gloves/gloves_lookat.vnmclip')
assert.deepEqual(clipsGants([]), { candidats: [], sortie: null, regard: null })
// Les armes : la M4A1-S et l'USP-S prennent les animations par défaut ; le G3SG1 a un repos nommé idle1 ; les clips
// « lookat01_draw » et « reload_silent » ne sont pas pris.
const armes = animationsEnMain(new Set([
  ...['idle', 'draw', 'lookat01', 'shoot1', 'reload', 'reload_silent', 'silencer_attach', 'silencer_detach'].map((n) => `animation/anims/viewmodel/rifle/_default_rifle/${n}_rifle.vnmclip_c`),
  ...['idle', 'draw', 'draw_silenced', 'lookat01', 'shoot1', 'shoot_empty', 'reload'].map((n) => `animation/anims/viewmodel/pistol/_default_pistol/${n}_pistol.vnmclip_c`),
  ...['idle', 'draw', 'lookat01', 'lookat01_draw', 'lookat03', 'shoot1', 'reload'].map((n) => `animation/anims/viewmodel/rifle/rifle_ak/${n}_ak.vnmclip_c`),
  'animation/anims/viewmodel/rifle/rifle_g3sg1/idle1_g3sg1.vnmclip_c',
]))
const m4 = clipsArme(armes, 'weapon_m4a1_silencer')
assert.equal(m4.idle, 'idle_rifle')
assert.deepEqual(m4.attacks, [{ name: 'shoot1', clip: 'shoot1_rifle' }])
assert.deepEqual(m4.recharges.map((r) => r.name), ['reload', 'silencer_attach', 'silencer_detach'])
assert.equal(clipsArme(armes, 'weapon_usp_silencer').draw, 'draw_silenced_pistol')
assert.deepEqual(clipsArme(armes, 'weapon_ak47').rares, ['lookat03_ak'])
assert.equal(clipsArme(armes, 'weapon_g3sg1').idle, 'idle1_g3sg1')
assert.equal(clipsArme(armes, 'weapon_awp'), null)
assert.equal(Object.keys(ARMES_EN_MAIN).length, 35)
console.log('animations : tous les tests passent')
