import { useCallback, type Dispatch, type SetStateAction } from 'react'
import type { ViewerStateApi } from '@/hooks/use-viewer-state'
import type { ViewOptions } from '@/hooks/use-viewer-sync'
import { SEED_MAX } from '@/lib/config'
import { CHARM_PATTERN_MAX } from '@/lib/data/attachments'
import type { EmbedOptions } from '@/lib/embed'
import { agentPatchesFromParam, agentPatchesToParam } from '@/lib/url-state'
import { lumiereDeLaPhoto } from '@/lib/embed/lumiere'
import { DEFAULT_LIGHTING, type Lighting, type Viewmodel } from '@/lib/viewer/viewer-options'

interface Setters {
  setLighting: Dispatch<SetStateAction<Lighting>>
  setViewmodel: Dispatch<SetStateAction<Viewmodel>>
  setView: Dispatch<SetStateAction<ViewOptions>>
}

export function useEmbedOptions(state: ViewerStateApi, { setLighting, setViewmodel, setView }: Setters): (options: EmbedOptions) => void {
  return useCallback((o: EmbedOptions) => {
    const patch: Record<string, string | number | null> = {}
    if (o.float !== undefined) patch.float = o.float.toFixed(4)
    if (o.seed !== undefined) patch.seed = o.seed
    if (o.stickers !== undefined) patch.st = o.stickers || null
    if (o.charm !== undefined) {
      const [id, motif, along, hauteur] = String(o.charm || '').split('~')
      const n = (v: string | undefined) => (Number.isFinite(Number(v)) && Number(v) ? Number(v) : null)
      patch.charm = id || null
      patch.cseed = id ? n(motif) : null
      patch.cx = id ? n(along) : null
      patch.cz = id ? n(hauteur) : null
      patch.cpx = null; patch.cpy = null; patch.cpz = null
    }
    if (o.view !== undefined) patch.fp = o.view === 'fpv' ? 1 : null
    if (o.loadout_gloves !== undefined) patch.fpg = o.loadout_gloves || null
    if (o.loadout_agent !== undefined) patch.fpa = o.loadout_agent || null
    if (o.agent_patches !== undefined) patch.ap = agentPatchesToParam(agentPatchesFromParam(o.agent_patches)) || null
    if (o.sticker_card !== undefined) patch.card = o.sticker_card ? 1 : null
    if (o.pet_color !== undefined) patch.pv = Math.max(0, Math.round(o.pet_color)) || null
    if (o.pet_animation !== undefined) patch.pc = o.pet_animation || null
    if (Object.keys(patch).length) state.patch(patch)
    // Counter Zone : la lumière de la photo choisie comme décor (vue en main). null : la lumière du studio.
    if (o.lumiere !== undefined) setLighting((l) => ({ ...l, ...lumiereDeLaPhoto(o.lumiere, DEFAULT_LIGHTING) }))
    if (o.map !== undefined) setLighting((l) => ({ ...l, map: o.map && o.map !== 'studio' ? o.map : null }))
    const gloveFloat = o.loadout_gloves_float, gloveSeed = o.loadout_gloves_seed
    if (gloveFloat !== undefined || gloveSeed !== undefined) {
      setViewmodel((v) => ({ ...v, ...(gloveFloat !== undefined && { gloveFloat }), ...(gloveSeed !== undefined && { gloveSeed }) }))
    }
    if (o.viewmodel_sway !== undefined) setViewmodel((v) => ({ ...v, sway: o.viewmodel_sway! }))
    if (o.viewmodel_left_hand !== undefined) setViewmodel((v) => ({ ...v, leftHanded: o.viewmodel_left_hand! }))
    /** The game's ranges (Counter Zone : FOV jusqu'à 90, le jeu s'arrête à 68) for viewmodel_fov and viewmodel_offset_x / _y / _z. */
    const { viewmodel_fov: fov, viewmodel_offset_x: x, viewmodel_offset_y: y, viewmodel_offset_z: z } = o
    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
    if (fov !== undefined || x !== undefined || y !== undefined || z !== undefined) {
      setViewmodel((v) => ({
        ...v,
        ...(fov !== undefined && { fov: clamp(fov, 54, 90) }),
        ...(x !== undefined && { offsetX: clamp(x, -2.5, 2.5) }),
        ...(y !== undefined && { offsetY: clamp(y, -2, 2) }),
        ...(z !== undefined && { offsetZ: clamp(z, -2, 2) }),
      }))
    }
    if (o.auto_rotate !== undefined) setView((v) => ({ ...v, spin: o.auto_rotate! }))
    if (o.knife_pose !== undefined) setView((v) => ({ ...v, knifePose: o.knife_pose!, back: o.side === undefined ? false : v.back }))
    if (o.side !== undefined) setView((v) => ({ ...v, back: o.side === 'back' }))
    if (o.sticker_wear !== undefined) state.setStickerWear(Math.max(0, Math.min(1, o.sticker_wear)))
    if (o.charm_pattern !== undefined) state.setCharm({ seed: Math.max(0, Math.min(CHARM_PATTERN_MAX, Math.round(o.charm_pattern))) })
    const weapon = o.loadout_weapon, weaponFloat = o.loadout_weapon_float, weaponSeed = o.loadout_weapon_seed
    if (weapon !== undefined || weaponFloat !== undefined || weaponSeed !== undefined) {
      state.updateLoadout({
        ...(weapon !== undefined && { weapon: weapon || null }),
        ...(weaponFloat !== undefined && { weaponFloat }),
        ...(weaponSeed !== undefined && { weaponSeed: Math.max(1, Math.min(SEED_MAX, Math.round(weaponSeed))) }),
      })
    }
  }, [state, setLighting, setViewmodel, setView])
}
