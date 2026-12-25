// Counter Zone : l'enchaînement des animations en main. Une nouvelle animation part de la pose où sont les mains, au lieu
// de sauter à sa première image : on passe de l'une à l'autre en un instant (plus court pour un tir, qui doit rester net).
import * as THREE from 'three'
import type { BonePose, ViewmodelPose } from './firstperson'

/** Durée du passage (secondes) selon ce qui commence. 0 : tout de suite (l'arme sort de sous l'écran). */
export const PASSAGE: Record<string, number> = { tir: 0.05, coup: 0.09, 'coup-lourd': 0.09, inspect: 0.2, secret: 0.2, recharge: 0.18, silencieux: 0.18, gants: 0.16, sortie: 0, repos: 0.22 }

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

  /** La pose à montrer à l'instant `t` (ms) quand l'animation demande `pose`. */
  poser(pose: ViewmodelPose, t: number): ViewmodelPose {
    const x = this.depart ? Math.min(1, Math.max(0, (t - this.debut) / this.duree)) : 1
    if (x >= 1) { this.depart = null; return (this.montree = pose) }
    const w = x * x * (3 - 2 * x), d = this.depart!
    const memeArme = pose.weapon && d.weapon && pose.weapon.skeleton === d.weapon.skeleton
    return (this.montree = {
      clip: pose.clip,
      viewmodel: melangerPose(d.viewmodel, pose.viewmodel, w),
      ...(pose.weapon && { weapon: memeArme ? { ...melangerPose(d.weapon!, pose.weapon, w), skeleton: pose.weapon.skeleton } : pose.weapon }),
    })
  }

  oublier(): void {
    this.depart = this.montree = null
  }
}
