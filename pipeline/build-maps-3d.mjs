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
import { createHash } from 'node:crypto'
import { spawn, execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { Logger, NodeIO, Primitive } from '@gltf-transform/core'
import { ALL_EXTENSIONS, EXTTextureWebP } from '@gltf-transform/extensions'
import { cloneDocument, dedup, getBounds, instance, meshopt, prune, simplifyPrimitive, weld } from '@gltf-transform/functions'
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer'
import { TOOL, runTool } from './lib/extract.mjs'
import { EXTRACTED, SOURCE, WEB, insideRoot, parseArgs } from './lib/paths.mjs'
import { cwebp } from './lib/webp.mjs'
import { barre } from './lib/barre.mjs'

/** Changer ce nombre refait toutes les maps (quand la façon de les alléger change). */
const VERSION = 6 // … 5 : sols et eau gardés · 6 : murs complets (bords bloqués, monde non simplifié) + version détaillée (les morceaux non triangles ne sont plus simplifiés)
/** Côté le plus long d'une texture, en pixels. */
/** Deux versions de chaque map : « normale » (par défaut, légère) et « détaillée » (bouton Plus de détails sur le site).
 *  ratio : part des triangles gardés sur les objets décoratifs ; erreur : écart toléré ; textures : côté maximum en px. */
const NIVEAUX = {
  normal: { suffixe: '', ratio: 0.2, erreur: 0.006, textures: 512, qualite: 70 },
  detail: { suffixe: '-hd', ratio: 0.45, erreur: 0.002, textures: 1024, qualite: 75 },
}
/** Un objet plus petit que cette part de la map (diagonale) est retiré : bouteilles, déchets, petits câbles… */
const PETIT = 0.005 // petits objets : vraiment petits (un encadrement ou un muret reste)
/** Ce qu'on ne garde pas, d'après le nom de l'objet ou de son matériau. */
// Volontairement court : des SOLS s'appellent parfois « debris », « decal », « trash »… (béton avec débris, etc.).
// Le reste (végétation, fumée, décalques) est reconnu par le type de matière du jeu, plus fiable.
const INUTILE = /(^|[\/_.\s-])(sky|skybox|toolsnodraw|nodraw|tools|clip|trigger|playerclip|invisible|blocklight|occluder|trees?|palms?|palmtree|bushes|shrubs?|hedges?|potted)([\/_.\s-]|\d|$)/i
/** L'eau n'est jamais retirée (le site la peint en bleu). */
const EAU = /(water|puddle|river|lake|ocean|pond|flood)/i
/** Maps qu'on ne fabrique pas (décor flottant, illisible en 3D). */
const EXCLUES = new Set(['de_eldorado'])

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
    .filter((id) => !EXCLUES.has(id))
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
// Les centaines de lignes « quantize: Skipping… » / « prune: Removed… » cachaient l'avancement : seules les erreurs restent.
const SILENCE = new Logger(Logger.Verbosity.ERROR)
io.setLogger(SILENCE)

// ── Repère d'avancement ───────────────────────────────────────────────────────────────────────────────────────────
// Chaque map est faite dans un programme à part (voir « Lancement ») qui écrit ici son étape en cours. Le programme
// principal la relit et affiche toutes les 30 s « toujours en cours… » : on voit toujours si ça avance ou si c'est bloqué.
const UNE_MAP = process.env.CZ_UNE_MAP || null
function etape(texte, afficher = false) {
  if (afficher) console.log(`     ${texte}`)
  if (process.env.CZ_ETAT) try { writeFileSync(process.env.CZ_ETAT, texte) } catch { /* pas grave */ }
}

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
async function alleger(id, gltf, sortie, N) {
  await MeshoptDecoder.ready; await MeshoptEncoder.ready; await MeshoptSimplifier.ready
  const vides = texturesManquantes(gltf)
  if (vides) console.log(`     ${vides} texture(s) absente(s) remplacee(s) par une image vide`)
  const nomVersion = N === NIVEAUX.detail ? 'version detaillee' : 'version normale'
  etape(`${nomVersion} : lecture de la map`, true)
  const doc = await io.read(gltf)
  doc.setLogger(SILENCE)
  const root = doc.getRoot()
  const scene = root.getDefaultScene() ?? root.listScenes()[0]
  if (!scene) throw new Error('map vide')

  // Ce qui est retiré, et pourquoi (écrit dans le rapport : si un sol manque, on voit tout de suite pourquoi).
  const journal = new Map()
  const tri = (p) => Math.round((p.getIndices()?.getCount() ?? p.getAttribute('POSITION')?.getCount() ?? 0) / 3)
  const noter = (raison, nom, n) => { const k = `${raison} : ${nom || '?'}`; journal.set(k, (journal.get(k) ?? 0) + n) }
  const shader = (m) => String(m?.getExtras()?.vmat?.ShaderName ?? '')
  const nomMat = (m) => `${m?.getName() ?? ''} ${m?.getExtras()?.vmat?.Name ?? ''}`
  const estEau = (m) => !!m && (EAU.test(shader(m)) || EAU.test(nomMat(m)))
  let retires = 0

  // 1. Ce qui ne sert pas, retiré MATIÈRE PAR MATIÈRE : un gros morceau du monde (sol, rue, murs) mélange plein de
  //    matières ; on n'enlève que celles en trop, jamais le morceau entier. Le type de matière du jeu (son « shader »)
  //    dit lui-même ce qui est végétation, fumée, mur invisible, ciel ou décalque.
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) {
    const mat = p.getMaterial()
    if (!mat || estEau(mat)) continue
    const raison = SHADERS_INUTILES.test(shader(mat)) ? `type ${shader(mat).replace(/\.vfx$/, '')}` : INUTILE.test(nomMat(mat)) ? 'nom' : null
    if (raison) { noter(raison, mat.getName(), tri(p)); p.dispose(); retires++ }
  }
  // Le ciel : d'après le nom de l'objet lui-même.
  for (const n of root.listNodes()) if (/(^|[^a-z])(sky|skybox)([^a-z]|$)/i.test(`${n.getName()} ${n.getMesh()?.getName() ?? ''}`)) {
    for (const p of n.getMesh()?.listPrimitives() ?? []) noter('ciel', p.getMaterial()?.getName(), tri(p))
    n.dispose(); retires++
  }

  // 2. La « vraie » map : la zone où se trouvent presque tous les objets (le décor lointain et le ciel 3D, souvent
  //    perdus loin dans les airs, ne comptent pas). Sert à retirer le décor flottant et à juger ce qui est petit.
  const objets = root.listNodes().filter((n) => n.getMesh() && !n.listChildren().length).map((n) => ({ n, b: getBounds(n) }))
    .filter((o) => o.b.min.every(Number.isFinite))
  if (!objets.length) throw new Error('map sans forme')
  const centre = (o, k) => (o.b.min[k] + o.b.max[k]) / 2
  const quantile = (k, q) => { const v = objets.map((o) => centre(o, k)).sort((a, b) => a - b); return v[Math.min(v.length - 1, Math.floor(q * (v.length - 1)))] }
  const coeur = { min: [0, 1, 2].map((k) => quantile(k, 0.02)), max: [0, 1, 2].map((k) => quantile(k, 0.98)) }
  const tailleCoeur = [0, 1, 2].map((k) => Math.max(coeur.max[k] - coeur.min[k], 1e-6))
  const diag = (b) => Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2])
  const tailleMap = Math.hypot(...tailleCoeur)
  for (const o of objets) {
    // Décor flottant : entièrement en dehors de la zone de la map (avec une marge d'un tiers de chaque côté).
    const dehors = [0, 1, 2].some((k) => o.b.max[k] < coeur.min[k] - tailleCoeur[k] / 3 || o.b.min[k] > coeur.max[k] + tailleCoeur[k] / 3)
    const mats = o.n.getMesh().listPrimitives()
    if (dehors && !mats.some((p) => estEau(p.getMaterial()))) {
      for (const p of mats) noter('décor loin de la map', p.getMaterial()?.getName(), tri(p))
      o.n.dispose(); retires++; continue
    }
    // Petits objets (bouteilles, déchets…). Jamais ce qui est plat et horizontal (un bout de sol, un trottoir) ni l'eau.
    const t = [0, 1, 2].map((k) => o.b.max[k] - o.b.min[k]), large = Math.max(t[0], t[2])
    const plat = t[1] < large * 0.25 && large > tailleMap * 0.003
    if (!plat && diag(o.b) < tailleMap * PETIT && !mats.some((p) => estEau(p.getMaterial()))) {
      for (const p of mats) noter('petit objet', p.getMaterial()?.getName(), tri(p))
      o.n.dispose(); retires++
    }
  }

  const bornes = getBounds(scene) // avant le regroupement des objets identiques (que getBounds ne voit pas)

  // 3. Seulement la couleur des matériaux : relief, brillance, lumière propre et ombres coûtent cher pour peu de rendu.
  for (const mat of root.listMaterials()) {
    mat.setNormalTexture(null).setMetallicRoughnessTexture(null).setOcclusionTexture(null).setEmissiveTexture(null)
    mat.setMetallicFactor(0).setRoughnessFactor(1)
  }
  await doc.transform(prune(), dedup(), instance({ min: 3 }), weld())
  // Morceaux mal formés (le nombre de points n'est pas un multiple de 3) : la compression plante dessus
  // (« Assertion failed », vu sur Baggage). Les 1 ou 2 points en trop ne forment aucun triangle : on les retire.
  let repares = 0
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) {
    if (p.getMode() !== Primitive.Mode.TRIANGLES) continue
    const idx = p.getIndices(); if (!idx) continue
    const n = idx.getCount(), bon = n - (n % 3)
    if (bon === n) continue
    repares++
    if (!bon) { p.dispose(); continue }
    const a = idx.getArray(), neuf = doc.createAccessor().setType('SCALAR').setArray(a.slice(0, bon)).setBuffer(idx.getBuffer())
    p.setIndices(neuf)
  }
  if (repares) { console.log(`     ${repares} morceau(x) mal forme(s) repare(s)`); await doc.transform(prune()) }
  // Simplification des objets décoratifs seulement : les murs et sols du monde (« meshset ») sont déjà simples dans le
  // jeu et restent tels quels. Bords bloqués : deux morceaux qui se touchent restent collés (pas de fente dans un mur).
  const monde = new Set()
  let nonSimplifies = 0
  for (const n of root.listNodes()) if (n.getMesh() && /meshset|_mesh_/i.test(n.getName())) monde.add(n.getMesh())
  const aSimplifier = root.listMeshes().filter((m) => !monde.has(m))
  etape(`${nomVersion} : allegement des objets 0/${aSimplifier.length}`, true)
  let nm = 0
  for (const m of aSimplifier) {
    if (++nm % 100 === 0) etape(`${nomVersion} : allegement des objets ${nm}/${aSimplifier.length}`)
    for (const p of m.listPrimitives()) {
      // Seulement les morceaux faits de triangles : les lignes et les points (câbles, fils…) font planter l'outil.
      const idx = p.getIndices(), pos = p.getAttribute('POSITION')
      if (p.getMode() !== Primitive.Mode.TRIANGLES || !pos || (idx ? idx.getCount() : pos.getCount()) % 3) { nonSimplifies++; continue }
      // Un morceau qui plante quand même est gardé tel quel : la map entière n'est plus perdue pour un seul morceau.
      try { simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio: N.ratio, error: N.erreur, lockBorder: true }) } catch { nonSimplifies++ }
    }
  }
  if (nonSimplifies) console.log(`     ${nonSimplifies} morceau(x) garde(s) sans simplification`)
  await doc.transform(prune())

  // 4. Les textures restantes en WebP, 512 px au plus.
  const tmp = path.join(TRAVAIL, id, 'tex')
  mkdirSync(tmp, { recursive: true })
  const textures = root.listTextures()
  etape(`${nomVersion} : textures 0/${textures.length}`, true)
  let i = 0
  for (const t of textures) {
    if (i % 10 === 0) etape(`${nomVersion} : textures ${i}/${textures.length}`)
    const img = t.getImage()
    if (!img) continue
    const dim = t.getMimeType() === 'image/png' ? taillePng(Buffer.from(img)) : null
    const entree = path.join(tmp, `${i}.png`), fin = path.join(tmp, `${i}.webp`)
    i++
    if (!dim) { t.dispose(); continue } // format inattendu : on retire plutôt que de garder une grosse image
    writeFileSync(entree, img)
    const echelle = Math.min(1, N.textures / Math.max(dim.w, dim.h))
    const extra = echelle < 1 ? ['-resize', String(Math.max(4, Math.round(dim.w * echelle))), String(Math.max(4, Math.round(dim.h * echelle)))] : []
    await cwebp(entree, fin, 'photo', [...extra, '-q', String(N.qualite)])
    t.setImage(readFileSync(fin)).setMimeType('image/webp').setURI(`${t.getName() || 'tex' + i}.webp`)
  }
  if (textures.length) doc.createExtension(EXTTextureWebP).setRequired(true)

  // Les lampes de la map (copiées du jeu, des centaines) : inutiles sur le site, qui a son propre soleil.
  for (const e of root.listExtensionsUsed()) if (e.extensionName === 'KHR_lights_punctual') e.dispose()
  // Les notes du jeu sur chaque matière ne servent plus : on les retire (moins de poids).
  for (const x of [...root.listMaterials(), ...root.listNodes(), ...root.listMeshes()]) x.setExtras({})

  // 5. Compression des formes et un seul fichier .glb.
  // Filet de sécurité : si la compression plante encore sur un morceau bizarre, la map est gardée sans cette
  // compression (fichier plus lourd) au lieu d'être perdue.
  etape(`${nomVersion} : compression et ecriture du fichier`, true)
  mkdirSync(path.dirname(sortie), { recursive: true })
  const avant = cloneDocument(doc)
  try {
    await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }))
    await io.write(sortie, doc)
  } catch (e) {
    console.log(`     compression des formes impossible (${e.message}) : map gardee sans cette compression`)
    for (const x of avant.getRoot().listExtensionsUsed()) if (x.extensionName === 'EXT_meshopt_compression') x.dispose()
    await io.write(sortie, avant)
  }
  rmSync(tmp, { recursive: true, force: true })

  let triangles = 0
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) triangles += Math.round((p.getIndices()?.getCount() ?? p.getAttribute('POSITION')?.getCount() ?? 0) / 3)
  const detail = [...journal].sort((a, b) => b[1] - a[1]).slice(0, 80).map(([k, n]) => `${n} triangles · ${k}`)
  return { detail, retires, triangles, textures: root.listTextures().length, bornes: { min: bornes.min.map((x) => +x.toFixed(2)), max: bornes.max.map((x) => +x.toFixed(2)) } }
}

// ── Une seule map (programme à part, lancé par le programme principal) ──────────────────────────────────────────────
// Elle écrit son résultat dans CZ_RESULTAT. Si elle reste bloquée, le programme principal peut l'arrêter sans tout perdre.
if (UNE_MAP) {
  const id = UNE_MAP, vpk = path.join(DOSSIER_MAPS, id + '.vpk')
  const glb = insideRoot(EXTRACTED, path.join(SORTIE, id + '.glb'))
  const glbHd = insideRoot(EXTRACTED, path.join(SORTIE, id + NIVEAUX.detail.suffixe + '.glb'))
  const brut = insideRoot(EXTRACTED, path.join(TRAVAIL, id, 'brut'))
  try {
    rmSync(brut, { recursive: true, force: true })
    etape('export de la map depuis le jeu (outil de Valve)', true)
    runTool(['map', '--vpk', vpk, '--out', brut])
    // Les deux versions sont faites depuis le même export (le fichier exporté n'est relu, pas refait).
    const r = await alleger(id, path.join(brut, id + '.gltf'), glb, NIVEAUX.normal)
    const rHd = await alleger(id, path.join(brut, id + '.gltf'), glbHd, NIVEAUX.detail)
    rmSync(brut, { recursive: true, force: true }) // l'export brut est très lourd : on ne le garde pas
    writeFileSync(process.env.CZ_RESULTAT, JSON.stringify({ r, rHd }))
    process.exit(0)
  } catch (e) {
    try { writeFileSync(process.env.CZ_RESULTAT, JSON.stringify({ erreur: e.message })) } catch { /* rien */ }
    process.exit(1)
  }
}

/** Lance une map dans un programme à part, affiche « toujours en cours » toutes les 30 s, l'arrête après LIMITE_MIN. */
const LIMITE_MIN = Number(process.env.CZ_MAPS_LIMITE_MIN) || 20
function faireUneMap(id) {
  return new Promise((ok) => {
    const dossier = insideRoot(EXTRACTED, path.join(TRAVAIL, id)); mkdirSync(dossier, { recursive: true })
    const resultat = path.join(dossier, 'resultat.json'), etat = path.join(dossier, 'etape.txt')
    rmSync(resultat, { force: true }); writeFileSync(etat, 'demarrage')
    const debut = Date.now()
    const enfant = spawn(process.execPath, [fileURLToPath(import.meta.url), ...process.argv.slice(2)], {
      env: { ...process.env, CZ_UNE_MAP: id, CZ_RESULTAT: resultat, CZ_ETAT: etat }, stdio: 'inherit', detached: process.platform !== 'win32' })
    const duree = () => { const s = Math.round((Date.now() - debut) / 1000); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s` }
    let tropLong = false
    const signe = setInterval(() => {
      let e = ''; try { e = readFileSync(etat, 'utf8') } catch { /* rien */ }
      console.log(`     ... toujours en cours (${duree()}) : ${e}`)
      process.stdout.write(`\x1b]0;⏳ ${nomLisible(id)} - ${duree()} - ${e}\x07`)
      if (Date.now() - debut > LIMITE_MIN * 60000 && !tropLong) {
        tropLong = true
        console.log(`     ⚠️  ${nomLisible(id)} depasse ${LIMITE_MIN} min : elle est mise de cote, on passe a la suivante`)
        // Windows : on arrête aussi l'outil d'export lancé par la map (sinon il continuerait tout seul)
        if (process.platform === 'win32') { try { execFileSync('taskkill', ['/pid', String(enfant.pid), '/T', '/F'], { stdio: 'ignore' }) } catch { /* déjà fini */ } }
        else { try { process.kill(-enfant.pid, 'SIGKILL') } catch { enfant.kill('SIGKILL') } } // tout le groupe (outil compris)
      }
    }, 30000)
    enfant.on('exit', () => {
      clearInterval(signe)
      let r = null; try { r = JSON.parse(readFileSync(resultat, 'utf8')) } catch { /* rien */ }
      if (tropLong) r = { erreur: `trop longue (plus de ${LIMITE_MIN} min), mise de cote : relance le choix 9 pour reessayer` }
      ok({ ...(r || { erreur: 'arret inattendu' }), duree: duree() })
    })
  })
}

// ── Lancement ──────────────────────────────────────────────────────────────────────────────────────────────────────
const maps = listerMaps()
if (!maps.length) throw new Error(FILTRE ? `aucune map ne correspond a « ${args.map} »` : 'aucune map trouvee dans le jeu')
console.log(`maps 3D : ${maps.length} (${maps.map(nomLisible).join(', ')})`)
mkdirSync(TRAVAIL, { recursive: true })
let cache = {}
try { cache = JSON.parse(readFileSync(CACHE, 'utf8')) } catch { /* premier lancement */ }
// 19/12 : l'outil est reconnu par son CODE (les sources de pipeline/shader-dump et la version de la bibliothèque qui lit
// CS2), plus par la date du .exe. Avant, il était recompilé à chaque mise à jour du logiciel : sa date changeait et TOUTES
// les maps étaient refaites pour rien. Maintenant, une map n'est refaite que si elle change dans CS2 ou si l'outil change vraiment.
const outil = (() => {
  const h = createHash('sha256')
  const dossier = path.join(path.dirname(fileURLToPath(import.meta.url)), 'shader-dump')
  try {
    // Seulement ce qui sert aux maps : Carte.cs (la commande « map ») et le .csproj (la version de la bibliothèque qui lit
    // CS2). Une correction ailleurs dans l'outil (images des patchs, stickers…) ne refait donc pas les maps.
    for (const f of ['Carte.cs', 'ShaderDump.csproj']) h.update(f).update(readFileSync(path.join(dossier, f)))
  } catch { h.update(String(existsSync(TOOL) ? statSync(TOOL).size : 0)) }
  return 'c:' + h.digest('hex').slice(0, 16)
})()
/** La clé d'avant (avec la date de l'outil) : même map, même version → on la garde au lieu de tout refaire une dernière fois. */
// (anciens formats : la date de l'outil en chiffres, ou l'empreinte de tout l'outil du 19/12 en 16 caractères)
const memeMapAvant = (ancienne, cle) => typeof ancienne === 'string' && ancienne.split('|').slice(0, 3).join('|') === cle.split('|').slice(0, 3).join('|') && /^(\d+|[0-9a-f]{16})$/.test(ancienne.split('|')[3] || '')
const ratees = []
/** Ce qui a été retiré de chaque map (pour le rapport). */
const FICHIER_RETRAITS = path.join(TRAVAIL, 'maps-3d-retraits.json')
let retraits = {}
try { retraits = JSON.parse(readFileSync(FICHIER_RETRAITS, 'utf8')) } catch { /* premier lancement */ }
// Maps exclues : leur ancien fichier est supprimé.
for (const id of EXCLUES) { for (const f of [id + '.glb', id + '-hd.glb']) rmSync(path.join(SORTIE, f), { force: true }); delete cache[id]; delete retraits[id] }
let faites = 0
for (const [k, id] of maps.entries()) {
  const pct = Math.floor((k / maps.length) * 100)
  console.log(`  ⏳ [${String(pct).padStart(3)} %] maps 3D : ${nomLisible(id)} (${k + 1}/${maps.length})`)
  process.stdout.write(`\x1b]0;⏳ ${pct} % - Etape ${process.env.CZ_ETAPE ?? ''} - maps 3D\x07`)
  barre(pct, 'maps 3D')
  const vpk = path.join(DOSSIER_MAPS, id + '.vpk')
  const st = statSync(vpk)
  const cle = `${VERSION}|${st.size}|${Math.round(st.mtimeMs)}|${Math.round(outil)}`
  const glb = insideRoot(EXTRACTED, path.join(SORTIE, id + '.glb'))
  const glbHd = insideRoot(EXTRACTED, path.join(SORTIE, id + NIVEAUX.detail.suffixe + '.glb'))
  if (cache[id] && memeMapAvant(cache[id].cle, cle) && existsSync(glb) && existsSync(glbHd)) { cache[id].cle = cle; writeFileSync(CACHE, JSON.stringify(cache, null, 2)) }
  if (cache[id]?.cle === cle && existsSync(glb) && existsSync(glbHd)) { console.log('     deja faite, gardee'); continue }
  const fait = await faireUneMap(id)
  try {
    if (fait.erreur) throw new Error(fait.erreur)
    const { r, rHd } = fait
    const poids = statSync(glb).size, poidsHd = statSync(glbHd).size
    const { detail, ...chiffres } = r
    retraits[id] = detail
    cache[id] = { cle, nom: nomLisible(id), fichier: `${id}.glb`, poids, fichierHd: `${id}${NIVEAUX.detail.suffixe}.glb`, poidsHd, trianglesHd: rHd.triangles, ...chiffres, le: new Date().toISOString() }
    writeFileSync(CACHE, JSON.stringify(cache, null, 1))
    faites++
    console.log(`     ✅ normale ${(poids / 1048576).toFixed(1)} Mo (${r.triangles.toLocaleString('fr-FR')} triangles), detaillee ${(poidsHd / 1048576).toFixed(1)} Mo (${rHd.triangles.toLocaleString('fr-FR')} triangles) en ${fait.duree}`)
  } catch (e) {
    ratees.push(`${nomLisible(id)} : ${e.message}`)
    console.log(`     ❌ ${nomLisible(id)} ratee : ${e.message}`)
  }
}

// La liste pour le site : seulement les maps dont le .glb existe.
const liste = Object.entries(cache)
  .filter(([id]) => existsSync(path.join(SORTIE, id + '.glb')))
  .map(([id, c]) => ({ id, nom: c.nom, fichier: c.fichier, poids: c.poids, triangles: c.triangles, textures: c.textures, bornes: c.bornes,
    ...(c.fichierHd && existsSync(path.join(SORTIE, c.fichierHd)) ? { fichierHd: c.fichierHd, poidsHd: c.poidsHd } : {}) }))
  .sort((a, b) => a.nom.localeCompare(b.nom, 'fr'))
writeFileSync(FICHIER_RETRAITS, JSON.stringify(retraits, null, 1))
mkdirSync(SORTIE, { recursive: true })
writeFileSync(insideRoot(EXTRACTED, path.join(SORTIE, 'maps-3d.json')), JSON.stringify({ maps: liste }))
console.log(`  ⏳ [100 %] maps 3D : ${faites} fabriquee(s), ${liste.length} au total${ratees.length ? `, ${ratees.length} ratee(s)` : ''}`)
if (ratees.length) { console.log('  Maps ratees (le reste est garde) :'); for (const r of ratees) console.log('   - ' + r) }
if (ratees.length === maps.length) process.exit(1)
