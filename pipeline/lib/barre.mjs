// La barre fixe en bas de la fenêtre (comme « apt » sous Linux) : elle avance sur TOUT le travail, les lignes défilent au-dessus.
// fabriquer.ps1 réserve la dernière ligne et dit, pour chaque étape, quelle part de la barre elle occupe :
//   CZ_BARRE=1, CZ_BARRE_DE et CZ_BARRE_A (en %), CZ_BARRE_DEBUT (heure de départ, en ms), CZ_BARRE_TRAVAUX (nombre de travaux attendus dans l'étape).
// Ancienne fenêtre, journal, ou programme lancé à la main : CZ_BARRE n'est pas là, rien n'est écrit.
const nombre = (n, d) => { const v = Number(process.env[n]); return process.env[n] && Number.isFinite(v) ? v : d }

/** « 2 h 05 », « 12 min », « moins d'1 min ». */
export const duree = (ms) => { const m = Math.round(ms / 60000); return m < 1 ? 'moins d\'1 min' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` }

/** Le texte de la barre pour une largeur donnée (sans couleur) : [étiquette, reste de la ligne]. */
export function dessin(pct, texte, largeur, resteMs) {
  const p = Math.max(0, Math.min(100, pct)), tete = `Progression : [${String(Math.floor(p)).padStart(3)}%]`
  const infos = [texte, resteMs == null ? '' : `reste environ ${duree(resteMs)}`].filter(Boolean).join(' - ')
  const place = largeur - tete.length - 1 // jamais la dernière colonne : certaines fenêtres passeraient à la ligne
  const fin = infos && place - infos.length - 4 >= 12 ? ` ${infos}` : '', n = Math.max(4, place - fin.length - 3), plein = Math.round(n * p / 100)
  return [tete, ` [${'#'.repeat(plein)}${'.'.repeat(n - plein)}]${fin}`]
}

let travail = '', rang = -1, plusLoin = 0, dernier = ''
/** pct : l'avancement du travail en cours (0 à 100). nom : son nom. Une étape peut enchaîner plusieurs travaux. */
export function barre(pct, nom) {
  if (process.env.CZ_BARRE !== '1' || !process.stdout.isTTY) return
  if (nom !== travail) { travail = nom; rang++ }
  const travaux = Math.max(nombre('CZ_BARRE_TRAVAUX', 1), rang + 1), part = Math.min(1, (rang + Math.max(0, Math.min(100, pct)) / 100) / travaux)
  const de = nombre('CZ_BARRE_DE', 0), a = nombre('CZ_BARRE_A', 100)
  plusLoin = Math.max(plusLoin, de + (a - de) * part) // elle ne recule jamais
  const ecoule = Date.now() - nombre('CZ_BARRE_DEBUT', Date.now()), reste = plusLoin >= 8 && ecoule > 60000 ? ecoule * (100 - plusLoin) / plusLoin : null
  const l = process.stdout.columns || 80, h = process.stdout.rows || 25, [tete, suite] = dessin(plusLoin, `etape ${process.env.CZ_ETAPE ?? ''}, ${nom}`, l, reste)
  const cle = `${l}x${h}${tete}${suite}`; if (cle === dernier) return; dernier = cle
  // garder le curseur, réserver la dernière ligne (la fenêtre a pu changer de taille), écrire, revenir
  process.stdout.write(`\x1b7\x1b[1;${h - 1}r\x1b[${h};1H\x1b[2K\x1b[42;30m${tete}\x1b[0m${suite}\x1b8`)
}
