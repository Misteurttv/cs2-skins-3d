import * as THREE from 'three'
import { gamePath } from '@/lib/asset-layout'
import { fitAffine } from '@/lib/viewer/geometry'
import { CORPS, suivreLeCorps, type Raccord } from './prolongement'
import { OsGraphiques, suivreLesOs } from './os-graphiques'

/** A viewmodel idle pose (build_firstperson.py): bones' parent-space (translation, rotation xyzw, scale), Source units. */
export interface BonePose { bones: string[]; parents: number[]; pose: [number[], number[], number][] }
export interface ViewmodelPose { clip: string; viewmodel: BonePose; weapon?: BonePose & { skeleton: string } }
/** The arm / glove models' skeleton: bind pose in the parent's space (Source units). */
export interface ArmsSkeleton { bones: string[]; parents: number[]; pos: number[][]; rot: number[][]; twists?: TwistConstraint[] }
/**
 * A twist bone taking `weight` × its target's roll about `targetAxis`, around its own `axis` (0 x, 1 y, 2 z): the
 * model's CTiltTwistConstraint. `offset` (m_qOffset, xyzw) is the target's parent-space rest the roll is measured from.
 */
export interface TwistConstraint { bone: string; target: string; weight: number; targetAxis: number; axis: number; offset?: number[] }


/** Source (x forward, y left, z up, inches) → glTF as the exported models have it: (y, z, x) × 0.0254. */
const K = 0.0254
const CM = new THREE.Matrix4().set(0, K, 0, 0, 0, 0, K, 0, K, 0, 0, 0, 0, 0, 0, 1)
const CM_INV = CM.clone().invert()
/** A Source-space transform expressed in the glTF space. */
const toGltf = (m: THREE.Matrix4) => CM.clone().multiply(m).multiply(CM_INV)

const local = (t: number[], q: number[]) => new THREE.Matrix4().compose(new THREE.Vector3(...t), new THREE.Quaternion(...q), new THREE.Vector3(1, 1, 1))

export function worlds(pose: BonePose): THREE.Matrix4[] {
  const out: THREE.Matrix4[] = []
  pose.pose.forEach(([t, q], i) => {
    const m = local(t, q)
    out.push(pose.parents[i] < 0 ? m : out[pose.parents[i]].clone().multiply(m))
  })
  return out
}

/**
 * Moves the weights an agent's first-person mesh puts on torso bones onto the upper arm of the vertex's side. The
 * viewmodel skeleton has only the arms (from the upper arm down): some sleeves (Jungle Raider's) also weigh the shoulder
 * end to spine / clavicle / scapula / pouch jiggles, which would stay at the agent's standing pose, hanging off the
 * viewmodel's root (the eye), and stretch the sleeve across the view. The side is the vertex's own arm weights', else
 * the nearer upper arm in the bind pose.
 */
export function anchorTorsoToArms(g: THREE.BufferGeometry, skeleton: ArmsSkeleton): void {
  const idx = g.getAttribute('skinIndex'), wt = g.getAttribute('skinWeight'), position = g.getAttribute('position')
  const upper = [skeleton.bones.indexOf('arm_upper_L'), skeleton.bones.indexOf('arm_upper_R')]
  if (!idx || !wt || upper.some((i) => i < 0)) return
  /** Each bone's arm (0 left, 1 right), or -1 for the torso: whether an upper arm is the bone or one of its ancestors. */
  const side = skeleton.bones.map((_, i) => {
    for (let b = i; b >= 0; b = skeleton.parents[b]) {
      const s = upper.indexOf(b)
      if (s >= 0) return s
    }
    return -1
  })
  if (!side.includes(-1)) return
  const bind: THREE.Matrix4[] = []
  skeleton.bones.forEach((_, i) => {
    const m = local(skeleton.pos[i], skeleton.rot[i])
    bind.push(skeleton.parents[i] < 0 ? m : bind[skeleton.parents[i]].clone().multiply(m))
  })
  const shoulders = upper.map((i) => new THREE.Vector3().setFromMatrixPosition(toGltf(bind[i])))
  const p = new THREE.Vector3()
  for (let v = 0; v < idx.count; v++) {
    const arm = [0, 0]
    for (let k = 0; k < 4; k++) {
      const s = side[idx.getComponent(v, k)]
      if (s >= 0) arm[s] += wt.getComponent(v, k)
    }
    let s = arm[0] === arm[1] ? -1 : arm[0] > arm[1] ? 0 : 1
    for (let k = 0; k < 4; k++) {
      if (wt.getComponent(v, k) === 0 || side[idx.getComponent(v, k)] >= 0) continue
      if (s < 0) {
        p.fromBufferAttribute(position, v)
        s = p.distanceToSquared(shoulders[0]) <= p.distanceToSquared(shoulders[1]) ? 0 : 1
      }
      idx.setComponent(v, k, upper[s])
    }
  }
  idx.needsUpdate = true
}

/**
 * A part's skeleton (the skin gloves' arms.json) completed with the ancestors it lacks from the agent's: its root bones
 * (arm_upper_L/R there) are re-parented under the agent's chain (clavicle → spine → …) with the same bind. The twist
 * constraints measure a target's roll against its parent; with arm_upper as a root that was the whole body's turn, so
 * the gloves' upper arm rolled apart from the agent's sleeve. Joint indices are kept (the ancestors are appended).
 */
export function adoptAncestors(part: ArmsSkeleton, full: ArmsSkeleton): ArmsSkeleton {
  const out: ArmsSkeleton = { ...part, bones: [...part.bones], parents: [...part.parents], pos: part.pos.map((p) => [...p]), rot: part.rot.map((r) => [...r]) }
  const fullIndex = new Map(full.bones.map((n, i) => [n, i]))
  const fullWorld: THREE.Matrix4[] = []
  full.bones.forEach((_, i) => {
    const m = local(full.pos[i], full.rot[i])
    fullWorld.push(full.parents[i] < 0 ? m : fullWorld[full.parents[i]].clone().multiply(m))
  })
  const partWorld: THREE.Matrix4[] = []
  part.bones.forEach((_, i) => {
    const m = local(part.pos[i], part.rot[i])
    partWorld.push(part.parents[i] < 0 ? m : partWorld[part.parents[i]].clone().multiply(m))
  })
  /** The part's index of a full-skeleton bone, appending it (and its ancestors) when missing. */
  const adopt = (fi: number): number => {
    const name = full.bones[fi]
    const have = out.bones.indexOf(name)
    if (have >= 0) return have
    const parent = full.parents[fi] < 0 ? -1 : adopt(full.parents[fi])
    out.bones.push(name)
    out.parents.push(parent)
    out.pos.push([...full.pos[fi]])
    out.rot.push([...full.rot[fi]])
    return out.bones.length - 1
  }
  part.bones.forEach((name, i) => {
    const fi = fullIndex.get(name)
    if (part.parents[i] >= 0 || fi === undefined || full.parents[fi] < 0) return
    const parentFull = full.parents[fi]
    out.parents[i] = adopt(parentFull)
    const t = new THREE.Vector3(), q = new THREE.Quaternion()
    fullWorld[parentFull].clone().invert().multiply(partWorld[i]).decompose(t, q, new THREE.Vector3())
    out.pos[i] = t.toArray()
    out.rot[i] = q.toArray()
  })
  return out
}

const AXES = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)]

/** The roll (radians) of rotation `q` about `axis`: its swing-twist decomposition's twist angle. */
function twistAngle(q: THREE.Quaternion, axis: THREE.Vector3): number {
  const p = axis.x * q.x + axis.y * q.y + axis.z * q.z
  return 2 * Math.atan2(p, q.w)
}

/** Counter Zone : ce qui ne change jamais d'une image à l'autre pour un squelette (sa pose de repos, ses os par nom). */
interface Repos { n: number; bind: THREE.Matrix4[]; inverse: THREE.Matrix4[]; index: Map<string, number>; twist: Map<string, TwistConstraint> }
const repos = new WeakMap<ArmsSkeleton, Repos>()
function reposDe(arms: ArmsSkeleton): Repos {
  const connu = repos.get(arms)
  if (connu && connu.n === arms.bones.length) return connu
  /** Model-space bind per bone; a parent may come after its child (ancestors appended by adoptAncestors). */
  const bind: THREE.Matrix4[] = []
  const bindOf = (i: number): THREE.Matrix4 => {
    if (!bind[i]) {
      const m = local(arms.pos[i], arms.rot[i])
      bind[i] = arms.parents[i] < 0 ? m : bindOf(arms.parents[i]).clone().multiply(m)
    }
    return bind[i]
  }
  arms.bones.forEach((_, i) => bindOf(i))
  const r: Repos = {
    n: arms.bones.length, bind, inverse: bind.map((m) => m.clone().invert()),
    index: new Map(arms.bones.map((name, i) => [name, i])), twist: new Map((arms.twists ?? []).map((c) => [c.bone, c])),
  }
  repos.set(arms, r)
  return r
}
/** Les os d'une animation par nom (le premier s'il y en a deux, comme `indexOf`). */
const parNom = new WeakMap<string[], Map<string, number>>()
function rangs(bones: string[]): Map<string, number> {
  let m = parNom.get(bones)
  if (!m || m.size > bones.length) {
    m = new Map()
    bones.forEach((b, i) => { if (!m!.has(b)) m!.set(b, i) })
    parNom.set(bones, m)
  }
  return m
}

/**
 * Per model bone: the skinning matrix (glTF space) taking the bind pose to the animation's pose. Bones the animation
 * names take its pose. The rest (twist bones, scapulae, jiggle bones) follow their parent's deformation — not its
 * frame: an animation skeleton's rest axes can differ a little from the model's (the third-person UI clips against
 * an agent's own skeleton), and a child placed in the parent's frame would then slide off (stretched sleeves) — and
 * the twist bones also take their share of their target's roll, as the model's CTiltTwistConstraints do in game,
 * measured the same way (the target's deformation relative to its parent's, in the target's bind frame).
 */
export function skinMatrices(arms: ArmsSkeleton, vm: ViewmodelPose): THREE.Matrix4[] {
  const { bind, inverse, index, twist } = reposDe(arms)
  const vmWorld = worlds(vm.viewmodel)
  const vmIndex = rangs(vm.viewmodel.bones)
  const posed: (THREE.Matrix4 | undefined)[] = []
  /** A bone's deformation (Source space): its pose × its inverse bind. */
  const deform = (i: number) => pose(i).clone().multiply(inverse[i])

  const pose = (i: number): THREE.Matrix4 => {
    const known = posed[i]
    if (known) return known
    const name = arms.bones[i]
    /** The viewmodel's bone of the same name (the game bone-merges by name); a bone it lacks (twist, scapula…) follows its parent. */
    const j = vmIndex.get(name) ?? -1
    const parent = arms.parents[i]
    let m: THREE.Matrix4
    if (j >= 0) m = vmWorld[j].clone()
    else m = parent < 0 ? bind[i].clone() : deform(parent).multiply(bind[i])
    const c = j < 0 ? twist.get(name) : undefined
    const t = c && index.get(c.target)
    if (c && t !== undefined) {
      const tp = arms.parents[t]
      /** Measuring from the bind instead turns the upper arm's twist bones (rest ~30° off the bind) up to ~17° off. */
      const offset = c.offset && new THREE.Quaternion(...c.offset).normalize()
      let roll: number
      if (offset && tp >= 0) {
        /** As the game: the target's parent-space rotation measured from the constraint's own rest (m_qOffset), zero at bind. */
        const local = (m4: THREE.Matrix4) => new THREE.Quaternion().setFromRotationMatrix(m4)
        const posedLocal = local(pose(tp).clone().invert().multiply(pose(t)))
        const bindLocal = local(bind[tp].clone().invert().multiply(bind[t]))
        const rest = offset.clone().invert()
        roll = twistAngle(rest.clone().multiply(posedLocal), AXES[c.targetAxis]) - twistAngle(rest.multiply(bindLocal), AXES[c.targetAxis])
        roll = Math.atan2(Math.sin(roll), Math.cos(roll))
      } else {
        const relative = tp < 0 ? deform(t) : deform(tp).invert().multiply(deform(t))
        const delta = bind[t].clone().invert().multiply(relative).multiply(bind[t])
        roll = twistAngle(new THREE.Quaternion().setFromRotationMatrix(delta), AXES[c.targetAxis])
      }
      m.multiply(new THREE.Matrix4().makeRotationAxis(AXES[c.axis], roll * c.weight))
    }
    /**
     * The scapulae's CAimConstraint (agents' vmdl): each keeps aiming at scap_<side>_AIMAT, which rides on spine_2, so
     * the shoulder blade stays on the back instead of turning with the clavicle when the arm lifts. The rigid pose
     * is turned (about the bone) until its bind direction to the target points at the target again.
     */
    const side = j < 0 ? /^scapula_([LR])$/.exec(name)?.[1] : undefined
    const aim = side !== undefined ? index.get(`scap_${side}_AIMAT`) : undefined
    if (aim !== undefined) {
      const at = (mat: THREE.Matrix4) => new THREE.Vector3().setFromMatrixPosition(mat)
      const from = at(bind[aim]).sub(at(bind[i])).transformDirection(m.clone().multiply(bind[i].clone().invert()))
      const to = at(pose(aim)).sub(at(m)).normalize()
      const turn = new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(from, to))
      const position = at(m)
      m = turn.multiply(m.setPosition(0, 0, 0)).setPosition(position)
    }
    posed[i] = m
    return m
  }

  return arms.bones.map((_, i) => toGltf(deform(i)))
}

/** A weapon model's bind pose of the bone its mesh hangs from (model space, Source units; build_firstperson.py). */
export type WeaponBind = [number[], number[]]

/**
 * Where the weapon model sits (glTF space, eye at the origin looking +z): the viewmodel's weapon bone × the weapon
 * skeleton's root pose × the inverse of the model's own bind pose of that bone (its mesh is authored around it).
 */
export function weaponMatrix(vm: ViewmodelPose, bind?: WeaponBind): THREE.Matrix4 {
  const posed = worlds(vm.viewmodel)
  const m = posed[vm.viewmodel.bones.indexOf('wpn')].clone()
  if (vm.weapon) {
    const w = worlds(vm.weapon)
    const i = vm.weapon.bones.indexOf('weapon_offset')
    m.multiply(w[i >= 0 ? i : 0])
  }
  if (bind) m.multiply(local(bind[0], bind[1]).invert())
  return toGltf(m)
}

/**
 * A (non-indexed) geometry with JOINTS_0 / WEIGHTS_0 that can be posed again and again (the inspect animation): it keeps
 * its bind-pose positions, normals and tangents, and each `pose` blends the skinning matrices into them (on the CPU, so
 * any material — the glove composites too — works unchanged).
 */
export class SkinnedGeometry {
  private readonly pos: Float32Array
  private readonly nor: Float32Array | null
  private readonly tan: Float32Array | null
  private readonly joints: Uint16Array
  private readonly weights: Float32Array

  constructor(readonly geometry: THREE.BufferGeometry) {
    const g = geometry
    const copy = (name: string, size: number) => {
      const a = g.getAttribute(name)
      if (!a) return null
      const out = new Float32Array(a.count * size)
      for (let v = 0; v < a.count; v++) for (let k = 0; k < size; k++) out[v * size + k] = a.getComponent(v, k)
      return out
    }
    this.pos = copy('position', 3)!
    this.nor = copy('normal', 3)
    this.tan = copy('tangent', 4)
    /** Counter Zone : réécrits à chaque image : la carte graphique les range là où c'est rapide à changer. */
    for (const name of ['position', 'normal', 'tangent']) (g.getAttribute(name) as THREE.BufferAttribute | undefined)?.setUsage?.(THREE.DynamicDrawUsage)
    const idx = g.getAttribute('skinIndex'), wt = g.getAttribute('skinWeight')
    const n = this.pos.length / 3
    this.joints = new Uint16Array(n * 4)
    this.weights = new Float32Array(n * 4)
    if (idx && wt) for (let v = 0; v < n; v++) for (let k = 0; k < 4; k++) {
      this.joints[v * 4 + k] = idx.getComponent(v, k)
      this.weights[v * 4 + k] = wt.getComponent(v, k)
    }
  }

  /** Counter Zone : les os confiés à la carte graphique (os-graphiques.ts) ; absents, tout se calcule ici comme avant. */
  private os: OsGraphiques | null = null
  /** Les raccords d'épaule : les sommets du bord du bras (sans doublon), leur nombre de fois, et la place de leur décalage. */
  private raccords: { cote: number; bord: number[]; fois: number[]; place: number }[] = []

  /** Counter Zone : les sommets dans la pose de fabrication, et l'os que l'un d'eux suit le plus (effets-tir.ts). */
  get repos(): THREE.BufferAttribute { return new THREE.BufferAttribute(this.pos, 3) }
  osDe(v: number): number {
    let m = v * 4
    for (let k = m + 1; k < v * 4 + 4; k++) if (this.weights[k] > this.weights[m]) m = k
    return this.joints[m]
  }

  /** Les places en plus que ce morceau demande à ses os. */
  get places(): number { return ((this.geometry.userData.raccords ?? []) as Raccord[]).length }

  /** Fait suivre la pose par la carte graphique, pour l'objet `mesh` qui porte cette géométrie. */
  confier(mesh: THREE.Mesh, os: OsGraphiques): void {
    const n = this.pos.length / 3, { joints, weights } = this
    for (let v = 0; v < n; v++) {
      const p = v * 4
      for (let k = p; k < p + 4; k++) if (!(weights[k] > 0)) { weights[k] = 0; joints[k] = os.fixe }
      if (weights[p] + weights[p + 1] + weights[p + 2] + weights[p + 3] <= 0) weights[p] = 1
    }
    for (const { cote, loin, de } of (this.geometry.userData.raccords ?? []) as Raccord[]) {
      const place = os.place(), compte = new Map<number, number>()
      for (const v of de) compte.set(v, (compte.get(v) ?? 0) + 1)
      /** Un sommet côté corps = celui du bord + un décalage : sa place la moins utile sert à ce décalage. */
      for (const v of loin) {
        let m = v * 4
        for (let k = m + 1; k < v * 4 + 4; k++) if (weights[k] < weights[m]) m = k
        const perdu = weights[m], garde = [0, 1, 2, 3].reduce((s, k) => s + weights[v * 4 + k], 0) - perdu
        if (perdu > 0 && garde > 0) for (let k = v * 4; k < v * 4 + 4; k++) weights[k] *= (garde + perdu) / garde
        weights[m] = 1
        joints[m] = place
      }
      this.raccords.push({ cote, bord: [...compte.keys()], fois: [...compte.values()], place })
    }
    this.geometry.setAttribute('skinIndex', new THREE.BufferAttribute(joints, 4))
    this.geometry.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4))
    for (const name of ['position', 'normal', 'tangent']) (this.geometry.getAttribute(name) as THREE.BufferAttribute | undefined)?.setUsage?.(THREE.StaticDrawUsage)
    this.os = os
    suivreLesOs(mesh, os, (v, cible) => this.sommet(v, cible))
  }

  /** La place d'un sommet dans la pose en cours. */
  sommet(v: number, cible: THREE.Vector3): THREE.Vector3 {
    if (!this.os) return cible.fromBufferAttribute(this.geometry.getAttribute('position'), v)
    const M = this.os.donnees, x = this.pos[v * 3], y = this.pos[v * 3 + 1], z = this.pos[v * 3 + 2]
    let X = 0, Y = 0, Z = 0
    for (let k = v * 4; k < v * 4 + 4; k++) {
      const w = this.weights[k], o = this.joints[k] * 16
      if (!w) continue
      X += w * (M[o] * x + M[o + 4] * y + M[o + 8] * z + M[o + 12])
      Y += w * (M[o + 1] * x + M[o + 5] * y + M[o + 9] * z + M[o + 13])
      Z += w * (M[o + 2] * x + M[o + 6] * y + M[o + 10] * z + M[o + 14])
    }
    return cible.set(X, Y, Z)
  }

  private poserOs(os: OsGraphiques, skin: THREE.Matrix4[]): void {
    os.regler(skin)
    for (const { cote, bord, fois, place } of this.raccords) {
      let x = 0, y = 0, z = 0, n = 0
      bord.forEach((v, i) => { this.sommet(v, POINT); x += POINT.x * fois[i]; y += POINT.y * fois[i]; z += POINT.z * fois[i]; n += fois[i] })
      os.decaler(place, CORPS.x * cote - x / n, CORPS.y - y / n, CORPS.z - z / n)
    }
  }

  /** The affine map the current pose applies around a bind-pose point (where something fixed to the model there goes). */
  fitAround(near: THREE.Vector3): THREE.Matrix4 {
    const raw = (i: number, v: THREE.Vector3) => { v.fromArray(this.pos, i * 3) }
    /** The vertices near the point are the same in every pose: picked once. */
    if (!this.fitPicks || !this.fitPicks.near.equals(near)) {
      const picks: number[] = []
      fitAffine(this.pos.length / 3, near, raw, (i) => { picks.push(i) })
      this.fitPicks = { near: near.clone(), picks }
    }
    return fitAffine(this.pos.length / 3, near, raw, (i, v) => { this.sommet(i, v) }, this.fitPicks.picks)
  }
  private fitPicks?: { near: THREE.Vector3; picks: number[] }

  /**
   * Counter Zone : les sommets confondus (même place, normale, tangente et mêmes os) ne sont calculés qu'une fois. La
   * géométrie n'est pas indexée : un même point y revient 3 à 6 fois. `rang` : sommet → point ; `premier` : point → sommet.
   */
  private points?: { rang: Uint32Array; premier: Uint32Array; calcul: Float32Array }
  private regrouper(): { rang: Uint32Array; premier: Uint32Array; calcul: Float32Array } {
    const n = this.pos.length / 3, sources: [Uint32Array, number][] = []
    const bits = (t: Float32Array) => new Uint32Array(t.buffer, t.byteOffset, t.length)
    sources.push([bits(this.pos), 3])
    if (this.nor) sources.push([bits(this.nor), 3])
    if (this.tan) sources.push([bits(this.tan), 4])
    sources.push([new Uint32Array(this.joints), 4], [bits(this.weights), 4])
    let taille = 16
    while (taille < n * 2) taille *= 2
    const table = new Int32Array(taille).fill(-1), rang = new Uint32Array(n), premier: number[] = []
    const pareils = (u: number, v: number) => {
      for (const [t, k] of sources) for (let i = 0; i < k; i++) if (t[u * k + i] !== t[v * k + i]) return false
      return true
    }
    for (let v = 0; v < n; v++) {
      let h = 0x811c9dc5
      for (const [t, k] of sources) for (let i = 0; i < k; i++) { h = Math.imul(h ^ t[v * k + i], 0x01000193); h ^= h >>> 15 }
      let c = (h >>> 0) & (taille - 1)
      while (table[c] >= 0 && !pareils(premier[table[c]], v)) c = (c + 1) & (taille - 1)
      if (table[c] < 0) { table[c] = premier.length; premier.push(v) }
      rang[v] = table[c]
    }
    return (this.points = { rang, premier: Uint32Array.from(premier), calcul: new Float32Array(premier.length * 9) })
  }

  /**
   * Blends the vertices into the pose given by `skin` (one matrix per joint, glTF space). Counter Zone : le même calcul
   * qu'avant, mais une fois par point, sans rien allouer (c'était ce qui coûtait le plus cher à chaque image).
   */
  pose(skin: THREE.Matrix4[]): void {
    if (this.os) return this.poserOs(this.os, skin)
    const g = this.geometry
    const pos = g.getAttribute('position') as THREE.BufferAttribute
    const nor = g.getAttribute('normal') as THREE.BufferAttribute | undefined
    const tan = g.getAttribute('tangent') as THREE.BufferAttribute | undefined
    const P = pos.array as Float32Array
    const N = this.nor && nor ? nor.array as Float32Array : null, T = this.tan && tan ? tan.array as Float32Array : null
    const tanSize = tan?.itemSize ?? 4
    const { rang, premier, calcul: C } = this.points ?? this.regrouper()
    const { pos: P0, nor: N0, tan: T0, joints, weights } = this
    /** Les matrices à plat : 12 nombres par os (la dernière ligne vaut toujours 0 0 0 1). */
    const M = matricesAPlat(skin)
    for (let i = 0, m = premier.length, o = 0; i < m; i++, o += 9) {
      const v = premier[i], v3 = v * 3, v4 = v * 4
      let a0 = 0, a1 = 0, a2 = 0, a3 = 0, a4 = 0, a5 = 0, a6 = 0, a7 = 0, a8 = 0, a9 = 0, a10 = 0, a11 = 0, total = 0
      for (let k = v4; k < v4 + 4; k++) {
        const w = weights[k]
        if (w <= 0) continue
        const j = joints[k] * 12
        a0 += M[j] * w; a1 += M[j + 1] * w; a2 += M[j + 2] * w; a3 += M[j + 3] * w; a4 += M[j + 4] * w; a5 += M[j + 5] * w
        a6 += M[j + 6] * w; a7 += M[j + 7] * w; a8 += M[j + 8] * w; a9 += M[j + 9] * w; a10 += M[j + 10] * w; a11 += M[j + 11] * w
        total += w
      }
      /** Aucun os : le point reste comme dans la pose du modèle. */
      if (total <= 0) { a0 = a4 = a8 = 1 }
      let x = P0[v3], y = P0[v3 + 1], z = P0[v3 + 2]
      C[o] = a0 * x + a3 * y + a6 * z + a9
      C[o + 1] = a1 * x + a4 * y + a7 * z + a10
      C[o + 2] = a2 * x + a5 * y + a8 * z + a11
      if (N0) {
        x = N0[v3]; y = N0[v3 + 1]; z = N0[v3 + 2]
        const X = a0 * x + a3 * y + a6 * z, Y = a1 * x + a4 * y + a7 * z, Z = a2 * x + a5 * y + a8 * z
        const l = 1 / (Math.sqrt(X * X + Y * Y + Z * Z) || 1)
        C[o + 3] = X * l; C[o + 4] = Y * l; C[o + 5] = Z * l
      }
      if (T0) {
        x = T0[v4]; y = T0[v4 + 1]; z = T0[v4 + 2]
        const X = a0 * x + a3 * y + a6 * z, Y = a1 * x + a4 * y + a7 * z, Z = a2 * x + a5 * y + a8 * z
        const l = 1 / (Math.sqrt(X * X + Y * Y + Z * Z) || 1)
        C[o + 6] = X * l; C[o + 7] = Y * l; C[o + 8] = Z * l
      }
    }
    for (let v = 0, n = rang.length, p = 0; v < n; v++, p += 3) {
      const o = rang[v] * 9
      P[p] = C[o]; P[p + 1] = C[o + 1]; P[p + 2] = C[o + 2]
      if (N) { N[p] = C[o + 3]; N[p + 1] = C[o + 4]; N[p + 2] = C[o + 5] }
      if (T) { const t = v * tanSize; T[t] = C[o + 6]; T[t + 1] = C[o + 7]; T[t + 2] = C[o + 8] }
    }
    suivreLeCorps(g)
    pos.needsUpdate = true
    if (nor) nor.needsUpdate = true
    if (tan) tan.needsUpdate = true
    this.sphere(P)
  }

  /** La sphère qui contient tout (pour savoir si c'est à l'écran) : centre de la boîte, rayon au point le plus loin. */
  private sphere(P: Float32Array): void {
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity
    for (let i = 0; i < P.length; i += 3) {
      const x = P[i], y = P[i + 1], z = P[i + 2]
      if (x < x0) x0 = x; if (x > x1) x1 = x
      if (y < y0) y0 = y; if (y > y1) y1 = y
      if (z < z0) z0 = z; if (z > z1) z1 = z
    }
    const s = this.geometry.boundingSphere ?? (this.geometry.boundingSphere = new THREE.Sphere())
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2
    s.center.set(cx, cy, cz)
    /** (la demi-diagonale de la boîte : un peu plus grande que la vraie sphère, sans relire tous les points) */
    s.radius = Math.sqrt((x1 - cx) ** 2 + (y1 - cy) ** 2 + (z1 - cz) ** 2)
  }
}

const POINT = new THREE.Vector3()

/** Counter Zone : les morceaux d'un même squelette, confiés à la carte graphique. @returns de quoi libérer leurs os. */
export function confierALaCarte(racine: THREE.Object3D, squelette: ArmsSkeleton, morceaux: SkinnedGeometry[]): () => void {
  const objets = new Map<THREE.BufferGeometry, THREE.Mesh>()
  racine.traverse((o) => { if (o instanceof THREE.Mesh) objets.set(o.geometry, o) })
  const os = new OsGraphiques(squelette.bones.length, morceaux.reduce((n, m) => n + m.places, 0))
  for (const m of morceaux) { const o = objets.get(m.geometry); if (o) m.confier(o, os) }
  return () => os.dispose()
}

/** Les matrices d'une pose à plat, calculées une fois pour tous les morceaux qui la partagent. */
let platDe: THREE.Matrix4[] | null = null
let plat = new Float64Array(0)
function matricesAPlat(skin: THREE.Matrix4[]): Float64Array {
  if (platDe === skin) return plat
  if (plat.length < skin.length * 12) plat = new Float64Array(skin.length * 12)
  skin.forEach((m, i) => {
    const e = m.elements, o = i * 12
    plat[o] = e[0]; plat[o + 1] = e[1]; plat[o + 2] = e[2]; plat[o + 3] = e[4]; plat[o + 4] = e[5]; plat[o + 5] = e[6]
    plat[o + 6] = e[8]; plat[o + 7] = e[9]; plat[o + 8] = e[10]; plat[o + 9] = e[12]; plat[o + 10] = e[13]; plat[o + 11] = e[14]
  })
  platDe = skin
  return plat
}

/** An inspect animation (build_firstperson.py): per bone its translations / rotations, one value if it doesn't move. */
export interface InspectTracks { bones: string[]; parents: number[]; tracks: [number[], number[]][] }
export interface InspectClip { clip: string; duration: number; frames: number; /** Counter Zone : s'ajoute au repos (poseDuClip). */ additive?: boolean; /** Counter Zone : un morceau d'un clip (tranche) : d'où à où, de 0 à 1. */ de?: number; a?: number; viewmodel: InspectTracks; weapon?: InspectTracks & { skeleton: string } }

function sampleTracks(t: InspectTracks, frame: number, frames: number): BonePose {
  const f0 = Math.min(frames - 1, Math.floor(frame)), f1 = Math.min(frames - 1, f0 + 1), a = frame - f0
  const qa = new THREE.Quaternion(), qb = new THREE.Quaternion()
  return {
    bones: t.bones,
    parents: t.parents,
    pose: t.tracks.map(([tr, rot]) => {
      const pos = tr.length === 3 ? tr : [0, 1, 2].map((k) => tr[f0 * 3 + k] * (1 - a) + tr[f1 * 3 + k] * a)
      let q = rot
      if (rot.length !== 4) {
        qa.fromArray(rot, f0 * 4)
        qb.fromArray(rot, f1 * 4)
        q = qa.slerp(qb, a).toArray() as number[]
      }
      return [pos, q, 1] as [number[], number[], number]
    }),
  }
}

/** The inspect animation's pose at `time` seconds (frames interpolated). */
/**
 * An additive layer over a pose (the graph's LayerBlend "Additive"): per bone, in its parent's space, the layer's
 * translation added and its rotation applied after the base's. Bones the layer lacks keep the base.
 */
export function addPose(base: BonePose, layer: BonePose): BonePose {
  const index = new Map(layer.bones.map((name, i) => [name, i]))
  const q = new THREE.Quaternion(), d = new THREE.Quaternion()
  return {
    ...base,
    pose: base.pose.map(([t, r, s], i) => {
      const j = index.get(base.bones[i])
      if (j === undefined) return [t, r, s]
      const [lt, lr] = layer.pose[j]
      q.set(r[0], r[1], r[2], r[3]).multiply(d.set(lr[0], lr[1], lr[2], lr[3]))
      return [[t[0] + lt[0], t[1] + lt[1], t[2] + lt[2]], q.toArray(), s]
    }),
  }
}

export function samplePose(clip: InspectClip, time: number): ViewmodelPose {
  const frame = Math.max(0, Math.min(1, time / clip.duration)) * (clip.frames - 1)
  const out: ViewmodelPose = { clip: clip.clip, viewmodel: sampleTracks(clip.viewmodel, frame, clip.frames) }
  if (clip.weapon) out.weapon = { ...sampleTracks(clip.weapon, frame, clip.frames), skeleton: clip.weapon.skeleton }
  return out
}

/**
 * The viewmodel graph's hand IK (viewmodel.vnmgraph, TwoBoneIK "Effector", no chain rotation): each hand reaches its
 * wpnHand bone on the weapon (both, always: WPN_DISABLE_LEFT_HAND_IK only fires inside the Deagle's inspects, whose
 * hand is already there), bending the chain above it (armUpperShoulder → arm_lower → hand); the hand keeps its rotation.
 */
export function handIK(pose: ViewmodelPose): ViewmodelPose {
  const vm = pose.viewmodel
  const out: BonePose = { ...vm, pose: vm.pose.map(([t, r, s]) => [t, [...r], s]) }
  for (const side of ['R', 'L']) {
    const c = vm.bones.indexOf(`hand_${side}`), goal = vm.bones.indexOf(`wpnHand_${side}`)
    if (c < 0 || goal < 0) continue
    const b = out.parents[c], a = out.parents[b]
    if (b < 0 || a < 0) continue
    const W = worlds(out)
    const pos = (i: number) => new THREE.Vector3().setFromMatrixPosition(W[i])
    const rot = (i: number) => new THREE.Quaternion().setFromRotationMatrix(W[i])
    const pa = pos(a), pb = pos(b), pc = pos(c), pt = pos(goal)
    const lab = pa.distanceTo(pb), lbc = pb.distanceTo(pc)
    const lat = THREE.MathUtils.clamp(pa.distanceTo(pt), Math.abs(lab - lbc) + 1e-4, lab + lbc - 1e-4)
    const angle = (u: THREE.Vector3, v: THREE.Vector3) => Math.acos(THREE.MathUtils.clamp(u.clone().normalize().dot(v.clone().normalize()), -1, 1))
    const ac = pc.clone().sub(pa), ab = pb.clone().sub(pa), ba = pa.clone().sub(pb), bc = pc.clone().sub(pb)
    const axis = ac.clone().cross(ab)
    if (axis.lengthSq() < 1e-12) axis.set(0, 0, 1).cross(ac)
    axis.normalize()
    const cosA = (lab * lab + lat * lat - lbc * lbc) / (2 * lab * lat), cosB = (lab * lab + lbc * lbc - lat * lat) / (2 * lab * lbc)
    const ra = new THREE.Quaternion().setFromAxisAngle(axis, Math.acos(THREE.MathUtils.clamp(cosA, -1, 1)) - angle(ac, ab))
    const rb = new THREE.Quaternion().setFromAxisAngle(axis, Math.acos(THREE.MathUtils.clamp(cosB, -1, 1)) - angle(ba, bc))
    /** Bend at the elbow, then the shoulder's opening, then swing the whole chain onto the target. */
    const qa = rot(a), qb = rot(b), qc = rot(c)
    const qb2 = rb.clone().multiply(qb)
    const pb2 = pa.clone().add(ab.clone().applyQuaternion(ra))
    const qa2 = ra.clone().multiply(qa), qb3 = ra.clone().multiply(qb2)
    const pc2 = pb2.clone().add(bc.clone().applyQuaternion(rb).applyQuaternion(ra))
    const swing = new THREE.Quaternion().setFromUnitVectors(pc2.sub(pa).normalize(), pt.clone().sub(pa).normalize())
    qa2.premultiply(swing); qb3.premultiply(swing)
    const pr = out.parents[a] < 0 ? new THREE.Quaternion() : rot(out.parents[a])
    out.pose[a][1] = pr.invert().multiply(qa2).toArray()
    out.pose[b][1] = qa2.clone().invert().multiply(qb3).toArray()
    out.pose[c][1] = qb3.clone().invert().multiply(qc).toArray()
  }
  return { ...pose, viewmodel: out }
}

/** A skeleton with the geometries bound to it (an agent's body or sleeves, a glove model's arms). */
export interface RigPart { skeleton: ArmsSkeleton; geometries: SkinnedGeometry[] }

/** A held weapon posable bone by bone (ModelLoader.rigWeapon): its model's skeleton and skinned meshes, and its glb path. */
export interface WeaponRig { skeleton: ArmsSkeleton; geometries: SkinnedGeometry[]; model: string }

/**
 * Whether a clip's weapon track is this model's own (its skeleton, animation/skeletons/weapons/<name>.vnmskel, named in
 * the model's file: elite → weapon_pist_elite). Another weapon's track (the menu idles share them: the AK's on the M4A4)
 * would move parts that only share a name.
 */
const ownTrack = (rig: WeaponRig, skeleton: string) => {
  const name = /([^/]+)\.vnmskel$/.exec(skeleton)?.[1]
  // Counter Zone : le squelette de la Galil s'appelle « galil », son modèle « galilar ».
  return !!name && new RegExp(`_${name === 'galil' ? 'galilar' : name}\\.glb$`).test(gamePath(rig.model))
}

/** Poses skinned parts and the weapon they hold at one frame: bone by bone on its own track, else rigid by its bind. */
export function poseRig(parts: RigPart[], pose: ViewmodelPose, weapon?: THREE.Object3D | null, bind?: WeaponBind): void {
  for (const part of parts) {
    const skin = skinMatrices(part.skeleton, pose)
    for (const g of part.geometries) g.pose(skin)
  }
  if (!weapon) return
  const rig = weapon.userData.rig as WeaponRig | undefined
  if (rig && pose.weapon && ownTrack(rig, pose.weapon.skeleton)) {
    /** The weapon track hangs from the hand's wpn bone: one pose with wpn as its root. */
    const wpn = worlds(pose.viewmodel)[pose.viewmodel.bones.indexOf('wpn')]
    const t = new THREE.Vector3(), q = new THREE.Quaternion()
    wpn.decompose(t, q, new THREE.Vector3())
    const held: BonePose = {
      bones: ['__wpn', ...pose.weapon.bones],
      parents: [-1, ...pose.weapon.parents.map((p) => p + 1)],
      pose: [[t.toArray(), q.toArray(), 1], ...pose.weapon.pose],
    }
    const skin = skinMatrices(rig.skeleton, { clip: pose.clip, viewmodel: held })
    for (const g of rig.geometries) g.pose(skin)
    weapon.matrix.identity()
    /** What hangs on the posed mesh (the charm) follows the part of it it hangs from. */
    ;(weapon.userData.onPosed as (() => void) | undefined)?.()
    return
  }
  weapon.matrix.copy(weaponMatrix(pose, bind))
}
