// Counter Zone : la vue en main garde ce qu'elle vient de charger. Changer de couteau ne recharge plus les bras et les gants ;
// revenir à l'arme d'avant (touches 1 et 3) est immédiat. Un petit nombre d'objets est gardé, le reste est libéré.
import * as THREE from 'three'
import { disposeMaterials } from '@/lib/viewer/dispose'
import type { LoadSink } from '@/lib/viewer/model-loader'

/** Un objet chargé (des bras gantés, une arme) et tout ce qu'il faudra libérer avec lui. */
export interface Lot<T = unknown> { racine: THREE.Object3D; puits: LoadSink; extra: T; /** Déjà préparé pour la carte graphique. */ chaud?: boolean }

const lus = new Map<string, Promise<unknown>>()
/** Un petit fichier de la vue en main (pose, animation, liste), téléchargé et lu une seule fois. Les 60 derniers sont gardés. */
export function lireUneFois<T>(url: string): Promise<T> {
  const deja = lus.get(url) as Promise<T> | undefined
  const lu = deja ?? fetch(url).then((r) => r.json() as Promise<T>)
  lus.delete(url)
  lus.set(url, lu)
  if (!deja) {
    lu.catch(() => { if (lus.get(url) === lu) lus.delete(url) })
    if (lus.size > 60) lus.delete(lus.keys().next().value!)
  }
  return lu
}

export const puitsNeuf = (): LoadSink => ({ finishes: [], disposables: [], hands: [], attentes: [] })

/** Libère un objet : ses formes, ses matériaux, leurs textures, ses finitions. */
export function libererLot(lot: Lot): void {
  const materiaux = new Set<THREE.Material>()
  lot.racine.removeFromParent()
  lot.racine.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return
    o.geometry.dispose()
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) materiaux.add(m)
  })
  disposeMaterials(materiaux)
  for (const f of lot.puits.finishes) f.dispose()
  for (const d of lot.puits.disposables) d()
}

/** Les derniers objets chargés, du plus ancien au plus récent ; au-delà de `places`, le plus ancien qui ne sert pas est libéré. */
export class Memoire<T> {
  private readonly lots = new Map<string, Promise<Lot<T>>>()
  /** La clé de l'objet à l'écran : jamais libéré. */
  actuel: string | null = null

  /** L'objet `cle` vient d'arriver à l'écran : ceux qui sont en trop peuvent partir. */
  montrer(cle: string): void { this.actuel = cle; this.alleger(cle) }

  constructor(private readonly places: number, private readonly liberer: (lot: Lot<T>) => void = libererLot) {}

  /** L'objet `cle`, déjà là ou chargé par `charger`. Un chargement raté est oublié (il sera retenté). */
  prendre(cle: string, charger: () => Promise<Lot<T>>): Promise<Lot<T>> {
    const deja = this.lots.get(cle), lot = deja ?? charger()
    this.lots.delete(cle)
    this.lots.set(cle, lot)
    if (!deja) lot.catch(() => { if (this.lots.get(cle) === lot) this.lots.delete(cle) })
    this.alleger(cle)
    return lot
  }

  a(cle: string): boolean { return this.lots.has(cle) }

  /** Oublie et libère un objet. */
  oublier(cle: string): void {
    const lot = this.lots.get(cle)
    if (!lot) return
    this.lots.delete(cle)
    if (this.actuel === cle) this.actuel = null
    void lot.then(this.liberer, () => {})
  }

  vider(): void { for (const cle of [...this.lots.keys()]) this.oublier(cle) }

  private alleger(demande: string): void {
    for (const cle of [...this.lots.keys()]) {
      if (this.lots.size <= this.places) return
      if (cle !== demande && cle !== this.actuel) this.oublier(cle)
    }
  }
}

const image = (): Promise<void> => new Promise((ok) => { requestAnimationFrame(() => ok()) })
const attendre = (ms: number): Promise<void> => new Promise((ok) => { setTimeout(ok, ms) })

/**
 * Prépare des objets pas encore à l'écran : attend leurs dernières textures, fait fabriquer leurs programmes par la carte
 * graphique en arrière-plan et lui envoie les textures petit à petit. Sans ça, tout tombait dans la première image : elle se figeait.
 */
export async function prechauffer(renderer: THREE.WebGLRenderer, lots: Lot[], camera: THREE.Camera, scene: THREE.Scene): Promise<void> {
  lots = lots.filter((l) => !l.chaud)
  if (!lots.length) return
  await Promise.race([Promise.all(lots.flatMap((l) => l.puits.attentes ?? [])), attendre(6000)])
  const groupe = { traverse: (f: (o: THREE.Object3D) => void) => { for (const l of lots) l.racine.traverse(f) }, traverseVisible: (f: (o: THREE.Object3D) => void) => { for (const l of lots) l.racine.traverseVisible(f) } } as unknown as THREE.Object3D
  await Promise.race([renderer.compileAsync(groupe as THREE.Scene, camera, scene).catch(() => {}), attendre(4000)])
  const textures = new Set<THREE.Texture>()
  for (const l of lots) {
    l.racine.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return
      for (const m of (Array.isArray(o.material) ? o.material : [o.material]) as THREE.Material[]) {
        const valeurs = [...Object.values(m), ...(m instanceof THREE.ShaderMaterial ? Object.values(m.uniforms).map((u) => u.value as unknown) : [])]
        for (const v of valeurs.flat()) if (v instanceof THREE.Texture && !v.isRenderTargetTexture && v.image) textures.add(v)
      }
    })
  }
  /** Sur une machine lente, attendre une image entre chaque envoi durerait trop : passé 0,6 s, tout part d'un coup. */
  const limite = performance.now() + 600
  let debut = performance.now()
  for (const t of textures) {
    renderer.initTexture(t)
    if (performance.now() - debut > 5 && performance.now() < limite) { await image(); debut = performance.now() }
  }
  for (const l of lots) l.chaud = true
}
