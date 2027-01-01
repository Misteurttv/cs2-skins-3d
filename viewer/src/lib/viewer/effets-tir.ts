// Counter Zone : les effets d'un tir en main : l'éclair au bout du canon, sa lueur sur l'arme et les mains, et la douille qui
// saute. Tout est dessiné ici (aucune image du jeu). Le bout du canon et la fenêtre d'éjection sont trouvés sur le modèle
// lui-même, canon vers +z, haut vers +y : rien à régler pour une nouvelle arme. Les options les coupent (setEffets).
import * as THREE from 'three'
import type { WeaponRig } from './firstperson'

/** Ce qui change d'une arme à l'autre ; le reste : un fusil d'assaut. */
interface Genre { eclair: number; douille: number | null; rouge?: boolean; /** Secondes entre le tir et la douille (culasse à la main, pompe). */ attente?: number; bleu?: boolean }
const PISTOLET: Genre = { eclair: 0.8, douille: 0.021 }, PM: Genre = { eclair: 0.8, douille: 0.021 }, FUSIL: Genre = { eclair: 1, douille: 0.042 }
const GENRES: Record<string, Genre> = {
  glock: PISTOLET, hkp2000: PISTOLET, p250: PISTOLET, fiveseven: PISTOLET, tec9: PISTOLET, cz75a: PISTOLET, elite: PISTOLET, deagle: { eclair: 1.15, douille: 0.033 }, revolver: { eclair: 1.2, douille: null },
  mac10: PM, mp9: PM, mp7: PM, ump45: PM, p90: PM, bizon: PM,
  awp: { eclair: 1.5, douille: 0.072, attente: 0.62 }, ssg08: { eclair: 1.2, douille: 0.052, attente: 0.5 }, scar20: { eclair: 1.15, douille: 0.052 }, g3sg1: { eclair: 1.15, douille: 0.052 },
  nova: { eclair: 1.35, douille: 0.058, rouge: true, attente: 0.36 }, sawedoff: { eclair: 1.5, douille: 0.058, rouge: true, attente: 0.36 }, mag7: { eclair: 1.4, douille: 0.05, rouge: true, attente: 0.4 }, xm1014: { eclair: 1.3, douille: 0.058, rouge: true },
  m249: { eclair: 1.15, douille: 0.042 }, negev: { eclair: 1.1, douille: 0.042 },
  // Un silencieux cache presque tout.
  m4a1_silencer: { eclair: 0.26, douille: 0.042 }, usp_silencer: { eclair: 0.22, douille: 0.022 }, mp5sd: { eclair: 0.2, douille: 0.021 }, taser: { eclair: 0.55, douille: null, bleu: true },
}
export const genreDe = (arme: string): Genre => GENRES[arme.replace(/^weapon_/, '')] ?? FUSIL

/** Un endroit de l'arme : des sommets du modèle, dont on prend la moyenne dans la pose en cours. */
type Repere = { g: number; v: number }[]
export interface Reperes { bout: Repere; arriere: Repere; fenetre: Repere }
interface Morceau { position: THREE.BufferAttribute | THREE.InterleavedBufferAttribute; os?: (v: number) => string }

/** Les repères d'une arme (ou d'un seul pistolet des Dual Berettas : `cote`), cherchés une fois dans sa pose de fabrication. */
export function trouverReperes(morceaux: Morceau[], cote?: 'L' | 'R'): Reperes | null {
  const p = new THREE.Vector3(), garde = (m: Morceau, v: number) => !cote || new RegExp(`_${cote}(_|\\d|$)`, 'i').test(m.os?.(v) ?? '')
  let zMax = -Infinity, zMin = Infinity
  const tous: [number, number, number, number, number, string][] = []
  morceaux.forEach((m, g) => { for (let v = 0; v < m.position.count; v++) { if (!garde(m, v)) continue; p.fromBufferAttribute(m.position, v); zMax = Math.max(zMax, p.z); zMin = Math.min(zMin, p.z); tous.push([g, v, p.x, p.y, p.z, m.os?.(v) ?? '']) } })
  if (!tous.length || zMax - zMin < 0.02) return null
  const pas = <T,>(l: T[], n: number): T[] => l.filter((_, i) => i % Math.max(1, Math.ceil(l.length / n)) === 0)
  const moyenne = (l: typeof tous) => l.reduce((a, t) => [a[0] + t[2] / l.length, a[1] + t[3] / l.length, a[2] + t[4] / l.length], [0, 0, 0])
  const rep = (l: typeof tous, n = 24): Repere => pas(l, n).map(([g, v]) => ({ g, v }))
  const bout = tous.filter((t) => t[4] > zMax - 0.006), [bx, by] = moyenne(bout)
  const long = zMax - zMin, autour = (r: number, de: number, a: number) => tous.filter((t) => Math.hypot(t[2] - bx, t[3] - by) < r && t[4] > zMax - long * de && t[4] < zMax - long * a)
  const arriere = [autour(0.02, 0.2, 0.07), autour(0.04, 0.35, 0.05), tous].find((l) => l.length > 2)!
  // La fenêtre d'éjection : à droite (-x) de la culasse, si le squelette la nomme ; sinon un peu derrière le milieu.
  const culasse = tous.filter((t) => /bolt|slide|chamber|eject/i.test(t[5]) && !/stop|release|handle/i.test(t[5]))
  const z = culasse.length > 8 ? moyenne(culasse)[2] : zMin + long * 0.45
  const tranche = tous.filter((t) => Math.abs(t[4] - z) < 0.02 && t[3] > by - 0.03 && t[3] < by + 0.05), droite = Math.min(...tranche.map((t) => t[2]))
  const fenetre = tranche.length ? tranche.filter((t) => t[2] < droite + 0.006) : arriere
  return { bout: rep(bout), arriere: rep(arriere), fenetre: rep(fenetre, 12) }
}

/** L'image de l'éclair : un cœur très clair et des pointes, tirées au hasard à chaque fois. */
function dessiner(bleu: boolean): THREE.Texture {
  const T = 256, c = document.createElement('canvas'); c.width = c.height = T
  const x = c.getContext('2d')!, [clair, vif, fonce] = bleu ? ['#f2fbff', '#7fd0ff', '#2a6cff'] : ['#fffbe8', '#ffc35a', '#ff6a12']
  x.globalCompositeOperation = 'lighter'; x.translate(T / 2, T / 2)
  const rond = (r: number, pas: [number, string, number][]) => { const g = x.createRadialGradient(0, 0, 0, 0, 0, r); for (const [o, k, a] of pas) g.addColorStop(o, k + Math.round(a * 255).toString(16).padStart(2, '0')); x.fillStyle = g; x.beginPath(); x.arc(0, 0, r, 0, 7); x.fill() }
  rond(T * 0.5, [[0, vif, 0.34], [0.4, fonce, 0.13], [1, fonce, 0]])
  const n = 5 + Math.floor(Math.random() * 3), depart = Math.random() * 7
  for (let i = 0; i < n * 2; i++) {
    const a = depart + (i + (Math.random() - 0.5) * 0.7) * Math.PI / n, grand = i % 2 === 0, l = T * (grand ? 0.34 + Math.random() * 0.14 : 0.16 + Math.random() * 0.08), e = T * (grand ? 0.055 : 0.04)
    x.save(); x.rotate(a); const g = x.createLinearGradient(0, 0, l, 0); g.addColorStop(0, clair); g.addColorStop(0.32, vif + 'e0'); g.addColorStop(0.75, fonce + '70'); g.addColorStop(1, fonce + '00'); x.fillStyle = g
    x.beginPath(); x.moveTo(0, -e); x.quadraticCurveTo(l * 0.35, -e * 0.9, l, 0); x.quadraticCurveTo(l * 0.35, e * 0.9, 0, e); x.fill(); x.restore()
  }
  rond(T * 0.15, [[0, '#ffffff', 1], [0.45, clair, 0.9], [1, vif, 0]])
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t
}
/** La flamme qui part vers l'avant, vue de côté. */
function dessinerFlamme(bleu: boolean): THREE.Texture {
  const L = 256, H = 96, c = document.createElement('canvas'); c.width = L; c.height = H
  const x = c.getContext('2d')!, [clair, vif, fonce] = bleu ? ['#f2fbff', '#7fd0ff', '#2a6cff'] : ['#fff6d8', '#ffb648', '#ff5a0c']
  x.globalCompositeOperation = 'lighter'
  for (const [k, l, e] of [[fonce, 0.98, 0.46], [vif, 0.74, 0.3], [clair, 0.46, 0.17]] as [string, number, number][]) {
    const g = x.createLinearGradient(0, 0, L * l, 0); g.addColorStop(0, k + 'd0'); g.addColorStop(0.5, k + '90'); g.addColorStop(1, k + '00'); x.fillStyle = g
    x.beginPath(); x.moveTo(0, H / 2 - H * e * 0.35); x.quadraticCurveTo(L * l * 0.3, H / 2 - H * e, L * l, H / 2); x.quadraticCurveTo(L * l * 0.3, H / 2 + H * e, 0, H / 2 + H * e * 0.35); x.fill()
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t
}

/** De la lumière en plus, sans rien cacher derrière : elle s'ajoute aussi à la photo de la map, qui est sous la 3D. */
const lumineux = (map: THREE.Texture) => new THREE.MeshBasicMaterial({ map, toneMapped: false, depthWrite: false, side: THREE.DoubleSide, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor })

/** Une douille (longueur 1, couchée sur z) : laiton, ou cartouche rouge à culot de laiton. */
function formeDouille(rouge: boolean): THREE.BufferGeometry {
  const r = rouge ? 0.16 : 0.13, P = (a: number, b: number) => new THREE.Vector2(a, b)
  const profil = rouge ? [P(0, 0), P(r * 1.12, 0), P(r * 1.12, 0.03), P(r, 0.04), P(r, 0.24), P(r * 0.97, 0.25), P(r * 0.97, 1), P(r * 0.8, 1), P(r * 0.8, 0.9), P(0, 0.9)]
    : [P(0, 0), P(r, 0), P(r, 0.035), P(r * 0.84, 0.05), P(r * 0.84, 0.08), P(r, 0.1), P(r * 0.97, 0.72), P(r * 0.7, 0.8), P(r * 0.68, 1), P(r * 0.55, 1), P(r * 0.55, 0.85), P(0, 0.85)]
  const g = new THREE.LatheGeometry(profil, 14).translate(0, -0.5, 0).rotateX(Math.PI / 2), n = g.getAttribute('position').count, c = new Float32Array(n * 3), laiton = new THREE.Color('#d9a441'), plastique = new THREE.Color('#b3231b'), h = g.getAttribute('position')
  for (let i = 0; i < n; i++) (rouge && h.getZ(i) * -1 < 0.25 ? plastique : laiton).toArray(c, i * 3)
  g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g
}

interface Douille { objet: THREE.Mesh; vitesse: THREE.Vector3; axe: THREE.Vector3; tour: number; fin: number }
/** Durée de l'éclair (ms) : trois images environ, comme en jeu. */
const ECLAIR = 52, VIE = 900, MAX = 16

export class EffetsTir {
  actif = true
  readonly groupe = new THREE.Group()
  private arme: { rig: WeaponRig; genre: Genre; simple: Reperes | null; L: Reperes | null; R: Reperes | null } | null = null
  private etoiles: THREE.Mesh | null = null
  private flammes: THREE.Group | null = null
  private images: { etoiles: THREE.Texture[]; flamme: THREE.Texture; bleu: boolean } | null = null
  private tir: { le: number; taille: number; reperes: Reperes } | null = null
  private attendues: { a: number; reperes: Reperes }[] = []
  private douilles: Douille[] = []
  private libres: THREE.Mesh[] = []
  private formes = new Map<boolean, THREE.BufferGeometry>()
  private matiere: THREE.MeshStandardMaterial | null = null
  private avant = 0
  private readonly A = new THREE.Vector3(); private readonly B = new THREE.Vector3(); private readonly D = new THREE.Vector3()

  /** L'arme en main : ses repères et ses images sont prêts avant le premier tir. null : plus d'arme. */
  preparer(rig: WeaponRig | null | undefined, item: string): void {
    this.vider()
    if (!rig?.geometries.length) { this.arme = null; return }
    const os = rig.skeleton.bones, M: Morceau[] = rig.geometries.map((g) => ({ position: g.repos, os: (v) => os[g.osDe(v)] ?? '' }))
    const deux = /elite/.test(item)
    this.arme = { rig, genre: genreDe(item), simple: trouverReperes(M), L: deux ? trouverReperes(M, 'L') : null, R: deux ? trouverReperes(M, 'R') : null }
    this.fabriquer(!!this.arme.genre.bleu)
  }
  private fabriquer(bleu: boolean): void {
    if (this.images?.bleu === bleu) return
    for (const t of this.images ? [...this.images.etoiles, this.images.flamme] : []) t.dispose()
    this.images = { etoiles: Array.from({ length: 5 }, () => dessiner(bleu)), flamme: dessinerFlamme(bleu), bleu }
    if (!this.etoiles) {
      this.etoiles = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), lumineux(this.images.etoiles[0])); this.flammes = new THREE.Group()
      const m = lumineux(this.images.flamme), forme = new THREE.PlaneGeometry(1, 0.38).translate(0.5, 0, 0).rotateY(-Math.PI / 2)
      for (let i = 0; i < 3; i++) { const f = new THREE.Mesh(forme, m); f.rotation.z = i * Math.PI / 3; f.frustumCulled = false; this.flammes.add(f) }
      this.etoiles.frustumCulled = false; this.etoiles.visible = this.flammes.visible = false; this.etoiles.renderOrder = this.flammes.renderOrder = 20; this.groupe.add(this.flammes, this.etoiles)
    } else ((this.flammes!.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial).map = this.images.flamme
  }

  /** Un tir part (`clip` : pour savoir quel pistolet des Dual Berettas). */
  tirer(clip: string, t: number): void {
    const a = this.arme; if (!this.actif || !a) return
    const r = (/^shoot_left/.test(clip) ? a.L : /^shoot_right/.test(clip) ? a.R : null) ?? a.simple; if (!r || !this.images) return
    this.tir = { le: t, taille: a.genre.eclair * (0.85 + Math.random() * 0.3), reperes: r }
    const m = this.etoiles!.material as THREE.MeshBasicMaterial; m.map = this.images.etoiles[Math.floor(Math.random() * this.images.etoiles.length)]; this.etoiles!.rotation.z = Math.random() * 7; this.flammes!.userData.tour = Math.random() * 3
    if (a.genre.douille) this.attendues.push({ a: t + (a.genre.attente ?? 0.015) * 1000, reperes: r })
  }
  /** L'animation est coupée (recharge, autre geste) : la douille d'une culasse pas encore ouverte ne part plus. */
  couper(): void { this.attendues = [] }

  private ou(r: Repere, cible: THREE.Vector3): THREE.Vector3 {
    const g = this.arme!.rig.geometries, v = this.D; cible.set(0, 0, 0); for (const x of r) cible.add(g[x.g].sommet(x.v, v)); return cible.multiplyScalar(1 / r.length)
  }
  /** Une image : place l'éclair, fait voler les douilles. Rend la lueur sur l'arme (0 à 1) et d'où elle vient, ou null. */
  image(t: number, camera: THREE.Camera): { force: number; de: THREE.Vector3; bleu: boolean } | null {
    const dt = Math.min(0.05, Math.max(0, (t - this.avant) / 1000)); this.avant = t
    if (!this.arme || (!this.tir && !this.attendues.length && !this.douilles.length)) return null
    for (const d of this.attendues.filter((x) => x.a <= t)) this.ejecter(d.reperes, t)
    this.attendues = this.attendues.filter((x) => x.a > t)
    for (const d of this.douilles) { d.vitesse.y -= 9.8 * dt; d.objet.position.addScaledVector(d.vitesse, dt); d.objet.rotateOnWorldAxis(d.axe, d.tour * dt); if (t > d.fin) { d.objet.visible = false; this.libres.push(d.objet) } }
    this.douilles = this.douilles.filter((d) => t <= d.fin)
    const s = this.tir, age = s ? (t - s.le) / ECLAIR : 1, E = this.etoiles!, F = this.flammes!
    E.visible = F.visible = !!s && age < 1
    if (!s || age >= 1) { this.tir = null; return null }
    const bout = this.ou(s.reperes.bout, this.A), dir = bout.clone().sub(this.ou(s.reperes.arriere, this.B)).normalize(), force = age < 0.35 ? 1 : 1 - ((age - 0.35) / 0.65) ** 1.5
    const taille = 0.29 * s.taille * (0.8 + age * 0.35), tour = E.rotation.z
    E.position.copy(bout).addScaledVector(dir, 0.012); E.quaternion.copy(camera.quaternion); E.rotateZ(tour); E.scale.setScalar(taille)
    F.position.copy(bout); F.quaternion.setFromUnitVectors(Z, dir); F.rotateZ(F.userData.tour as number); F.scale.setScalar(0.3 * s.taille * (0.75 + age * 0.5))
    ;(E.material as THREE.MeshBasicMaterial).opacity = force; ((F.children[0] as THREE.Mesh).material as THREE.MeshBasicMaterial).opacity = force * 0.85
    return { force: force * Math.min(1, s.taille), de: bout, bleu: !!this.arme.genre.bleu }
  }

  private ejecter(r: Reperes, t: number): void {
    const g = this.arme!.genre, rouge = !!g.rouge
    if (this.douilles.length >= MAX) return
    this.matiere ??= new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.75, roughness: 0.3, envMapIntensity: 2.2 })
    if (!this.formes.has(rouge)) this.formes.set(rouge, formeDouille(rouge))
    let o = this.libres.pop(); if (!o) { o = new THREE.Mesh(this.formes.get(rouge)!, this.matiere); o.frustumCulled = false; this.groupe.add(o) }
    o.geometry = this.formes.get(rouge)!; o.visible = true; o.scale.setScalar(g.douille!)
    const avant = this.ou(r.bout, this.A).clone().sub(this.ou(r.arriere, this.B)).normalize(), droite = avant.clone().cross(HAUT).normalize(), haut = droite.clone().cross(avant), h = (a: number, b: number) => a + Math.random() * (b - a)
    o.position.copy(this.ou(r.fenetre, this.A)).addScaledVector(droite, 0.006); o.quaternion.setFromUnitVectors(Z, avant)
    this.douilles.push({ objet: o, vitesse: droite.multiplyScalar(h(1.1, 1.6)).addScaledVector(haut, h(1, 1.5)).addScaledVector(avant, h(-0.35, 0.25)), axe: new THREE.Vector3(h(-1, 1), h(0.3, 1), h(-1, 1)).normalize(), tour: h(14, 26), fin: t + VIE })
  }
  vider(): void { this.tir = null; this.attendues = []; for (const d of this.douilles) { d.objet.visible = false; this.libres.push(d.objet) } this.douilles = []; if (this.etoiles) this.etoiles.visible = this.flammes!.visible = false }
}
const Z = new THREE.Vector3(0, 0, 1), HAUT = new THREE.Vector3(0, 1, 0)
