/**
 * Counter Zone : les sons des armes et des couteaux en main (viewer/sons/).
 *
 * Tout vient du jeu : chaque animation dit quel son elle joue et à quel instant (CNmSoundEvent), et les fichiers
 * soundevents/game_sounds_*.vsndevts disent quels fichiers se cachent derrière ce nom. Le tir, lui, est lancé par le code
 * du jeu et pas par l'animation : son nom est retrouvé à partir de celui de l'arme (SONS_DE_TIR).
 *
 *   sons/<objet>.json   { clips: { <clip>: [[quand, nom], …] }, eclairs: { <clip>: [quand, …] }, tir, vide, sons: { <nom>: { volume, pistes: { <piste>: [fichier, …] } } } }
 *                          « quand » : de 0 (début de l'animation) à 1 (fin), comme dans le jeu
 *   sons/<dossier>/<fichier>.wav|mp3
 *   sons/diagnostic.json   ce qui a été trouvé, et ce qui manque (dans le rapport)
 */

/** Les noms possibles du son de tir de chaque arme, du plus probable au moins probable (sans tenir compte des majuscules). */
export const SONS_DE_TIR = {
  weapon_ak47: ['Weapon_AK47.Single'], weapon_aug: ['Weapon_AUG.Single'], weapon_awp: ['Weapon_AWP.Single'], weapon_bizon: ['Weapon_bizon.Single'],
  weapon_cz75a: ['Weapon_CZ75A.Single', 'Weapon_CZ75.Single'], weapon_deagle: ['Weapon_DEagle.Single'], weapon_elite: ['Weapon_ELITE.Single'], weapon_famas: ['Weapon_FAMAS.Single'],
  weapon_fiveseven: ['Weapon_FiveSeven.Single'], weapon_g3sg1: ['Weapon_G3SG1.Single'], weapon_galilar: ['Weapon_GalilAR.Single', 'Weapon_Galil.Single'], weapon_glock: ['Weapon_Glock.Single'],
  weapon_hkp2000: ['Weapon_hkp2000.Single', 'Weapon_P2000.Single'], weapon_m249: ['Weapon_M249.Single'], weapon_m4a1: ['Weapon_M4A4.Single', 'Weapon_M4A1.Single'],
  weapon_m4a1_silencer: ['Weapon_M4A1.Silenced', 'Weapon_M4A1S.Single', 'Weapon_M4A1_Silencer.Single', 'Weapon_M4A1.SilencedShot'],
  weapon_mac10: ['Weapon_MAC10.Single'], weapon_mag7: ['Weapon_Mag7.Single'], weapon_mp5sd: ['Weapon_MP5.Single', 'Weapon_MP5SD.Single', 'Weapon_MP5Navy.Single'], weapon_mp7: ['Weapon_MP7.Single'], weapon_mp9: ['Weapon_MP9.Single'],
  weapon_negev: ['Weapon_Negev.Single'], weapon_nova: ['Weapon_Nova.Single'], weapon_p250: ['Weapon_P250.Single'], weapon_p90: ['Weapon_P90.Single'], weapon_revolver: ['Weapon_Revolver.Single'],
  weapon_sawedoff: ['Weapon_Sawedoff.Single'], weapon_scar20: ['Weapon_SCAR20.Single'], weapon_sg556: ['Weapon_SG556.Single'], weapon_ssg08: ['Weapon_SSG08.Single'], weapon_taser: ['Weapon_Taser.Single'],
  weapon_tec9: ['Weapon_tec9.Single'], weapon_ump45: ['Weapon_UMP45.Single'], weapon_usp_silencer: ['Weapon_USP.SilencedShot', 'Weapon_USP.Silenced', 'Weapon_USP_Silencer.Single'], weapon_xm1014: ['Weapon_XM1014.Single'],
}
/** Si le nom n'existe pas : les fichiers de tir, reconnus à leur nom dans le dossier de l'arme. */
const FICHIERS_DE_TIR = {
  weapon_m4a1: /^m4a1\/m4a1_us_\d+$|^m4a1\/m4a1_0\d$/, weapon_m4a1_silencer: /^m4a1\/m4a1_silencer_01$/, weapon_usp_silencer: /^usp\/usp_0\d$/, weapon_elite: /^elite\/elites_0\d$/,
  weapon_mp5sd: /^mp5\/mp5_0\d$/, weapon_xm1014: /^xm1014\/xm1014-1$/, weapon_glock: /^glock18\/glock_0\d$/,
}

const nb = (v) => { const n = Number(typeof v === 'object' && v ? v.m_flValue : v); return Number.isFinite(n) ? n : null }

/** Les sons (et les éclairs de tir) d'une animation : [[quand (0 à 1), nom], …]. */
export function sonsDuClip(clip) {
  const sons = [], eclairs = []
  for (const e of clip?.m_events ?? []) {
    const t = Math.round((nb(e.m_flStartTime) ?? 0) * 1000) / 1000
    if (e._class === 'CNmSoundEvent' && e.m_name) sons.push([t, e.m_name])
    else if (e._class === 'CNmParticleEvent' && /muzzle/i.test(e.m_tags ?? '')) eclairs.push(t)
  }
  return { sons: sons.sort((a, b) => a[0] - b[0]), eclairs }
}

/** Les fichiers d'un nom de son, par piste, en remontant ses modèles (« base »). Les sons lointains ne servent pas ici. */
export function pistesDe(evenements, nom, vus = new Set()) {
  const cle = evenements.noms.get(String(nom).toLowerCase())
  if (!cle || vus.has(cle)) return null
  vus.add(cle)
  const e = evenements.tout[cle], pistes = {}, reglages = {}
  const lire = (v, k) => {
    if (typeof v === 'string') { const f = v.replace(/^.*?resource(_name)?:"?|"$/g, ''); if (/^sounds\/.+\.vsnd$/i.test(f)) (pistes[k] ??= []).push(f.toLowerCase()) }
    else if (Array.isArray(v)) v.forEach((x) => lire(x, k))
    else if (v && typeof v === 'object') Object.entries(v).forEach(([k2, x]) => lire(x, k ? `${k}.${k2}` : k2))
  }
  for (const [k, v] of Object.entries(e ?? {})) {
    if (/distan/i.test(k)) continue
    lire(v, k)
    if (/^(volume|pitch|delay|base|type)|(_volume|_pitch|_delay)/i.test(k) && ['string', 'number'].includes(typeof v)) reglages[k] = v
  }
  for (const k of Object.keys(pistes)) { pistes[k] = pistes[k].filter((f) => !/distant/.test(f)); if (!pistes[k].length) delete pistes[k] }
  if (!Object.keys(pistes).length && typeof e?.base === 'string') { const b = pistesDe(evenements, e.base, vus); if (b) return { nom: cle, reglages: { ...b.reglages, ...reglages }, pistes: b.pistes } }
  return { nom: cle, reglages, pistes }
}

/** Dans weapons.vdata : les sons de tir et de clic à vide d'une arme, son chargeur, sa cadence. null si le fichier n'a pas pu être lu. */
export function reglagesDuJeu(vdata, item) {
  const a = vdata?.[item]
  if (!a || typeof a !== 'object') return null
  const tirs = [], vides = []
  for (const [k, v] of Object.entries(a.m_aShootSounds ?? {})) if (typeof v === 'string' && v) (/EMPTY/i.test(k) ? vides : /SINGLE/i.test(k) && !/ACCURATE/i.test(k) ? tirs : []).push(v)
  const c = nb(a.m_iMaxClip1), t = Array.isArray(a.m_flCycleTime?.m_flValues) ? nb(a.m_flCycleTime.m_flValues[0]) : nb(a.m_flCycleTime)
  return { tirs, vides, ...(c > 0 && { chargeur: c }), ...(t > 0 && { cadence: Math.round(t * 10000) / 10000 }) }
}

/** Réunit les fichiers soundevents en un seul catalogue, sans tenir compte des majuscules. */
export function catalogueDeSons(fichiers) {
  const tout = Object.assign({}, ...fichiers.map((f) => f ?? {})), noms = new Map()
  for (const k of Object.keys(tout)) if (tout[k] && typeof tout[k] === 'object') noms.set(k.toLowerCase(), k)
  return { tout, noms }
}

/**
 * Fabrique viewer/sons/. objets : { <objet>: { arme, dir, clips: [nom, …] } }.
 * outils : { extract, workFile, writeJson, copier(source, rel), FILES, WORK, path, readJson }. Un son raté n'arrête jamais rien.
 */
export function fabriquerSons(objets, { extract, workFile, writeJson, copier, FILES, WORK, path, readJson }) {
  const diag = { objets: {}, manquants: {}, illisibles: {}, catalogue: 0 }
  // 1. Ce que chaque animation joue, et quand.
  const chemins = [...new Set(Object.values(objets).flatMap((o) => o.clips.map((c) => `${o.dir}${c}.vnmclip`)))]
  const rapClips = extract(chemins.map((p) => ({ kind: 'clipevents', path: p, out: workFile(p, '.sons.json') })), path.join(WORK, 'jobs-sons-1'))
  const evts = [...FILES].filter((f) => /^soundevents\/(game_sounds|soundevents)_[^/]*\.vsndevts_c$/.test(f)).map((f) => f.slice(0, -2))
  const rapEvts = extract(evts.map((p) => ({ kind: 'soundevents', path: p, out: workFile(p, '.sons.json') })), path.join(WORK, 'jobs-sons-2'))
  const lu = (rap, p) => { const e = rap.get(p); if (!e || e.error) { if (e) diag.illisibles[p] = e.error; return null } try { return readJson(e.out) } catch (x) { diag.illisibles[p] = String(x.message); return null } }
  const cat = catalogueDeSons(evts.map((p) => lu(rapEvts, p)))
  diag.catalogue = cat.noms.size

  // 2. Les noms de sons de chaque objet → leurs fichiers.
  const dispo = new Set([...FILES].filter((f) => /^sounds\/.*\.vsnd_c$/.test(f)).map((f) => f.slice(0, -2)))
  // Les réglages des armes du jeu (scripts/weapons.vdata) : le nom exact du son de tir et la taille du chargeur. En plus : sans lui, SONS_DE_TIR suffit.
  const VD = 'scripts/weapons.vdata'
  const armesJeu = FILES.has(VD + '_c') ? lu(extract([{ kind: 'vdata', path: VD, out: workFile(VD, '.json') }], path.join(WORK, 'jobs-sons-vdata')), VD) : null
  const reglagesArme = (item) => reglagesDuJeu(armesJeu, item)
  const fiches = {}, voulus = new Set()
  const premier = (noms) => noms.map((n) => cat.noms.get(n.toLowerCase())).find(Boolean) ?? null
  for (const [item, o] of Object.entries(objets)) {
    const jeu = o.arme ? reglagesArme(item) : null
    const f = { clips: {}, eclairs: {}, tir: null, vide: null, ...(jeu?.chargeur && { chargeur: jeu.chargeur }), ...(jeu?.cadence && { cadence: jeu.cadence }), sons: {} }
    for (const c of o.clips) {
      const { sons, eclairs } = sonsDuClip(lu(rapClips, `${o.dir}${c}.vnmclip`))
      if (sons.length) f.clips[c] = sons
      if (eclairs.length) f.eclairs[c] = eclairs
    }
    if (o.arme) {
      f.tir = premier([...(jeu?.tirs ?? []), ...(SONS_DE_TIR[item] ?? [])])
      f.vide = premier([...(jeu?.vides ?? []), o.dir.includes('/pistol/') ? 'Default.ClipEmpty_Pistol' : 'Default.ClipEmpty_Rifle'])
    } else {
      f.tir = premier(['Weapon_Knife.Slash', 'Weapon_Knife.Miss'])
      f.lourd = premier(['Weapon_Knife.Stab', 'Weapon_Knife.Slash'])
    }
    const noms = new Set([...Object.values(f.clips).flat().map((x) => x[1]), f.tir, f.lourd, f.vide].filter(Boolean))
    for (const n of noms) {
      const p = pistesDe(cat, n)
      if (!p || !Object.keys(p.pistes).length) { (diag.manquants[n] ??= []).push(item); continue }
      f.sons[n] = { reglages: p.reglages, pistes: p.pistes }
      Object.values(p.pistes).flat().forEach((x) => voulus.add(x))
    }
    // Le tir ou le clic à vide introuvables par leur nom : les fichiers reconnus dans le dossier de l'arme.
    const secours = (nom, re) => { const l = [...dispo].filter((x) => x.startsWith('sounds/weapons/') && re.test(x.slice(15, -5))); if (l.length) { f.sons[nom] = { reglages: {}, pistes: { secours: l } }; l.forEach((x) => voulus.add(x)); return nom } return null }
    if (o.arme && !f.sons[f.tir]) { const d = item.replace('weapon_', ''); f.tir = secours('secours.tir', FICHIERS_DE_TIR[item] ?? new RegExp(`^${d}/${d}[_-]0?\\d$`)) }
    if (o.arme && !f.sons[f.vide]) f.vide = secours('secours.vide', o.dir.includes('/pistol/') ? /^clipempty_pistol$/ : /^clipempty_rifle$/)
    if (!o.arme && !f.sons[f.tir]) f.tir = secours('secours.coup', /^knife\/knife_slash\d$/)
    fiches[item] = f
  }

  // 3. Les fichiers eux-mêmes, tels qu'ils sont dans le jeu.
  const liste = [...voulus].filter((x) => dispo.has(x) || (diag.illisibles[x] = 'pas dans le jeu', false))
  const rap = extract(liste.map((p) => ({ kind: 'sound', path: p, out: workFile(p, '.wav') })), path.join(WORK, 'jobs-sons-3'))
  // Un son qui n'est qu'un aiguillage vers d'autres (au hasard, en couches) : on prend ceux-là.
  const renvois = new Map([...rap].filter(([, e]) => e.error && e.refs?.length).map(([p, e]) => [p, e.refs.filter((x) => dispo.has(x))]))
  const encore = [...new Set([...renvois.values()].flat())].filter((x) => !rap.has(x))
  if (encore.length) for (const [p, e] of extract(encore.map((p) => ({ kind: 'sound', path: p, out: workFile(p, '.wav') })), path.join(WORK, 'jobs-sons-4'))) rap.set(p, e)
  const servis = new Map()
  let n = 0
  for (const p of [...liste, ...encore]) {
    const e = rap.get(p)
    if (renvois.has(p)) continue
    if (!e || e.error) { diag.illisibles[p] = e?.error ?? 'pas de reponse'; continue }
    const rel = p.replace(/^sounds\//, '').replace(/^weapons\//, '').replace(/\.vsnd$/, path.extname(e.out))
    try { copier(e.out, `sons/${rel}`); servis.set(p, rel); n++ } catch (x) { diag.illisibles[p] = String(x.message) }
  }
  for (const [item, f] of Object.entries(fiches)) {
    for (const s of Object.values(f.sons)) for (const [k, l] of Object.entries(s.pistes)) { const ok = [...new Set(l.flatMap((x) => renvois.get(x) ?? [x]).map((x) => servis.get(x)).filter(Boolean))]; if (ok.length) s.pistes[k] = ok; else delete s.pistes[k] }
    writeJson(`sons/${item}.json`, f)
    diag.objets[item] = { tir: f.tir, vide: f.vide, sons: Object.values(f.sons).filter((s) => Object.keys(s.pistes).length).length, clips: Object.fromEntries(Object.entries(f.clips).map(([c, l]) => [c, l.length])) }
  }
  // Pour vérifier et régler les noms sans tout relancer : les noms de sons d'armes du jeu, et le détail de ceux utilisés pour le tir.
  diag.noms = [...cat.noms.values()].filter((x) => /^(weapon|default|knife)/i.test(x)).sort()
  diag.tirs = Object.fromEntries([...new Set(Object.values(fiches).flatMap((f) => [f.tir, f.lourd, f.vide]).filter((x) => x && cat.tout[x]))].map((x) => [x, cat.tout[x]]))
  diag.vdata = armesJeu ? Object.fromEntries(Object.keys(objets).filter((i) => armesJeu[i]).map((i) => [i, { ...reglagesArme(i), brut: Object.fromEntries(Object.entries(armesJeu[i]).filter(([k]) => /sound|clip|cycle/i.test(k))) }])) : 'illisible'
  writeJson('sons/diagnostic.json', diag)
  const sans = Object.entries(fiches).filter(([, f]) => !f.sons[f.tir]).map(([i]) => i)
  console.log(`sons : ${n} fichiers pour ${Object.keys(fiches).length} armes et couteaux, ${Object.keys(diag.manquants).length} noms sans fichier, ${Object.keys(diag.illisibles).length} illisibles${sans.length ? `, sans son de tir : ${sans.join(', ')}` : ''}`)
  return diag
}
