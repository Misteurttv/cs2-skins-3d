// Counter Zone : les Dual Berettas. Chaque animation de tir ne fait bouger qu'un pistolet : lancée pendant le recul de
// l'autre, elle le ramenait d'un coup à sa place. Ici chaque main finit son propre recul, l'une n'attend pas l'autre.
import { handIK, type BonePose, type InspectClip, type ViewmodelPose } from './firstperson'
import { poseDuClip } from './armes-en-main'

type Cote = 'L' | 'R'
/** Le pistolet qui tire dans ce clip (shoot_left1_elite…), ou null : ce n'est pas un tir de Dual Berettas. */
export const pistoletDuClip = (clip: string): Cote | null => (/^shoot_left/.test(clip) ? 'L' : /^shoot_right/.test(clip) ? 'R' : null)

const duCote = (cote: Cote) => (os: string): boolean => new RegExp(`_${cote}(_|\\d|$)`, 'i').test(os)
const prendre = <T extends BonePose>(de: T, vers: T, garde: (os: string) => boolean): T => ({ ...vers, pose: vers.pose.map((p, i) => (de.bones[i] === vers.bones[i] && garde(vers.bones[i]) ? de.pose[i] : p)) })

export class DeuxPistolets {
  private readonly tirs: Partial<Record<Cote, { clip: InspectClip; le: number }>> = {}

  /** Une animation commence à l'instant `t` (ms) : un tir est retenu pour sa main, tout autre geste efface les deux. */
  commencer(clip: InspectClip, t: number): void {
    const cote = pistoletDuClip(clip.clip)
    if (cote) this.tirs[cote] = { clip, le: t }
    else this.oublier()
  }

  /** La pose `pose` du tir en cours `clip`, l'autre main finissant le sien. */
  poser(pose: ViewmodelPose, clip: InspectClip, t: number, repos: ViewmodelPose): ViewmodelPose {
    const cote = pistoletDuClip(clip.clip), autre: Cote = cote === 'L' ? 'R' : 'L', tir = this.tirs[autre]
    if (!cote || !tir) return pose
    const s = (t - tir.le) / 1000
    if (s >= tir.clip.duration) { delete this.tirs[autre]; return pose }
    const p = poseDuClip(tir.clip, s, repos), garde = duCote(autre)
    const posee = handIK(p), ici = handIK(pose)
    return {
      ...pose,
      viewmodel: prendre(posee.viewmodel, ici.viewmodel, garde),
      ...(pose.weapon && { weapon: p.weapon ? prendre(p.weapon, pose.weapon, garde) : pose.weapon }),
    }
  }

  oublier(): void {
    delete this.tirs.L
    delete this.tirs.R
  }
}
