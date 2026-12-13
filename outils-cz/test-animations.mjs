// node outils-cz/test-animations.mjs : vérifie le choix des animations en main (sans le jeu).
import assert from 'node:assert/strict'
import { animationsEnMain, clipsCouteau, clipsDans, clipsGants } from '../pipeline/lib/animations.mjs'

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
console.log('animations : tous les tests passent')
