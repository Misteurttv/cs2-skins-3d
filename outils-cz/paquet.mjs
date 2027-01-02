// Prépare les résultats, à partir de ce que build.mjs et compress.mjs ont fabriqué.
//
//   node outils-cz/paquet.mjs --sortie <dossier du rapport> [--test] [--site <dossier pour le site>]
//
// --sortie : le petit rapport de contrôle : toutes les fiches (JSON, très légères), le rapport, et les textures de
//            quelques skins seulement (pour vérifier le rendu) : un par style de peinture avec --test, sinon
//            deux par arme.
// --site   : TOUT ce qui a été fabriqué, rangé comme le site l'attend (<dossier>/modeles-3d/armes/extracted/…), à copier
//            tel quel sur l'hébergement, à côté du dossier « site ». Les fichiers y sont liés (pas recopiés) quand le
//            disque le permet : ça ne prend pas de place en plus.
//
// Une texture qui a sa version .webp n'est envoyée qu'en .webp (la visionneuse charge le .webp en premier).
// Counter Zone : chaque modèle .glb envoyé au site est allégé sans perte (meshopt, voir pipeline/lib/alleger-glb.mjs).
// La version allégée est gardée dans <resultat>/work/glb-allege : elle n'est refaite que si le modèle change.
// Aucun fichier n'est jamais lu en dehors du dossier fabriqué (CS2_EXTRACTED).

import { cpSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { barre } from '../pipeline/lib/barre.mjs'

const args = {}
for (let i = 2; i < process.argv.length; i++) {
  const k = process.argv[i].replace(/^--/, '')
  const v = process.argv[i + 1]
  if (v === undefined || v.startsWith('--')) args[k] = true
  else { args[k] = v; i++ }
}
const EXTRACTED = path.resolve(process.env.CS2_EXTRACTED ?? 'C:/CounterZone-3D/resultat')
const WEB = path.join(EXTRACTED, 'web')
const VIEWER = path.join(WEB, 'extracted', 'viewer')
const GAME = path.join(WEB, 'extracted', 'game')
const SORTIE = path.resolve(args.sortie ?? 'C:/CounterZone-3D/a-envoyer/dossier')
// Counter Zone : les maps 3D (build-maps-3d.mjs), rangées à part : <site>/modeles-3d/maps/<map>.glb + maps-3d.json.
const MAPS = path.join(WEB, 'extracted', 'maps')
const AVEC_MAPS = existsSync(path.join(MAPS, 'maps-3d.json'))
/** Ce que le logiciel a retiré de chaque map (pour vérifier qu'aucun sol ne manque). */
const RETRAITS = path.join(WEB, '..', 'work', 'maps-3d', 'maps-3d-retraits.json')
/** Copie les maps dans le dossier pour le site (et dans les nouveautés si elles ont été faites pendant ce lancement). */
function maps(site, nouv) {
  if (!AVEC_MAPS) return
  const debut = Number(process.env.CZ_DEBUT || 0)
  let n = 0, t = 0
  for (const f of readdirSync(MAPS).filter((x) => /\.(glb|json)$/.test(x))) {
    const de = path.join(MAPS, f), st = statSync(de)
    for (const racine of [site, nouv && debut && st.mtimeMs >= debut - 2000 ? nouv : null].filter(Boolean)) {
      const vers = path.join(racine, 'modeles-3d', 'maps', f)
      mkdirSync(path.dirname(vers), { recursive: true })
      try { linkSync(de, vers) } catch { cpSync(de, vers) }
    }
    n++; t += st.size
  }
  writeFileSync(path.join(site, 'modeles-3d', 'maps', 'LISEZ-MOI.txt'), 'Maps de CS2 en 3D (propriété de Valve), fabriquées depuis le jeu installé et allégées pour le site.\r\n' +
    'À usage personnel : ne pas les redistribuer. Elles restent privées sur le site (comme le Studio).\r\n')
  console.log(`Maps 3D pour le site : ${n - 1} map(s), ${(t / 1048576).toFixed(1)} Mo dans ${path.join(site, 'modeles-3d', 'maps')}`)
}
if (!existsSync(path.join(VIEWER, 'index.json'))) {
  if (AVEC_MAPS) {
    // Seulement des maps (choix 9 sans skins déjà faits) : le dossier pour le site et un petit rapport.
    const SORTIE0 = path.resolve(args.sortie ?? 'C:/CounterZone-3D/a-envoyer/dossier')
    rmSync(SORTIE0, { recursive: true, force: true })
    mkdirSync(path.join(SORTIE0, 'rapport'), { recursive: true })
    cpSync(path.join(MAPS, 'maps-3d.json'), path.join(SORTIE0, 'rapport', 'maps-3d.json'))
    if (existsSync(RETRAITS)) cpSync(RETRAITS, path.join(SORTIE0, 'rapport', 'maps-3d-retraits.json'))
    if (args.site) {
      const SITE0 = path.resolve(String(args.site)), NOUV0 = args.nouveautes ? path.resolve(String(args.nouveautes)) : null
      rmSync(SITE0, { recursive: true, force: true }); if (NOUV0) rmSync(NOUV0, { recursive: true, force: true })
      maps(SITE0, NOUV0)
    }
    process.exit(0)
  }
  console.error(`Rien à envoyer : ${path.join(VIEWER, 'index.json')} n'existe pas (la fabrication n'a pas marché).`)
  process.exit(1)
}

rmSync(SORTIE, { recursive: true, force: true })
mkdirSync(path.join(SORTIE, 'rapport'), { recursive: true })
let fichiers = 0, octets = 0
const copier = (de, vers) => {
  if (!existsSync(de)) return false
  mkdirSync(path.dirname(vers), { recursive: true })
  cpSync(de, vers)
  fichiers++
  octets += statSync(de).size
  return true
}
/** Un fichier du jeu (chemin relatif à GAME) : sa version .webp s'il y en a une, sinon le fichier lui-même. */
const copierJeu = (rel) => {
  const de = path.join(GAME, rel)
  const webp = de.replace(/\.png$/, '.webp')
  if (rel.endsWith('.png') && existsSync(webp)) return copier(webp, path.join(SORTIE, 'web', 'extracted', 'game', rel.replace(/\.png$/, '.webp')))
  return copier(de, path.join(SORTIE, 'web', 'extracted', 'game', rel))
}
const lister = (dir) => existsSync(dir) ? readdirSync(dir, { recursive: true }).map(String).filter((f) => statSync(path.join(dir, f)).isFile()) : []

// 1. Toutes les fiches de la visionneuse (JSON et shaders) : petites, et la visionneuse en a besoin.
// (hors test, rapport léger : seulement l'index et le diagnostic des stickers, pas les milliers de fiches ni d'images)
const LEGER = !args.test
for (const f of LEGER ? ['index.json', 'stickers-diagnostic.json', 'stattrak-diagnostic.json', path.join('firstperson', 'animations-diagnostic.json'), path.join('sons', 'diagnostic.json'), 'fonds-ratees.json'].filter((x) => existsSync(path.join(VIEWER, x))) : lister(VIEWER)) copier(path.join(VIEWER, f), path.join(SORTIE, 'web', 'extracted', 'viewer', f))
// 2. Le rapport de fabrication (ce qui a marché, ce qui a raté, le contrôle des armes).
copier(path.join(EXTRACTED, 'work', 'build-report.json'), path.join(SORTIE, 'rapport', 'build-report.json'))
copier(path.join(EXTRACTED, 'work', 'sizes.json'), path.join(SORTIE, 'rapport', 'sizes.json'))

// 3. Les fichiers du jeu.
const index = JSON.parse(readFileSync(path.join(VIEWER, 'index.json'), 'utf8'))
/** Tous les chemins de fichiers du jeu cités dans un JSON (textures, modèles). */
const citesDans = (obj, out = new Set()) => {
  if (typeof obj === 'string') { if (/\.(png|exr|glb)$/.test(obj) && !obj.includes('..')) out.add(obj.replace(/^\/+/, '')) }
  else if (Array.isArray(obj)) obj.forEach((x) => citesDans(x, out))
  else if (obj && typeof obj === 'object') Object.values(obj).forEach((x) => citesDans(x, out))
  return out
}
const lire = (f) => JSON.parse(readFileSync(f, 'utf8'))

if (!args.test && !LEGER) {
  // Deux skins par arme : de quoi vérifier chaque arme sans envoyer des Go.
  const parArme = new Map()
  for (const s of index.skins) { const l = parArme.get(s.item) ?? []; if (l.length < 2) l.push(s); parArme.set(s.item, l) }
  const garder = new Set()
  for (const item of Object.keys(index.items)) for (const f of citesDans(lire(path.join(VIEWER, 'items', `${item}.json`)))) garder.add(f)
  for (const l of parArme.values()) for (const s of l) for (const f of citesDans(lire(path.join(VIEWER, 'kits', `${s.kit}.json`)))) garder.add(f)
  for (const f of garder) copierJeu(f)
} else if (args.test) {
  // Les skins du test : un par style de peinture, plus l'Asiimov.
  const choisis = []
  const styles = new Set()
  for (const s of index.skins) {
    const asiimov = /asiimov/i.test(s.kit)
    // --complet : toutes les textures de tous les skins de l'arme testée (pour tout vérifier en 3D).
    if (args.complet || asiimov || !styles.has(s.style)) { choisis.push(s); styles.add(s.style) }
  }
  const garder = new Set()
  for (const item of Object.keys(index.items)) for (const f of citesDans(lire(path.join(VIEWER, 'items', `${item}.json`)))) garder.add(f)
  for (const s of choisis) for (const f of citesDans(lire(path.join(VIEWER, 'kits', `${s.kit}.json`)))) garder.add(f)
  // Les masques et textures partagés que la visionneuse va chercher (usure, saleté) sont cités par les fiches.
  for (const f of garder) copierJeu(f)
  writeFileSync(path.join(SORTIE, 'rapport', 'skins-du-test.json'), JSON.stringify(choisis.map((s) => ({ skin: s.name, kit: s.kit, style: s.style })), null, 1))
  console.log(`Skins du test : ${choisis.map((s) => s.name).join(', ')}`)
}
// 3 bis. Les images officielles des skins (petites) : toutes, pour les miniatures et les comparaisons.
if (!LEGER) for (const sk of index.skins) if (sk.icon) copierJeu(sk.icon)

// 3 ter. Contrôle automatique : pour chaque arme, les skins, et ce qui cloche (texture d'essai, style inconnu,
// fichier cité mais absent, image officielle absente). Affiché dans la fenêtre et gardé dans rapport/controle.json.
const controle = {}
for (const item of Object.keys(index.items)) controle[item] = { skins: 0, problemes: [] }
const existe = (rel) => existsSync(path.join(GAME, rel)) || (rel.endsWith('.png') && existsSync(path.join(GAME, rel.replace(/\.png$/, '.webp'))))
for (const item of Object.keys(index.items)) for (const f of citesDans(lire(path.join(VIEWER, 'items', `${item}.json`)))) if (!existe(f)) controle[item].problemes.push(`modèle : fichier absent ${f}`)
for (const sk of index.skins) {
  const c = (controle[sk.item] ??= { skins: 0, problemes: [] })
  c.skins++
  if (sk.kit === 'vanilla') continue // couteau sans skin : pas de peinture ni d'image de skin
  let k
  try { k = lire(path.join(VIEWER, 'kits', `${sk.kit}.json`)) } catch { c.problemes.push(`${sk.name} : fiche illisible`); continue }
  if (/test_pattern/.test(k.textures?.g_tPattern ?? '')) c.problemes.push(`${sk.name} : texture d'essai de Valve`)
  if (sk.style !== null && (k.style === null || k.style === undefined)) c.problemes.push(`${sk.name} : style de peinture inconnu`)
  for (const f of citesDans(k)) if (!existe(f)) { c.problemes.push(`${sk.name} : fichier absent ${f}`); break }
  if (!sk.icon || !existe(sk.icon)) c.problemes.push(`${sk.name} : image officielle absente`)
}
mkdirSync(path.join(SORTIE, 'rapport'), { recursive: true })
writeFileSync(path.join(SORTIE, 'rapport', 'controle.json'), JSON.stringify(controle, null, 1))
let nbSkins = 0, nbPb = 0
console.log('')
console.log('  CONTROLE AUTOMATIQUE')
for (const [item, c] of Object.entries(controle).sort()) {
  nbSkins += c.skins; nbPb += c.problemes.length
  console.log(`  ${c.problemes.length ? '!!' : 'OK'}  ${item.replace(/^weapon_/, '').padEnd(18)} ${String(c.skins).padStart(4)} skins${c.problemes.length ? `, ${c.problemes.length} probleme(s)` : ''}`)
}
console.log(`  => ${Object.keys(controle).length} objets, ${nbSkins} skins, ${nbPb} probleme(s)${nbPb ? ' : détail dans rapport/controle.json' : ''}`)
console.log('')

if (AVEC_MAPS) copier(path.join(MAPS, 'maps-3d.json'), path.join(SORTIE, 'rapport', 'maps-3d.json'))
if (AVEC_MAPS && existsSync(RETRAITS)) copier(RETRAITS, path.join(SORTIE, 'rapport', 'maps-3d-retraits.json'))
console.log(`Rapport : ${fichiers} fichiers, ${(octets / 1048576).toFixed(1)} Mo dans ${SORTIE}`)

/**
 * Counter Zone : les modèles 3D allégés sans perte, pour le site. version(source, rel) donne le fichier à envoyer :
 * la version allégée (refaite seulement si le modèle a changé), ou le modèle d'origine si l'allègement n'est pas
 * possible (outils pas installés, fichier déjà compressé, rien à gagner, erreur). Rien n'est jamais perdu : au pire
 * on envoie le modèle tel qu'avant.
 */
async function allegeur() {
  const CACHE = path.join(EXTRACTED, 'work', 'glb-allege')
  let alleger = null, version = ''
  try { ({ allegerGlb: alleger, VERSION_ALLEGEMENT: version } = await import('../pipeline/lib/alleger-glb.mjs')) }
  catch { console.log('  ⚠️  Outils d allègement 3D absents : les modèles sont envoyés tels quels (pas grave, juste plus lourds).') }
  let avant = 0, apres = 0, faits = 0, gardes = 0, tels = 0
  return {
    async version(de, rel) {
      const st = statSync(de)
      if (!alleger) { tels++; return de }
      const vers = path.join(CACHE, rel), marque = vers + '.info'
      const cle = `${version}|${st.size}|${Math.round(st.mtimeMs)}`
      try {
        if (existsSync(marque) && readFileSync(marque, 'utf8') === cle) {
          if (existsSync(vers)) { gardes++; avant += st.size; apres += statSync(vers).size; return vers }
          tels++; return de // déjà essayé : rien à gagner sur ce modèle
        }
        const leger = await alleger(readFileSync(de))
        mkdirSync(path.dirname(vers), { recursive: true })
        if (leger) { writeFileSync(vers, leger); faits++; avant += st.size; apres += leger.length }
        else { rmSync(vers, { force: true }); tels++ }
        writeFileSync(marque, cle)
        return leger ? vers : de
      } catch (e) {
        tels++
        console.log(`  ⚠️  ${rel} : pas allégé (${String(e?.message ?? e).slice(0, 80)}), envoyé tel quel`)
        return de
      }
    },
    bilan() {
      if (!alleger) return
      const mo = (o) => (o / 1048576).toFixed(1)
      console.log(`  🪶 Modèles 3D allégés : ${faits + gardes} (${faits} nouveaux), ${mo(avant)} Mo -> ${mo(apres)} Mo ; ${tels} envoyés tels quels`)
    },
  }
}

// 4. Le dossier pour le site : tout, sans les .png qui ont leur .webp.
if (args.site) {
  const SITE = path.resolve(String(args.site))
  const ARMES = path.join(SITE, 'modeles-3d', 'armes')
  rmSync(SITE, { recursive: true, force: true })
  // --nouveautes <dossier> : en plus, seulement les fichiers fabriqués ou changés pendant ce lancement (CZ_DEBUT),
  // rangés pareil, à coller par-dessus le dossier modeles-3d qu'on a déjà (pas besoin de tout recopier).
  const NOUV = args.nouveautes ? path.resolve(String(args.nouveautes)) : null
  const debutRun = Number(process.env.CZ_DEBUT || 0)
  if (NOUV) rmSync(NOUV, { recursive: true, force: true })
  let n = 0, taille = 0, lies = 0, nNouv = 0, tNouv = 0
  const lier = (de, vers) => { mkdirSync(path.dirname(vers), { recursive: true }); try { linkSync(de, vers); return true } catch { cpSync(de, vers); return false } }
  const poser = (de, vers) => {
    if (lier(de, vers)) lies++
    const st = statSync(de)
    n++; taille += st.size
    if (NOUV && debutRun && st.mtimeMs >= debutRun - 2000) { lier(de, path.join(NOUV, path.relative(SITE, vers))); nNouv++; tNouv += st.size }
  }
  const tousViewer = lister(VIEWER), tousGame = lister(GAME), total = tousViewer.length + tousGame.length
  let vus = 0, dernierPct = -1
  const avance = () => {
    const pct = Math.floor((++vus / total) * 100)
    if (pct !== dernierPct && (pct % 5 === 0 || vus === total)) { dernierPct = pct; console.log(`  ⏳ [${String(pct).padStart(3)} %] fichiers prepares pour le site : ${vus}/${total}`); process.stdout.write(`\x1b]0;⏳ ${pct} % - Etape ${process.env.CZ_ETAPE ?? ''} - preparation\x07`); barre(pct, 'preparation') }
  }
  for (const f of tousViewer) { poser(path.join(VIEWER, f), path.join(ARMES, 'extracted', 'viewer', f)); avance() }
  const glb = await allegeur()
  for (const f of tousGame) {
    avance()
    if (f.endsWith('.png') && existsSync(path.join(GAME, f.replace(/\.png$/, '.webp')))) continue
    if (f.endsWith('.glb')) { poser(await glb.version(path.join(GAME, f), f), path.join(ARMES, 'extracted', 'game', f)); continue }
    if (/\.(png|webp|exr)$/.test(f)) poser(path.join(GAME, f), path.join(ARMES, 'extracted', 'game', f))
  }
  glb.bilan()
  writeFileSync(path.join(ARMES, 'LISEZ-MOI.txt'), 'Fichiers 3D des armes de CS2 (propriété de Valve), fabriqués depuis le jeu installé.\r\n' +
    'À usage personnel : ne pas les redistribuer.\r\n' +
    `Fabriqué le ${new Date().toLocaleString('fr-FR')} : ${n} fichiers.\r\n`)
  maps(SITE, NOUV)
  if (NOUV) console.log(`Nouveautes seulement : ${nNouv} fichiers, ${(tNouv / 1073741824).toFixed(2)} Go dans ${NOUV}`)
  console.log(`Pour le site : ${n} fichiers, ${(taille / 1073741824).toFixed(2)} Go dans ${ARMES}${lies ? ` (${lies} liés, sans place en plus)` : ''}`)
}
