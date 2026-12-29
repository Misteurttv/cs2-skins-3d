// Counter Zone : le calcul des formules de motif des charms (« return lerp(0,320,$KeychainSeed); »), lu et calculé ici,
// sans jamais fabriquer de code (`new Function`) : la sécurité du site l'interdit, et avant, aucun charm ne changeait.

/** Une valeur : un nombre ou un vecteur (float2, float3…). */
type V = number | number[]
type Env = Record<string, V>
type Noeud = (e: Env) => V

const un = (f: (x: number) => number) => (a: V): V => (Array.isArray(a) ? a.map(f) : f(a))
function deux(f: (x: number, y: number) => number) {
  return (a: V, b: V): V => {
    if (typeof a === 'number' && typeof b === 'number') return f(a, b)
    const A = Array.isArray(a) ? a : null, B = Array.isArray(b) ? b : null, n = Math.max(A?.length ?? 0, B?.length ?? 0)
    return Array.from({ length: n }, (_, i) => f(A ? A[i] ?? 0 : (a as number), B ? B[i] ?? 0 : (b as number)))
  }
}
const plus = deux((x, y) => x + y), moins = deux((x, y) => x - y), fois = deux((x, y) => x * y)
const petit = deux(Math.min), grand = deux(Math.max)

/** Les fonctions du jeu que ces formules utilisent : [nombre de valeurs, calcul]. */
const FONCTIONS: Record<string, [number, (...a: V[]) => V]> = {
  lerp: [3, (a, b, t) => plus(a, fois(moins(b, a), t))],
  frac: [1, un((x) => x - Math.floor(x))], floor: [1, un(Math.floor)], ceil: [1, un(Math.ceil)],
  abs: [1, un(Math.abs)], sin: [1, un(Math.sin)], cos: [1, un(Math.cos)], sqrt: [1, un(Math.sqrt)], exp: [1, un(Math.exp)],
  pow: [2, deux(Math.pow)], min: [2, petit], max: [2, grand],
  clamp: [3, (x, a, b) => petit(b, grand(a, x))], saturate: [1, un((x) => Math.min(1, Math.max(0, x)))],
  float2: [2, (...a) => a.flat()], float3: [3, (...a) => a.flat()], float4: [4, (...a) => a.flat()],
}

const vrai = (v: V) => (Array.isArray(v) ? v.some(Boolean) : !!v)
/** Les opérations, de la moins à la plus prioritaire. */
const RANGS: Record<string, (a: V, b: V) => V>[] = [
  { '||': (a, b) => (vrai(a) || vrai(b) ? 1 : 0) }, { '&&': (a, b) => (vrai(a) && vrai(b) ? 1 : 0) },
  { '==': deux((x, y) => +(x === y)), '!=': deux((x, y) => +(x !== y)) },
  { '<': deux((x, y) => +(x < y)), '>': deux((x, y) => +(x > y)), '<=': deux((x, y) => +(x <= y)), '>=': deux((x, y) => +(x >= y)) },
  { '+': plus, '-': moins }, { '*': fois, '/': deux((x, y) => x / y), '%': deux((x, y) => x % y) },
]

/**
 * Une formule (`S` : le motif, de 0 à 1 ; des lignes « v0 = … ; » puis « return … ; ») → son calcul, ou null si elle
 * utilise autre chose que ce qui est prévu ici.
 */
export function compilerFormule(src: string): ((s: number) => V) | null {
  const mots = src.match(/\d*\.?\d+(?:[eE][-+]?\d+)?|\d+\.|[A-Za-z_]\w*|<=|>=|==|!=|&&|\|\||\S/g) ?? []
  let i = 0
  const connus = new Set(['S'])
  const attendre = (m: string) => { if (mots[i++] !== m) throw new Error('attendu ' + m) }
  const choix = (): Noeud => {
    const test = rang(0)
    if (mots[i] !== '?') return test
    i++
    const oui = choix(); attendre(':'); const non = choix()
    return (e) => (vrai(test(e)) ? oui(e) : non(e))
  }
  const rang = (n: number): Noeud => {
    if (n === RANGS.length) return signe()
    let g = rang(n + 1)
    while (Object.hasOwn(RANGS[n], mots[i] ?? '')) {
      const op = RANGS[n][mots[i++]], a = g, b = rang(n + 1)
      g = (e) => op(a(e), b(e))
    }
    return g
  }
  const signe = (): Noeud => {
    if (mots[i] === '-') { i++; const a = signe(); return (e) => fois(a(e), -1) }
    if (mots[i] === '+') { i++; return signe() }
    if (mots[i] === '!') { i++; const a = signe(); return (e) => (vrai(a(e)) ? 0 : 1) }
    return partie()
  }
  const partie = (): Noeud => {
    let a = simple()
    while (mots[i] === '.' && /^[xyzw]$/.test(mots[i + 1] ?? '')) {
      const k = 'xyzw'.indexOf(mots[i + 1]), v = a
      i += 2
      a = (e) => { const x = v(e); return Array.isArray(x) ? x[k] ?? 0 : x }
    }
    return a
  }
  const simple = (): Noeud => {
    const m = mots[i++]
    if (m === undefined) throw new Error('fin')
    if (m === '(') { const a = choix(); attendre(')'); return a }
    if (/^[\d.]*\d/.test(m)) { const x = Number(m); if (!Number.isFinite(x)) throw new Error(m); return () => x }
    if (Object.hasOwn(FONCTIONS, m) && mots[i] === '(') {
      const [n, f] = FONCTIONS[m], args: Noeud[] = []
      i++
      while (mots[i] !== ')') { args.push(choix()); if (mots[i] !== ')') attendre(',') }
      i++
      if (args.length !== n && !(m.startsWith('float') && args.length > 0)) throw new Error(m)
      return (e) => f(...args.map((a) => a(e)))
    }
    if (!connus.has(m)) throw new Error('inconnu : ' + m)
    return (e) => e[m]
  }
  try {
    const lignes: [string, Noeud][] = []
    let fin: Noeud | null = null
    while (i < mots.length && !fin) {
      if (mots[i] === ';') { i++; continue }
      if (mots[i] === 'return') { i++; fin = choix(); break }
      const nom = mots[i++]
      if (!/^[A-Za-z_]\w*$/.test(nom) || Object.hasOwn(FONCTIONS, nom) || nom === 'S') throw new Error(nom)
      attendre('=')
      lignes.push([nom, choix()]); connus.add(nom); attendre(';')
    }
    while (mots[i] === ';') i++
    if (!fin || i < mots.length) return null
    const rendu = fin
    const f = (s: number): V => {
      const e: Env = { S: s }
      for (const [nom, n] of lignes) e[nom] = n(e)
      return rendu(e)
    }
    return [f(0.5)].flat().every(Number.isFinite) ? f : null
  } catch {
    return null
  }
}
