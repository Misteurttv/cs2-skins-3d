import { useEffect, type RefObject } from 'react'
import { emit } from '@/lib/embed'
import type { SkinViewer } from '@/lib/viewer/skin-viewer'

export function useEmbedViewerSetup(viewer: SkinViewer | null, container: RefObject<HTMLElement | null>, quality: { lite: boolean; max: boolean; studio?: boolean }): void {
  const { lite, max, studio } = quality

  useEffect(() => {
    if (viewer && lite) viewer.setQuality({ resolution: 1, antialias: false, post: true, adaptive: false })
  }, [viewer, lite])

  // Counter Zone : le Studio et la fiche skin du site. Avant, la vue pouvait dessiner jusqu'à 2 pixels par pixel dans
  // un cadre très grand (le Studio l'agrandit pour la marge) : des dizaines de millions de pixels à chaque image, de
  // quoi faire planter une carte graphique. 1 pixel par pixel suffit (le Studio réduit ensuite l'image).
  useEffect(() => {
    if (viewer && studio) viewer.setQuality({ resolution: 1, antialias: true, post: true, adaptive: false })
  }, [viewer, studio])

  useEffect(() => {
    if (viewer && max) viewer.setQuality({ resolution: 'auto', antialias: true, post: true, adaptive: false })
  }, [viewer, max])

  useEffect(() => {
    const el = container.current
    if (!viewer || !el || typeof IntersectionObserver === 'undefined') return
    // Pas d'image dessinée hors de l'écran, ni quand l'onglet est caché (Counter Zone : économise la carte graphique).
    let visible = true
    const maj = () => viewer.setPaused(!visible || document.hidden)
    const io = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; maj() })
    io.observe(el)
    document.addEventListener('visibilitychange', maj)
    return () => { io.disconnect(); document.removeEventListener('visibilitychange', maj) }
  }, [viewer, container])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') emit({ type: 'cs3d:key', key: 'Escape' }) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
