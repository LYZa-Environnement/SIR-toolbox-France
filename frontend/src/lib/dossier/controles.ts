/**
 * What the dossier's data says about itself, checked as files arrive:
 * wells named in the reports but missing from the investigation points,
 * names matched to a point although written differently, units changing
 * from one campaign to the next, the same file dropped twice. Mistakes are
 * caught when the files arrive, not when the report is written.
 *
 * Pure: takes the datasets and the dossier's points.
 */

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

export type TypeControle = 'inconnu' | 'rapproche' | 'unites' | 'doublon'

export interface Controle {
  type: TypeControle
  /** One sentence for the reader. */
  message: string
  jeux: string[]
  /** The well concerned, for the inconnus and rapprochés. */
  ouvrage?: string
  /** Point name a well was matched to. */
  point?: string
}

/** Types whose names are wells, boreholes or probes (not lab sample ids of a treatment plant). */
const AVEC_OUVRAGES = new Set(['labo', 'fiches', 'historique', 'logs'])

export function controler(jeux: JeuDonnees[], points: { nom: string }[], place: Map<string, string | null>): Controle[] {
  const controles: Controle[] = []
  // 1. Wells: matched to a point, or unknown.
  if (points.length) {
    const parCle = new Map(points.map((p) => [cleOuvrage(p.nom), p.nom]))
    const inconnus = new Map<string, Set<string>>()
    const rapproches = new Map<string, { point: string; jeux: Set<string> }>()
    for (const j of jeux) {
      if (!AVEC_OUVRAGES.has(j.type) || j.matrice === 'rejet') continue
      for (const brut of j.ouvrages) {
        const nom = ouvrageDeEchantillon(brut)
        if (!nom) continue
        const point = parCle.get(cleOuvrage(nom))
        if (!point) {
          if (!inconnus.has(nom)) inconnus.set(nom, new Set())
          inconnus.get(nom)!.add(j.id)
        } else if (point !== nom) {
          const k = `${nom}→${point}`
          if (!rapproches.has(k)) rapproches.set(k, { point, jeux: new Set() })
          rapproches.get(k)!.jeux.add(j.id)
        }
      }
    }
    // A name met with several spellings is one well: reported once.
    const vus = new Set<string>()
    for (const [nom, ids] of inconnus) {
      const k = cleOuvrage(nom)
      if (vus.has(k)) continue
      vus.add(k)
      controles.push({ type: 'inconnu', ouvrage: nom, jeux: [...ids], message: `${nom} n'est pas dans les points d'investigation du dossier : nouvel ouvrage, ou nom mal écrit ?` })
    }
    for (const [k, r] of rapproches) {
      const nom = k.split('→')[0]
      controles.push({ type: 'rapproche', ouvrage: nom, point: r.point, jeux: [...r.jeux], message: `« ${nom} » rapproché du point ${r.point}.` })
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
