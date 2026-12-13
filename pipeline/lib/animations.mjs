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
