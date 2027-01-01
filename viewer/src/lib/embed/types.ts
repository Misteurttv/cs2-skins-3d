import type { EvenementEnMain, ReglageRecharge } from '@/lib/viewer/armes-en-main'
import type { Selection } from '@/lib/selection'
import type { Lumiere } from './lumiere'

export const EMBED_PREFIX = 'cs3d:'
export const EMBED_VERSION = 1

export type EmbedTarget =
  | { inspect: string }
  | { def: number; paint: number }
  | { skin: string }
  | { sticker: string }
  | { charm: string }
  | { character: string }
  | { pin: string }
  | { patch: string }
  | { pet: string }

export interface EmbedOptions {
  /** Counter Zone : le charm accroché à l'arme, « id~motif~le long~hauteur » (vide = aucun). */
  charm?: string
  float?: number
  seed?: number
  view?: 'orbit' | 'fpv'
  map?: string
  loadout_gloves?: string
  loadout_gloves_float?: number
  loadout_gloves_seed?: number
  loadout_agent?: string
  viewmodel_sway?: boolean
  /** Counter Zone : la lumière de la photo choisie comme décor ; null : celle du studio. */
  lumiere?: Lumiere | null
  /** Counter Zone : l'éclair et les douilles quand on tire (false : coupés). */
  effets_tir?: boolean
  viewmodel_left_hand?: boolean
  /** viewmodel_fov (54–68, the game's range): the horizontal angle on a 4:3 screen, degrees. */
  viewmodel_fov?: number
  /** viewmodel_offset_x / _y / _z: right, forward, up from the eye (inches). */
  viewmodel_offset_x?: number
  viewmodel_offset_y?: number
  viewmodel_offset_z?: number
  knife_pose?: 'vertical' | 'horizontal' | 'tilted'
  side?: 'front' | 'back'
  auto_rotate?: boolean
  sticker_wear?: number
  /** A sticker shown on its own: on its inspect card. */
  sticker_card?: boolean
  charm_pattern?: number
  loadout_weapon?: string
  loadout_weapon_float?: number
  loadout_weapon_seed?: number
  /** An agent's patches: `id~size`, comma-separated, one entry per slot (empty = none). */
  agent_patches?: string
  /** A pet's colour: its index among the model's colours (0 = the first). */
  pet_color?: number
  /** The clip a pet plays (`chick_trick05`; empty = its default idle). */
  pet_animation?: string
  /** Counter Zone : les stickers de l'arme, au format du paramètre `st` (id~slot~usure~x~y~rotation~taille, …). */
  stickers?: string
}

export type EmbedCommand =
  | { type: 'cs3d:load'; target: EmbedTarget; options?: EmbedOptions }
  /** Counter Zone : prépare une autre arme sans la montrer (l'autre objet du combo en main). */
  | { type: 'cs3d:prepare'; skin: string; float?: number; seed?: number }
  | { type: 'cs3d:set'; options: EmbedOptions }
  | { type: 'cs3d:setMap'; map: string }
  | { type: 'cs3d:inspect'; rare?: boolean }
  | { type: 'cs3d:draw' }
  | { type: 'cs3d:stopInspect' }
  /** Counter Zone : tire (ou frappe) ; `hold` true / false : garde la gâchette appuyée / la relâche. */
  | { type: 'cs3d:attack'; name?: string; hold?: boolean }
  /** Counter Zone : recharge, ou dévisse puis revisse le silencieux (name : 'silencieux'). */
  | { type: 'cs3d:reload'; name?: string }
  /** Counter Zone : le chargeur de l'arme en main (taille 0 : balles illimitées) et le temps entre deux tirs (secondes). */
  | { type: 'cs3d:chargeur'; taille: number; cadence?: number; recharge?: ReglageRecharge }
  | { type: 'cs3d:inspectGloves' }
  | { type: 'cs3d:resetView' }
  | { type: 'cs3d:screenshot'; id?: string }
  | { type: 'cs3d:screenshots'; id?: string; longSide?: number }
  | { type: 'cs3d:renderAngle'; id?: string; yaw?: number; pitch?: number; longSide?: number }
  | { type: 'cs3d:pose'; yaw?: number; pitch?: number }
  | { type: 'cs3d:edit'; on?: boolean }
  | { type: 'cs3d:getState'; id?: string }
  | { type: 'cs3d:share'; id?: string }
  | { type: 'cs3d:openShare' }

export type EmbedEvent =
  | { type: 'cs3d:ready'; version: number }
  | { type: 'cs3d:stickerPick'; index: number }
  | { type: 'cs3d:stickerMove'; index: number; offset: [number, number] }
  | { type: 'cs3d:loading' }
  | { type: 'cs3d:loaded'; item: EmbedItemInfo }
  | { type: 'cs3d:error'; message: string }
  | { type: 'cs3d:screenshot'; id?: string; dataUrl: string }
  | { type: 'cs3d:screenshots'; id?: string; front: Blob; back: Blob }
  | { type: 'cs3d:renderAngle'; id?: string; image: Blob }
  | { type: 'cs3d:state'; id?: string; state: EmbedState }
  | { type: 'cs3d:share'; id?: string; url: string }
  | { type: 'cs3d:key'; key: 'Escape' }
  /** Counter Zone : une animation commence ou finit, une balle part, l'arme est vide ou rechargée. */
  | { type: 'cs3d:en-main'; evenement: EvenementEnMain }

export interface EmbedItemInfo {
  kind: Selection['kind']
  id: string
  floatMin?: number
  floatMax?: number
  canInspect: boolean
  canInspectGloves: boolean
  /** Counter Zone : les tirs et les recharges de l'objet en main (vides : aucun). */
  attacks?: string[]
  reloads?: string[]
  stickerWear?: number
  charmPattern?: number
  /** An agent's patches, as the `agent_patches` option. */
  agentPatches?: string
  /** A pet's colour (index) and the clip it plays, as the `pet_color` and `pet_animation` options. */
  petColor?: number
  petAnimation?: string
}

export interface EmbedState extends EmbedOptions {
  item: EmbedItemInfo | null
  share_url: string | null
}

export interface EmbedParams {
  target: EmbedTarget | null
  options: EmbedOptions
  stickers: string | null
  ui: boolean
  transparent: boolean
  lite: boolean
  /** Counter Zone (Studio, fiche skin) : 1 pixel par pixel de l'écran, lissage gardé, sans montée en résolution. */
  studio: boolean
  max: boolean
}
