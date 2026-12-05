// Counter Zone : les maps de CS2 en 3D, allégées pour un site web.
//
//   node build-maps-3d.mjs [--map mirage]
//
// Pour chaque map jouable du jeu (game/csgo/maps/de_*, cs_*, ar_*.vpk) :
//   1. l'outil C# (commande « map ») exporte son monde en glTF, avec les textures en PNG ;
//   2. ici, on l'allège : on retire le ciel, les outils invisibles (clip, trigger…), la végétation, les décalques et les
//      petits objets (bouteilles, déchets, câbles…), on fusionne les objets identiques, on simplifie les formes,
//      on garde seulement la couleur des textures (WebP, 512 px au plus) et on compresse le tout (meshopt) ;
//   3. résultat : web/extracted/maps/<map>.glb + web/extracted/maps/maps-3d.json (la liste, avec poids et triangles).
// Rien n'est refait si la map n'a pas changé (taille et date du .vpk) et que son .glb existe.
// --map <texte> : seulement les maps dont le nom contient ce texte (ex. « mirage »).
// Les fichiers fabriqués appartiennent à Valve : usage personnel, jamais dans le dépôt git.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions'
import { dedup, getBounds, instance, meshopt, prune, simplify, weld } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'
import { TOOL, runTool } from './lib/extract.mjs'
import { EXTRACTED, SOURCE, WEB, insideRoot, parseArgs } from './lib/paths.mjs'
import { cwebp } from './lib/webp.mjs'

/** Changer ce nombre refait toutes les maps (quand la façon de les alléger change). */
const VERSION = 4 // 2 : formes plus simples · 3 : sans arbres · 4 : tri par matière (les sols et murs du monde restent)
/** Côté le plus long d'une texture, en pixels. */
const TEXTURE_MAX = 512
/** Un objet plus petit que cette part de la map (diagonale) est retiré : bouteilles, déchets, petits câbles… */
const PETIT = 0.01
/** Ce qu'on ne garde pas, d'après le nom de l'objet ou de son matériau. */
const INUTILE = /(^|[\/_.\s-])(sky|skybox|toolsnodraw|nodraw|tools|clip|trigger|playerclip|invisible|blocklight|occluder|foliage|grass|ivy|leaves|leaf|bush(es)?|weeds?|trees?|palms?|palmtree|plants?|branch(es)?|bark|shrubs?|hedges?|vegetation|vines?|flowers?|cactus|bamboo|potted|decals?|overlay|graffiti|trash|debris|litter|cables?|wires?|rope|fx|particles?)([\/_.\s-]|\d|$)/i

/** Types de matières du jeu qu'on ne garde pas : végétation, fumée et effets, murs invisibles et outils, ciel, décalques. */
const SHADERS_INUTILES = /(foliage|effects|black_unlit|tools|sky|decal|overlay|spritecard|particle|projected)/i

const args = parseArgs(process.argv.slice(2))
const FILTRE = args.map ? String(args.map).toLowerCase().trim() : null
const DOSSIER_MAPS = path.join(SOURCE, 'game', 'csgo', 'maps')
const TRAVAIL = path.join(EXTRACTED, 'work', 'maps-3d')
const SORTIE = path.join(WEB, 'extracted', 'maps')
const CACHE = path.join(TRAVAIL, 'cache.json')

/** « de_mirage » → « Mirage », « cs_office » → « Office », « ar_shoots » → « Shoots ». */
const nomLisible = (id) => id.replace(/^(de|cs|ar)_/, '').split('_').map((m) => m[0].toUpperCase() + m.slice(1)).join(' ')

/** Les maps jouables : un .vpk par map, sans les fonds d'inspection (_vanity) ni les morceaux. */
function listerMaps() {
  if (!existsSync(DOSSIER_MAPS)) throw new Error(`dossier des maps introuvable : ${DOSSIER_MAPS}`)
  return readdirSync(DOSSIER_MAPS)
    // Sans les versions « Night » : sans l'éclairage du jeu, elles sont identiques aux versions de jour.
    .filter((f) => /^(de|cs|ar)_[a-z0-9_]+\.vpk$/i.test(f) && !/_(vanity|skybox|night|\d{3}|dir)\.vpk$/i.test(f))
    .map((f) => f.replace(/\.vpk$/i, '').toLowerCase())
    .filter((id) => !FILTRE || id.includes(FILTRE))
    .sort()
}

/** Taille d'une image PNG (son en-tête IHDR), ou null. */
function taillePng(buf) {
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47) return null
  return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) }
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.decoder': MeshoptDecoder,
  'meshopt.encoder': MeshoptEncoder,
})

/** Image PNG de 1 × 1 pixel gris, pour remplacer une texture que l'outil de Valve n'a pas écrite. */
const PNG_VIDE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4XmNoAAAAggCB4fxZeAAAAABJRU5ErkJggg==', 'base64')

/** Remplace par une image vide chaque texture citée par la map mais absente du dossier (sinon la lecture s'arrête). */
function texturesManquantes(gltf) {
  let j
  try { j = JSON.parse(readFileSync(gltf, 'utf8')) } catch { return 0 }
  let n = 0
  for (const img of j.images ?? []) {
    if (!img.uri || img.uri.startsWith('data:')) continue
    const f = path.resolve(path.dirname(gltf), decodeURIComponent(img.uri))
    if (!f.startsWith(path.resolve(path.dirname(gltf)) + path.sep) || existsSync(f)) continue
    writeFileSync(f, PNG_VIDE); n++
  }
  return n
}

/** Allège la map exportée et écrit le .glb. Renvoie ses chiffres. */
async function alleger(id, gltf, sortie) {
  await MeshoptDecoder.ready; await MeshoptEncoder.ready; await MeshoptSimplifier.ready
  const vides = texturesManquantes(gltf)
  if (vides) console.log(`     ${vides} texture(s) absente(s) remplacee(s) par une image vide`)
  const doc = await io.read(gltf)
  const root = doc.getRoot()
  const scene = root.getDefaultScene() ?? root.listScenes()[0]
  if (!scene) throw new Error('map vide')

  // 1. Ce qui ne sert pas, retiré MATIÈRE PAR MATIÈRE : un gros morceau du monde (sol, rue, murs) mélange plein de
  //    matières ; on n'enlève que celles en trop, jamais le morceau entier (sinon les sols disparaissent).
  //    Le jeu dit lui-même le type de chaque matière (son « shader ») : c'est le tri le plus fiable.
  let retires = 0
  const shader = (m) => String(m?.getExtras()?.vmat?.ShaderName ?? '')
  const inutile = (m) => !m ? false : SHADERS_INUTILES.test(shader(m)) || INUTILE.test(m.getName() ?? '') || INUTILE.test(String(m.getExtras()?.vmat?.Name ?? ''))
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) if (inutile(p.getMaterial())) { p.dispose(); retires++ }
  // Le ciel (et son décor lointain) : seulement d'après le nom de l'objet lui-même.
  for (const n of root.listNodes()) if (/(^|[^a-z])(sky|skybox)([^a-z]|$)/i.test(`${n.getName()} ${n.getMesh()?.getName() ?? ''}`)) { n.dispose(); retires++ }

  // 2. Les petits objets, par rapport à la taille de la map.
  const diag = (b) => Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2])
  const tailleMap = diag(getBounds(scene))
  if (!Number.isFinite(tailleMap) || tailleMap <= 0) throw new Error('map sans forme')
  for (const n of root.listNodes()) {
    if (!n.getMesh() || n.listChildren().length) continue
    const d = diag(getBounds(n))
    if (Number.isFinite(d) && d < tailleMap * PETIT) { n.dispose(); retires++ }
  }

  const bornes = getBounds(scene) // avant le regroupement des objets identiques (que getBounds ne voit pas)

  // 3. Seulement la couleur des matériaux : relief, brillance, lumière propre et ombres coûtent cher pour peu de rendu.
  for (const mat of root.listMaterials()) {
    mat.setNormalTexture(null).setMetallicRoughnessTexture(null).setOcclusionTexture(null).setEmissiveTexture(null)
    mat.setMetallicFactor(0).setRoughnessFactor(1)
  }
  await doc.transform(prune(), dedup(), instance({ min: 3 }), weld(), simplify({ simplifier: MeshoptSimplifier, ratio: 0.2, error: 0.006 }), prune())

  // 4. Les textures restantes en WebP, 512 px au plus.
  const tmp = path.join(TRAVAIL, id, 'tex')
  mkdirSync(tmp, { recursive: true })
  const textures = root.listTextures()
  let i = 0
  for (const t of textures) {
    const img = t.getImage()
    if (!img) continue
    const dim = t.getMimeType() === 'image/png' ? taillePng(Buffer.from(img)) : null
    const entree = path.join(tmp, `${i}.png`), fin = path.join(tmp, `${i}.webp`)
    i++
    if (!dim) { t.dispose(); continue } // format inattendu : on retire plutôt que de garder une grosse image
    writeFileSync(entree, img)
    const echelle = Math.min(1, TEXTURE_MAX / Math.max(dim.w, dim.h))
    const extra = echelle < 1 ? ['-resize', String(Math.max(4, Math.round(dim.w * echelle))), String(Math.max(4, Math.round(dim.h * echelle)))] : []
    await cwebp(entree, fin, 'photo', [...extra, '-q', '70'])
    t.setImage(readFileSync(fin)).setMimeType('image/webp').setURI(`${t.getName() || 'tex' + i}.webp`)
  }
  if (textures.length) doc.createExtension(EXTTextureWebP).setRequired(true)

  // Les lampes de la map (copiées du jeu, des centaines) : inutiles sur le site, qui a son propre soleil.
  for (const e of root.listExtensionsUsed()) if (e.extensionName === 'KHR_lights_punctual') e.dispose()
  // Les notes du jeu sur chaque matière ne servent plus : on les retire (moins de poids).
  for (const x of [...root.listMaterials(), ...root.listNodes(), ...root.listMeshes()]) x.setExtras({})

  // 5. Compression des formes et un seul fichier .glb.
  await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }))
  mkdirSync(path.dirname(sortie), { recursive: true })
  await io.write(sortie, doc)
  rmSync(tmp, { recursive: true, force: true })

  let triangles = 0
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) triangles += Math.round((p.getIndices()?.getCount() ?? p.getAttribute('POSITION')?.getCount() ?? 0) / 3)
  return { retires, triangles, textures: root.listTextures().length, bornes: { min: bornes.min.map((x) => +x.toFixed(2)), max: bornes.max.map((x) => +x.toFixed(2)) } }
}

// ── Lancement ──────────────────────────────────────────────────────────────────────────────────────────────────────
const maps = listerMaps()
if (!maps.length) throw new Error(FILTRE ? `aucune map ne correspond a « ${args.map} »` : 'aucune map trouvee dans le jeu')
console.log(`maps 3D : ${maps.length} (${maps.map(nomLisible).join(', ')})`)
mkdirSync(TRAVAIL, { recursive: true })
let cache = {}
try { cache = JSON.parse(readFileSync(CACHE, 'utf8')) } catch { /* premier lancement */ }
const outil = existsSync(TOOL) ? statSync(TOOL).mtimeMs : 0
const ratees = []
let faites = 0
for (const [k, id] of maps.entries()) {
  const pct = Math.floor((k / maps.length) * 100)
  console.log(`  ⏳ [${String(pct).padStart(3)} %] maps 3D : ${nomLisible(id)} (${k + 1}/${maps.length})`)
  process.stdout.write(`\x1b]0;⏳ ${pct} % - Etape ${process.env.CZ_ETAPE ?? ''} - maps 3D\x07`)
  const vpk = path.join(DOSSIER_MAPS, id + '.vpk')
  const st = statSync(vpk)
  const cle = `${VERSION}|${st.size}|${Math.round(st.mtimeMs)}|${Math.round(outil)}`
  const glb = insideRoot(EXTRACTED, path.join(SORTIE, id + '.glb'))
  if (cache[id]?.cle === cle && existsSync(glb)) { console.log('     deja faite, gardee'); continue }
  const brut = insideRoot(EXTRACTED, path.join(TRAVAIL, id, 'brut'))
  const debut = Date.now()
  try {
    rmSync(brut, { recursive: true, force: true })
    runTool(['map', '--vpk', vpk, '--out', brut])
    const r = await alleger(id, path.join(brut, id + '.gltf'), glb)
    const poids = statSync(glb).size
    cache[id] = { cle, nom: nomLisible(id), fichier: `${id}.glb`, poids, ...r, le: new Date().toISOString() }
    writeFileSync(CACHE, JSON.stringify(cache, null, 1))
    rmSync(brut, { recursive: true, force: true }) // l'export brut est très lourd : on ne le garde pas
    faites++
    console.log(`     ✅ ${(poids / 1048576).toFixed(1)} Mo, ${r.triangles.toLocaleString('fr-FR')} triangles, ${r.textures} textures (${Math.round((Date.now() - debut) / 1000)} s)`)
  } catch (e) {
    ratees.push(`${nomLisible(id)} : ${e.message}`)
    console.log(`     ❌ ${nomLisible(id)} ratee : ${e.message}`)
  }
}

// La liste pour le site : seulement les maps dont le .glb existe.
const liste = Object.entries(cache)
  .filter(([id]) => existsSync(path.join(SORTIE, id + '.glb')))
  .map(([id, c]) => ({ id, nom: c.nom, fichier: c.fichier, poids: c.poids, triangles: c.triangles, textures: c.textures, bornes: c.bornes }))
  .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'))
mkdirSync(SORTIE, { recursive: true })
writeFileSync(insideRoot(EXTRACTED, path.join(SORTIE, 'maps-3d.json')), JSON.stringify({ maps: liste }))
console.log(`  ⏳ [100 %] maps 3D : ${faites} fabriquee(s), ${liste.length} au total${ratees.length ? `, ${ratees.length} ratee(s)` : ''}`)
if (ratees.length) { console.log('  Maps ratees (le reste est garde) :'); for (const r of ratees) console.log('   - ' + r) }
if (ratees.length === maps.length) process.exit(1)
