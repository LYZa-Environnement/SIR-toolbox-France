/**
 * What the dossier's data says about itself, checked as files arrive:
 * wells named in the reports but missing from the investigation points,
 * names matched to a point although written differently, units changing
 * from one campaign to the next, the same file dropped twice. Mistakes are
 * caught when the files arrive, not when the report is written.
 *
 * Pure: takes the datasets and the dossier's points.
 */

import { aDesEchantillons, FAMILLES_ATTENDUES, LIBELLES_FAMILLE, pointDe, type PointRef } from './association'
import { LIBELLES_MATRICE, libelleCampagne, type JeuDonnees, type Matrice } from './donnees'

/** Well name as written across files: "PZ 01", "pz-1" and "Pz1" are one (as in points.ts). */
export function cleOuvrage(nom: string): string {
  return nom
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[\s_.\-/]+/g, '')
    .replace(/(\D)0+(\d)/g, '$1$2')
}

/** The well a sample belongs to: "S3 (0,5-1 m)" → "S3", "PZ1-B" stays "PZ1-B". */
export const ouvrageDeEchantillon = (nom: string) => nom.replace(/\s*[([].*$/, '').trim()

export type TypeControle = 'inconnu' | 'rapproche' | 'famille' | 'unites' | 'doublon'

export interface Controle {
  type: TypeControle
  /** One sentence for the reader. */
  message: string
  jeux: string[]
  /** The sample (or well name) concerned, for the inconnus, rapprochés and familles. */
  ouvrage?: string
  /** Point a sample was matched to. */
  point?: string
  /** Inconnus: the dossier's points it most likely belongs to, best first. */
  suggestions?: string[]
  /** Matrix of the samples concerned, to offer the right kind of points. */
  matrice?: Matrice | null
}

/** Distance between two names (edits), to suggest a point for an unknown sample. */
function distance(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    let prec = d[0]
    d[0] = i
    for (let j = 1; j <= b.length; j++) {
      const t = d[j]
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prec + (a[i - 1] === b[j - 1] ? 0 : 1))
      prec = t
    }
  }
  return d[b.length]
}

/** Points an unknown sample may belong to: close names, of the kind its matrix calls for first. */
export function suggerer(echantillon: string, matrice: Matrice | null, ref: PointRef[], n = 3): string[] {
  const cle = cleOuvrage(ouvrageDeEchantillon(echantillon).split(/\s+/)[0] ?? echantillon)
  const attendues = matrice ? FAMILLES_ATTENDUES[matrice] : []
  return ref
    .map((p) => {
      const k = cleOuvrage(p.nom)
      const prefixe = cle.startsWith(k) || k.startsWith(cle) ? -1 : 0
      return { p, score: distance(cle, k) + prefixe + (attendues.length && !attendues.includes(p.famille) ? 2 : 0) }
    })
    .filter((x) => x.score <= Math.max(2, Math.ceil(cle.length / 2)))
    .sort((a, b) => a.score - b.score || a.p.nom.localeCompare(b.p.nom, 'fr', { numeric: true }))
    .slice(0, n)
    .map((x) => x.p.nom)
}

export function controler(jeux: JeuDonnees[], ref: PointRef[], place: Map<string, string | null>): Controle[] {
  const controles: Controle[] = []
  // 1. Samples: matched to a point, of the expected kind, or unknown.
  if (ref.length) {
    const familles = new Map(ref.map((p) => [p.nom, p.famille]))
    const inconnus = new Map<string, { jeux: Set<string>; matrice: Matrice | null }>()
    const rapproches = new Map<string, { point: string; jeux: Set<string> }>()
    const autresFamilles = new Map<string, { point: string; jeux: Set<string>; matrice: Matrice | null }>()
    for (const j of jeux) {
      if (!aDesEchantillons(j)) continue
      for (const echantillon of j.ouvrages) {
        const choisi = j.associations?.[echantillon]
        if (choisi === '') continue
        const point = pointDe(j, echantillon, ref)
        if (!point) {
          if (!inconnus.has(echantillon)) inconnus.set(echantillon, { jeux: new Set(), matrice: j.matrice })
          inconnus.get(echantillon)!.jeux.add(j.id)
          continue
        }
        const famille = familles.get(point) ?? 'autre'
        if (choisi === undefined && j.matrice && famille !== 'autre' && !FAMILLES_ATTENDUES[j.matrice].includes(famille)) {
          const k = `${echantillon}→${point}`
          if (!autresFamilles.has(k)) autresFamilles.set(k, { point, jeux: new Set(), matrice: j.matrice })
          autresFamilles.get(k)!.jeux.add(j.id)
        } else if (ouvrageDeEchantillon(echantillon) !== point) {
          const k = `${echantillon}→${point}`
          if (!rapproches.has(k)) rapproches.set(k, { point, jeux: new Set() })
          rapproches.get(k)!.jeux.add(j.id)
        }
      }
    }
    for (const [echantillon, r] of inconnus)
      controles.push({
        type: 'inconnu',
        ouvrage: echantillon,
        jeux: [...r.jeux],
        matrice: r.matrice,
        suggestions: suggerer(echantillon, r.matrice, ref),
        message: `« ${echantillon} » ne contient le nom d'aucun point du dossier : à associer à un ouvrage existant, ou à laisser sans point (blanc, doublon) ?`,
      })
    for (const [k, r] of autresFamilles) {
      const echantillon = k.split('→')[0]
      controles.push({
        type: 'famille',
        ouvrage: echantillon,
        point: r.point,
        jeux: [...r.jeux],
        matrice: r.matrice,
        suggestions: suggerer(echantillon, r.matrice, ref).filter((x) => x !== r.point),
        message: `« ${echantillon} » (${r.matrice ? LIBELLES_MATRICE[r.matrice].toLowerCase() : 'échantillon'}) associé à ${r.point}, un ${LIBELLES_FAMILLE[familles.get(r.point) ?? 'autre'] ?? 'point'} : est-ce le bon point ?`,
      })
    }
    for (const [k, r] of rapproches) {
      const echantillon = k.split('→')[0]
      controles.push({ type: 'rapproche', ouvrage: echantillon, point: r.point, jeux: [...r.jeux], message: `« ${echantillon} » associé à ${r.point}.` })
    }
  }
  // 2. Units of a matrix changing from one campaign to the next (nothing in common).
  const parMatrice = new Map<Matrice, Map<string, { unites: Set<string>; jeux: string[] }>>()
  for (const j of jeux) {
    if (j.type !== 'labo' || !j.matrice || !j.unites.length) continue
    const c = place.get(j.id)
    if (!c) continue
    if (!parMatrice.has(j.matrice)) parMatrice.set(j.matrice, new Map())
    const m = parMatrice.get(j.matrice)!
    if (!m.has(c)) m.set(c, { unites: new Set(), jeux: [] })
    const e = m.get(c)!
    for (const u of j.unites) e.unites.add(u.replace(/\s+/g, '').toLowerCase())
    e.jeux.push(j.id)
  }
  for (const [matrice, campagnes] of parMatrice) {
    const liste = [...campagnes.entries()].sort((a, b) => a[0].localeCompare(b[0]))
    for (let i = 1; i < liste.length; i++) {
      const [ca, a] = liste[i - 1]
      const [cb, b] = liste[i]
      if ([...b.unites].some((u) => a.unites.has(u))) continue
      controles.push({
        type: 'unites',
        jeux: [...a.jeux, ...b.jeux],
        message: `${LIBELLES_MATRICE[matrice]} : les unités changent entre ${libelleCampagne(ca).toLowerCase()} (${[...a.unites].join(', ')}) et ${libelleCampagne(cb).toLowerCase()} (${[...b.unites].join(', ')}) — autre laboratoire ? Vérifiez avant de comparer.`,
      })
    }
  }
  // 3. The same file under two names: same size, type, matrix and date.
  const signes = new Map<string, JeuDonnees[]>()
  for (const j of jeux) {
    const k = `${j.taille}|${j.type}|${j.matrice}|${j.date}|${j.ouvrages.length}`
    if (!signes.has(k)) signes.set(k, [])
    signes.get(k)!.push(j)
  }
  for (const liste of signes.values()) {
    if (liste.length < 2) continue
    controles.push({ type: 'doublon', jeux: liste.map((j) => j.id), message: `Même fichier déposé ${liste.length} fois ? ${liste.map((j) => `« ${j.fichier} »`).join(' et ')} ont la même taille, le même contenu reconnu et la même date.` })
  }
  return controles
}
