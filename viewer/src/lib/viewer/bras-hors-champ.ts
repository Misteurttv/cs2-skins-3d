// Counter Zone : le personnage n'a pas de corps. Quand un coup de couteau emmène une main hors de l'écran, le haut de son
// bras pouvait rester visible tout seul dans un coin, attaché à rien. Un bras dont la main est sortie par le bas, par
// derrière ou de son propre côté est donc rangé sous l'écran, d'autant plus que la main est loin : rien ne saute.
import * as THREE from 'three'
import { worlds, type BonePose } from './firstperson'

/** L'écran vu des yeux, au FOV 68 en 16/9 (le maximum du jeu), en demi-hauteurs et demi-largeurs par unité de profondeur. */
const HAUT = 0.506, LARGE = 0.9
/** La main est sortie quand son centre dépasse le bord de `DEBUT` (tout le bras est rangé à `FIN`), en demi-écrans. */
const DEBUT = 0, FIN = 0.4
/** De combien le bras descend (pouces). */
const DESCENTE = 14
/** Le décalage de base de la vue (pouces) : à droite, en avant. */
const DROITE = 2.5, AVANT = 1

/** De combien la main `p` est sortie de l'écran, en demi-écrans (négatif : elle est dedans). Par le haut, le bras reste. */
function sortie(p: THREE.Vector3, cote: 'L' | 'R', vue: number): number {
  const loin = p.x + AVANT
  if (loin < 2) return FIN
  const x = (DROITE - p.y) / (loin * LARGE * vue), y = p.z / (loin * HAUT * vue)
  return Math.max(-y, cote === 'L' ? -x : x) - 1
}

/** La pose avec les bras qui n'ont plus de main à l'écran rangés dessous (la même si les deux mains y sont). Au-delà du FOV 68, on voit plus large : les bords s'éloignent d'autant. */
export function rangerBras(pose: BonePose, fov = 68): BonePose {
  const vue = Math.max(1, Math.tan((fov * Math.PI) / 360) / Math.tan((68 * Math.PI) / 360))
  let W: THREE.Matrix4[] | null = null, out = pose
  for (const cote of ['L', 'R'] as const) {
    const main = pose.bones.indexOf(`hand_${cote}`), epaule = pose.bones.indexOf(`armUpperShoulder_${cote}`)
    if (main < 0 || epaule < 0) continue
    W ??= worlds(pose)
    const s = Math.min(1, Math.max(0, (sortie(new THREE.Vector3().setFromMatrixPosition(W[main]), cote, vue) - DEBUT) / (FIN - DEBUT)))
    if (!s) continue
    const parent = pose.parents[epaule], bas = new THREE.Vector3(0, 0, -DESCENTE * vue * s * s * (3 - 2 * s))
    if (parent >= 0) bas.applyQuaternion(new THREE.Quaternion().setFromRotationMatrix(W[parent]).invert())
    if (out === pose) out = { ...pose, pose: [...pose.pose] }
    const [t, r, e] = pose.pose[epaule]
    out.pose[epaule] = [[t[0] + bas.x, t[1] + bas.y, t[2] + bas.z], r, e]
  }
  return out
}
