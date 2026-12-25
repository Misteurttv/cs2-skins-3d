// Counter Zone : choisir les animations « en main » dans la liste des fichiers du jeu (sans rien lire d'autre).
// Fonctions pures, testées par outils-cz/test-animations.mjs.
import path from 'node:path'

/** Les animations en main du jeu (chemins sans le « _c » final). */
export const animationsEnMain = (fichiers) => [...fichiers].filter((f) => f.startsWith('animation/anims/viewmodel/') && f.endsWith('.vnmclip_c')).map((f) => f.slice(0, -2))

/** Les noms des clips posés directement dans un dossier (sans les sous-dossiers). */
export const clipsDans = (clips, dir) => clips.filter((f) => f.startsWith(dir) && !f.slice(dir.length).includes('/')).map((f) => path.posix.basename(f, '.vnmclip')).sort()

/** La sortie du couteau (draw / deploy) et ses inspects rares (les autres lookat), d'après les noms de son dossier. */
export function clipsCouteau(noms, suffixe, inspect) {
  const a = new Set(noms)
  const sortie = [`draw_${suffixe}`, `draw1_${suffixe}`, `deploy_${suffixe}`].find((n) => a.has(n)) ?? noms.find((n) => /^(draw|deploy)/.test(n)) ?? null
  const rares = noms.filter((n) => /^lookat/.test(n) && n !== inspect).slice(0, 4)
  return { sortie, rares }
}

/** L'inspect des gants : un clip de sortie et un clip de regard, parmi les animations qui parlent de gants. */
export function clipsGants(clips) {
  const gants = clips.filter((f) => /glove/i.test(f))
  const sortie = gants.find((f) => /(deploy|draw)/i.test(path.posix.basename(f))) ?? null
  const regard = gants.find((f) => f !== sortie && /(lookat|inspect|anim)/i.test(path.posix.basename(f))) ?? null
  return { candidats: gants.slice(0, 200), sortie, regard }
}

/**
 * Les armes en main : le dossier de leurs animations et la fin du nom de leurs clips. L'USP-S et la M4A1-S n'ont pas de
 * dossier à leur nom : le jeu leur donne les animations « par défaut » des pistolets et des fusils (les seules avec le silencieux).
 */
export const ARMES_EN_MAIN = {
  weapon_ak47: ['rifle/rifle_ak', 'ak'], weapon_aug: ['rifle/rifle_aug', 'aug'], weapon_awp: ['rifle/rifle_awp', 'awp'], weapon_bizon: ['rifle/rifle_bizon', 'bizon'],
  weapon_cz75a: ['pistol/pistol_cz75a', 'cz75a'], weapon_deagle: ['pistol/pistol_deagle', 'deagle'], weapon_elite: ['pistol/pistol_elite', 'elite'], weapon_famas: ['rifle/rifle_famas', 'famas'],
  weapon_fiveseven: ['pistol/pistol_fiveseven', 'fiveseven'], weapon_g3sg1: ['rifle/rifle_g3sg1', 'g3sg1'], weapon_galilar: ['rifle/rifle_galilar', 'galilar'], weapon_glock: ['pistol/pistol_glock18', 'glock'],
  weapon_hkp2000: ['pistol/pistol_hkp2000', 'hkp'], weapon_m249: ['rifle/rifle_m249', 'm249'], weapon_m4a1: ['rifle/rifle_m4a4', 'm4a4'], weapon_m4a1_silencer: ['rifle/_default_rifle', 'rifle'],
  weapon_mac10: ['rifle/rifle_mac10', 'mac10'], weapon_mag7: ['rifle/rifle_mag7', 'mag7'], weapon_mp5sd: ['rifle/rifle_mp5sd', 'mp5sd'], weapon_mp7: ['rifle/rifle_mp7', 'mp7'], weapon_mp9: ['rifle/rifle_mp9', 'mp9'],
  weapon_negev: ['rifle/rifle_negev', 'negev'], weapon_nova: ['rifle/rifle_nova', 'nova'], weapon_p250: ['pistol/pistol_p250', 'p250'], weapon_p90: ['rifle/rifle_p90', 'p90'], weapon_revolver: ['pistol/pistol_revolver', 'revolver'],
  weapon_sawedoff: ['rifle/rifle_sawedoff', 'sawedoff'], weapon_scar20: ['rifle/rifle_scar20', 'scar20'], weapon_sg556: ['rifle/rifle_sg556', 'sg556'], weapon_ssg08: ['rifle/rifle_ssg08', 'ssg08'], weapon_taser: ['pistol/pistol_taser', 'taser'],
  weapon_tec9: ['pistol/pistol_tec9', 'tec9'], weapon_ump45: ['rifle/rifle_ump45', 'ump45'], weapon_usp_silencer: ['pistol/_default_pistol', 'pistol'], weapon_xm1014: ['rifle/rifle_xm1014', 'xm1014'],
}

/** Les clips d'une arme : repos, sortie, inspect, inspects rares, tirs et recharges. null si l'arme ou son repos manque. */
export function clipsArme(clips, item) {
  const [dossier, fin] = ARMES_EN_MAIN[item] ?? []
  if (!dossier) return null
  const dir = `animation/anims/viewmodel/${dossier}/`
  const noms = clipsDans(clips, dir), a = new Set(noms), un = (...l) => l.map((n) => `${n}_${fin}`).find((n) => a.has(n)) ?? null
  const court = (n) => n.slice(0, -fin.length - 1), siens = noms.filter((n) => n.endsWith(`_${fin}`))
  const idle = un('idle', 'idle1')
  if (!idle) return null
  const inspect = un('lookat01')
  return {
    dir, clips: noms, idle, inspect,
    draw: un('draw_silenced', 'draw', 'draw1'),
    rares: siens.filter((n) => /^lookat\d+$/.test(court(n)) && n !== inspect).slice(0, 4),
    attacks: siens.filter((n) => /^(shoot(_|\d|$)|dryfire$)/.test(court(n))).map((n) => ({ name: court(n), clip: n })),
    recharges: siens.filter((n) => /^(reload|reload_empty|silencer_attach|silencer_detach)$/.test(court(n))).map((n) => ({ name: court(n), clip: n })),
  }
}
