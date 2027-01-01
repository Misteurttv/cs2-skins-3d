import type { Lighting } from '@/lib/viewer/viewer-options'

/** Counter Zone : la lumière d'un décor, calculée par la page à partir de sa photo (code-en-main/lumiere.js du site). */
export interface Lumiere {
  /** Clarté générale, et force des deux lampes et des reflets (1 : comme dans le studio). */
  clarte?: number
  lampe?: number
  contre?: number
  reflets?: number
  /** Couleurs « #rrggbb » : la lumière principale (le ciel, les lampes) et celle qui remonte du sol. */
  couleur?: string
  couleurContre?: string
}

const force = (v: unknown, base: number, min: number, max: number): number => {
  const n = Number(v)
  return base * (v !== undefined && v !== null && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : 1)
}
const teinte = (v: unknown, base: string): string => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : base)

/** Les réglages de lumière de la visionneuse pour ce décor ; rien ou null : ceux du studio. Jamais tout noir ni brûlé. */
export function lumiereDeLaPhoto(l: Lumiere | null | undefined, d: Lighting): Pick<Lighting, 'exposure' | 'key' | 'keyColor' | 'rim' | 'rimColor' | 'ambient'> {
  const x = l ?? {}
  return {
    exposure: force(x.clarte, d.exposure, 0.5, 1.4), key: force(x.lampe, d.key, 0.3, 1.6), keyColor: teinte(x.couleur, d.keyColor),
    rim: force(x.contre, d.rim, 0.3, 2), rimColor: teinte(x.couleurContre, d.rimColor), ambient: force(x.reflets, d.ambient, 0.4, 1.6),
  }
}
