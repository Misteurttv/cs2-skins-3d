// Builds the viewer's data for every knife, glove and agent in Combo Skin's catalog (pinned in items.json, see
// lib/catalog.mjs) from the copied game files.
//
//   node build.mjs [--items items.json] [--only <item>[,<item>…]]
//
// Incremental: extraction is cached by each source file's CRC32 (lib/extract.mjs) and every output is written only
// when its bytes change, so a run with nothing changed decodes nothing and touches no file. work/changes.json lists
// what this run found changed in the copies and what it redid; work/build-report.json what was built and what failed.
//
// Reads only the copies (C:/cs2-data/source, through the C# tool) and writes only under C:/cs2-data/extracted:
//   work/                  intermediate files (model and material dumps, items_game, localization)
//   web/extracted/game/    models (.glb) and textures (.png, .exr) at their game paths
//   web/extracted/viewer/  the viewer's JSON: index, items, kits, agents, first person
// Run convert-shaders.mjs (after shader-dump) for the compositing shaders.

import { existsSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { changes, extract, pakIndex, writeIfChanged } from './lib/extract.mjs'
import { VANILLA, buildList, readCatalog } from './lib/catalog.mjs'
import { parseKv1, parseLocalization } from './lib/kv1.mjs'
import { filterGlb } from './lib/glb.mjs'
import { boneHash, parseKv3 } from './lib/kv3.mjs'
import { EXTRACTED, GAME_ROOT, VIEWER_DATA, insideRoot, parseArgs } from './lib/paths.mjs'
import { fabriquerSons } from './lib/sons.mjs'
import { animationsEnMain, clipsArme, clipsCouteau, clipsDans as clipsDuDossier, clipsGants } from './lib/animations.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const args = parseArgs(process.argv.slice(2))
const config = JSON.parse(readFileSync(args.items ?? path.join(here, 'items.json'), 'utf8'))
const WORK = path.join(EXTRACTED, 'work')
const started = Date.now()

const strip = (p) => p.replace(/_c$/, '')
const workFile = (gamePath, ext) => path.join(WORK, 'files', strip(gamePath) + ext)
const readJson = (f) => JSON.parse(readFileSync(f, 'utf8'))
const rewritten = []
const writeJson = (rel, data) => {
  const f = insideRoot(EXTRACTED, path.join(VIEWER_DATA, rel))
  if (writeIfChanged(f, JSON.stringify(data))) rewritten.push(rel)
  return f
}
/** What failed, by item and finish: the build goes on without them and lists them in work/build-report.json. */
const failures = []
const fail = (item, kit, stage, error) => {
  failures.push({ item, kit, stage, error: String(error?.message ?? error) })
  console.warn(`  ${item}${kit ? ' | ' + kit : ''} (${stage}): ${error?.message ?? error}`)
}

// ── The game's file list, items_game and the localization ──────────────────────────────────────────────────────────
const { files: FILES, changed: sourceChanges } = pakIndex()
/** The compiled vcompmats by file name (a kit's is found by its name). */
const compmats = new Map()
for (const f of FILES) {
  if (!f.endsWith('.vcompmat_c')) continue
  const base = path.posix.basename(f)
  if (!compmats.has(base)) compmats.set(base, [])
  compmats.get(base).push(strip(f))
}

extract([
  { kind: 'raw', path: 'scripts/items/items_game.txt', out: path.join(WORK, 'items_game.txt') },
  { kind: 'raw', path: 'resource/csgo_english.txt', out: path.join(WORK, 'csgo_english.txt') },
], path.join(WORK, 'jobs-0'))
const IG = parseKv1(readFileSync(path.join(WORK, 'items_game.txt'), 'utf8')).items_game
const LOC = parseLocalization(readFileSync(path.join(WORK, 'csgo_english.txt')))
const tr = (token) => (token ? LOC[token.replace(/^#/, '').toLowerCase()] ?? token : '')

const itemDef = (name) => {
  const [index, def] = Object.entries(IG.items).find(([, d]) => d.name === name) ?? []
  if (!def) throw new Error('item not in items_game: ' + name)
  // The prefab chain's values under the item's own.
  const chain = []
  for (let p = def.prefab; p; p = IG.prefabs[p]?.prefab) chain.unshift(IG.prefabs[p] ?? {})
  return { index: Number(index), ...Object.assign({}, ...chain), ...def }
}
const paintKit = (name) => {
  const [index, kit] = Object.entries(IG.paint_kits).find(([, k]) => k.name === name) ?? []
  if (!kit) throw new Error('paint kit not in items_game: ' + name)
  return { index: Number(index), ...kit, rarity: IG.paint_kits_rarity?.[name] ?? null }
}
/**
 * The finish's English name. Doppler and Gamma Doppler kits share one name in the game's text; their phase (the
 * market's "Doppler (Ruby)", "Gamma Doppler (Phase 2)") is in the kit's own name only.
 */
const PHASES = { ruby: 'Ruby', sapphire: 'Sapphire', blackpearl: 'Black Pearl', emerald: 'Emerald' }
const kitDisplayName = (kit) => {
  const name = tr(kit.description_tag)
  const phase = /_phase(\d)/.exec(kit.name)?.[1]
  const gem = /^am_(ruby|sapphire|blackpearl|emerald)_marbleized/.exec(kit.name)?.[1]
  return phase ? `${name} (Phase ${phase})` : gem ? `${name} (${PHASES[gem]})` : name
}

// ── What to build: the catalog ─────────────────────────────────────────────────────────────────────────────────────
// Counter Zone: with --guns-only the knives' catalog is not needed (the guns come from the game files).
const list = args['guns-only'] ? buildList({ skins: [], agents: [] }, IG) : buildList(readCatalog(config.catalog), IG)
const only = args.only ? new Set(String(args.only).split(',')) : null
const wantItem = (name) => !only || only.has(name)
const kitsFor = (item, names) => names.flatMap((n) => {
  if (n === VANILLA) return [{ name: VANILLA, index: 0, rarity: null, vanilla: true }]
  try { return [paintKit(n)] } catch (e) { fail(item, n, 'items_game', e); return [] }
})
let knives = Object.entries(list.knives).filter(([n]) => wantItem(n)).map(([name, kits]) => ({ def: itemDef(name), kits: kitsFor(name, kits) }))
let gloves = Object.entries(list.gloves).filter(([n]) => wantItem(n)).map(([name, kits]) => ({ def: itemDef(name), kits: kitsFor(name, kits) }))
let agents = list.agents.filter((n) => !only || only.has(n) || only.has('agents')).map(itemDef)

// ── Counter Zone: the guns, read from the game files themselves (not the catalog) ──────────────────────────────────
// Every gun finish has its own item picture in pak01 (panorama/images/econ/default_generated/<item>_<kit>_light_png),
// so this list follows each CS2 update with nothing to pin. --only weapon_ak47 builds one gun; --guns-only skips the
// knives, gloves and agents (Counter Zone only wants the guns). Knives (weapon_knife_*, weapon_bayonet) stay theirs.
const isKnife = (name) => /^weapon_(knife|bayonet)/.test(name)
const gunNames = new Set(Object.values(IG.items).filter((d) => /^weapon_/.test(d.name ?? '') && !isKnife(d.name) && d.name !== 'weapon_c4').map((d) => d.name))
const kitNames = new Set(Object.values(IG.paint_kits).map((k) => k.name))
const gunKits = {}
/** Counter Zone : l'image officielle de chaque skin (icône de l'inventaire), pour les miniatures et les comparaisons. */
const gunIcons = {}
{
  const byLength = [...gunNames, ...Object.keys(list.knives), ...Object.keys(list.gloves)].sort((a, b) => b.length - a.length)
  for (const f of FILES) {
    const m = /^panorama\/images\/econ\/default_generated\/(.+)_light_png\.vtex_c$/.exec(f)
    if (!m) continue
    const item = byLength.find((n) => m[1].startsWith(n + '_'))
    if (!item) continue
    const kit = m[1].slice(item.length + 1)
    if (!kitNames.has(kit)) continue
    gunIcons[`${item}|${kit}`] = strip(f)
    if (!gunNames.has(item)) continue
    const l = (gunKits[item] ??= [])
    if (!l.includes(kit)) l.push(kit)
    gunIcons[`${item}|${kit}`] = strip(f)
  }
}
let guns = Object.entries(gunKits).filter(([n]) => wantItem(n)).sort(([a], [b]) => a.localeCompare(b))
  .map(([name, kits]) => ({ def: itemDef(name), kits: kitsFor(name, kits.sort()) }))
if (args['guns-only']) { knives = []; gloves = []; agents = [] }

// ── Counter Zone : fabriquer une partie seulement, sans perdre le reste ─────────────────────────────────────────────
// --categories armes,couteaux,gants,agents,bibliotheque : seulement ces familles. --arme <nom> : seulement les armes
// dont le nom contient ce texte (ex. « USP », « M4 »). Ce qui avait déjà été fabriqué (noté dans index.json, cz.faits
// et la liste des skins) reste dans l'index : c'est relu depuis le cache, sans rien refaire.
const ARME = args.arme ? String(args.arme).toLowerCase().trim() : null
const CATS = ARME ? new Set() : args.categories ? new Set(String(args.categories).split(',')) : null
let ancienIndex = null
try { ancienIndex = JSON.parse(readFileSync(path.join(VIEWER_DATA, 'index.json'), 'utf8')) } catch { /* premier lancement */ }
const dejaFaits = new Set(ancienIndex?.cz?.faits ?? [])
const dejaKit = new Set((ancienIndex?.skins ?? []).map((x) => `${x.item}|${x.kit}`))
const demande = (cat) => !CATS || CATS.has(cat)
if (CATS) {
  const armeVoulue = (g) => ARME ? (g.def.name.toLowerCase() === ARME || tr(g.def.item_name).toLowerCase().includes(ARME)) : demande('armes')
  if (ARME && !guns.some(armeVoulue)) throw new Error(`aucune arme ne correspond a « ${args.arme} »`)
  if (ARME) console.log(`armes choisies : ${guns.filter(armeVoulue).map((g) => tr(g.def.item_name)).join(', ')}`)
  guns = guns.map((g) => armeVoulue(g) ? g : { ...g, kits: g.kits.filter((k) => dejaKit.has(`${g.def.name}|${k.name}`)) }).filter((g) => g.kits.length)
  // Counter Zone : « animations » (le couteau en main) a besoin des couteaux, des gants et des bras des agents.
  if (!demande('couteaux') && !demande('animations') && !dejaFaits.has('couteaux')) knives = []
  if (!demande('gants') && !demande('animations') && !dejaFaits.has('gants')) gloves = []
  if (!demande('agents') && !demande('animations') && !dejaFaits.has('agents')) agents = []
}
const faitsApres = new Set(dejaFaits)
if (!args['guns-only'] && !only) for (const c of ['armes', 'couteaux', 'gants', 'agents', 'bibliotheque', 'charms', 'extras', 'animations']) if (!ARME && demande(c)) faitsApres.add(c)
if (!args['guns-only'] && !only && !ARME && CATS?.has('animations')) for (const c of ['couteaux', 'gants', 'agents']) faitsApres.add(c)
if (args['guns-only'] && !only) faitsApres.add('armes')

// ── Counter Zone : la bibliothèque des stickers, patchs et porte-clés (leurs images officielles, lues dans le jeu) ──
// items_game liste chaque sticker (sticker_kits.*.sticker_material → panorama/images/econ/stickers/<x>_png), chaque
// patch (patch_material) et chaque porte-clés (keychain_definitions.*.image_inventory). Pas avec --guns-only ni --only.
const econ = { stickers: [], patches: [], keychains: [] }
if (!args['guns-only'] && !only && !args['sans-autocollants'] && (demande('bibliotheque') || dejaFaits.has('bibliotheque'))) {
  const icone = (rel) => { const f = `panorama/images/${rel}_png.vtex`; return FILES.has(f + '_c') ? f : null }
  for (const [id, k] of Object.entries(IG.sticker_kits ?? {})) {
    if (!k || typeof k !== 'object' || id === '0') continue
    const nom = tr(k.item_name) || k.name
    if (k.sticker_material) { const i = icone(`econ/stickers/${k.sticker_material}`); if (i) econ.stickers.push({ id: Number(id), name: nom, code: k.name, icon: i }) }
    else if (k.patch_material) { const i = icone(`econ/patches/${k.patch_material}`); if (i) econ.patches.push({ id: Number(id), name: nom, code: k.name, icon: i }) }
  }
  for (const [id, k] of Object.entries(IG.keychain_definitions ?? {})) {
    if (!k || typeof k !== 'object' || !k.image_inventory) continue
    const i = icone(k.image_inventory); if (i) econ.keychains.push({ id: Number(id), name: tr(k.loc_name) || k.name, code: k.name, icon: i })
  }
  console.log(`bibliotheque : ${econ.stickers.length} stickers, ${econ.patches.length} patchs, ${econ.keychains.length} porte-cles`)
}
// Counter Zone (19/12) : les patchs en 3D (choix « extras ») ont besoin de leur image brodée. Avant, elle n'était lue que
// si la bibliothèque (stickers, patchs, porte-clés) était fabriquée aussi : avec « extras » seul, patches.json restait VIDE
// (« No patch » sur le site). On lit donc les patchs ici aussi, et seulement eux (pas les stickers : ça ne rallonge rien).
if (!econ.patches.length && !args['guns-only'] && !only && !ARME && (demande('extras') || dejaFaits.has('extras'))) {
  const icone = (rel) => { const f = `panorama/images/${rel}_png.vtex`; return FILES.has(f + '_c') ? f : null }
  for (const [id, k] of Object.entries(IG.sticker_kits ?? {})) {
    if (!k || typeof k !== 'object' || id === '0' || !k.patch_material) continue
    const i = icone(`econ/patches/${k.patch_material}`)
    if (i) econ.patches.push({ id: Number(id), name: tr(k.item_name) || k.name, code: k.name, icon: i })
  }
  console.log(`extras : ${econ.patches.length} patchs (images brodees) pour la 3D`)
}
if (args['max-kits']) for (const g of guns) g.kits = g.kits.slice(0, Number(args['max-kits']))
console.log(`guns: ${guns.length} weapons, ${guns.reduce((s, g) => s + g.kits.length, 0)} finishes`)
const kitCompmat = (kit, folder) => {
  const found = (compmats.get(`${kit.name}.vcompmat_c`) ?? []).filter((f) => f.startsWith(folder))
  if (found.length !== 1) throw new Error(`${found.length} vcompmat files named ${kit.name} under ${folder}`)
  return found[0]
}
/** Keeps the kits `fn` doesn't throw on (the others are recorded as failures). */
const keepKits = (groups, stage, fn) => {
  for (const g of groups) g.kits = g.kits.filter((kit) => {
    try { fn(kit, g); return true } catch (e) { fail(g.def.name, kit.name, stage, e); return false }
  })
}
keepKits(knives, 'vcompmat', (kit) => { if (!kit.vanilla) kit.compmat = kitCompmat(kit, 'weapons/paints/') })
keepKits(guns, 'vcompmat', (kit) => { kit.compmat = kitCompmat(kit, 'weapons/paints/') })
keepKits(gloves, 'vcompmat', (kit) => { kit.compmat = kitCompmat(kit, 'gloves/paints/') })

/**
 * The attack clips a knife's swings play: the ones the game's knife viewmodel graphs use
 * (animation/graphs/viewmodel/viewmodel_knife*.vnmgraph: every variation's LightMiss selector picks light_miss1 or
 * light_miss2 by attack_variation, HeavyMiss plays heavy_miss1). The misses, since the viewer has nothing to hit.
 */
const ATTACK_CLIPS = ['light_miss1', 'light_miss2', 'heavy_miss1']

/**
 * Each knife's first-person clips. Its viewmodel animations sit in a folder named as its model's
 * (weapons/models/knife/knife_m9/… → animation/anims/viewmodel/knife/knife_m9/): the first idle (idle1_<x>, else
 * idle_<x>), the first inspect (lookat01_<x>) and the swings (ATTACK_CLIPS).
 */
const firstPerson = {}
/** Counter Zone : toutes les animations « en main » du jeu (animation/anims/viewmodel/…), pour chercher les clips par nom. */
const VM_CLIPS = animationsEnMain(FILES)
const clipsDans = (dir) => clipsDuDossier(VM_CLIPS, dir)
/** Le diagnostic des animations (firstperson/animations-diagnostic.json) : ce qui existe et ce qui a été pris. */
const diagAnims = { couteaux: {}, armes: {}, gants: { candidats: [], pris: null } }
for (const { def } of knives) {
  const folder = path.posix.basename(path.posix.dirname(def.model_player))
  const suffix = folder.replace(/^knife_/, '')
  const dir = `animation/anims/viewmodel/knife/${folder}/`
  const has = (clip) => FILES.has(`${dir}${clip}.vnmclip_c`)
  const idle = [`idle1_${suffix}`, `idle_${suffix}`].find(has)
  const inspect = [`lookat01_${suffix}`].find(has)
  if (!idle) { fail(def.name, null, 'clips', `no idle clip in ${dir}`); continue }
  const attacks = ATTACK_CLIPS.filter((a) => has(`${a}_${suffix}`)).map((name) => ({ name, clip: `${name}_${suffix}` }))
  for (const a of ATTACK_CLIPS) if (!attacks.some((x) => x.name === a)) fail(def.name, null, 'clips', `no ${a} clip in ${dir}`)
  // Counter Zone : la sortie du couteau (draw / deploy) et les inspects rares (lookat02, lookat03… : en jeu, parfois à la place du 1er).
  const noms = clipsDans(dir)
  const { sortie: draw, rares } = clipsCouteau(noms, suffix, inspect)
  diagAnims.couteaux[def.name] = { dossier: dir, clips: noms, pris: { repos: idle, inspect: inspect ?? null, sortie: draw, inspectsRares: rares, coups: attacks.map((a) => a.clip) } }
  firstPerson[def.name] = { dir, idle, inspect, attacks, draw, rares, recharges: [] }
}
// Counter Zone : toutes les armes en main, comme les couteaux (+ la recharge). Une arme sans animation n'empêche rien.
if (!args['guns-only']) for (const { def } of guns) {
  const c = clipsArme(VM_CLIPS, def.name)
  if (!c) { fail(def.name, null, 'clips', 'pas d\'animation en main trouvee'); continue }
  const { clips: noms, ...pris } = c
  diagAnims.armes[def.name] = { dossier: c.dir, clips: noms, pris }
  firstPerson[def.name] = { ...pris, arme: true }
}
// Counter Zone : l'inspect des gants (les bras se lèvent pour regarder les gants, l'arme rangée) : la visionneuse le joue
// déjà si firstperson/inspect/gloves_deploy.json et gloves_anim.json existent. Cherché par nom dans les animations en
// main du jeu ; s'il n'est pas trouvé, rien ne casse et le diagnostic liste les clips de gants pour le régler.
const { candidats: gantsCandidats, sortie: gantsSortie, regard: gantsRegard } = clipsGants(VM_CLIPS)
diagAnims.gants.candidats = gantsCandidats
// La liste donne déjà les noms avec .vnmclip : l'ajouter une 2e fois empêchait de trouver le fichier.
const avecVnmclip = (f) => f.replace(/\.vnmclip$/, '') + '.vnmclip'
let gloveClips = (gloves.length || knives.length) && gantsSortie && gantsRegard ? { gloves_deploy: avecVnmclip(gantsSortie), gloves_anim: avecVnmclip(gantsRegard) } : null
diagAnims.gants.pris = gloveClips
const clipPath = (item, clip) => `${firstPerson[item].dir}${clip}.vnmclip`
const clips = [
  ...Object.entries(firstPerson).flatMap(([item, c]) => [c.idle, c.inspect, c.draw, ...c.rares, ...c.attacks.map((a) => a.clip), ...c.recharges.map((a) => a.clip)].filter(Boolean).map((x) => clipPath(item, x))),
  ...Object.values(gloveClips ?? {}),
]
const kvFiles = new Map()
/** Loads KV3 files; returns the ones that failed, with their errors. */
const loadKv = (paths, round) => {
  const todo = [...new Set(paths)].filter((p) => !kvFiles.has(p))
  const r = extract(todo.map((p) => ({ kind: 'kv', path: p, out: workFile(p, '.json') })), path.join(WORK, round))
  const failed = new Map()
  for (const p of todo) {
    const e = r.get(p)
    if (!e || e.error) { failed.set(p, e?.error ?? 'not extracted'); continue }
    kvFiles.set(p, readJson(e.out))
  }
  return failed
}
const models = [...new Set([...knives.map((k) => k.def.model_player), ...guns.map((g) => g.def.model_player), ...gloves.map((g) => g.def.model_player), ...agents.map((a) => a.model_player)])]
// ── Counter Zone : StatTrak, étape A (diagnostic). Tous les fichiers du jeu qui parlent de StatTrak, et ses modèles 3D
// (le petit boîtier), extraits comme les armes pour pouvoir l'afficher ensuite.
const stattrakFichiers = guns.length || knives.length ? [...FILES].filter((f) => /stat_?tra(c)?k/i.test(f)).sort().slice(0, 400) : []
const stattrakModeles = stattrakFichiers.filter((f) => /\.vmdl_c$/.test(f)).map((f) => f.replace(/_c$/, ''))
for (const m of stattrakModeles) if (!models.includes(m)) models.push(m)
// Counter Zone : les charms (porte-clés) en 3D. items_game : keychain_definitions.*.pedestal_display_model (le modèle),
// ses matériaux sont extraits avec ceux des autres modèles. Avec le choix « charms » (ou TOUT), et gardés ensuite.
const FAIRE_CHARMS = !args['guns-only'] && !only && !ARME && (demande('charms') || dejaFaits.has('charms'))
const charmDefs = FAIRE_CHARMS ? Object.entries(IG.keychain_definitions ?? {})
  .filter(([, k]) => k && typeof k === 'object' && k.pedestal_display_model && FILES.has(k.pedestal_display_model + '_c'))
  .map(([id, k]) => ({ id: Number(id), k })) : []
for (const c of charmDefs) if (!models.includes(c.k.pedestal_display_model)) models.push(c.k.pedestal_display_model)
if (FAIRE_CHARMS) console.log(`charms : ${charmDefs.length} modeles 3D`)

// ── Counter Zone (v43.1) : pins et poulets de compagnie en 3D (choix « extras », ou TOUT) ─────────────────────────────
// Pins : chaque objet d'items_game dont le nom commence par « collectible_pin » (ou l'image par collectible_pin) ; son
// modèle = pedestal_display_model / model_player de l'objet ou de ses prefabs, sinon models/inventory_items/<image>.vmdl.
// Poulets : pet_definitions d'items_game (l'œuf, le poussin, les 3 races) ; leurs couleurs = les groupes de matériaux
// du modèle. Tout ce qui n'est pas trouvé est écrit dans la console (le reste est fait quand même).
const FAIRE_EXTRAS = !args['guns-only'] && !only && !ARME && (demande('extras') || dejaFaits.has('extras'))
const pinDefs = [], petDefs = []
if (FAIRE_EXTRAS) {
  const valeur = (def, cle) => { let d = def; for (let i = 0; d && i < 8; i++) { if (d[cle]) return d[cle]; d = d.prefab ? IG.prefabs?.[String(d.prefab).split(' ')[0]] : null } return null }
  const vmdl = (m) => (m && FILES.has(m + '_c') ? m : m && FILES.has(m.replace(/\.mdl$/, '.vmdl') + '_c') ? m.replace(/\.mdl$/, '.vmdl') : null)
  let sansModele = 0
  for (const [index, def] of Object.entries(IG.items ?? {})) {
    if (!def || typeof def !== 'object') continue
    const img = String(valeur(def, 'image_inventory') || '')
    if (!/^collectible_pin/i.test(String(def.name || '')) && !/collectible_pin/i.test(img)) continue
    const base = img.split('/').pop()
    const m = vmdl(valeur(def, 'pedestal_display_model')) || vmdl(valeur(def, 'model_player')) || vmdl(`models/inventory_items/${base}.vmdl`) || vmdl(`models/inventory_items/collectibles/${base}.vmdl`)
    if (!m) { sansModele++; continue }
    pinDefs.push({ index: Number(index), name: tr(valeur(def, 'item_name')) || def.name, model: m, rarity: null })
  }
  for (const [id, p] of Object.entries(IG.pet_definitions ?? {})) {
    if (!p || typeof p !== 'object') continue
    const m = vmdl(p.pedestal_display_model || p.model || p.model_player)
    if (!m) { console.warn(`  poulet ${p.name || id} : modele introuvable`); continue }
    petDefs.push({ id: Number(id), name: tr(p.loc_name || p.item_name) || p.name || `pet ${id}`, key: p.name || String(id), model: m })
  }
  for (const x of [...pinDefs, ...petDefs]) if (!models.includes(x.model)) models.push(x.model)
  console.log(`extras : ${pinDefs.length} pins en 3D${sansModele ? ` (${sansModele} sans modele 3D dans le jeu)` : ''}, ${petDefs.length} poulets / oeufs (pet_definitions${IG.pet_definitions ? '' : ' ABSENT de items_game'})`)
}
{
  const bad = new Map()
  const r = extract([
    ...models.map((m) => ({ kind: 'model', path: m, out: path.join(GAME_ROOT, m.replace(/\.vmdl$/, '.json')) })),
    ...clips.map((c) => ({ kind: 'clip', path: c, out: workFile(c, '.json') })),
  ], path.join(WORK, 'jobs-1'))
  for (const [p, e] of r) if (e.error) bad.set(p, e.error)
  if (gloveClips && Object.values(gloveClips).some((p) => bad.has(p))) {
    for (const p of Object.values(gloveClips)) if (bad.has(p)) fail('gants', null, 'clips', `${p}: ${bad.get(p)}`)
    gloveClips = null
    diagAnims.gants.pris = null
  }
  for (const [item, c] of Object.entries(firstPerson)) {
    // Counter Zone : une arme dont seul l'inspect est illisible garde ses autres animations.
    if (c.arme && c.inspect && bad.has(clipPath(item, c.inspect))) { fail(item, null, 'clips', `${clipPath(item, c.inspect)}: ${bad.get(clipPath(item, c.inspect))}`); c.inspect = null }
    const clip = [c.idle, c.inspect].filter(Boolean).map((x) => clipPath(item, x)).find((p) => bad.has(p))
    if (clip) { fail(item, null, 'clips', `${clip}: ${bad.get(clip)}`); delete firstPerson[item]; continue }
    // A swing that can't be decoded is left out; the knife keeps the others.
    // Counter Zone : une sortie ou un inspect rare illisible est laissé de côté ; le couteau garde le reste.
    if (c.draw && bad.has(clipPath(item, c.draw))) { fail(item, null, 'clips', `${clipPath(item, c.draw)}: ${bad.get(clipPath(item, c.draw))}`); c.draw = null }
    c.rares = c.rares.filter((r) => { const p = clipPath(item, r); if (bad.has(p)) fail(item, null, 'clips', `${p}: ${bad.get(p)}`); return !bad.has(p) })
    const lisible = (a) => {
      const p = clipPath(item, a.clip)
      if (bad.has(p)) fail(item, null, 'clips', `${p}: ${bad.get(p)}`)
      return !bad.has(p)
    }
    c.attacks = c.attacks.filter(lisible)
    c.recharges = c.recharges.filter(lisible)
  }
  const okModel = (name, m) => { if (!bad.has(m)) return true; fail(name, null, 'model', bad.get(m)); return false }
  knives = knives.filter((k) => okModel(k.def.name, k.def.model_player) && (firstPerson[k.def.name] || false))
  gloves = gloves.filter((g) => okModel(g.def.name, g.def.model_player))
  guns = guns.filter((g) => okModel(g.def.name, g.def.model_player))
  for (const [item, c] of Object.entries(firstPerson)) if (c.arme && !guns.some((g) => g.def.name === item)) delete firstPerson[item]
  agents = agents.filter((a) => okModel(a.name, a.model_player))
}
const modelInfo = (m) => readJson(path.join(GAME_ROOT, m.replace(/\.vmdl$/, '.json')))
const allKits = () => [...knives, ...guns, ...gloves].flatMap((x) => x.kits.filter((k) => !k.vanilla))

// ── Round 2: kit includes (recursive), paint materials, model materials ────────────────────────────────────────────
{
  const failed = loadKv(allKits().map((k) => k.compmat), 'jobs-2')
  keepKits([...knives, ...guns, ...gloves], 'vcompmat', (kit) => { if (!kit.vanilla && failed.has(kit.compmat)) throw new Error(`${kit.compmat}: ${failed.get(kit.compmat)}`) })
}
for (let depth = 0; depth < 4; depth++) {
  const includes = [...kvFiles.values()].flatMap((doc) => procedures(doc).flatMap((p) => p.m_vecCompMatIncludes ?? [])).map(strip).filter((p) => !kvFiles.has(p))
  if (!includes.length) break
  for (const [p, e] of loadKv(includes, `jobs-2-${depth}`)) console.warn(`  include ${p}: ${e}`)
}
/** A vcompmat's assembly procedures, its includes' first. */
function procedures(doc) {
  return (doc.m_Points ?? []).flatMap((pt) => pt.m_vecCompositeMaterialAssemblyProcedures ?? [])
}
function allProcedures(compmat) {
  const doc = kvFiles.get(compmat)
  if (!doc) throw new Error(`${compmat} could not be read`)
  return procedures(doc).flatMap((p) => [...(p.m_vecCompMatIncludes ?? []).map(strip).flatMap(allProcedures), p])
}

const materials = new Map()
const loadMaterials = (paths, round) => {
  const todo = [...new Set(paths.map(strip))].filter((p) => !materials.has(p))
  const r = extract(todo.map((p) => ({ kind: 'material', path: p, out: workFile(p, '.json') })), path.join(WORK, round))
  for (const p of todo) {
    const e = r.get(p)
    if (e?.error) { console.warn(`  material ${p}: ${e.error}`); continue }
    materials.set(p, readJson(e.out))
  }
}
keepKits([...knives, ...guns, ...gloves], 'vcompmat', (kit) => {
  if (kit.vanilla) return
  kit.procedures = allProcedures(kit.compmat)
  kit.containers = containers(kit.procedures)
  // Classic kits name their paint as a specific material; the newer gloves as a loose resource-material variable.
  const paintVar = (kit.containers.paint?.m_vecLooseVariables ?? []).find((v) => v.m_nVariableType === 'LOOSE_VARIABLE_TYPE_RESOURCE_MATERIAL')
  kit.paint = strip(kit.containers.paint?.m_strSpecificContainerMaterial ?? paintVar?.m_strResourceMaterial ?? '')
  if (!kit.paint) throw new Error(`${kit.name}: no paint material in its vcompmat`)
  // The newer gloves' passes start from the compositor template (workshop/paintkits/templates/glove_compositor.vmat).
  const compositor = kit.containers.paint_compositor?.m_strSpecificContainerMaterial
  kit.compositor = compositor ? strip(compositor) : null
})
/**
 * The materials to extract: every mesh of the knives and gloves; of the agents only the first-person groups (their arms),
 * unless items.json sets agentBodies (the third-person agent view needs the body's textures too).
 */
const agentModels = new Set(agents.map((a) => a.model_player))
const usedMeshes = (m) => modelInfo(m).meshes.filter((me) => config.agentBodies || !agentModels.has(m) || /^firstperson/.test(me.name))
const modelMaterials = models.flatMap((m) => usedMeshes(m).flatMap((me) => me.drawCalls.map((c) => c.material)))
const groupMaterials = petDefs.flatMap((p) => { try { return (modelInfo(p.model).materialGroups ?? []).flatMap((g) => g.materials ?? []) } catch { return [] } })
// Counter Zone : les charms « communauté » (Lil' Happy, Lil' Goop, Lil' Moments…) n'ont pas de modèle à eux : ils prennent
// tous le modèle vierge du Workshop (pedestal_display_model = workshop_blanks/…_default) et leur vrai dessin est dans
// leur propre matériau, keychain_material d'items_game. Sans lui, ils s'affichaient tous en gris, avec la texture vierge.
const charmMaterials = charmDefs.map((c) => c.k.keychain_material).filter((m) => typeof m === 'string' && FILES.has(m + '_c'))
loadMaterials([...allKits().flatMap((k) => [k.paint, k.compositor].filter(Boolean)), ...modelMaterials, ...groupMaterials, ...charmMaterials], 'jobs-3')
keepKits([...knives, ...guns, ...gloves], 'material', (kit) => {
  if (!kit.vanilla && !materials.has(kit.paint)) throw new Error(`paint material ${kit.paint} could not be read`)
})

// ── Round 3: the knives' composite inputs ──────────────────────────────────────────────────────────────────────────
const compositeInputs = (mat) => (mat?.attributes?.composite_inputs ? strip(mat.attributes.composite_inputs) : null)
loadMaterials(modelMaterials.map((m) => compositeInputs(materials.get(strip(m)))).filter(Boolean), 'jobs-4')

// ── Counter Zone: each gun's sticker masks (weapons/models/<gun>/materials/stickers/*sticker_mask*) ─────────────────
/** model path → { hd, legacy }: the vtex of the mask that says where stickers may go on each body. */
const stickerMasks = {}
for (const { def } of guns) {
  const dir = path.posix.dirname(def.model_player) + '/materials/stickers/'
  const found = [...FILES].filter((f) => f.startsWith(dir) && /sticker_mask/i.test(f) && f.endsWith('.vtex_c')).map(strip)
  stickerMasks[def.model_player] = { hd: found.find((f) => !/legacy/i.test(f)) ?? null, legacy: found.find((f) => /legacy/i.test(f)) ?? null, all: found }
}

// ── Round 4: textures ──────────────────────────────────────────────────────────────────────────────────────────────
const textureFiles = new Map()
const missingTextures = new Set()
// ── Counter Zone : les matériaux des stickers (pour les coller sur l'arme en 3D) ───────────────────────────────────
// items_game : sticker_kits.*.sticker_material « dreamhack/dh_gologo1 » → stickers/dreamhack/dh_gologo1.vmat.
const stickerMats = new Map()
if (econ.stickers.length) {
  for (const e of econ.stickers) {
    const k = IG.sticker_kits?.[e.id]; if (!k?.sticker_material) continue
    const m = [`stickers/${k.sticker_material}.vmat`, `materials/stickers/${k.sticker_material}.vmat`].find((c) => FILES.has(c + '_c'))
    if (m) stickerMats.set(e, m)
  }
  loadMaterials([...stickerMats.values()], 'jobs-stickers')
  console.log(`stickers 3D : ${[...stickerMats.values()].filter((m) => materials.has(m)).length} materiaux sur ${econ.stickers.length} stickers`)
}

/** Each texture's average colour (its vtex Reflectivity), by file under GAME_ROOT: the newer gloves' TextureAverageColor. */
const textureAverages = {}
{
  const wanted = new Set()
  for (const m of materials.values()) for (const t of Object.values(m.textures)) wanted.add(strip(t))
  for (const m of Object.values(stickerMasks)) for (const t of m.all) wanted.add(t)
  for (const g of [...guns, ...knives, ...gloves]) for (const kit of g.kits) { const i = gunIcons[`${g.def.name}|${kit.name}`]; if (i) wanted.add(i) }
  for (const l of Object.values(econ)) for (const e of l) wanted.add(e.icon)
  for (const kit of allKits()) for (const c of Object.values(kit.containers ?? {})) for (const t of Object.values(looseTextureVtex(c))) wanted.add(t)
  const r = extract([...wanted].filter((t) => FILES.has(t + '_c')).map((t) => ({ kind: 'texture', path: t, out: path.join(GAME_ROOT, t.replace(/\.vtex$/, '.png')) })), path.join(WORK, 'jobs-5'))
  for (const [p, e] of r) {
    if (e.error) { console.warn(`  texture ${p}: ${e.error}`); continue }
    textureFiles.set(p, path.relative(GAME_ROOT, e.out).replace(/\\/g, '/'))
    if (e.reflectivity) textureAverages[textureFiles.get(p)] = e.reflectivity.map((x) => Math.round(x * 1e5) / 1e5)
  }
  const missing = [...wanted].filter((t) => !textureFiles.has(t))
  for (const t of missing) missingTextures.add(t)
  if (missing.length) console.log(`  ${missing.length} textures not in pak01 (left out; the viewer uses neutral defaults): ${missing.slice(0, 4).join(', ')}${missing.length > 4 ? ', …' : ''}`)
}
/** A material texture → its file under GAME_ROOT (.png or .exr), or null when it couldn't be extracted. */
const tex = (vtex) => (vtex ? textureFiles.get(strip(vtex)) ?? null : null)

// ── The vcompmat's containers, rolls and passes ────────────────────────────────────────────────────────────────────
/** The input containers by alias; a kit's own loose variables override the included ones of the same alias. */
function containers(procs) {
  const out = {}
  for (const p of procs) {
    for (const c of p.m_vecCompositeInputContainers ?? []) {
      const prev = out[c.m_strAlias]
      if (prev && c.m_vecLooseVariables) {
        const vars = new Map((prev.m_vecLooseVariables ?? []).map((v) => [v.m_strName, v]))
        for (const v of c.m_vecLooseVariables) vars.set(v.m_strName, v)
        out[c.m_strAlias] = { ...prev, ...c, m_vecLooseVariables: [...vars.values()] }
      } else out[c.m_strAlias] = c
    }
  }
  return out
}
const looseValue = (v) => {
  const t = v.m_nVariableType
  if (/FLOAT(\d)/.test(t)) return ['X', 'Y', 'Z', 'W'].slice(0, Number(/FLOAT(\d)/.exec(t)[1])).map((c) => v[`m_flValueFloat${c}`] ?? 0)
  // Counter Zone : les couleurs des skins récents (COLOR4, 0 à 255), à la même échelle que celles des matériaux (0 à 1).
  if (/COLOR4/.test(t)) { const c = v.m_cValueColor4 ?? [255, 255, 255, 255]; return [0, 1, 2, 3].map((i) => Math.round(((c[i] ?? 255) / 255) * 1e6) / 1e6) }
  if (/INTEGER/.test(t)) return v.m_nValueIntX ?? 0
  if (/BOOLEAN/.test(t)) return v.m_bValueBoolean ? 1 : 0
  return null
}
const looseParams = (c) => Object.fromEntries((c?.m_vecLooseVariables ?? []).map((v) => {
  const x = looseValue(v)
  return [v.m_strName, Array.isArray(x) && x.length === 1 ? x[0] : x]
}).filter(([, x]) => x !== null))
/** Counter Zone : les textures d'un conteneur de variables libres (LOOSE_VARIABLE_TYPE_RESOURCE_TEXTURE), comme le font
 * les skins récents (exposed_params) : nom → chemin .vtex dans le jeu. L'outil d'origine les sautait. */
function looseTextureVtex(c) {
  return Object.fromEntries((c?.m_vecLooseVariables ?? [])
    .filter((v) => /RESOURCE_TEXTURE/.test(v.m_nVariableType ?? '') && v.m_strTextureRuntimeResourcePath)
    .map((v) => [v.m_strName, strip(v.m_strTextureRuntimeResourcePath)]))
}
const looseTextures = (c) => Object.fromEntries(Object.entries(looseTextureVtex(c)).map(([k, v]) => [k, tex(v)]).filter(([, v]) => v))
const looseBounds = (v) => {
  if (!v?.m_bHasFloatBounds) return null
  const n = Number(/FLOAT(\d)/.exec(v.m_nVariableType)?.[1] ?? 1)
  const cs = ['X', 'Y', 'Z', 'W'].slice(0, n)
  return { min: cs.map((c) => v[`m_flValueFloat${c}_Min`] ?? 0), max: cs.map((c) => v[`m_flValueFloat${c}_Max`] ?? 1) }
}
function walkMutators(list, fn) {
  for (const m of list ?? []) {
    fn(m)
    walkMutators(m.m_vecConditionalMutators, fn)
  }
}
/** The seed's rolls in order (every RANDOM_ROLL mutator), with the bounds their containers give. */
function kitRolls(kit) {
  const rolls = []
  const groups = []
  for (const p of kit.procedures) walkMutators(p.m_vecPropertyMutators, (m) => {
    if (m.m_nMutatorCommandType !== 'COMP_MAT_PROPERTY_MUTATOR_RANDOM_ROLL_INPUT_VARIABLES') return
    const vars = []
    for (const spec of m.m_vecRandomRollInputVars_InputVarsToRoll ?? []) {
      const [alias, name, comps = 'x'] = spec.split('.')
      const v = (kit.containers[alias]?.m_vecLooseVariables ?? []).find((x) => x.m_strName === name)
      const b = looseBounds(v)
      const n = comps.length
      rolls.push(b ? { var: name, min: b.min.slice(0, n), max: b.max.slice(0, n) } : { var: name, fixed: true })
      vars.push(`${name}.${comps}`)
    }
    // Its conditions (VALUE_EQUALS on the kit's flags or the hand's seed_offset), negated when m_bPassWhenTrue is false.
    const when = (m.m_vecConditions ?? []).filter((c) => c.m_nMutatorCondition.endsWith('VALUE_EQUALS')).map((c) => ({
      container: c.m_strMutatorConditionContainerName, var: c.m_strMutatorConditionContainerVarName,
      value: c.m_strMutatorConditionContainerVarValue, not: c.m_bPassWhenTrue === false,
    }))
    groups.push({ seed: (m.m_strRandomRollInputVars_SeedInputVar ?? '').split('.').pop() || 'g_nRandomSeed', vars, when })
  })
  return { rolls, groups }
}

/** A material's values as KitData params: features and ints, floats, vectors (vectors cut to their used size). */
function materialParams(mat) {
  const params = { ...mat.ints, ...mat.floats }
  for (const [k, v] of Object.entries(mat.vectors)) params[k] = /^g_vColor\d$/.test(k) ? v.slice(0, 3) : v
  return params
}
const materialTextures = (mat, keepVtex = false) => Object.fromEntries(Object.entries(mat.textures).map(([k, v]) => {
  if (keepVtex) return [k, tex(v) ? strip(v) : null]
  return [k, tex(v)]
}).filter(([, v]) => v))

/**
 * The vcompmat's mutators as the viewer's layers. A GENERATE_TEXTURE pass starts from its initial container; copies
 * from "paint" and the loose variables are resolved here, copies from the target material and the item's composite
 * inputs stay as references (they depend on the item). Conditions on containers this kit doesn't have are false.
 */
function kitPasses(kit, paintMat) {
  const paint = { params: materialParams(paintMat), textures: materialTextures(paintMat) }
  const source = (alias) => {
    if (alias === 'paint') return { literal: paint }
    if (alias === 'target' || alias === 'composite_inputs') return { ref: alias }
    const c = kit.containers[alias]
    const specific = c?.m_strSpecificContainerMaterial && materials.get(strip(c.m_strSpecificContainerMaterial))
    if (specific) return { literal: { params: materialParams(specific), textures: materialTextures(specific) } }
    if (c?.m_vecLooseVariables) return { literal: { params: looseParams(c), textures: looseTextures(c) } }
    return null
  }
  const conditionsHold = (m) => (m.m_vecConditions ?? []).every((c) => {
    const alias = c.m_strMutatorConditionContainerName
    // Conditions on the item's own containers are left to the runtime layers they guard (always copied there).
    // Those on the hand (handedness, material_seed) are left to the viewer, which sets what they guard per hand.
    if (alias === 'composite_inputs' || alias === 'target') return false
    const src = source(alias)
    if (!src?.literal) return false
    const has = c.m_strMutatorConditionContainerVarName in src.literal.params || c.m_strMutatorConditionContainerVarName in src.literal.textures
    let holds
    if (c.m_nMutatorCondition.endsWith('VALUE_EXISTS')) holds = has
    else if (c.m_nMutatorCondition.endsWith('VALUE_EQUALS')) holds = String(src.literal.params[c.m_strMutatorConditionContainerVarName]) === c.m_strMutatorConditionContainerVarValue
    else return false
    return c.m_bPassWhenTrue === false ? !holds : holds
  })
  const layersFor = (instructions, initial) => {
    const layers = []
    const init = initial && source(initial)
    if (init?.literal) layers.push(init.literal)
    else if (init?.ref) layers.push({ container: init.ref })
    for (const m of instructions ?? []) {
      if (!conditionsHold(m)) continue
      const t = m.m_nMutatorCommandType
      if (t === 'COMP_MAT_PROPERTY_MUTATOR_COPY_MATCHING_KEYS') {
        const s = source(m.m_strCopyMatchingKeys_InputContainerSrc)
        if (s?.literal) layers.push(s.literal)
        else if (s?.ref) layers.push({ container: s.ref })
      } else if (t === 'COMP_MAT_PROPERTY_MUTATOR_COPY_PROPERTY') {
        const s = source(m.m_strCopyProperty_InputContainerSrc)
        const prop = m.m_strCopyProperty_InputContainerProperty
        const target = m.m_strCopyProperty_TargetProperty
        if (s?.ref) layers.push({ copy: [s.ref, prop, target] })
        else if (s?.literal) {
          if (prop in s.literal.params) layers.push({ params: { [target]: s.literal.params[prop] }, textures: {} })
          else if (s.literal.textures[prop]) layers.push({ params: {}, textures: { [target]: s.literal.textures[prop] } })
        }
      } else if (t === 'COMP_MAT_PROPERTY_MUTATOR_SET_VALUE') {
        const v = m.m_nSetValue_Value
        const x = looseValue(v)
        if (x !== null) layers.push({ params: { [v.m_strName]: Array.isArray(x) && x.length === 1 ? x[0] : x }, textures: {} })
      }
    }
    return layers
  }
  const passes = {}
  const materialLayers = []
  for (const p of kit.procedures) {
    for (const m of p.m_vecPropertyMutators ?? []) {
      if (m.m_nMutatorCommandType === 'COMP_MAT_PROPERTY_MUTATOR_GENERATE_TEXTURE') {
        passes[m.m_strGenerateTexture_TargetParam] = layersFor(m.m_vecTexGenInstructions, m.m_strGenerateTexture_InitialContainer)
      } else if (m.m_nMutatorCommandType === 'COMP_MAT_PROPERTY_MUTATOR_COPY_PROPERTY' || m.m_nMutatorCommandType === 'COMP_MAT_PROPERTY_MUTATOR_SET_VALUE') {
        materialLayers.push(...layersFor([m]))
      }
    }
  }
  return { paint, passes, materialLayers }
}

// ── Draw calls ─────────────────────────────────────────────────────────────────────────────────────────────────────
function drawCall(materialPath) {
  const name = strip(materialPath)
  const mat = materials.get(name)
  if (!mat) return { material: name, missing: true }
  const t = mat.textures
  const call = { material: name, shader: mat.shader, color: tex(t.g_tColor), normal: tex(t.g_tNormal), rough: tex(t.g_tMetalness), ao: tex(t.g_tAmbientOcclusion) }
  if (mat.intAttributes?.left) call.leftAttr = true
  const tint = mat.vectors.g_vColorTint
  const amount = mat.floats.g_flModelTintAmount ?? 1
  if (tint && amount > 0 && (tint[0] !== 1 || tint[1] !== 1 || tint[2] !== 1)) call.tint = tint.slice(0, 3).map((x) => 1 - amount + x * amount)
  const ci = materials.get(compositeInputs(mat) ?? '')
  if (ci) {
    const c = ci.textures
    call.composite = {
      uvScale: ci.floats.g_flUvScale1 ?? 1, weaponLength: ci.floats.g_flWeaponLength1 ?? 32, separateChannels: ci.ints.F_SEPARATE_CHANNEL_INPUTS ?? 0,
      ao: tex(c.g_tAmbientOcclusion), color: tex(c.g_tColor), masks: tex(c.g_tMasks), rough: tex(c.g_tMetalness), pos: tex(c.g_tPosition), surface: tex(c.g_tSurface),
    }
  }
  return call
}
const meshDrawCalls = (info) => Object.fromEntries(info.meshes.map((me) => [me.name, me.drawCalls.map((c) => drawCall(c.material))]))
const glbPath = (m) => m.replace(/\.vmdl$/, '.glb')
/**
 * A model's CTiltTwistConstraints (its key values' BoneConstraintList, bones named by hash): each twist bone takes
 * `weight` × its target's roll about `targetAxis`, measured from `offset` (m_qOffset, xyzw), turned about its own `axis`.
 */
function twistConstraints(info) {
  const text = info.keyValueText
  if (!text) return []
  const names = new Map(info.skeleton.bones.map((b) => [boneHash(b), b]))
  const out = []
  for (const c of parseKv3(text).BoneConstraintList ?? []) {
    if (c._class !== 'CTiltTwistConstraint') continue
    const target = c.m_targets?.[0], slave = c.m_slaves?.[0]
    const bone = names.get(slave?.m_nBoneHash), of = names.get(target?.m_nBoneHash)
    if (!bone || !of) continue
    out.push({ bone, target: of, weight: slave.m_flWeight * (target.m_flWeight ?? 1), targetAxis: c.m_nTargetAxis ?? 0, axis: c.m_nSlaveAxis ?? 0, offset: target.m_qOffset })
  }
  return out
}
/** A parent transform (t, q xyzw) times a child's: the child in the parent's parent's space. */
function composeTq(t, q, ct, cq) {
  const [x, y, z, w] = q, [a, b, c, d] = cq
  const rotate = ([vx, vy, vz]) => {
    const ix = w * vx + y * vz - z * vy, iy = w * vy + z * vx - x * vz, iz = w * vz + x * vy - y * vx, iw = -x * vx - y * vy - z * vz
    return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x]
  }
  const r = rotate(ct)
  return [[t[0] + r[0], t[1] + r[1], t[2] + r[2]], [w * a + x * d + y * c - z * b, w * b - x * c + y * d + z * a, w * c + x * b - y * a + z * d, w * d - x * a - y * b - z * c]]
}
const skeleton = (info) => ({ bones: info.skeleton.bones, parents: info.skeleton.parents, pos: info.skeleton.pos, rot: info.skeleton.rot, twists: twistConstraints(info) })

// ── Viewer JSON ────────────────────────────────────────────────────────────────────────────────────────────────────
const index = { items: {}, skins: [] }
const written = []

// Counter Zone : StatTrak. Les points d'accroche de chaque modèle d'arme (rangés dans ses maillages), et parmi eux
// celui du module StatTrak, ramené dans l'espace du modèle (celui des points des stickers et porte-clés).
const accroches = new Map()
// Les couteaux aussi : ils ont leur propre module (plus petit, chiffres gravés).
const avecAccroches = [...guns, ...knives]
if (avecAccroches.length) {
  const r = extract(avecAccroches.map((g) => ({ kind: 'attachments', path: g.def.model_player, out: workFile(g.def.model_player, '.attachments.json') })), path.join(WORK, 'jobs-stattrak'))
  for (const [p, e] of r) if (!e.error) { try { accroches.set(p, readJson(e.out)) } catch { /* illisible */ } } else accroches.set(p, { erreur: e.error })
}
const qMul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
]
const qRot = (q, v) => { const r = qMul(qMul(q, [...v, 0]), [-q[0], -q[1], -q[2], q[3]]); return [r[0], r[1], r[2]] }
/** Tous les points d'accroche trouvés : { nom, os, decalage, rotation } (les noms de champs de VRF peuvent varier). */
function listeAccroches(o, l = []) {
  if (!o || typeof o !== 'object') return l
  if (!Array.isArray(o) && typeof o.m_name === 'string' && (o.m_influenceNames || o.m_vInfluenceOffsets)) {
    l.push({ nom: o.m_name, os: o.m_influenceNames?.[0] ?? null, decalage: o.m_vInfluenceOffsets?.[0] ?? [0, 0, 0], rotation: o.m_vInfluenceRotations?.[0] ?? [0, 0, 0, 1], brut: o })
    return l
  }
  for (const v of Object.values(o)) listeAccroches(v, l)
  return l
}
/** La position (pouces) et la rotation (quaternion) d'une accroche dans l'espace du modèle. */
function versModele(a, squelette) {
  let pos = [0, 0, 0], rot = [0, 0, 0, 1]
  let i = squelette?.bones?.indexOf(a.os) ?? -1
  const chaine = []
  while (i >= 0) { chaine.unshift(i); i = squelette.parents[i] }
  for (const b of chaine) {
    pos = qRot(rot, squelette.pos[b]).map((x, k) => x + pos[k])
    rot = qMul(rot, squelette.rot[b])
  }
  const r = a.rotation.length === 4 ? a.rotation : [0, 0, 0, 1]
  return { pos: qRot(rot, a.decalage).map((x, k) => +(x + pos[k]).toFixed(4)), rot: qMul(rot, r).map((x) => +x.toFixed(6)) }
}
const stattrakDiag = {}
/** Le point du module StatTrak d'un modèle (et celui de son ancien modèle), noté dans le diagnostic. */
function pointStatTrak(def, couteau = false) {
  const acc = accroches.get(def.model_player) ?? {}
  const liste = listeAccroches(acc.meshes ?? []).concat(listeAccroches(acc.model ?? {}))
  const pointST = liste.find((a) => /^stat_?tra(c)?k$/i.test(a.nom)) ?? liste.find((a) => /stat_?tra(c)?k/i.test(a.nom) && !/legacy/i.test(a.nom)) ?? null
  const pointLegacy = liste.find((a) => /^stat_?tra(c)?k_legacy$/i.test(a.nom)) ?? null
  const stattrak = pointST ? { nom: pointST.nom, os: pointST.os, ...versModele(pointST, acc.skeleton) } : null
  // L'ancien modèle de l'arme (skins « legacy ») a son propre point.
  if (stattrak && pointLegacy) stattrak.legacy = versModele(pointLegacy, acc.skeleton)
  stattrakDiag[def.name] = { model: def.model_player, couteau, erreur: acc.erreur ?? null, accroches: liste.map((a) => a.nom), stattrak, brut: pointST?.brut ?? null }
  return stattrak
}

for (const { def, kits } of knives) {
  const info = modelInfo(def.model_player)
  const meshes = meshDrawCalls(info)
  const displayName = tr(def.item_name)
  index.items[def.name] = { displayName, type: 'Knife', glb: true, meshes: Object.keys(meshes), defindex: def.index }
  written.push(writeJson(`items/${def.name}.json`, {
    name: def.name, displayName, type: 'Knife', class: def.name, glb: glbPath(def.model_player), meshes, stickerSlots: [], keychainAnchors: [],
    stattrak: pointStatTrak(def, true),
  }))
  for (const kit of kits) {
    let data
    try {
      data = kit.vanilla ? vanillaKit() : knifeKit(kit)
    } catch (e) { fail(def.name, kit.name, 'kit', e); continue }
    written.push(writeJson(`kits/${kit.name}.json`, data))
    index.skins.push({
      item: def.name, kit: kit.name, name: data.displayName, paintIndex: kit.index, style: data.style,
      shader: data.shader, rarity: kit.rarity, floatMin: data.floatMin, floatMax: data.floatMax, render: '',
      icon: tex(gunIcons[`${def.name}|${kit.name}`]) ?? '',
    })
  }
}

// ── Counter Zone: the guns' items and finishes ─────────────────────────────────────────────────────────────────────
/** The model's StickerMarkup and KeychainMarkup (its key values): sticker slots and charm areas, per body. */
function gunMarkup(info) {
  let kv = {}
  try { kv = info.keyValueText ? parseKv3(info.keyValueText) : {} } catch (e) { kv = {} }
  const stickerSlots = (kv.StickerMarkup ?? []).filter((e) => e && 'Index' in e && 'Offset' in e && !e.Deprecated).map((e) => ({
    index: Number(e.Index), mesh: e.LegacyModel ? 'body_legacy' : 'body_hd', legacy: !!e.LegacyModel,
    offset: [Number(e.Offset[0]), Number(e.Offset[1])], scale: Number(e.Scale ?? 0), rotation: Number(e.Rotation ?? 0),
  }))
  const keychainAnchors = (kv.KeychainMarkup ?? []).filter((e) => Array.isArray(e?.Corners) && e.Corners.length === 12).map((e) => ({
    legacy: !!e.LegacyModel, bone: String(e.BoneName ?? ''), default: !!e.DefaultLocation,
    corners: [0, 3, 6, 9].map((i) => e.Corners.slice(i, i + 3).map(Number)),
  }))
  return { stickerSlots, keychainAnchors, keys: Object.keys(kv), kv }
}
/** What the test run needs to check: each gun's meshes, draw calls and their textures, and what was found for stickers. */
const gunDiagnostics = {}
for (const { def, kits } of guns) {
  const info = modelInfo(def.model_player)
  const meshes = meshDrawCalls(info)
  const masks = stickerMasks[def.model_player] ?? {}
  for (const [mesh, calls] of Object.entries(meshes)) {
    // Chaque corps reçoit SON masque : l'ancien modèle n'a pas le même dépliage que le HD (et certaines armes, comme la
    // M4A4, n'ont pas de masque pour l'ancien modèle dans le jeu : leurs stickers ne sont alors pas découpés).
    const voulu = /legacy/.test(mesh) ? masks.legacy : masks.hd
    const mask = voulu ? tex(voulu) : null
    for (const c of calls) {
      if (/sticker/i.test(c.material) || /sticker/i.test(c.shader ?? '')) c.sticker = true
      else if (mask) c.stickerMask = mask
    }
  }
  const markup = gunMarkup(info)
  const stattrak = pointStatTrak(def)
  const displayName = tr(def.item_name)
  const type = tr(def.item_type_name) || 'Rifle'
  index.items[def.name] = { displayName, type, glb: true, meshes: Object.keys(meshes), defindex: def.index }
  written.push(writeJson(`items/${def.name}.json`, {
    name: def.name, displayName, type, class: def.name, glb: glbPath(def.model_player), meshes,
    stickerSlots: markup.stickerSlots, keychainAnchors: markup.keychainAnchors, stattrak,
  }))
  gunDiagnostics[def.name] = {
    model: def.model_player, type, meshes: Object.fromEntries(Object.entries(meshes).map(([m, calls]) => [m, calls.map((c) => ({
      material: c.material, shader: c.shader, missing: !!c.missing, sticker: !!c.sticker, composite: !!c.composite, stickerMask: c.stickerMask ?? null,
      textures: Object.keys(materials.get(c.material)?.textures ?? {}),
    }))])),
    stickerMaskFiles: masks.all ?? [], stickerSlots: markup.stickerSlots.length, keychainAnchors: markup.keychainAnchors.length, keyValueKeys: markup.keys,
  }
  for (const kit of kits) {
    let data
    try { data = knifeKit(kit) } catch (e) { fail(def.name, kit.name, 'kit', e); continue }
    written.push(writeJson(`kits/${kit.name}.json`, data))
    index.skins.push({
      item: def.name, kit: kit.name, name: data.displayName, paintIndex: kit.index, style: data.style,
      shader: data.shader, rarity: kit.rarity, floatMin: data.floatMin, floatMax: data.floatMax, render: '',
      icon: tex(gunIcons[`${def.name}|${kit.name}`]) ?? '',
    })
  }
}

/** A knife's paint kit: the vcompmat's passes, layers and rolls over its paint material. */
function knifeKit(kit) {
  const paintMat = materials.get(kit.paint)
  const { paint, passes, materialLayers } = kitPasses(kit, paintMat)
  const { rolls, groups } = kitRolls(kit)
  const params = { ...paint.params }
  const textures = { ...paint.textures }
  for (const c of Object.values(kit.containers)) { Object.assign(params, looseParams(c)); Object.assign(textures, looseTextures(c)) }
  // F_PAINT_STYLE absent du gabarit = 0 (couleur unie) pour le shader des armes, pas « aucun style ».
  const style = paintMat.ints.F_PAINT_STYLE ?? params.F_PAINT_STYLE ?? (paintMat.shader === 'csgo_customweapon.vfx' ? 0 : null)
  return {
    name: kit.name, displayName: kitDisplayName(kit), index: kit.index, rarity: kit.rarity,
    floatMin: Number(kit.wear_remap_min ?? 0), floatMax: Number(kit.wear_remap_max ?? 1),
    legacyModel: kit.use_legacy_model === '1', shader: paintMat.shader, style,
    params, textures, rolls, rollGroups: groups, passes, materialLayers,
  }
}
/**
 * A knife without a finish (the catalog's vanilla knives): no paint kit, so the viewer draws the model's own materials
 * (its "bare" style). Paint index 0, as inspect links give a vanilla knife.
 */
function vanillaKit() {
  return {
    name: VANILLA, displayName: 'Vanilla', index: 0, rarity: null, floatMin: 0, floatMax: 1, legacyModel: false,
    shader: null, style: null, params: {}, textures: sharedWear(), rolls: [],
  }
}
/** The weapon-wide wear and grunge every weapon finish's paint names (the bare style samples them, unpainted). */
function sharedWear() {
  for (const k of knives) for (const kit of k.kits) {
    const t = materials.get(kit.paint)?.textures
    const wear = tex(t?.g_tWear), grunge = tex(t?.g_tGrunge)
    if (wear && grunge) return { g_tWear: wear, g_tGrunge: grunge }
  }
  return {}
}

const armsModels = {}
/** The textures the newer gloves' compositor reads averages of. */
const averaged = new Set()
for (const { def, kits } of gloves) {
  const info = modelInfo(def.model_player)
  const meshes = meshDrawCalls(info)
  const displayName = tr(def.item_name)
  index.items[def.name] = { displayName, type: 'Gloves', glb: true, meshes: Object.keys(meshes), defindex: def.index }
  written.push(writeJson(`items/${def.name}.json`, {
    name: def.name, displayName, type: 'Gloves', class: def.name, glb: glbPath(def.model_player), meshes, stickerSlots: [], keychainAnchors: [],
  }))
  armsModels[def.model_player] = skeleton(info)
  for (const kit of kits) {
    let data
    try {
      data = gloveKit(kit)
    } catch (e) { fail(def.name, kit.name, 'kit', e); continue }
    written.push(writeJson(`kits/${kit.name}.json`, data))
    index.skins.push({
      item: def.name, kit: kit.name, name: data.displayName, paintIndex: kit.index, style: null,
      shader: data.shader, rarity: kit.rarity, floatMin: data.floatMin, floatMax: data.floatMax, render: '',
      icon: tex(gunIcons[`${def.name}|${kit.name}`]) ?? '',
    })
  }
}
/** A glove paint kit: classic (its paint material) or newer (the vcompmat's passes over the compositor template). */
function gloveKit(kit) {
  const paintMat = materials.get(kit.paint)
  const { rolls, groups } = kitRolls(kit)
  const common = {
    name: kit.name, displayName: kitDisplayName(kit), index: kit.index, rarity: kit.rarity,
    // Glove kits carry no wear range of their own: the game's default for gloves.
    floatMin: Number(kit.wear_remap_min ?? 0.06), floatMax: Number(kit.wear_remap_max ?? 0.8),
    legacyModel: false, shader: 'csgo_customglove.vfx', style: null,
  }
  if (!kit.compositor) return { ...common, shader: paintMat.shader, params: materialParams(paintMat), textures: materialTextures(paintMat, true), rolls }
  // A newer (v2) glove: the vcompmat's passes over the compositor template and the paint (a csgo_customglove_preview
  // material), the seed's roll groups with their conditions, and the flags those conditions read (bSync…).
  const { passes, materialLayers } = kitPasses(kit, paintMat)
  const params = {}
  for (const c of Object.values(kit.containers)) Object.assign(params, looseParams(c))
  for (const layer of passes.g_tColor) for (const t of Object.values(layer.textures ?? {})) averaged.add(t)
  return { ...common, params, textures: {}, rolls, rollGroups: groups, passes: { g_tColor: passes.g_tColor }, materialLayers, compositor: kit.compositor }
}
index.cz = { faits: [...faitsApres].sort() }
for (const [cle, l] of Object.entries(econ)) index[cle] = l.map((e) => ({ ...e, icon: tex(e.icon) ?? '' })).filter((e) => e.icon)
if (guns.length || knives.length) {
  // Diagnostic StatTrak : à envoyer pour l'étape B (il est aussi dans le rapport léger).
  written.push(writeJson('stattrak-diagnostic.json', { fichiers: stattrakFichiers, modeles: stattrakModeles, module: stattrakModeles.map((m) => { try { return { m, meshes: meshDrawCalls(modelInfo(m)) } } catch (e) { return { m, erreur: String(e) } } }), armes: stattrakDiag }))
  const trouves = Object.values(stattrakDiag).filter((d) => d.stattrak).length
  const couteauxTrouves = Object.values(stattrakDiag).filter((d) => d.stattrak && d.couteau).length
  console.log(`StatTrak : ${stattrakFichiers.length} fichiers, ${stattrakModeles.length} modeles 3D, points trouves sur ${trouves - couteauxTrouves}/${guns.length} armes et ${couteauxTrouves}/${knives.length} couteaux`)
}
written.push(writeJson('index.json', index))
written.push(writeJson('texture_average.json', Object.fromEntries([...averaged].sort().filter((t) => textureAverages[t]).map((t) => [t, textureAverages[t]]))))

// Agents: their models' first-person groups and skeleton. First person loads glb, a copy of the model with only its
// first-person meshes (<model>.fp.glb); the third-person agent view loads body, the whole model.
const agentIndex = { agents: [], models: {} }
for (const a of agents) {
  const info = modelInfo(a.model_player)
  const key = path.basename(a.model_player, '.vmdl')
  const fpGlb = glbPath(a.model_player).replace(/\.glb$/, '.fp.glb')
  try {
    if (filterGlb(path.join(GAME_ROOT, glbPath(a.model_player)), insideRoot(EXTRACTED, path.join(GAME_ROOT, fpGlb)), (name) => /\.firstperson_[^.]*$/.test(name))) rewritten.push(fpGlb)
  } catch (e) { fail(a.name, null, 'first-person model', e); continue }
  agentIndex.models[key] = { glb: fpGlb, body: glbPath(a.model_player), skeleton: skeleton(info), drawCalls: meshDrawCalls(info) }
  const team = a.used_by_classes?.terrorists ? 't' : 'ct'
  agentIndex.agents.push({ id: a.name, index: a.index, name: tr(a.item_name), model: key, team, rarity: a.item_rarity ?? null })
}
// Counter Zone (19/12) : une fabrication SANS les agents (ex. « extras » seul) ne doit pas effacer la liste des agents
// déjà faits : avant, agents.json était réécrit vide et les agents n'étaient plus en 3D sur le site (seulement leur photo).
if (agentIndex.agents.length || !existsSync(path.join(VIEWER_DATA, 'agents.json'))) written.push(writeJson('agents.json', agentIndex))
else console.log('agents : pas fabriques cette fois, agents.json garde la liste d\'avant')

// First person: the knife's pose (its idle's first frame), its inspect, its own skeleton and bind, and the glove skeletons.
const fp = { index: {}, inspect: {}, idle: {}, attack: {}, draw: {}, rare: {}, reload: {} }
const weaponSkeletons = {}, weaponBinds = {}
for (const [item, c] of Object.entries(firstPerson)) {
  const def = itemDef(item)
  const info = modelInfo(def.model_player)
  weaponSkeletons[glbPath(def.model_player)] = skeleton(info)
  // The model-space bind of the bone the knife hangs from (weapon_offset): its mesh is authored around it.
  const s = info.skeleton
  const hang = Math.max(0, s.bones.indexOf('weapon_offset'))
  const chain = []
  for (let b = hang; b >= 0; b = s.parents[b]) chain.unshift(b)
  weaponBinds[item] = chain.reduce(([t, q], b) => composeTq(t, q, s.pos[b], s.rot[b]), [[0, 0, 0], [0, 0, 0, 1]])

  const idle = readJson(workFile(clipPath(item, c.idle), '.json'))
  const frame0 = (track, n) => track.slice(0, n)
  /** The knife's own track in a clip: its secondary animation on a weapon skeleton (weapon, weapon_offset, econ). */
  // Counter Zone : les animations par défaut (USP-S, M4A1-S) peuvent en porter plusieurs : d'abord celle de ce modèle.
  const saPiste = (x) => path.posix.basename(def.model_player, '.vmdl').endsWith('_' + path.posix.basename(x.skeletonName, '.vnmskel'))
  const weaponTrack = (clip) => { const l = (clip.secondary ?? []).filter((x) => /skeletons\/weapons\//.test(x.skeletonName)); return l.find(saPiste) ?? l[0] }
  if (c.arme) Object.assign(diagAnims.armes[item], { modele: def.model_player, os: s.bones, pistes: Object.fromEntries([c.idle, c.inspect, ...c.attacks.map((a) => a.clip), ...c.recharges.map((a) => a.clip)].filter(Boolean).map((n) => { const k = readJson(workFile(clipPath(item, n), '.json')); return [n, { duree: k.duration, additif: k.additive, armes: (k.secondary ?? []).map((x) => `${path.posix.basename(x.skeletonName, '.vnmskel')} (${x.bones.join(' ')})`) }] })) })
  const poseFile = `poses/${item}.json`
  const idleWeapon = weaponTrack(idle)
  written.push(writeJson(`firstperson/${poseFile}`, {
    clip: c.idle,
    viewmodel: { bones: idle.bones, parents: idle.parents, pose: idle.tracks.map(([t, q]) => [frame0(t, 3), frame0(q, 4), 1]) },
    ...(idleWeapon && { weapon: { bones: idleWeapon.bones, parents: idleWeapon.parents, pose: idleWeapon.tracks.map(([t, q]) => [frame0(t, 3), frame0(q, 4), 1]), skeleton: idleWeapon.skeletonName } }),
  }))
  fp.index[item] = poseFile
  const asClip = (clip, name) => {
    const w = weaponTrack(clip)
    return {
      clip: name, duration: clip.duration, frames: clip.frames, viewmodel: { bones: clip.bones, parents: clip.parents, tracks: clip.tracks },
      // Un mouvement « additif » (certains tirs) s'ajoute au repos au lieu de le remplacer : noté pour la visionneuse.
      ...(clip.additive && { additive: true }),
      ...(w && { weapon: { bones: w.bones, parents: w.parents, tracks: w.tracks, skeleton: w.skeletonName } }),
    }
  }
  written.push(writeJson(`firstperson/idle/${item}.json`, asClip(idle, c.idle)))
  fp.idle[poseFile] = `${item}.json`
  if (c.inspect) {
    const inspect = readJson(workFile(clipPath(item, c.inspect), '.json'))
    written.push(writeJson(`firstperson/inspect/${item}.json`, asClip(inspect, c.inspect)))
    fp.inspect[item] = `${item}.json`
  }
  for (const a of c.attacks) {
    const clip = readJson(workFile(clipPath(item, a.clip), '.json'))
    written.push(writeJson(`firstperson/attack/${item}/${a.name}.json`, asClip(clip, a.clip)))
  }
  if (c.attacks.length) fp.attack[item] = c.attacks.map((a) => ({ name: a.name, file: `${item}/${a.name}.json` }))
  // Counter Zone : la sortie du couteau (firstperson/draw/<couteau>.json) et ses inspects rares (firstperson/inspect/<couteau>--<clip>.json).
  if (c.draw) {
    written.push(writeJson(`firstperson/draw/${item}.json`, asClip(readJson(workFile(clipPath(item, c.draw), '.json')), c.draw)))
    fp.draw[item] = `${item}.json`
  }
  // Counter Zone : les recharges et le silencieux (firstperson/reload/<arme>/<nom>.json).
  for (const a of c.recharges) written.push(writeJson(`firstperson/reload/${item}/${a.name}.json`, asClip(readJson(workFile(clipPath(item, a.clip), '.json')), a.clip)))
  if (c.recharges.length) fp.reload[item] = c.recharges.map((a) => ({ name: a.name, file: `${item}/${a.name}.json` }))
  if (c.rares.length) {
    fp.rare[item] = c.rares.map((r) => {
      written.push(writeJson(`firstperson/inspect/${item}--${r}.json`, asClip(readJson(workFile(clipPath(item, r), '.json')), r)))
      return `${item}--${r}.json`
    })
  }
}
// Counter Zone : l'inspect des gants (la visionneuse le lit quand inspect_index.json liste gloves_deploy et gloves_anim).
if (gloveClips) {
  for (const [nom, p] of Object.entries(gloveClips)) {
    const clip = readJson(workFile(p, '.json'))
    written.push(writeJson(`firstperson/inspect/${nom}.json`, { clip: path.posix.basename(p, '.vnmclip'), duration: clip.duration, frames: clip.frames, viewmodel: { bones: clip.bones, parents: clip.parents, tracks: clip.tracks } }))
    fp.inspect[nom] = `${nom}.json`
  }
}
written.push(writeJson('firstperson/draw_index.json', fp.draw))
written.push(writeJson('firstperson/inspect_rare_index.json', fp.rare))
written.push(writeJson('firstperson/reload_index.json', fp.reload))
written.push(writeJson('firstperson/animations-diagnostic.json', diagAnims))
console.log(`animations en main : ${Object.values(firstPerson).filter((c) => !c.arme).length} couteaux, ${Object.values(firstPerson).filter((c) => c.arme).length} armes, ${Object.keys(fp.reload).length} recharges, ${Object.keys(fp.draw).length} sorties, ${Object.values(fp.rare).flat().length} inspects rares, inspect des gants : ${gloveClips ? 'oui' : 'non trouve'}`)
// Counter Zone : leurs sons, avec l'instant où chaque animation les joue (viewer/sons/). Une erreur ici n'arrête pas le reste.
if (Object.keys(firstPerson).length && !args['guns-only']) {
  try {
    const copier = (de, rel) => { const vers = insideRoot(EXTRACTED, path.join(VIEWER_DATA, rel)); writeIfChanged(vers, readFileSync(de)) }
    fabriquerSons(Object.fromEntries(Object.entries(firstPerson).map(([item, c]) => [item, {
      arme: Boolean(c.arme), dir: c.dir, clips: [...new Set([c.inspect, c.draw, ...c.rares, ...c.attacks.map((a) => a.clip), ...c.recharges.map((a) => a.clip)].filter(Boolean))],
    }])), { extract, workFile, writeJson, copier, FILES, WORK, path, readJson })
  } catch (e) { fail('sons', null, 'sons', e) }
}
written.push(writeJson('firstperson/index.json', fp.index))
written.push(writeJson('firstperson/inspect_index.json', fp.inspect))
written.push(writeJson('firstperson/idle_index.json', fp.idle))
written.push(writeJson('firstperson/weapon_skeletons.json', weaponSkeletons))
written.push(writeJson('firstperson/weapon_binds.json', weaponBinds))
written.push(writeJson('firstperson/arms_models.json', armsModels))
// The swings: { [item]: { name, file }[] }, the files under firstperson/attack/. Agent patch slots aren't built: an
// empty index, so the viewer doesn't ask for files that aren't there. The glove inspect clips are fetched only when
// inspect_index.json lists them (gloves_deploy, gloves_anim).
written.push(writeJson('firstperson/attack_index.json', fp.attack))
written.push(writeJson('agent_patches.json', {}))
const firstGlove = Object.values(armsModels)[0]
if (firstGlove) written.push(writeJson('firstperson/arms.json', firstGlove))

// Catalogs outside this project's scope (stickers, charms, pins, patches, pets): empty, so the viewer loads. The inspect
// maps (maps.json, scenes.json) are build-maps.mjs's.
for (const [file, empty] of Object.entries({
  'stickers.json': { scratches: '', stickers: [] }, 'charms.json': { charms: [] }, 'pins.json': { pins: [], models: {} },
  'patches.json': { patches: [], card: { color: '', normal: '' } }, 'pets.json': { pets: [], models: {} }, 'pets/anim_index.json': { skeletons: {}, clips: [] },
})) {
  if (file === 'stickers.json' && stickerMats.size) continue
  // (charms.json : fabriqué plus bas avec le choix « charms » ; sinon on garde celui d'avant s'il existe)
  if (file === 'charms.json' && (charmDefs.length || existsSync(path.join(VIEWER_DATA, file)))) continue
  // Counter Zone (v43.1) : pins, patchs et poulets faits plus bas (choix « extras ») ; sinon on garde ceux d'avant.
  if (['pins.json', 'patches.json', 'pets.json'].includes(file) && (FAIRE_EXTRAS || existsSync(path.join(VIEWER_DATA, file)))) continue
  written.push(writeJson(file, empty))
}

// Counter Zone (v43.1) : pins.json, pets.json et patches.json au format de la visionneuse (data/pins.ts, pets.ts, patches.ts).
if (FAIRE_EXTRAS) {
  const pins = [], pinModels = {}
  for (const p of pinDefs) {
    let info; try { info = modelInfo(p.model) } catch (e) { fail(p.name, null, 'pin', e); continue }
    const key = path.basename(p.model, '.vmdl')
    pinModels[key] = { glb: glbPath(p.model), drawCalls: info.meshes.flatMap((me) => me.drawCalls.map((c) => drawCall(c.material))) }
    pins.push({ index: p.index, name: p.name, model: key, rarity: p.rarity })
  }
  written.push(writeJson('pins.json', { pins, models: pinModels }))
  const pets = [], petModels = {}
  for (const p of petDefs) {
    let info; try { info = modelInfo(p.model) } catch (e) { fail(p.name, null, 'poulet', e); continue }
    const key = path.basename(p.model, '.vmdl')
    if (!petModels[key]) {
      const groupes = info.materialGroups?.length ? info.materialGroups : [{ name: 'default', materials: [] }]
      const base = (groupes[0].materials ?? []).map(strip)
      const variants = groupes.map((g) => ({
        name: g.name, groups: [g.name],
        drawCalls: info.meshes.flatMap((me) => me.drawCalls.map((c) => { const j = base.indexOf(strip(c.material)); return drawCall(j >= 0 && g.materials?.[j] ? g.materials[j] : c.material) })),
      }))
      petModels[key] = { glb: glbPath(p.model), skeleton: skeleton(info), variants }
    }
    pets.push({ id: p.id, name: p.name, key: p.key, model: key })
  }
  written.push(writeJson('pets.json', { pets, models: petModels }))
  if (!existsSync(path.join(VIEWER_DATA, 'pets/anim_index.json'))) written.push(writeJson('pets/anim_index.json', { skeletons: {}, clips: [] }))
  // Patchs : l'image brodée du jeu (déjà extraite avec la bibliothèque), posée seule (sans le carton du jeu).
  const patches = econ.patches.map((e) => ({ index: e.id, name: e.name, rarity: null, texture: textureFiles.get(e.icon) ?? null, backing: null, scale: 1.6, offset: [0, 0], rotation: 0, squash: 1 })).filter((x) => x.texture)
  written.push(writeJson('patches.json', { patches, card: { color: '', normal: '' } }))
  console.log(`extras : ${pins.length} pins, ${pets.length} poulets (${Object.values(petModels).reduce((s, m) => s + m.variants.length, 0)} couleurs), ${patches.length} patchs ecrits pour la visionneuse`)
}

// Counter Zone : charms.json au format de la visionneuse (CharmDef) : chaque charm, son modèle et le matériau de chaque
// morceau (« <maillage>#<n° d'appel> » → shader, valeurs du vmat en texte, textures depuis la racine des fichiers 3D).
if (charmDefs.length) {
  const charms = []
  for (const { id, k } of charmDefs) {
    let info
    try { info = modelInfo(k.pedestal_display_model) } catch { continue }
    const mats = {}
    // Charm « communauté » : son propre matériau remplace celui du modèle vierge (les morceaux qui portent un matériau
    // « template » du Workshop ; s'il n'y en a aucun, tout le modèle).
    const propre = typeof k.keychain_material === 'string' && materials.has(strip(k.keychain_material)) ? strip(k.keychain_material) : null
    const vierges = info.meshes.some((me) => me.drawCalls.some((c) => /\/templates\//i.test(strip(c.material))))
    const matDe = (c) => (propre && (!vierges || /\/templates\//i.test(strip(c.material))) ? propre : strip(c.material))
    for (const me of info.meshes) me.drawCalls.forEach((c, i) => {
      const m = materials.get(matDe(c)); if (!m) return
      const params = {}
      for (const [n, v] of Object.entries({ ...(m.intAttributes ?? {}), ...(m.ints ?? {}), ...(m.floats ?? {}) })) params[n] = String(v)
      for (const [n, v] of Object.entries(m.vectors ?? {})) params[n] = `[${v.join(' ')}]`
      const textures = {}
      for (const [n, t] of Object.entries(m.textures ?? {})) { const f = tex(t); if (f) textures[n] = 'extracted/game/' + f }
      const dynamic = m.dynamic && Object.keys(m.dynamic).length ? m.dynamic : undefined
      mats[`${me.name}#${i}`] = { vmat: matDe(c), shader: m.shader, params, textures, ...(dynamic ? { dynamic } : {}) }
    })
    if (!Object.keys(mats).length) continue
    charms.push({ id: k.name, name: tr(k.loc_name) || k.name, rarity: k.item_rarity ?? null, index: id, model: 'extracted/game/' + glbPath(k.pedestal_display_model), materials: mats })
  }
  written.push(writeJson('charms.json', { charms }))
  console.log(`charms 3D : ${charms.length} sur ${charmDefs.length}`)
}

// Counter Zone : stickers.json (la liste) et stickers/<id>.json (le matériau de chacun), au format de la visionneuse.
if (stickerMats.size) {
  const liste = [], diag = []
  let scratches = ''
  for (const [e, mp] of stickerMats) {
    const m = materials.get(mp); if (!m) continue
    const T = m.textures ?? {}, F = m.floats ?? {}, V = m.vectors ?? {}, I = m.ints ?? {}
    // Les noms exacts du shader csgo_weapon_sticker (vérifiés sur les vrais matériaux, stickers-diagnostic.json).
    // (la visionneuse lit les images des stickers depuis la racine des fichiers 3D : extracted/game/…)
    const t = (n) => { const f = T[n] ? tex(T[n]) : null; return f ? 'extracted/game/' + f : null }
    const b = (n) => Number(I[n]) === 1
    const fl = (n, d) => (F[n] != null ? Number(F[n]) : d)
    const color = t('g_tSticker0')
    if (!color) continue
    if (!scratches) scratches = t('g_tStickerScratches') ?? ''
    const code = e.code ?? ''
    const kind = b('g_bHolographicSticker0') ? (/lenticular/i.test(code) ? 'lenticular' : 'holo') : b('g_bGlitterSticker0') ? 'glitter' : b('g_bMetallicSticker0') ? 'foil' : 'paper'
    const tint = V.g_vColorTintSticker0 ?? [1, 1, 1, 0], wb = V.g_vWearBiasSticker0 ?? [0, 0, 0, 0]
    const selfKey = Object.keys(I).find((n) => /self.?illum/i.test(n) && /sticker0/i.test(n)), presKey = Object.keys(I).find((n) => /preserve/i.test(n) && /sticker0/i.test(n))
    const def = {
      id: code, name: e.name, rarity: null, color,
      normalRough: t('g_tNormalRoughnessSticker0') ?? undefined, sfx: t('g_tSfxMaskSticker0') ?? undefined,
      spectrum: t('g_tHoloSpectrumSticker0') ?? undefined, glitterNormal: t('g_tGlitterNormalSticker0') ?? undefined,
      metallic: b('g_bMetallicSticker0'), holo: b('g_bHolographicSticker0'), glitter: b('g_bGlitterSticker0'), paper: b('g_bPaperBackingSticker0'),
      selfIllum: selfKey ? b(selfKey) : false, autoFit: b('g_bAutomaticPBRColorFittingSticker0'), legacyTint: b('g_bLegacyTintMultiplySticker0'),
      preserveRough: presKey ? b(presKey) : false, clampSpectrumV: b('g_bClampSpectrumVSticker0'),
      tint: [Number(tint[0] ?? 1), Number(tint[1] ?? 1), Number(tint[2] ?? 1)], tintSaturate: fl('g_flTintSaturateSticker0', 1),
      colorBoost: fl('g_flColorBoostSticker0', 1), sfxColorBoost: fl('g_flSfxColorBoostSticker0', 1), glitterScale: fl('g_flGlitterScaleSticker0', 1),
      wearBias: [Number(wb[0] ?? 0), Number(wb[1] ?? 0)], scratches: fl('g_fWearScratchesSticker0', 0),
    }
    written.push(writeJson(`stickers/${code}.json`, def))
    liste.push([code, e.name, null, kind, e.id])
    if (diag.length < 12) diag.push({ code, material: mp, shader: m.shader, textures: T, floats: F, vectors: V, ints: I })
  }
  written.push(writeJson('stickers.json', { scratches, stickers: liste }))
  // Pour vérifier les réglages avec quelques vrais matériaux (à envoyer si les stickers en 3D ont un souci).
  written.push(writeJson('stickers-diagnostic.json', diag))
  console.log(`stickers 3D : ${liste.length} prets a etre colles sur les armes`)
}

// ── Sizes ──────────────────────────────────────────────────────────────────────────────────────────────────────────
/** A file's size; a texture's WebP when compress.mjs has made one (the viewer loads it first). */
const size = (f) => { const webp = f.replace(/\.png$/, '.webp'); return existsSync(webp) && statSync(webp).mtimeMs >= statSync(f).mtimeMs ? statSync(webp).size : existsSync(f) ? statSync(f).size : 0 }
const mb = (n) => (n / 1048576).toFixed(1) + ' MB'
const sumFiles = (files) => [...new Set(files)].reduce((s, f) => s + size(f), 0)
const gameFile = (rel) => path.join(GAME_ROOT, rel)
const texturesOf = (mats) => mats.flatMap((m) => Object.values(materials.get(strip(m))?.textures ?? {}).map((t) => tex(t)).filter(Boolean).map(gameFile))
const report = {}
for (const { def, kits } of [...knives, ...guns, ...gloves]) {
  const info = modelInfo(def.model_player)
  const mats = info.meshes.flatMap((me) => me.drawCalls.map((c) => c.material))
  const ci = mats.map((m) => compositeInputs(materials.get(strip(m)))).filter(Boolean)
  report[def.name] = { model: mb(size(gameFile(glbPath(def.model_player)))), textures: mb(sumFiles(texturesOf([...mats, ...ci]))) }
  for (const kit of kits) if (!kit.vanilla) report[`${def.name} | ${kit.name}`] = { textures: mb(sumFiles(texturesOf([kit.paint]))) }
}
for (const a of agents) {
  const info = modelInfo(a.model_player)
  const fpMats = info.meshes.filter((me) => /^firstperson/.test(me.name)).flatMap((me) => me.drawCalls.map((c) => c.material))
  report[a.name] = { model: mb(size(gameFile(glbPath(a.model_player).replace(/\.glb$/, '.fp.glb')))), firstPersonTextures: mb(sumFiles(texturesOf(fpMats))) }
}
writeIfChanged(path.join(WORK, 'sizes.json'), JSON.stringify(report, null, 2))

// ── What was built, what failed, what changed ──────────────────────────────────────────────────────────────────────
const built = {
  guns: guns.map((k) => ({ item: k.def.name, defindex: k.def.index, kits: k.kits.map((x) => x.name).filter((n) => index.skins.some((s) => s.item === k.def.name && s.kit === n)) })),
  knives: knives.map((k) => ({ item: k.def.name, defindex: k.def.index, kits: k.kits.map((x) => x.name).filter((n) => index.skins.some((s) => s.item === k.def.name && s.kit === n)) })),
  gloves: gloves.map((g) => ({ item: g.def.name, defindex: g.def.index, kits: g.kits.map((x) => x.name).filter((n) => index.skins.some((s) => s.item === g.def.name && s.kit === n)) })),
  agents: agentIndex.agents.map((a) => ({ item: a.id, defindex: a.index })),
}
/**
 * What the game files have that the catalog doesn't: knife and glove finishes with an item image of their own
 * (panorama/images/econ/default_generated/<item>_<kit>_light_png, the picture the game and Steam show), and agents
 * (items_game's customplayer_* items).
 */
function gameOnly() {
  const inCatalog = new Set(list.entries.filter((e) => e.item && e.kit).map((e) => `${e.item}|${e.kit}`))
  const itemNames = [...new Set(list.entries.filter((e) => e.item && e.category !== 'Agents').map((e) => e.item))].sort((a, b) => b.length - a.length)
  const kitNames = new Set(Object.values(IG.paint_kits).map((k) => k.name))
  const finishes = []
  for (const f of FILES) {
    const m = /^panorama\/images\/econ\/default_generated\/(.+)_light_png\.vtex_c$/.exec(f)
    if (!m) continue
    const item = itemNames.find((n) => m[1].startsWith(n + '_'))
    if (!item) continue
    const kit = m[1].slice(item.length + 1)
    if (!kitNames.has(kit)) continue
    if (!inCatalog.has(`${item}|${kit}`)) finishes.push(`${item}|${kit}`)
  }
  const catalogAgents = new Set(list.agents)
  const agentsOnly = Object.entries(IG.items).filter(([, d]) => /^customplayer_/.test(d.name ?? '') && !catalogAgents.has(d.name))
    .map(([i, d]) => ({ item: d.name, defindex: Number(i), name: tr(d.item_name) || null, model: d.model_player ?? null }))
  return { finishes: finishes.sort(), agents: agentsOnly }
}
writeIfChanged(path.join(WORK, 'build-report.json'), JSON.stringify({
  catalog: config.catalog, partial: !!only, built, failures, gunDiagnostics, gameOnly: only ? null : gameOnly(),
  // Catalog entries the game files don't resolve, and the build list with its keys.
  catalogProblems: list.problems, catalogEntries: list.entries,
  missingTextures: [...missingTextures].sort(),
}, null, 1))
const redone = changes()
const sourceChanged = sourceChanges && sourceChanges.added.length + sourceChanges.changed.length + sourceChanges.removed.length > 0
// Written only by a run that found or did something: changes.json describes the last build that changed anything.
if (redone.length || rewritten.length || sourceChanged) writeIfChanged(path.join(WORK, 'changes.json'), JSON.stringify({
  at: new Date().toISOString(),
  // Files of pak01 added, removed or changed (by CRC32) since the index the last build kept; null on the first build.
  source: sourceChanges && { added: sourceChanges.added.length, removed: sourceChanges.removed.length, changed: sourceChanges.changed.length, files: [...sourceChanges.added, ...sourceChanges.changed, ...sourceChanges.removed].slice(0, 2000) },
  redone, rewritten,
}, null, 1))
const skins = index.skins.length
console.log(`build: ${Object.keys(index.items).length} items, ${skins} finishes, ${agentIndex.agents.length} agents; ${failures.length} failed`)
console.log(`  ${redone.length} files decoded again, ${rewritten.length} of ${written.length} viewer files rewritten, ${((Date.now() - started) / 1000).toFixed(1)} s`)
if (sourceChanged) console.log(`  pak01 since the last build: ${sourceChanges.added.length} added, ${sourceChanges.changed.length} changed, ${sourceChanges.removed.length} removed (work/changes.json)`)
