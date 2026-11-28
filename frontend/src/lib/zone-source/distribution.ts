/**
 * Distribution of the concentrations, first step of the methodology
 * (méthodologie nationale de gestion des sites et sols pollués, avril 2017,
 * § 3.2.1.b): the cumulative frequency of the analyses against the
 * concentrations, its breaks of slope separating ranges of concentrations.
 *
 * The breaks are looked for on the log-normal probability plot (normal
 * quantile of the plotting position against log10 of the concentration):
 * one log-normal population draws a straight line there, a mixture of
 * populations a broken one (Sinclair, A.J., 1974, Selection of threshold
 * values in geochemical data using probability graphs, Journal of
 * Geochemical Exploration 3, 129–149). Two- and three-segment least-squares
 * fits are tried over every breakpoint; the three-segment one is kept when
 * the Bayesian information criterion prefers it. The breaks are
 * proposals, as the methodology says: they do not by themselves make a
 * cut-off. Pure.
 */

export interface Percentile {
  p: number
  valeur: number
}

export interface Distribution {
  /** Values sorted ascending, with their cumulative frequency (%). */
  points: { valeur: number; frequence: number; inferieur: boolean }[]
  n: number
  quantifies: number
  min: number
  max: number
  moyenne: number
  percentiles: Percentile[]
  /** Breaks of slope, ascending, rounded to a readable value. */
  ruptures: number[]
}

/** Inverse of the standard normal distribution (Acklam's rational approximation, |ε| < 1.2e-9). */
export function quantileNormal(p: number): number {
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239]
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572]
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783]
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416]
  const bas = 0.02425
  if (p <= 0 || p >= 1) return p <= 0 ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY
  if (p < bas) {
    const q = Math.sqrt(-2 * Math.log(p))
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
  }
  if (p > 1 - bas) {
    const q = Math.sqrt(-2 * Math.log(1 - p))
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1)
  }
  const q = p - 0.5
  const r = q * q
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1)
}

/** Percentile by linear interpolation between order statistics (type 7, as a spreadsheet's PERCENTILE). */
export function percentile(tries: number[], p: number): number {
  if (!tries.length) return Number.NaN
  const h = (tries.length - 1) * p
  const i = Math.floor(h)
  return i + 1 < tries.length ? tries[i] + (h - i) * (tries[i + 1] - tries[i]) : tries[i]
}

/** A readable value close to x: 1, 1.5, 2, 2.5, 3, 4, 5, 6, 7, 8 times a power of ten. */
export function arrondiLisible(x: number): number {
  if (!(x > 0) || !Number.isFinite(x)) return x
  const e = Math.floor(Math.log10(x))
  const m = x / 10 ** e
  const pas = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 7, 8, 10]
  let meilleur = pas[0]
  for (const s of pas) if (Math.abs(Math.log(s / m)) < Math.abs(Math.log(meilleur / m))) meilleur = s
  return Number((meilleur * 10 ** e).toPrecision(3))
}

/** Least-squares lines of y on x over any range [i, j), from prefix sums: residual sum of squares in O(1). */
function sommesCumulees(x: number[], y: number[]): (i: number, j: number) => number {
  const n = x.length
  const S = [new Float64Array(n + 1), new Float64Array(n + 1), new Float64Array(n + 1), new Float64Array(n + 1), new Float64Array(n + 1)]
  for (let k = 0; k < n; k++) {
    S[0][k + 1] = S[0][k] + x[k]
    S[1][k + 1] = S[1][k] + y[k]
    S[2][k + 1] = S[2][k] + x[k] * x[k]
    S[3][k + 1] = S[3][k] + x[k] * y[k]
    S[4][k + 1] = S[4][k] + y[k] * y[k]
  }
  return (i, j) => {
    const m = j - i
    if (m < 2) return 0
    const [sx, sy, sxx, sxy, syy] = S.map((s) => s[j] - s[i])
    const vx = sxx - (sx * sx) / m
    const vy = syy - (sy * sy) / m
    const cxy = sxy - (sx * sy) / m
    return vx > 1e-12 ? Math.max(0, vy - (cxy * cxy) / vx) : Math.max(0, vy)
  }
}

/**
 * Breaks of the log-normal probability plot: indices where the segments
 * meet (each segment four points at least), with the fit kept.
 */
export function ruptures(valeurs: number[]): number[] {
  const v = valeurs.filter((x) => x > 0).sort((a, b) => a - b)
  const n = v.length
  if (n < 8) return []
  // x: normal quantile of the plotting position (Hazen); y: log10 of the concentration.
  const x = v.map((_, i) => quantileNormal((i + 0.5) / n))
  const y = v.map((c) => Math.log10(c))
  const ssr = sommesCumulees(x, y)
  const min = 4
  const bic = (rss: number, k: number) => n * Math.log(Math.max(rss, 1e-12) / n) + k * Math.log(n)
  const un = ssr(0, n)
  let deux = { rss: Number.POSITIVE_INFINITY, i: -1 }
  for (let i = min; i <= n - min; i++) {
    const r = ssr(0, i) + ssr(i, n)
    if (r < deux.rss) deux = { rss: r, i }
  }
  let trois = { rss: Number.POSITIVE_INFINITY, i: -1, j: -1 }
  for (let i = min; i <= n - 2 * min; i++)
    for (let j = i + min; j <= n - min; j++) {
      const r = ssr(0, i) + ssr(i, j) + ssr(j, n)
      if (r < trois.rss) trois = { rss: r, i, j }
    }
  // A segment is a line (2 parameters); each break adds its position.
  const b1 = bic(un, 2)
  const b2 = deux.i > 0 ? bic(deux.rss, 5) : Number.POSITIVE_INFINITY
  const b3 = trois.i > 0 ? bic(trois.rss, 8) : Number.POSITIVE_INFINITY
  // Between two neighbours, the break value is their geometric mean.
  const coupure = (i: number) => Math.sqrt(v[i - 1] * v[i])
  if (b3 < b2 && b3 < b1 - 2) return [coupure(trois.i), coupure(trois.j)]
  if (b2 < b1 - 2) return [coupure(deux.i)]
  return []
}

/**
 * The distribution of the analyses. `valeurs`: one per analysis, the value
 * used for a result under the LQ already substituted.
 */
export function distribution(valeurs: { valeur: number; inferieur: boolean }[]): Distribution | null {
  const tries = [...valeurs].filter((v) => Number.isFinite(v.valeur)).sort((a, b) => a.valeur - b.valeur)
  const n = tries.length
  if (!n) return null
  const nombres = tries.map((t) => t.valeur)
  const quantifies = tries.filter((t) => !t.inferieur)
  // Breaks among the quantified results when they are enough: the LQs make a step of their own.
  const base = quantifies.length >= 8 ? quantifies.map((t) => t.valeur) : nombres
  return {
    points: tries.map((t, i) => ({ valeur: t.valeur, frequence: (100 * (i + 1)) / n, inferieur: t.inferieur })),
    n,
    quantifies: quantifies.length,
    min: nombres[0],
    max: nombres[n - 1],
    moyenne: nombres.reduce((a, b) => a + b, 0) / n,
    percentiles: [0.5, 0.75, 0.9, 0.95].map((p) => ({ p, valeur: percentile(nombres, p) })),
    ruptures: [...new Set(ruptures(base).map(arrondiLisible))],
  }
}

/**
 * Default bounds of the concentration ranges for the mass balance: a 1–2–5
 * series from the lowest to the highest value, with the breaks and the
 * reference values given (the ISDI criterion of the indicator…).
 */
export function bornesParDefaut(min: number, max: number, reperes: number[] = []): number[] {
  if (!(max > 0)) return [0]
  const bas = Math.max(min > 0 ? min : max / 1e4, max / 1e5)
  const bornes = new Set<number>([0])
  for (let e = Math.floor(Math.log10(bas)); e <= Math.ceil(Math.log10(max)); e++)
    for (const m of [1, 2, 5]) {
      const b = Number((m * 10 ** e).toPrecision(3))
      if (b > bas && b < max) bornes.add(b)
    }
  for (const r of reperes) if (r > 0 && r < max) bornes.add(Number(r.toPrecision(3)))
  return [...bornes].sort((a, b) => a - b)
}
