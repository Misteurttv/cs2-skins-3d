// Counter Zone : l'enchaînement des animations en main. Une nouvelle animation part de la pose où sont les mains, au lieu
// de sauter à sa première image : on passe de l'une à l'autre en un instant (plus court pour un tir, qui doit rester net).
import * as THREE from 'three'
import { handIK, worlds, type BonePose, type InspectClip, type ViewmodelPose } from './firstperson'
import { poseDuClip } from './armes-en-main'

/** Durée du passage (secondes) selon ce qui commence. 0 : tout de suite (l'arme sort de sous l'écran). */
export const PASSAGE: Record<string, number> = { tir: 0.05, coup: 0.1, 'coup-lourd': 0.1, inspect: 0.2, secret: 0.2, recharge: 0.18, silencieux: 0.18, gants: 0.16, sortie: 0, repos: 0.22 }
/** Un couteau déjà regardé qu'on regarde à nouveau : le passage est plus court, et le début du mouvement (la main gauche
 *  qui descend) est sauté, au plus de `saut` secondes. Sans ça, l'inspection a l'air de repartir de zéro à chaque F. */
export const REPRISE = { passage: 0.12, saut: 0.17 }
/** Le temps entre deux coups de couteau (secondes) : on peut cliquer aussi vite qu'on veut, les coups se suivent. */
export const RYTHME_COUPS = { coup: 0.4, 'coup-lourd': 1 }

const qa = new THREE.Quaternion(), qb = new THREE.Quaternion()

/** Une pose entre `a` (w = 0) et `b` (w = 1), os par os. Un os absent de `a` prend tout de suite sa place dans `b`. */
export function melangerPose(a: BonePose, b: BonePose, w: number): BonePose {
  const memeOrdre = a.bones === b.bones || (a.bones.length === b.bones.length && a.bones.every((n, i) => n === b.bones[i]))
  const rang = memeOrdre ? null : new Map(a.bones.map((n, i) => [n, i]))
  return {
    ...b,
    pose: b.pose.map(([t, r, s], i) => {
      const p = a.pose[rang ? rang.get(b.bones[i]) ?? -1 : i]
      if (!p) return [t, r, s]
      qa.set(p[1][0], p[1][1], p[1][2], p[1][3]).slerp(qb.set(r[0], r[1], r[2], r[3]), w)
      return [[0, 1, 2].map((k) => p[0][k] * (1 - w) + t[k] * w), qa.toArray(), s] as [number[], number[], number]
    }),
  }
}

const m1 = new THREE.Matrix4(), echelle = new THREE.Vector3()
const enPose = (m: THREE.Matrix4): [THREE.Vector3, THREE.Quaternion] => { const t = new THREE.Vector3(), r = new THREE.Quaternion(); m.decompose(t, r, echelle); return [t, r] }

/**
 * Le passage d'un couteau, entre deux poses aux mains déjà posées : chaque bras va de l'une à l'autre, puis le couteau est
 * remis dans la main droite. La main gauche ne le suit donc pas quand il tourne sur lui-même (karambit, papillon…).
 */
export function melangerCouteau(a: BonePose, b: BonePose, w: number): BonePose {
  const out = melangerPose(a, b, w), wpn = b.bones.indexOf('wpn'), main = b.bones.indexOf('hand_R')
  if (wpn < 0 || main < 0 || !a.bones.includes('wpn') || !a.bones.includes('hand_R')) return out // les gants seuls : pas de couteau
  const tenue = (p: BonePose) => { const W = worlds(p); return enPose(m1.copy(W[p.bones.indexOf('hand_R')]).invert().multiply(W[p.bones.indexOf('wpn')])) }
  const [ta, ra] = tenue(a), [tb, rb] = tenue(b), W = worlds(out), parent = b.parents[wpn]
  const m = new THREE.Matrix4().compose(ta.lerp(tb, w), ra.slerp(rb, w), new THREE.Vector3(1, 1, 1)).premultiply(W[main])
  if (parent >= 0) m.premultiply(m1.copy(W[parent]).invert())
  const [t, r] = enPose(m)
  out.pose[wpn] = [t.toArray(), r.toArray(), b.pose[wpn][2]]
  return out
}

export class Enchainement {
  private depart: ViewmodelPose | null = null
  private debut = 0
  private duree = 0
  /** La dernière pose montrée : le point de départ de la prochaine animation. */
  private montree: ViewmodelPose | null = null

  /** Une animation (ou le retour au repos) commence à l'instant `t` (ms). */
  commencer(t: number, secondes: number): void {
    this.depart = secondes > 0 ? this.montree : null
    this.debut = t
    this.duree = secondes * 1000
  }

  get actif(): boolean {
    return !!this.depart
  }

  /** La pose à montrer (mains posées sur l'arme) à l'instant `t` (ms) quand l'animation demande `pose`. */
  poser(pose: ViewmodelPose, t: number, couteau = false): ViewmodelPose {
    /** Un couteau passe d'une pose finie à l'autre ; une arme garde ses deux mains dessus pendant le passage. */
    const vers = couteau ? handIK(pose) : pose, fini = (p: ViewmodelPose): ViewmodelPose => (couteau ? p : handIK(p))
    const x = this.depart ? Math.min(1, Math.max(0, (t - this.debut) / this.duree)) : 1
    if (x >= 1) { this.depart = null; return fini((this.montree = vers)) }
    const w = x * x * (3 - 2 * x), d = this.depart!
    const memeArme = vers.weapon && d.weapon && vers.weapon.skeleton === d.weapon.skeleton
    return fini((this.montree = {
      clip: vers.clip,
      viewmodel: (couteau ? melangerCouteau : melangerPose)(d.viewmodel, vers.viewmodel, w),
      ...(vers.weapon && { weapon: memeArme ? { ...melangerPose(d.weapon!, vers.weapon, w), skeleton: vers.weapon.skeleton } : vers.weapon }),
    }))
  }

  /** Où reprendre `clip` quand le couteau est déjà regardé : l'instant (0 à `REPRISE.saut`) où la main gauche est le plus près d'où elle est. */
  reprise(clip: InspectClip, repos: ViewmodelPose): number {
    if (!this.montree) return 0
    const gauche = (p: ViewmodelPose): THREE.Vector3 | null => { const i = p.viewmodel.bones.indexOf('hand_L'); return i < 0 ? null : new THREE.Vector3().setFromMatrixPosition(worlds(p.viewmodel)[i]) }
    const ici = gauche(this.montree)
    let mieux = 0, loin = Infinity
    for (let k = 0; ici && k <= 8; k++) {
      const t = (REPRISE.saut * k) / 8, d = gauche(handIK(poseDuClip(clip, t, repos)))?.distanceTo(ici) ?? Infinity
      if (d < loin) { loin = d; mieux = t }
    }
    return mieux
  }

  oublier(): void {
    this.depart = this.montree = null
  }
}
