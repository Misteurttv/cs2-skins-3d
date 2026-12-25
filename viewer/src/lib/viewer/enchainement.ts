// Counter Zone : l'enchaînement des animations en main. Une nouvelle animation part de la pose où sont les mains, au lieu
// de sauter à sa première image : on passe de l'une à l'autre en un instant (plus court pour un tir, qui doit rester net).
import * as THREE from 'three'
import { handIK, worlds, type BonePose, type InspectClip, type ViewmodelPose } from './firstperson'
import { poseDuClip } from './armes-en-main'

/** Durée du passage (secondes) selon ce qui commence. 0 : tout de suite (l'arme sort de sous l'écran). */
export const PASSAGE: Record<string, number> = { tir: 0.05, coup: 0.1, 'coup-lourd': 0.1, inspect: 0.2, secret: 0.2, recharge: 0.18, silencieux: 0.18, gants: 0.16, sortie: 0, repos: 0.22 }
/** Un couteau déjà regardé qu'on regarde à nouveau : le passage est plus court. Le bras gauche, lui, ne recommence pas : il continue de descendre jusqu'à son point le plus bas (cherché dans les
 *  `bas` premières secondes), et y attend que le mouvement le rattrape. Il ne remonte donc pas à chaque F. */
export const REPRISE = { passage: 0.12, bas: 0.7 }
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

/** Un os du bras gauche (le point qu'il vise sur l'arme, « wpnHand_L », n'en est pas un). */
const brasGauche = (os: string): boolean => /_L(_|\d|$)/.test(os) && !os.startsWith('wpn')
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

export class Enchainement {
  private depart: ViewmodelPose | null = null
  private debut = 0
  private duree = 0
  private readonly sens: Sens = new Map()
  /** Un tir : la pose de sa première image, pour que son recul ne soit pas retenu (voir `decaler`). */
  private elan = false
  private premiere: ViewmodelPose | null = null
  /** Le bras gauche d'un couteau regardé à nouveau : où il en est dans le clip (`de`, à l'instant `le`) et son point le plus bas. */
  private gauche: { clip: InspectClip; de: number; le: number; bas: number } | null = null
  /** La dernière pose montrée : le point de départ de la prochaine animation. */
  private montree: ViewmodelPose | null = null

  /** Une animation (ou le retour au repos) commence à l'instant `t` (ms). */
  commencer(t: number, secondes: number, gauche: Enchainement['gauche'] = null, elan = false): void {
    this.elan = elan
    this.premiere = null
    this.gauche = gauche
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
    return fini((this.montree = {
      clip: vers.clip,
      viewmodel: (couteau ? melangerCouteau : melangerPose)(d.viewmodel, vers.viewmodel, w, this.sens),
      ...(vers.weapon && { weapon: memeSquelette ? { ...melangerPose(d.weapon!, vers.weapon, w, this.sens, 'arme '), skeleton: vers.weapon.skeleton } : vers.weapon }),
    }))
  }

  /** La pose d'un clip de couteau à `s` secondes, à l'instant `t` (ms) ; son bras gauche peut être en avance (voir REPRISE). */
  poseCouteau(clip: InspectClip, s: number, t: number, repos: ViewmodelPose): ViewmodelPose {
    const pose = poseDuClip(clip, s, repos), g = this.gauche
    if (!g || g.clip !== clip) return pose
    const la = Math.min(g.bas, g.de + (t - g.le) / 1000)
    if (la <= s) { this.gauche = null; return pose }
    const bras = handIK(poseDuClip(clip, la, repos)).viewmodel, ici = handIK(pose)
const vm: BonePose = { ...ici.viewmodel, pose: ici.viewmodel.pose.map((p, i) => (brasGauche(ici.viewmodel.bones[i]) ? bras.pose[i] : p)) }
    /** Le point que vise la main gauche est accroché au couteau : on le remet là où elle est, pour qu'elle y reste. */
    const but = vm.bones.indexOf('wpnHand_L'), wpn = vm.bones.indexOf('wpn'), W = worlds(vm)
    if (but >= 0 && wpn >= 0) { const [p, r] = enPose(m1.copy(W[wpn]).invert().multiply(W[vm.bones.indexOf('hand_L')])); vm.pose[but] = [p.toArray(), r.toArray(), 1] }
    return { ...ici, viewmodel: vm }
  }

  /** Le couteau, déjà regardé depuis `s` secondes, l'est à nouveau à l'instant `t` (ms) : `clip` repart de son début, sauf le bras gauche. */
  reprendre(clip: InspectClip, s: number, t: number, repos: ViewmodelPose): void {
    const hauteur = (q: number): number => {
      const v = handIK(poseDuClip(clip, q, repos)).viewmodel, p = new THREE.Vector3().setFromMatrixPosition(worlds(v)[v.bones.indexOf('hand_L')])
      return p.z / p.x
    }
    let bas = this.gauche?.clip === clip ? this.gauche.bas : 0
    if (!bas) for (let k = 0, mini = Infinity; k <= 14; k++) { const q = (REPRISE.bas * k) / 14, h = hauteur(q); if (h < mini - 1e-3) { mini = h; bas = q } }
    const g = this.gauche, de = Math.min(bas, g?.clip === clip ? Math.max(s, g.de + (t - g.le) / 1000) : s)
    this.commencer(t, REPRISE.passage, { clip, de, le: t, bas })
  }

  oublier(): void {
    this.depart = this.montree = this.gauche = null
  }
}
