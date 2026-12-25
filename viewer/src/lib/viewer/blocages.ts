// Counter Zone : quand le jeu refuse de relancer l'inspection. Chaque animation de CS2 porte ses moments bloqués
// (WPN_BLOCK_INSPECT, en secondes, relevés dans les fichiers sortis par le logiciel) : F y est ignoré, le geste en cours
// continue. C'est ce qui rend le « spam » de F fluide en jeu.
type Moments = [number, number][]

/** Sans moment écrit au début du clip : juste de quoi ne pas trembler quand on appuie très vite. */
const MINIMUM = 0.3

const INSPECTIONS: Record<string, Moments> = {
  lookat01_butterfly: [[0, 0.67]],
  lookat02_butterfly: [[0, 1]],
  lookat03_butterfly: [[0, 0.4], [0.5, 0.83], [0.9, 1.17]],
  lookat01_karambit: [[0, 0.57]],
  lookat01_talon: [[0, 0.57]],
  lookat02_talon: [[0, 0.33], [0.5, 0.73], [0.87, 1.03], [1.13, 1.3], [1.4, 1.6], [1.7, 1.9], [1.93, 2.1]],
  lookat01_stiletto: [[1.53, 2.03], [2.67, 3.17]],
  lookat02_css: [[1.53, 1.8], [1.93, 2.13], [2.57, 2.77]],
  lookat02_draw_css: [[1.53, 1.8], [1.93, 2.13], [2.57, 2.77]],
}

/** Après un tir ou un coup : la durée la plus courante, et les armes qui en ont une autre. */
const GESTES: Record<string, number> = { tir: 0.4, coup: 0.23, 'coup-lourd': 0.43 }
const TIRS: Record<string, number> = {
  shoot1_awp: 1.4, shoot1_ssg08: 1.57, shoot1_mag7: 0.77, shoot1_nova: 0.7, shoot1_xm1014: 0.57, shoot1_revolver: 0.57, shoot1_deagle: 0.33, shoot1_pistol: 0.2,
  heavy_miss1_karambit: 0.53, heavy_miss1_falchion: 0.2, heavy_miss1_kukri: 0.1,
}

/** L'inspection est-elle bloquée, `t` secondes après le début du geste `genre` (le clip `clip`) ? */
export function inspectionBloquee(genre: string | null, clip: string, t: number): boolean {
  if (genre === 'inspect' || genre === 'secret') return t < MINIMUM || (INSPECTIONS[clip] ?? []).some(([a, b]) => t >= a && t < b)
  return t < (genre && genre in GESTES ? TIRS[clip] ?? GESTES[genre] : 0)
}
