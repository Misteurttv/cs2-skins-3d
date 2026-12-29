// Counter Zone : l'enchaînement des animations en main. Une nouvelle animation part de la pose où sont les mains, au lieu
// de sauter à sa première image : on passe de l'une à l'autre en un instant (plus court pour un tir, qui doit rester net).
import * as THREE from 'three'
import { handIK, worlds, type BonePose, type ViewmodelPose } from './firstperson'

/** Durée du passage (secondes) selon ce qui commence. 0 : tout de suite (l'arme sort de sous l'écran). */
export const PASSAGE: Record<string, number> = { tir: 0.05, coup: 0.1, 'coup-lourd': 0.1, inspect: 0.2, secret: 0.2, recharge: 0.18, silencieux: 0.18, gants: 0.16, sortie: 0, repos: 0.22 }
/**
 * F pendant l'inspection, comme dans le jeu (mesuré image par image sur huit couteaux) : le geste ne repart pas des mains au
 * repos, il reprend à `entree` secondes (la main gauche est déjà sortie), en un passage court depuis là où sont les mains.
 * F resté appuyé tient donc la pose au lieu de la secouer.
 */
export const REPRISE = { entree: 0.17, passage: 0.15 }
/** R lâche l'inspection : sans nouveau F dans ce délai (secondes), les mains reviennent au repos. */
export const RELACHE = 0.12
/** Le temps entre deux coups de couteau (secondes) : on peut cliquer aussi vite qu'on veut, les coups se suivent. */
export const RYTHME_COUPS = { coup: 0.4, 'coup-lourd': 1 }

/** Les orientations visées à l'image d'avant (4 nombres par os), pour qu'un os qui tourne vite ne change pas de sens en plein passage. */
export type Sens = Map<string, number[]>

/** De l'orientation `a` à `b`, part `w` : par le plus court à la première image, puis toujours du même côté. */
function tourner(a: ArrayLike<number>, b: ArrayLike<number>, w: number, os: string, sens?: Sens): [number, number, number, number] {
  const avant = sens?.get(os) ?? a, s = (avant[0] * b[0] + avant[1] * b[1] + avant[2] * b[2] + avant[3] * b[3] < 0) ? -1 : 1
  const v = [b[0] * s, b[1] * s, b[2] * s, b[3] * s]
  sens?.set(os, v)
  const cos = Math.min(1, Math.max(-1, a[0] * v[0] + a[1] * v[1] + a[2] * v[2] + a[3] * v[3])), angle = Math.acos(cos), sin = Math.sin(angle)
  const ka = sin < 1e-4 ? 1 - w : Math.sin((1 - w) * angle) / sin, kb = sin < 1e-4 ? w : Math.sin(w * angle) / sin
  const q = [0, 1, 2, 3].map((i) => a[i] * ka + v[i] * kb), n = Math.hypot(...q) || 1
  return [q[0] / n, q[1] / n, q[2] / n, q[3] / n]
}

/** Une pose entre `a` (w = 0) et `b` (w = 1), os par os. Un os absent de `a` prend tout de suite sa place dans `b`. */
export function melangerPose(a: BonePose, b: BonePose, w: number, sens?: Sens, nom = ''): BonePose {
  const memeOrdre = a.bones === b.bones || (a.bones.length === b.bones.length && a.bones.every((n, i) => n === b.bones[i]))
  const rang = memeOrdre ? null : new Map(a.bones.map((n, i) => [n, i]))
  return {
    ...b,
    pose: b.pose.map(([t, r, s], i) => {
      const p = a.pose[rang ? rang.get(b.bones[i]) ?? -1 : i]
      if (!p) return [t, r, s]
      return [[0, 1, 2].map((k) => p[0][k] * (1 - w) + t[k] * w), tourner(p[1], r, w, nom + b.bones[i], sens), s] as [number[], number[], number]
    }),
  }
}

/**
 * Le départ d'un tir qui suit déjà le recul : la pose `b`, décalée de ce qui séparait au début la pose montrée (`a`) du clip
 * (`b0`). Le recul garde ainsi toute sa force dès la première image, au lieu d'être retenu le temps du passage.
 */
export function decaler(a: BonePose, b0: BonePose, b: BonePose): BonePose {
  if (a.bones.length !== b.bones.length) return a
  const q = new THREE.Quaternion(), d = new THREE.Quaternion()
  return { ...b, pose: b.pose.map(([t, r, s], i) => [
    t.map((x, k) => x + a.pose[i][0][k] - b0.pose[i][0][k]),
    q.fromArray(r).multiply(d.fromArray(b0.pose[i][1]).invert()).multiply(new THREE.Quaternion().fromArray(a.pose[i][1])).toArray(),
    s,
  ] as [number[], number[], number]) }
}

const m1 = new THREE.Matrix4(), echelle = new THREE.Vector3()
const enPose = (m: THREE.Matrix4): [THREE.Vector3, THREE.Quaternion] => { const t = new THREE.Vector3(), r = new THREE.Quaternion(); m.decompose(t, r, echelle); return [t, r] }

/**
 * Le passage d'un couteau, entre deux poses aux mains déjà posées : chaque bras va de l'une à l'autre, puis le couteau est
 * remis dans la main droite. La main gauche ne le suit donc pas quand il tourne sur lui-même (karambit, papillon…).
 */
export function melangerCouteau(a: BonePose, b: BonePose, w: number, sens?: Sens): BonePose {
  const out = melangerPose(a, b, w, sens), wpn = b.bones.indexOf('wpn'), main = b.bones.indexOf('hand_R')
  if (wpn < 0 || main < 0 || !a.bones.includes('wpn') || !a.bones.includes('hand_R')) return out // les gants seuls : pas de couteau
  const tenue = (p: BonePose) => { const W = worlds(p); return enPose(m1.copy(W[p.bones.indexOf('hand_R')]).invert().multiply(W[p.bones.indexOf('wpn')])) }
  const [ta, ra] = tenue(a), [tb, rb] = tenue(b), W = worlds(out), parent = b.parents[wpn]
  const m = new THREE.Matrix4().compose(ta.lerp(tb, w), new THREE.Quaternion(...tourner(ra.toArray(), rb.toArray(), w, 'tenue', sens)), new THREE.Vector3(1, 1, 1)).premultiply(W[main])
  if (parent >= 0) m.premultiply(m1.copy(W[parent]).invert())
  const [t, r] = enPose(m)
  out.pose[wpn] = [t.toArray(), r.toArray(), b.pose[wpn][2]]
  return out
}

/** Les deux dagues : la lame de chaque main, dans le squelette de l'arme. */
const LAMES = [['weapon_hand_r', 'hand_R'], ['weapon_hand_l', 'hand_L']]

/**
 * Le passage des dagues : une lame dans chaque main. `arme` est le mélange os par os, où les lames ne suivent pas les bras :
 * chacune est remise dans sa main (`out`), tenue comme elle l'est entre `a` et `b`. Un autre couteau ressort tel quel.
 */
export function tenirDagues(a: ViewmodelPose, b: ViewmodelPose, w: number, out: BonePose, arme: BonePose, sens?: Sens): BonePose {
  if (!a.weapon || !b.weapon || !LAMES.every(([lame, main]) => arme.bones.includes(lame) && [a.viewmodel, b.viewmodel].every((v) => v.bones.includes(main) && v.bones.includes('wpn')))) return arme
  const pose = [...arme.pose], monde = (v: BonePose, x: BonePose) => { const W = worlds(v), wpn = W[v.bones.indexOf('wpn')]; return { W, lames: worlds(x).map((m) => wpn.clone().multiply(m)), wpn } }
  const A = monde(a.viewmodel, a.weapon), B = monde(b.viewmodel, b.weapon), O = monde(out, arme)
  for (const [lame, main] of LAMES) {
    const tenue = (m: typeof A, v: BonePose, x: BonePose) => enPose(m1.copy(m.W[v.bones.indexOf(main)]).invert().multiply(m.lames[x.bones.indexOf(lame)]))
    const [ta, ra] = tenue(A, a.viewmodel, a.weapon), [tb, rb] = tenue(B, b.viewmodel, b.weapon), i = arme.bones.indexOf(lame), parent = arme.parents[i]
    const m = new THREE.Matrix4().compose(ta.lerp(tb, w), new THREE.Quaternion(...tourner(ra.toArray(), rb.toArray(), w, 'tenue ' + lame, sens)), new THREE.Vector3(1, 1, 1))
    m.premultiply(O.W[out.bones.indexOf(main)]).premultiply(m1.copy(parent < 0 ? O.wpn : O.lames[parent]).invert())
    const [t, r] = enPose(m)
    pose[i] = [t.toArray(), r.toArray(), arme.pose[i][2]]
  }
  return { ...arme, pose }
}

export class Enchainement {
  private depart: ViewmodelPose | null = null
  private debut = 0
  private duree = 0
  private readonly sens: Sens = new Map()
  /** Un tir : la pose de sa première image, pour que son recul ne soit pas retenu (voir `decaler`). */
  private elan = false
  private premiere: ViewmodelPose | null = null
  /** La dernière pose montrée : le point de départ de la prochaine animation. */
  private montree: ViewmodelPose | null = null

  /** Une animation (ou le retour au repos) commence à l'instant `t` (ms). */
  commencer(t: number, secondes: number, elan = false): void {
    this.elan = elan
    this.premiere = null
    this.sens.clear()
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
    const w = x * x * (3 - 2 * x)
    let d = this.depart!
    const memeSquelette = vers.weapon && d.weapon && vers.weapon.skeleton === d.weapon.skeleton
    if (this.elan) {
      const p = (this.premiere ??= vers)
      d = { ...d, viewmodel: decaler(d.viewmodel, p.viewmodel, vers.viewmodel), ...(memeSquelette && { weapon: { ...decaler(d.weapon!, p.weapon!, vers.weapon!), skeleton: d.weapon!.skeleton } }) }
    }
    const bras = (couteau ? melangerCouteau : melangerPose)(d.viewmodel, vers.viewmodel, w, this.sens)
    let arme = vers.weapon
    if (memeSquelette) {
      const mele = melangerPose(d.weapon!, vers.weapon!, w, this.sens, 'arme ')
      arme = { ...(couteau ? tenirDagues(d, vers, w, bras, mele, this.sens) : mele), skeleton: vers.weapon!.skeleton }
    }
    return fini((this.montree = { clip: vers.clip, viewmodel: bras, ...(arme && { weapon: arme }) }))
  }

  oublier(): void {
    this.depart = this.montree = null
  }
}
