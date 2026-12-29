/**
 * 2D affine matrices for the document model: parse a `transform` attribute into one, compose, apply, and tell whether it keeps
 * shapes (a rotation, a flip and a uniform scale). Pure numbers, no browser matrix.
 *
 * No DOM and no `window` here: this runs in Node (the headless engine) as well as in the browser.
 * @module model/matrix
 * @license MIT
 */

/** A full 2D matrix [a b c d e f]: x' = a x + c y + e, y' = b x + d y + f. */
export type Matrix6 = [number, number, number, number, number, number]

export const IDENTITY_MATRIX: Readonly<Matrix6> = [1, 0, 0, 1, 0, 0]

/** `m` applied after `n`. */
export const multiply = (m: Readonly<Matrix6>, n: Readonly<Matrix6>): Matrix6 => [
  m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]
]

/**
 * The numbers of an SVG number list, read as a browser reads them: white space or one comma between two numbers, or nothing
 * where the next one starts itself (`10-5`, `.5.5`, as minified files write them). `complete` is false when something else
 * is in the list; `values` then holds what came before it.
 */
export const scanNumbers = (list: string): { values: number[], complete: boolean } => {
  const number = /\s*[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/iy
  const comma = /\s*,/y
  const values: number[] = []
  const src = list.trim()
  let at = 0
  while (at < src.length) {
    comma.lastIndex = at
    number.lastIndex = values.length && comma.test(src) ? comma.lastIndex : at
    const hit = number.exec(src)
    const value = hit ? Number(hit[0]) : NaN
    if (!Number.isFinite(value)) return { values, complete: false }
    values.push(value)
    at = number.lastIndex
  }
  return { values, complete: true }
}

/** The terms of a transform attribute in the order written, or null when it does not parse. */
export const transformTerms = (transform: string | null | undefined): Array<{ name: string, values: number[] }> | null => {
  let rest = (transform ?? '').trim()
  const out: Array<{ name: string, values: number[] }> = []
  while (rest) {
    const term = /^(translate|scale|rotate|skewX|skewY|matrix)\s*\(([^)]*)\)[\s,]*/.exec(rest)
    if (!term) return null
    const { values, complete } = scanNumbers(term[2])
    if (!complete || !values.length) return null
    out.push({ name: term[1], values })
    rest = rest.slice(term[0].length)
  }
  return out
}

/** The matrix a transform attribute makes (`translate`, `scale`, `rotate`, `skewX`, `skewY`, `matrix`), or null if it does not parse. */
export const parseMatrix = (transform: string | null | undefined): Matrix6 | null => {
  const terms = transformTerms(transform)
  if (!terms) return null
  let out: Matrix6 = [1, 0, 0, 1, 0, 0]
  const rad = (deg: number): number => deg * Math.PI / 180
  for (const { name, values: v } of terms) {
    let m: Matrix6
    switch (name) {
      case 'translate': m = [1, 0, 0, 1, v[0], v[1] ?? 0]; break
      case 'scale': m = [v[0], 0, 0, v[1] ?? v[0], 0, 0]; break
      case 'rotate': {
        const c = Math.cos(rad(v[0]))
        const sn = Math.sin(rad(v[0]))
        const [cx, cy] = [v[1] ?? 0, v[2] ?? 0]
        m = [c, sn, -sn, c, cx - c * cx + sn * cy, cy - sn * cx - c * cy]
        break
      }
      case 'skewX': m = [1, 0, Math.tan(rad(v[0])), 1, 0, 0]; break
      case 'skewY': m = [1, Math.tan(rad(v[0])), 0, 1, 0, 0]; break
      default:
        if (v.length !== 6) return null
        m = v as Matrix6
    }
    out = multiply(out, m)
  }
  return out
}

/** The inverse of `m`, or null when it flattens (no inverse). */
export const invert = ([a, b, c, d, e, f]: Readonly<Matrix6>): Matrix6 | null => {
  const det = a * d - b * c
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det]
}

export const isIdentityMatrix = (m: Readonly<Matrix6>): boolean => m.every((v, i) => v === IDENTITY_MATRIX[i])

export const applyToPoint = (m: Readonly<Matrix6>, p: readonly [number, number]): [number, number] =>
  [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]]

/**
 * The factor `m` scales lengths by when it keeps shapes (a rotation, optionally flipped, and a uniform scale), else undefined.
 * Only then does a stroke's width transform like the geometry: a skew or an uneven scale turns it into an uneven band.
 */
export const similarityScale = (m: Readonly<Matrix6>): number | undefined => {
  const [a, b, c, d] = m
  const s2 = a * a + b * b
  const tol = 1e-9 * Math.max(1, s2)
  if (s2 <= 0 || Math.abs(c * c + d * d - s2) > tol || Math.abs(a * c + b * d) > tol) return undefined
  return Math.sqrt(s2)
}
