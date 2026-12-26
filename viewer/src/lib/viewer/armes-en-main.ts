// Counter Zone : les armes en main (recharge, silencieux, tirs « additifs »). Les animations viennent du logiciel
// cs2-skins-3d, choix 10 (firstperson/reload_index.json et firstperson/reload/<arme>/<nom>.json).
import type { AttackEntry } from '@/lib/data/attacks'
import { addPose, samplePose, type InspectClip, type InspectTracks, type ViewmodelPose } from './firstperson'

const json = <T>(url: string): Promise<T> => fetch(url).then((r) => { if (!r.ok) throw new Error(url); return r.json() as Promise<T> })

/** Le repos d'une arme est une seule image (durée 0) : la pose fixe suffit, il n'y a rien à faire tourner en boucle. */
export const boucleDeRepos = (clip: InspectClip | null): InspectClip | null => (clip && clip.frames > 1 && clip.duration > 0 ? clip : null)

/** La pose d'un clip à `t` secondes. Un clip additif (le recul de certains tirs) s'ajoute au repos au lieu de le remplacer. */
export function poseDuClip(clip: InspectClip, t: number, repos: ViewmodelPose): ViewmodelPose {
  const pose = samplePose(clip, t)
  if (!clip.additive) return pose
  const memeArme = pose.weapon && repos.weapon && pose.weapon.skeleton === repos.weapon.skeleton
  return {
    clip: clip.clip,
    viewmodel: addPose(repos.viewmodel, pose.viewmodel),
    ...(repos.weapon && { weapon: memeArme ? { ...addPose(repos.weapon, pose.weapon!), skeleton: repos.weapon.skeleton } : repos.weapon }),
  }
}

/** Les recharges d'une arme : leur liste, puis chaque clip téléchargé une seule fois, quand il sert. */
export class Recharges {
  private readonly clips = new Map<string, Promise<InspectClip>>()
  private index: Promise<Record<string, AttackEntry[]>> | null = null
  constructor(private readonly base: () => string) {}

  /** Les recharges de l'arme (vide : aucune, ou des fichiers 3D d'avant). */
  liste(arme: string): Promise<AttackEntry[]> {
    this.index ??= json<Record<string, AttackEntry[]>>(this.base() + 'reload_index.json').catch(() => ({}))
    return this.index.then((i) => (Array.isArray(i[arme]) ? i[arme] : []))
  }

  clip(entree: AttackEntry): Promise<InspectClip | null> {
    let c = this.clips.get(entree.file)
    if (!c) {
      c = json<InspectClip>(this.base() + 'reload/' + entree.file)
      c.catch(() => this.clips.delete(entree.file))
      this.clips.set(entree.file, c)
    }
    return c.catch(() => null)
  }
}

/** Ce que la vue en main raconte à la page : l'animation qui commence (pour les sons), les balles, le clic à vide. */
export type EvenementEnMain =
  | { genre: 'tir' | 'coup' | 'coup-lourd' | 'recharge' | 'silencieux' | 'inspect' | 'secret' | 'sortie' | 'gants'; /** L'instant du clip où elle commence (secondes). */ depuis?: number; clips: { clip: string; duree: number; de: number; a: number }[]; balles?: number }
  | { genre: 'vide' | 'balles'; balles: number }
  | { genre: 'fin' | 'arret' }

/** Un morceau d'un clip, de `de` à `a` (parts de sa durée, 0 à 1). */
export function tranche(clip: InspectClip, de: number, a: number): InspectClip {
  const i = Math.round(de * (clip.frames - 1)), j = Math.max(i + 1, Math.round(a * (clip.frames - 1)))
  const couper = <T extends InspectTracks>(t: T): T => ({ ...t, tracks: t.tracks.map(([p, r]) => [p.length === 3 ? p : p.slice(i * 3, (j + 1) * 3), r.length === 4 ? r : r.slice(i * 4, (j + 1) * 4)] as [number[], number[]]) })
  return { ...clip, duration: clip.duration * (a - de), frames: j - i + 1, viewmodel: couper(clip.viewmodel), ...(clip.weapon && { weapon: couper(clip.weapon) }), de, a }
}

/** La recharge d'une arme : quand ses balles sont remises dans chaque animation, ou (fusils à pompe) la boucle d'une cartouche. */
export interface ReglageRecharge {
  /** Par animation (reload, reload_empty) : la part de sa durée au bout de laquelle les balles sont dans l'arme. */
  remises?: Record<string, number>
  /** Cartouche par cartouche : début de la boucle, cartouche mise, fin de la boucle, début de la sortie (parts de la durée). */
  boucle?: [number, number, number, number]
}

/**
 * Le chargeur de l'arme en main : ses balles, sa cadence, et la recharge en cours. Comme en jeu, la recharge continue
 * même si on lance un inspect par-dessus (R puis F) ; ressortir l'arme l'annule.
 */
export class Chargeur {
  taille = 0
  balles = 0
  cadence = 0
  private dernier = -Infinity
  private finRecharge = 0
  private minuteurs: ReturnType<typeof setTimeout>[] = []
  recharge: ReglageRecharge = {}

  /** taille 0 : pas de chargeur, tirs illimités (un couteau, ou un site qui ne s'en sert pas). */
  regler(taille: number, cadence = 0, recharge: ReglageRecharge = {}): void {
    this.annuler()
    this.recharge = recharge
    this.taille = this.balles = Math.max(0, Math.round(taille) || 0)
    this.cadence = Math.max(0, Number(cadence) || 0)
    this.dernier = -Infinity
  }

  /** Prend une balle si l'arme peut tirer à l'instant `t` (ms) : 'oui', 'vide', ou 'attends' (cadence, recharge). */
  tirer(t: number): 'oui' | 'vide' | 'attends' {
    if (t < this.finRecharge) return 'attends'
    if (this.cadence && t - this.dernier < this.cadence * 1000 - 8) return 'attends'
    if (this.taille && !this.balles) return 'vide'
    this.annuler() // tirer arrête une recharge cartouche par cartouche
    if (this.taille) this.balles--
    this.dernier = t
    return 'oui'
  }

  /** Comme en jeu : pas de recharge si le chargeur est plein, ni si une recharge est déjà en cours. */
  get peutRecharger(): boolean {
    return !this.taille || (this.balles < this.taille && !this.minuteurs.length)
  }

  /** etapes : [dans combien de ms, balles remises (0 : le plein)], …. On ne tire pas avant la première, sauf s'il reste des cartouches. */
  recharger(t: number, etapes: [number, number][], dit: () => void): void {
    if (!this.taille || !etapes.length) return
    this.annuler()
    this.finRecharge = etapes[0][1] && this.balles ? 0 : t + etapes[0][0]
    this.minuteurs = etapes.map(([ms, n], i) => setTimeout(() => { if (i === etapes.length - 1) this.minuteurs = []; this.balles = n ? Math.min(this.taille, this.balles + n) : this.taille; this.finRecharge = 0; dit() }, ms))
  }

  annuler(): void {
    this.minuteurs.forEach(clearTimeout)
    this.minuteurs = []
    this.finRecharge = 0
  }
}
