// Counter Zone : les armes en main (recharge, silencieux, tirs « additifs »). Les animations viennent du logiciel
// cs2-skins-3d, choix 10 (firstperson/reload_index.json et firstperson/reload/<arme>/<nom>.json).
import type { AttackEntry } from '@/lib/data/attacks'
import { addPose, samplePose, type InspectClip, type ViewmodelPose } from './firstperson'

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
