// Counter Zone : les os de la vue en main, donnés à la carte graphique. Avant, le processeur replaçait lui-même chacun des
// ~38 000 sommets à chaque image, puis renvoyait tout. Maintenant il n'envoie que les os (quelques Ko) : la carte fait le reste,
// avec exactement le même calcul (les shaders de three pour les objets à squelette).
import * as THREE from 'three'

const UN = new THREE.Matrix4()

/** Les matrices d'un squelette dans une petite texture, partagées par tous les morceaux qui le suivent. */
export class OsGraphiques {
  readonly donnees: Float32Array<ArrayBuffer>
  readonly boneTexture: THREE.DataTexture
  /** L'os qui ne bouge pas : pour les sommets qui n'en ont aucun. */
  readonly fixe: number
  private libre: number
  private vus: THREE.Matrix4[] | null = null

  /** @param nombre les os du squelette ; `plus` : les places en plus (raccords d'épaule). */
  constructor(nombre: number, plus: number) {
    const total = nombre + 1 + plus, cote = Math.max(4, Math.ceil(Math.sqrt(total * 4) / 4) * 4)
    this.donnees = new Float32Array(cote * cote * 4)
    for (let i = 0; i < total; i++) UN.toArray(this.donnees, i * 16)
    this.boneTexture = new THREE.DataTexture(this.donnees, cote, cote, THREE.RGBAFormat, THREE.FloatType)
    this.boneTexture.needsUpdate = true
    this.fixe = nombre
    this.libre = nombre + 1
  }

  /** Une place dont on ne règle que le décalage (le reste à zéro : elle s'ajoute au mélange des autres os). */
  place(): number {
    const i = this.libre++
    this.donnees.fill(0, i * 16, i * 16 + 16)
    return i
  }

  decaler(i: number, x: number, y: number, z: number): void {
    this.donnees[i * 16 + 12] = x; this.donnees[i * 16 + 13] = y; this.donnees[i * 16 + 14] = z
  }

  /** La pose de cette image (une seule copie, même si plusieurs morceaux la demandent). */
  regler(os: THREE.Matrix4[]): void {
    if (this.vus === os) return
    this.vus = os
    for (let i = 0; i < os.length; i++) this.donnees.set(os[i].elements, i * 16)
    this.boneTexture.needsUpdate = true
  }

  /** Ce que le moteur de rendu attend d'un squelette : rien à recalculer, tout est déjà dans la texture. */
  update(): void {}
  computeBoneTexture(): this { return this }
  dispose(): void { this.boneTexture.dispose() }
}

/** Branche un objet sur ces os. `ou` : la place d'un sommet dans la pose en cours (pour viser l'objet à la souris). */
export function suivreLesOs(mesh: THREE.Mesh, os: OsGraphiques, ou: (v: number, cible: THREE.Vector3) => THREE.Vector3): void {
  Object.assign(mesh, { isSkinnedMesh: true, skeleton: os, bindMatrix: new THREE.Matrix4(), bindMatrixInverse: new THREE.Matrix4(), bindMode: 'attached' })
  /** Toujours devant les yeux : rien à trier. */
  mesh.frustumCulled = false
  mesh.getVertexPosition = (v, cible) => ou(v, cible)
  const viser = THREE.Mesh.prototype.raycast
  mesh.raycast = (rayon, touches) => {
    const g = mesh.geometry, { boundingBox, boundingSphere } = g
    g.boundingBox = null
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6)
    viser.call(mesh, rayon, touches)
    g.boundingBox = boundingBox
    g.boundingSphere = boundingSphere
  }
}
