import { useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from 'react'
import type { ViewerStateApi } from '@/hooks/use-viewer-state'
import type { ViewOptions } from '@/hooks/use-viewer-sync'
import { asCommand, buildEmbedState, emit, EMBED_VERSION, replier, whenParentOrigin, type EmbedItemInfo, type EmbedOptions, type EmbedTarget } from '@/lib/embed'
import type { SkinViewer } from '@/lib/viewer/skin-viewer'
import type { Lighting, Viewmodel } from '@/lib/viewer/viewer-options'
import { ASSET_BASE, DEFAULT_FLOAT } from '@/lib/config'
import { catalogItem, loadItemData, loadKitData } from '@/lib/data/catalog'
import { parseSkinKey } from '@/lib/selection'
import { clampFloat } from '@/lib/wear'
import { choisirStatTrak } from '@/lib/viewer/weapon-attachments'

interface Context {
  viewer: SkinViewer | null
  state: ViewerStateApi
  lighting: Lighting
  viewmodel: Viewmodel
  view: ViewOptions
  applyOptions: (options: EmbedOptions) => void
  info: () => EmbedItemInfo | null
  shareUrl: () => string | null
  openShare: () => void
  pendingOptions: MutableRefObject<EmbedOptions>
  setTarget: (target: EmbedTarget) => void
  setView: Dispatch<SetStateAction<ViewOptions>>
}

const png = (canvas: HTMLCanvasElement) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'))

/** Counter Zone : l'autre arme du combo, chargée sans être montrée. */
async function preparer(viewer: SkinViewer, skin: string, float = DEFAULT_FLOAT, seed = 1): Promise<void> {
  const cle = parseSkinKey(String(skin))
  if (!cle) return
  const [objet, motif] = await Promise.all([loadItemData(ASSET_BASE, cle.item), loadKitData(ASSET_BASE, cle.kit)])
  const item = catalogItem(objet, motif, seed)
  if (item.style !== 'glove') await viewer.preparerArme(item, { float: clampFloat(item, float), seed })
}

export function useEmbedCommands(context: Context): void {
  const latest = useRef(context)
  latest.current = context

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      const command = asCommand(e)
      if (!command) return
      const { viewer, state, lighting, viewmodel, view, applyOptions, info, shareUrl, openShare, pendingOptions, setTarget, setView } = latest.current
      const reply = replier(e)
      switch (command.type) {
        case 'cs3d:load': {
          const o = (command.options ?? {}) as EmbedOptions & { stattrak?: number | null }
          if ('stattrak' in o) choisirStatTrak(o.stattrak == null ? null : Number(o.stattrak))
          pendingOptions.current = o
          setTarget({ ...command.target })
          break
        }
        case 'cs3d:prepare':
          if (viewer) void preparer(viewer, command.skin, command.float, command.seed).catch(() => {})
          break
        case 'cs3d:set': {
          const o = (command.options ?? {}) as EmbedOptions & { stattrak?: number | null }
          // Counter Zone : le compteur StatTrak (null = pas de module).
          if ('stattrak' in o) {
            const k = o.stattrak == null ? null : Number(o.stattrak)
            if (viewer) void viewer.setStatTrak(k)
            else choisirStatTrak(k)
          }
          if (o.effets_tir !== undefined) viewer?.setEffets(o.effets_tir)
          applyOptions(o)
          break
        }
        case 'cs3d:setMap':
          applyOptions({ map: command.map })
          break
        case 'cs3d:inspect':
          // Counter Zone : { rare: true } joue un inspect rare.
          viewer?.regarder(command.rare === true)
          break
        case 'cs3d:stopInspect':
          viewer?.arreterInspection()
          break
        case 'cs3d:draw':
          viewer?.deploy()
          break
        case 'cs3d:attack':
          if (command.hold === true) viewer?.startFire()
          else if (command.hold === false) viewer?.stopFire()
          else if (!command.name) { viewer?.startFire(); viewer?.stopFire() }
          else void viewer?.attack(command.name)
          break
        case 'cs3d:reload':
          if (command.name === 'silencieux') void viewer?.silencieux()
          else void viewer?.reload(command.name)
          break
        case 'cs3d:chargeur':
          viewer?.chargeur.regler(command.taille, command.cadence, command.recharge)
          break
        case 'cs3d:inspectGloves':
          if (viewer?.canInspectGloves) viewer.inspectGloves()
          else void viewer?.lookAtGloves(state.agent ?? undefined)
          break
        case 'cs3d:resetView':
          viewer?.resetView()
          setView((v) => ({ ...v, back: false }))
          break
        case 'cs3d:screenshot': {
          const dataUrl = viewer?.screenshot()
          if (dataUrl) reply({ type: 'cs3d:screenshot', id: command.id, dataUrl })
          break
        }
        case 'cs3d:screenshots': {
          if (!viewer) break
          const { front, back } = viewer.renderSides(command.longSide ?? 2400)
          void Promise.all([png(front), png(back)]).then(([frontBlob, backBlob]) => {
            if (frontBlob && backBlob) reply({ type: 'cs3d:screenshots', id: command.id, front: frontBlob, back: backBlob })
          })
          break
        }
        case 'cs3d:renderAngle': {
          // Counter Zone : l'objet seul, tourné de yaw degrés (autour de la verticale) et penché de pitch degrés.
          if (!viewer) break
          const c = viewer.renderAngle(command.longSide ?? 1600, Number(command.yaw) || 0, Number(command.pitch) || 0)
          void png(c).then((image) => { if (image) reply({ type: 'cs3d:renderAngle', id: command.id, image }) })
          break
        }
        case 'cs3d:edit':
          // Counter Zone : attraper les stickers à la souris (la visionneuse suit la surface de l'arme sous la souris).
          viewer?.setEditing(command.on ? {
            onStickerPick: (index) => emit({ type: 'cs3d:stickerPick', index }),
            onStickerMove: (index, offset) => emit({ type: 'cs3d:stickerMove', index, offset: [offset[0], offset[1]] }),
            onCharmMove: () => {},
          } : null)
          break
        case 'cs3d:pose':
          // Counter Zone : l'objet tourné en direct (le Studio pilote la rotation).
          viewer?.setPose(Number(command.yaw) || 0, Number(command.pitch) || 0, Number((command as { marge?: number }).marge) || 1)
          break
        case 'cs3d:openShare':
          openShare()
          break
        case 'cs3d:share': {
          const url = shareUrl()
          if (url) reply({ type: 'cs3d:share', id: command.id, url })
          break
        }
        case 'cs3d:getState':
          reply({ type: 'cs3d:state', id: command.id, state: buildEmbedState({ item: info(), shareUrl: shareUrl(), state, lighting, viewmodel, view }) })
          break
      }
    }
    window.addEventListener('message', onMessage)
    // Posted once the parent's origin is known (at once, or with its first message).
    void whenParentOrigin().then(() => emit({ type: 'cs3d:ready', version: EMBED_VERSION }))
    return () => window.removeEventListener('message', onMessage)
  }, [])
}
