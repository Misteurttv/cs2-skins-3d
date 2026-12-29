// Counter Zone : le liquide des charms (Butane Buddy). Sa surface reste à plat à l'écran quand on tourne le charm, avec un
// petit temps de retard et quelques allers-retours, comme de l'eau qu'on secoue.
import * as THREE from 'three'

const POUCE = 0.0254
/** Le ballottement : allers-retours par seconde, et à quelle vitesse il se calme (0 : jamais, 1 : tout de suite). */
const RYTHME = 1.5, CALME = 0.16
/** Ce que tourner le charm sur lui-même pousse le liquide sur le côté. */
const POUSSEE = 0.55

/** Les niveaux du jeu (pouces, de vide à plein) quand le charm est droit, couché ou à l'envers. */
export interface Niveaux { droit: number[]; couche: number[]; envers: number[] }

/** L'état du liquide d'un charm : où est « le haut » pour lui (dans l'espace du charm), et sa vitesse. */
export class Liquide {
  readonly haut = new THREE.Vector3(0, 1, 0)
  /** De 0 (calme) à 1 (bien secoué) : de petites vagues. */
  agitation = 0
  private readonly vitesse = new THREE.Vector3()
  private readonly avant = new THREE.Quaternion()
  private dernier: number | null = null

  /**
   * Avance jusqu'à `temps` (ms).
   * @param vers le haut de l'écran, dans l'espace du charm (longueur 1)
   * @param tourne le charm vu de la caméra (sa rotation)
   */
  avancer(temps: number, vers: THREE.Vector3, tourne: THREE.Quaternion): void {
    const dt = this.dernier === null ? Infinity : (temps - this.dernier) / 1000
    if (dt <= 0) return
    this.dernier = temps
    /** Première image, ou retour après une pause : le liquide est déjà posé. */
    if (dt > 0.4) { this.haut.copy(vers); this.vitesse.set(0, 0, 0); this.agitation = 0; this.avant.copy(tourne); return }
    /** De combien le charm a tourné depuis la dernière image (petit angle : l'axe × l'angle). */
    const d = tourne.clone().multiply(this.avant.clone().invert())
    if (d.w < 0) d.set(-d.x, -d.y, -d.z, -d.w)
    this.avant.copy(tourne)
    this.vitesse.add(new THREE.Vector3(2 * d.y, 0, 0).multiplyScalar(POUSSEE / dt * Math.min(1, dt * 12)).clampLength(0, 3).applyQuaternion(tourne.clone().invert()))
    const w = 2 * Math.PI * RYTHME, pas = Math.ceil(dt * 120), h = dt / pas
    for (let i = 0; i < pas; i++) {
      this.vitesse.addScaledVector(vers.clone().sub(this.haut), w * w * h).multiplyScalar(Math.exp(-2 * CALME * w * h))
      this.haut.addScaledVector(this.vitesse, h)
    }
    if (this.haut.lengthSq() < 1e-4) this.haut.copy(vers)
    this.haut.normalize()
    this.agitation += (Math.min(1, this.vitesse.length() / 5) - this.agitation) * Math.min(1, dt * 6)
  }
}

/** Les niveaux pour un charm penché : `haut` est la direction du haut dans l'espace du charm. */
export function niveaux(n: Niveaux, haut: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const vers = haut.y >= 0 ? n.droit : n.envers, t = Math.min(1, Math.abs(haut.y))
  const v = (i: number) => (n.couche[i] ?? 0) + ((vers[i] ?? 0) - (n.couche[i] ?? 0)) * t
  return out.set(v(0), v(1), v(2))
}

/**
 * Le centre du liquide (mètres, espace du charm) : l'os du jeu s'il est connu, sinon le réglage du matériau, s'il tombe bien
 * dans le modèle, sinon le milieu du modèle. `os` et `reglage` sont en pouces, Z vers le haut.
 */
export function centreDuLiquide(os: number[] | undefined, reglage: number[] | undefined, boite: THREE.Box3): THREE.Vector3 {
  const metres = (p: number[]) => new THREE.Vector3(p[1] ?? 0, p[2] ?? 0, p[0] ?? 0).multiplyScalar(POUCE)
  if (os) return metres(os)
  if (reglage) { const c = metres(reglage); if (boite.containsPoint(c)) return c }
  return boite.getCenter(new THREE.Vector3())
}
