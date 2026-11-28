/**
 * Water samples attached, in the model, to an existing well that has
 * coordinates: a lab report names « PZ1 bis » or « Pz-01 (juin) » what the
 * logs call PZ01, or a sample was taken in a well of the dossier's
 * investigation points that no file names alike. The link is made on the
 * well of the monitoring (its key, the samples it gathers) and passed to
 * the Suivi temporel's own attachments (`Corrections.rattachements`,
 * sample-name key → well key) before the monitoring is put together: the
 * results and the water levels of the samples follow, and the well takes
 * the coordinates, elevations and log of the one it is attached to.
 */

import type { Modele } from './modele.ts'

export interface LienEau {
  /** Key of the well of the monitoring, as the model met it. */
  de: string
  /** Its name (samples gathered), to show the link once the well is merged. */
  nom: string
  /** Key of the point it is attached to. */
  vers: string
}

/**
 * The Suivi temporel's attachments with the model's on top: a sample the
 * Suivi temporel already sends to a well attached here goes on to the
 * point; a well attached here by its own key catches the samples named
 * after it.
 */
export function composerRattachements(suivi: Record<string, string>, liens: LienEau[]): Record<string, string> {
  if (!liens.length) return suivi
  const vers = new Map(liens.filter((l) => l.de !== l.vers).map((l) => [l.de, l.vers]))
  // A well attached to one attached in turn goes to the last (a loop stops where it closes).
  const fin = (k: string) => {
    const vus = new Set([k])
    let c = k
    while (vers.has(c) && !vus.has(vers.get(c)!)) {
      c = vers.get(c)!
      vus.add(c)
    }
    return c
  }
  const r: Record<string, string> = {}
  for (const [k, v] of Object.entries(suivi)) r[k] = fin(v)
  for (const de of vers.keys()) if (!(de in suivi)) r[de] = fin(de)
  return r
}

export interface Candidat {
  cle: string
  nom: string
  /** A point of the model with coordinates, or an investigation point of the dossier the model does not hold. */
  origine: 'modele' | 'dossier'
  /** What the point is: log, monitored well, investigation point. */
  detail: string
}

/** Points with coordinates a water sample can be attached to: those of the model, then the dossier's other investigation points. */
export function candidatsRattachement(m: Pick<Modele, 'points'>, pointsDossier: { cle: string; nom: string }[]): Candidat[] {
  const liste: Candidat[] = m.points
    .filter((p) => p.place)
    .map((p) => ({
      cle: p.cle,
      nom: p.nom,
      origine: 'modele' as const,
      detail: [p.forage?.lithologie.length ? 'log' : p.forage ? 'forage' : '', p.ouvrage ? 'ouvrage suivi' : ''].filter(Boolean).join(', ') || 'point placé',
    }))
  const vus = new Set(m.points.map((p) => p.cle))
  for (const p of pointsDossier) {
    if (vus.has(p.cle)) continue
    vus.add(p.cle)
    liste.push({ cle: p.cle, nom: p.nom, origine: 'dossier', detail: 'point d’investigation du dossier' })
  }
  return liste.sort((a, b) => a.nom.localeCompare(b.nom, 'fr', { numeric: true }))
}

/** Edit distance between two keys (small strings: the plain dynamic programme). */
function distance(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    let diag = d[0]
    d[0] = i
    for (let j = 1; j <= b.length; j++) {
      const haut = d[j]
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1))
      diag = haut
    }
  }
  return d[b.length]
}

/**
 * The point a well of the monitoring most likely is: one whose key starts
 * the well's and is followed by something other than a digit (« PZ1BIS »,
 * « PZ1JUIN » → PZ1; « PZ12 » is not PZ1), else one key at a single edit
 * (« PZ1 » and « PZ1' », « P1 » for « PZ1 » is not proposed under three
 * characters). Null when nothing, or more than one point, fits.
 */
export function suggererRattachement(cle: string, candidats: Candidat[]): Candidat | null {
  const autres = candidats.filter((c) => c.cle !== cle)
  const prefixes = autres.filter((c) => c.cle.length >= 2 && cle.length > c.cle.length && cle.startsWith(c.cle) && !/\d/.test(cle[c.cle.length]) && /\d$/.test(c.cle))
  if (prefixes.length) return prefixes.sort((a, b) => b.cle.length - a.cle.length)[0]
  if (cle.length < 3) return null
  const proches = autres.filter((c) => c.cle.length >= 3 && distance(c.cle, cle) === 1 && c.cle.replace(/\D/g, '') === cle.replace(/\D/g, ''))
  return proches.length === 1 ? proches[0] : null
}
