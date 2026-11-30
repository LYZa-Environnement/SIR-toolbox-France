/**
 * What the dossier's data says about itself, checked as files arrive:
 * wells named in the reports but missing from the investigation points,
 * names matched to a point although written differently, units changing
 * from one campaign to the next, the same file dropped twice. Mistakes are
 * caught when the files arrive, not when the report is written.
 *
 * Pure: takes the datasets and the dossier's points.
 */

import { aDesEchantillons, FAMILLES_ATTENDUES, LIBELLES_FAMILLE, pointDe, profondeurDe, suffixeApres, type PointRef } from './association'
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

export type TypeControle = 'inconnu' | 'suffixe' | 'associe' | 'sans-ouvrage' | 'famille' | 'unites' | 'doublon'

/**
 * One finding on the dossier's data. Words: a **sample** (échantillon) comes
 * from a lab report; a **well or sampling point** (ouvrage, point de
 * prélèvement) is a thing on the site — piezometer, borehole, soil gas
 * probe, indoor air point.
 */
export interface Controle {
  type: TypeControle
  /** One sentence for the reader. */
  message: string
  jeux: string[]
  /** The lab sample concerned (inconnu, associe, sans-ouvrage, famille). */
  echantillon?: string
  /** The well or sampling point the sample is matched to. */
  ouvrage?: string
  /** suffixe: the letter after the well's name ("D" of "MW2D"). */
  suffixe?: string
  /** associe: matched by the tool, or chosen by the user. */
  origine?: 'auto' | 'choisi'
  /** Wells or sampling points the sample most likely belongs to, best first. */
  suggestions?: string[]
  /** Matrix of the samples concerned, to offer the right kind of well or sampling point. */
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
  // 1. Lab samples: matched to a well or sampling point, of the expected kind, or not.
  if (ref.length) {
    const familles = new Map(ref.map((p) => [p.nom, p.famille]))
    type Groupe = { jeux: Set<string>; matrice: Matrice | null; ouvrage?: string; origine?: 'auto' | 'choisi'; suffixe?: string }
    const groupes = { inconnu: new Map<string, Groupe>(), suffixe: new Map<string, Groupe>(), associe: new Map<string, Groupe>(), sans: new Map<string, Groupe>(), famille: new Map<string, Groupe>() }
    const noter = (m: Map<string, Groupe>, cle: string, j: JeuDonnees, g: Omit<Groupe, 'jeux'>) => {
      if (!m.has(cle)) m.set(cle, { jeux: new Set(), ...g })
      m.get(cle)!.jeux.add(j.id)
    }
    for (const j of jeux) {
      if (!aDesEchantillons(j)) continue
      for (const echantillon of j.ouvrages) {
        const choisi = j.associations?.[echantillon]
        if (choisi === '') {
          noter(groupes.sans, echantillon, j, { matrice: j.matrice })
          continue
        }
        const ouvrage = pointDe(j, echantillon, ref)
        if (!ouvrage) {
          noter(groupes.inconnu, echantillon, j, { matrice: j.matrice })
          continue
        }
        const famille = familles.get(ouvrage) ?? 'autre'
        const k = `${echantillon}→${ouvrage}`
        const suffixe = choisi === undefined ? suffixeApres(echantillon, ouvrage) : undefined
        if (suffixe) noter(groupes.suffixe, k, j, { matrice: j.matrice, ouvrage, suffixe })
        else if (choisi === undefined && j.matrice && famille !== 'autre' && !FAMILLES_ATTENDUES[j.matrice].includes(famille)) noter(groupes.famille, k, j, { matrice: j.matrice, ouvrage })
        // Every match is listed (to come back to it), but a sample named exactly as its well needs no word.
        // A name that is the well's and a depth ("MW1 (0,5-1)", "MW1 0.5-1.0 m") needs no word either.
        else if (choisi !== undefined || (ouvrageDeEchantillon(echantillon) !== ouvrage && profondeurDe(echantillon, ouvrage)?.reste !== '')) noter(groupes.associe, k, j, { matrice: j.matrice, ouvrage, origine: choisi !== undefined ? 'choisi' : 'auto' })
      }
    }
    const nomDe = (cle: string) => cle.split('→')[0]
    for (const [echantillon, g] of groupes.inconnu)
      controles.push({
        type: 'inconnu',
        echantillon,
        jeux: [...g.jeux],
        matrice: g.matrice,
        suggestions: suggerer(echantillon, g.matrice, ref),
        message: `L'échantillon « ${echantillon} » ne contient le nom d'aucun ouvrage ni point de prélèvement du dossier : à associer à un ouvrage existant, ou à laisser sans ouvrage (blanc, doublon) ?`,
      })
    for (const [k, g] of groupes.suffixe) {
      const echantillon = nomDe(k)
      controles.push({
        type: 'suffixe',
        echantillon,
        ouvrage: g.ouvrage,
        suffixe: g.suffixe,
        jeux: [...g.jeux],
        matrice: g.matrice,
        suggestions: suggerer(echantillon, g.matrice, ref).filter((x) => x !== g.ouvrage),
        message: `L'échantillon « ${echantillon} » est associé à ${g.ouvrage}, mais « ${g.suffixe} » après le nom peut désigner un autre ouvrage (${g.ouvrage}${g.suffixe}, profond ou superficiel par exemple) ou un doublon : à confirmer.`,
      })
    }
    for (const [k, g] of groupes.famille) {
      const echantillon = nomDe(k)
      controles.push({
        type: 'famille',
        echantillon,
        ouvrage: g.ouvrage,
        jeux: [...g.jeux],
        matrice: g.matrice,
        suggestions: suggerer(echantillon, g.matrice, ref).filter((x) => x !== g.ouvrage),
        message: `L'échantillon « ${echantillon} » (${g.matrice ? LIBELLES_MATRICE[g.matrice].toLowerCase() : 'laboratoire'}) est associé à ${g.ouvrage}, un ${LIBELLES_FAMILLE[familles.get(g.ouvrage!) ?? 'autre'] ?? 'ouvrage'} : est-ce le bon ouvrage ?`,
      })
    }
    for (const [k, g] of groupes.associe) {
      const echantillon = nomDe(k)
      controles.push({ type: 'associe', echantillon, ouvrage: g.ouvrage, origine: g.origine, matrice: g.matrice, jeux: [...g.jeux], message: `Échantillon « ${echantillon} » associé à ${g.ouvrage}.` })
    }
    for (const [echantillon, g] of groupes.sans)
      controles.push({ type: 'sans-ouvrage', echantillon, matrice: g.matrice, jeux: [...g.jeux], suggestions: suggerer(echantillon, g.matrice, ref), message: `Échantillon « ${echantillon} » laissé sans ouvrage.` })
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
