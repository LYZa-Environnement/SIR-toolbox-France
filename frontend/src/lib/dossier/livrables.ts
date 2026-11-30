/**
 * A campaign's deliverables in one click: the results table of each matrix
 * (groundwater, soils, soil gas given in µg/m³), formatted and compared to
 * the reference values as Résultats labo does, with the dossier's settings
 * (metals, reference level, titles, upgradient wells). The workbooks are
 * written to the dossier's exports/ folder.
 *
 * Runs in the browser.
 */

import type { Campagne, JeuDonnees, Matrice } from './donnees'
import type { ReglagesDossier } from './format'
import type { PointRef } from './association'
import { cleOuvrage, ouvrageDeEchantillon } from './controles'
import { pointDuJeu } from './ouvrage'

export interface ResultatLivrables {
  fichiers: string[]
  erreurs: string[]
  /** Matrices left aside, and why. */
  ecartes: string[]
}

const LIBELLES: Partial<Record<Matrice, string>> = { eau: 'eaux souterraines', sol: 'sols', gaz: 'gaz du sol', air: 'air intérieur' }

const nomPropre = (t: string) => t.replace(/[\\/:*?"<>|]/g, '-')

export async function preparerLivrables(campagne: Campagne, reglages: ReglagesDossier, lire: (j: JeuDonnees) => Promise<File | null>, ref: PointRef[] = []): Promise<ResultatLivrables> {
  const r: ResultatLivrables = { fichiers: [], erreurs: [], ecartes: [] }
  const [{ lireFeuilles }, { lireClasseur }, { fusionnerLectures }, { ordonnerCOHV }, { ajouterSommesCalculees }, { ordonnerParProfondeur }, guides, { qualifierAuto }, { positionsAuto }, { construireClasseur }, { copierExport }] =
    await Promise.all([
      import('../fichiers.ts'),
      import('../resultats/parse.ts'),
      import('../resultats/fusion.ts'),
      import('../resultats/cohv.ts'),
      import('../resultats/sommes.ts'),
      import('../resultats/expert/profondeur.ts'),
      import('../resultats/guides.ts'),
      import('../resultats/qualite.ts'),
      import('../resultats/expert/amontAval.ts'),
      import('../resultats/export.ts'),
      import('./session.ts'),
    ])
  const options = { metaux: reglages.metaux ?? 'sur site', repere: reglages.repere ?? 'r1' } as const
  for (const m of ['eau', 'sol', 'gaz', 'air'] as Matrice[]) {
    const jeux = campagne.jeux.filter((j) => j.type === 'labo' && j.matrice === m)
    if (!jeux.length) continue
    try {
      const lus: { nom: string; lecture: import('../resultats/parse.ts').Lecture; jeu: JeuDonnees }[] = []
      for (const j of jeux) {
        const f = await lire(j)
        if (!f) {
          r.erreurs.push(`${j.fichier} : introuvable dans ${j.source}.`)
          continue
        }
        const feuilles = await lireFeuilles(f)
        let lecture
        if (m === 'gaz' || m === 'air') {
          try {
            lecture = lireClasseur(feuilles, 'concentration')
          } catch {
            r.ecartes.push(`${j.fichier} : résultats en masse par support, à convertir en µg/m³ dans Résultats labo (durée et débit des prélèvements).`)
            continue
          }
        } else lecture = lireClasseur(feuilles, 'tout')
        lus.push({ nom: f.name, lecture, jeu: j })
      }
      if (!lus.length) continue
      const brute = lus.length > 1 ? fusionnerLectures(lus).lecture : lus[0].lecture
      const matriceGuide = m === 'eau' ? 'eau' : m === 'sol' ? 'sol' : 'air'
      const ordonnee = ordonnerCOHV(brute)
      const lecture = m === 'eau' ? ajouterSommesCalculees(ordonnee) : m === 'sol' ? ordonnerParProfondeur(ordonnee) : ordonnee
      const g: Record<string, { valeur: number; source: string } | null> = {}
      for (const c of ['CM', 'CC'] as const) for (const p of lecture.parametres[c]) g[p.cle] = guides.valeurGuideEn(matriceGuide, p, options, p.unite)
      const positions = m === 'eau' ? positionsAuto(lecture.points) : undefined
      if (positions && reglages.amont?.length) {
        const amont = new Set(reglages.amont.map(cleOuvrage))
        for (const p of lecture.points) {
          const point = lus.map((x) => pointDuJeu(x.jeu, p.nom, ref)).find(Boolean) ?? ouvrageDeEchantillon(p.nom)
          if (amont.has(cleOuvrage(point))) positions[p.nom] = 'amont'
        }
      }
      const libelle = LIBELLES[m]!
      const titre = `${reglages.prefixeTitre?.trim() || 'Tableau X -'} Résultats dans ${libelle.startsWith('air') ? "l'" : 'les '}${libelle} — ${campagne.libelle.toLowerCase()}`
      const wb = await construireClasseur(lecture, {
        libelleMatrice: libelle,
        conversion: false,
        titre,
        sousTitre: reglages.sousTitre?.trim() || campagne.libelle,
        unite: 'µg/m³',
        prelevements: {},
        guides: g,
        libelleGuide: matriceGuide === 'air' ? `Valeur repère ${options.repere.toUpperCase()}` : 'Valeur de comparaison',
        legende: guides.legendeGuides(matriceGuide, options),
        qualifications: qualifierAuto(lecture.points),
        seuilDoublon: m === 'sol' ? 50 : 30,
        positions,
        facteurAmontAval: 2,
      })
      const nom = nomPropre(`Résultats ${libelle} - ${campagne.libelle}.xlsx`)
      const buffer = await wb.xlsx.writeBuffer()
      await copierExport(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), nom)
      r.fichiers.push(nom)
    } catch (e) {
      r.erreurs.push(`${LIBELLES[m]} : ${(e as Error).message}`)
    }
  }
  return r
}
