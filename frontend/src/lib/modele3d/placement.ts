/**
 * Lab samples put on their wells and boreholes before the model is built:
 * a sample is shown on the well it belongs to ("PZ3-HE 980CW" on PZ3), never
 * as a point of its own with no coordinates. Whatever the source — the
 * dossier's data (with the matches corrected by the user), a file dropped
 * in the tool, a former tool's file.
 *
 * - Groundwater and soil gas: the sample takes its well's name. Two samples
 *   of one well in one report (a duplicate, a second depth, "MW2-D"
 *   confirmed on MW2): the one named as the well, else the first, is kept;
 *   the others are set aside and listed.
 * - Soils: "well (depth)" — "MW1 0.5-1.0 m" becomes "MW1 (0,5-1)" — so
 *   that each depth finds its place on the borehole.
 * - Samples left without a well (blanks) or matching none are set aside
 *   and listed, not drawn as wells.
 *
 * Pure.
 */

import { associer, nomAvecProfondeur, profondeurDe, type PointRef } from '../dossier/association.ts'
import { cleCompose } from '../resultats/campagnes.ts'
import type { Lecture } from '../resultats/parse.ts'
import type { NiveauPrelevement } from '../suivi/modele.ts'
import type { Placement, Source } from './types.ts'

export type { Placement }

export type { MatriceModele } from './types.ts'
import type { MatriceModele } from './types.ts'

/** Where a sample goes: a well, set aside (and why), or left as it is (nothing to match it with). */
export type Place = { ouvrage: string } | { ecarte: string } | null

export type Placer = (echantillon: string, matrice: MatriceModele) => Place

interface Bilan {
  ecartes: string[]
  /** Samples of another depth of a well, kept for the plume in depth only. */
  niveaux: string[]
  journal: Placement[]
}

function sansEchantillons(lecture: Lecture, retires: Set<string>): Lecture {
  if (!retires.size) return lecture
  const valeurs = { CM: {}, CC: {} } as Lecture['valeurs']
  for (const c of ['CM', 'CC'] as const) for (const [n, v] of Object.entries(lecture.valeurs[c] ?? {})) if (!retires.has(n)) valeurs[c][n] = v
  return { ...lecture, points: lecture.points.filter((p) => !retires.has(p.nom)), valeurs }
}

function renommer(lecture: Lecture, noms: Map<string, string>): Lecture {
  if (!noms.size) return lecture
  const nom = (n: string) => noms.get(n) ?? n
  const valeurs = { CM: {}, CC: {} } as Lecture['valeurs']
  for (const c of ['CM', 'CC'] as const) for (const [n, v] of Object.entries(lecture.valeurs[c] ?? {})) valeurs[c][nom(n)] = v
  return { ...lecture, points: lecture.points.map((p) => ({ ...p, nom: nom(p.nom) })), valeurs }
}

interface Profondeurs {
  /** Depth of the kept sample of each well, by well name. */
  parOuvrage: Record<string, { haut: number; bas: number }>
  /** Other depths of a well, set aside from the monitoring but kept for the plume in depth. */
  niveaux: NiveauPrelevement[]
}

/** One sample per well in a report: the one named as the well first, then the lab's order. */
function surLesOuvrages(lecture: Lecture, fichier: string, placer: Placer, matrice: MatriceModele, bilan: Bilan, profondeurs?: Profondeurs): Lecture {
  const noter = (echantillon: string, ouvrage: string | null, statut: Placement['statut'], motif?: string) => bilan.journal.push({ fichier, matrice, echantillon, ouvrage, statut, ...(motif ? { motif } : {}) })
  const noms = new Map<string, string>()
  const retires = new Set<string>()
  const pris = new Map<string, string>()
  const places = lecture.points.map((p) => ({ nom: p.nom, place: placer(p.nom, matrice) }))
  const ordre = [...places].sort((a, b) => {
    const exact = (x: typeof a) => (x.place && 'ouvrage' in x.place && x.place.ouvrage === x.nom ? 0 : 1)
    return exact(a) - exact(b)
  })
  for (const { nom, place } of ordre) {
    if (!place) {
      noter(nom, null, 'tel-quel', 'aucun ouvrage connu pour le rattacher : gardé sous son nom')
      continue
    }
    if ('ecarte' in place) {
      retires.add(nom)
      bilan.ecartes.push(`${nom} (${place.ecarte})`)
      noter(nom, null, 'ecarte', place.ecarte)
      continue
    }
    const prof = profondeurs ? profondeurDe(nom, place.ouvrage) : null
    const deja = pris.get(place.ouvrage)
    if (deja !== undefined) {
      retires.add(nom)
      // Another depth of a well sampled at several levels: kept for the plume in depth.
      const autre = profondeurs?.parOuvrage[place.ouvrage]
      if (profondeurs && prof && (!autre || autre.haut !== prof.haut || autre.bas !== prof.bas)) {
        const valeurs: NiveauPrelevement['valeurs'] = {}
        for (const p of lecture.parametres.CM) {
          const m = lecture.valeurs.CM[nom]?.[p.cle]
          if (m && m.valeur !== null) valeurs[cleCompose(p)] = { valeur: m.valeur, inferieur: m.inferieur }
        }
        profondeurs.niveaux.push({ ouvrage: place.ouvrage, nom, haut: prof.haut, bas: prof.bas, valeurs })
        bilan.niveaux.push(`${nom} (${place.ouvrage}, autre profondeur)`)
        noter(nom, place.ouvrage, 'autre-profondeur', `de ${prof.haut} à ${prof.bas} m`)
      } else {
        bilan.ecartes.push(`${nom} (même ouvrage que ${deja} dans ce rapport : ${place.ouvrage})`)
        noter(nom, place.ouvrage, 'doublon', `même ouvrage que ${deja} dans ce rapport, sans profondeur différente dans le nom`)
      }
      continue
    }
    noter(nom, place.ouvrage, 'place', prof ? `de ${prof.haut} à ${prof.bas} m` : undefined)
    if (profondeurs && prof) profondeurs.parOuvrage[place.ouvrage] = { haut: prof.haut, bas: prof.bas }
    pris.set(place.ouvrage, nom)
    if (place.ouvrage !== nom) noms.set(nom, place.ouvrage)
  }
  // A sample left as it is keeps a name no well has taken.
  for (const { nom, place } of places) if (!place && pris.has(nom)) retires.add(nom)
  return renommer(sansEchantillons(lecture, retires), noms)
}

/** Soil samples: "well (depth)" on their borehole; set aside when without a well. */
function solsSurLesOuvrages(lecture: Lecture, placer: Placer, bilan: Bilan): Lecture {
  const noms = new Map<string, string>()
  const retires = new Set<string>()
  const pris = new Set(lecture.points.map((p) => p.nom))
  for (const p of lecture.points) {
    const place = placer(p.nom, 'sol')
    if (!place) continue
    if ('ecarte' in place) {
      retires.add(p.nom)
      bilan.ecartes.push(`${p.nom} (${place.ecarte})`)
      continue
    }
    const prof = profondeurDe(p.nom, place.ouvrage)
    if (!prof) continue
    const n = nomAvecProfondeur(place.ouvrage, prof)
    if (n !== p.nom && !pris.has(n)) {
      noms.set(p.nom, n)
      pris.add(n)
    }
  }
  return renommer(sansEchantillons(lecture, retires), noms)
}

/** A source with its samples on their wells; what was set aside is told in its warnings. */
export function placerSurLesPoints(s: Source, placer: Placer): Source {
  const bilan: Bilan = { ecartes: [], niveaux: [], journal: [] }
  const eaux = s.eaux
    ? {
        ...s.eaux,
        lots: s.eaux.lots.map((l) => {
          const profondeurs: Profondeurs = { parOuvrage: {}, niveaux: [] }
          const lecture = surLesOuvrages(l.lecture, l.fichier, placer, 'eau', bilan, profondeurs)
          return {
            ...l,
            lecture,
            ...(Object.keys(profondeurs.parOuvrage).length ? { profondeurs: profondeurs.parOuvrage } : {}),
            ...(profondeurs.niveaux.length ? { niveaux: profondeurs.niveaux } : {}),
          }
        }),
        releves: s.eaux.releves.flatMap((r) => {
          const place = placer(r.ouvrage, 'eau')
          if (place && 'ecarte' in place) return []
          return [place && 'ouvrage' in place ? { ...r, ouvrage: place.ouvrage } : r]
        }),
      }
    : s.eaux
  const gaz = s.gaz?.map((g) => {
    const points: typeof g.points = {}
    const pris = new Set<string>()
    for (const [n, v] of Object.entries(g.points)) {
      const place = placer(n, 'gaz')
      if (place && 'ecarte' in place) {
        bilan.ecartes.push(`${n} (${place.ecarte})`)
        bilan.journal.push({ fichier: g.fichier, matrice: 'gaz', echantillon: n, ouvrage: null, statut: 'ecarte', motif: place.ecarte })
        continue
      }
      const cible = place && 'ouvrage' in place ? place.ouvrage : n
      if (pris.has(cible)) {
        bilan.ecartes.push(`${n} (même ouvrage qu'un autre échantillon de ce rapport : ${cible})`)
        bilan.journal.push({ fichier: g.fichier, matrice: 'gaz', echantillon: n, ouvrage: cible, statut: 'doublon', motif: "même ouvrage qu'un autre échantillon de ce rapport" })
        continue
      }
      bilan.journal.push({ fichier: g.fichier, matrice: 'gaz', echantillon: n, ouvrage: place ? cible : null, statut: place ? 'place' : 'tel-quel' })
      pris.add(cible)
      points[cible] = v
    }
    return { ...g, points }
  })
  const sols = s.sols.map((l) => ({ ...l, lecture: solsSurLesOuvrages(l.lecture, placer, bilan) }))
  const ecartes = [...new Set(bilan.ecartes)]
  return {
    ...s,
    eaux,
    sols,
    ...(gaz ? { gaz } : {}),
    placements: [...(s.placements ?? []), ...bilan.journal],
    avertissements: [
      ...s.avertissements,
      ...(ecartes.length ? [`${ecartes.length} échantillon${ecartes.length > 1 ? 's' : ''} non placé${ecartes.length > 1 ? 's' : ''} sur un ouvrage : ${ecartes.slice(0, 8).join(', ')}${ecartes.length > 8 ? '…' : ''}.`] : []),
      ...(bilan.niveaux.length
        ? [`${bilan.niveaux.length} échantillon${bilan.niveaux.length > 1 ? 's' : ''} d'un ouvrage prélevé à plusieurs profondeurs, utilisé${bilan.niveaux.length > 1 ? 's' : ''} pour le panache en volume (le suivi garde un échantillon par ouvrage) : ${bilan.niveaux.slice(0, 6).join(', ')}${bilan.niveaux.length > 6 ? '…' : ''}.`]
        : []),
    ],
  }
}

/**
 * The wells and boreholes the model knows: the dossier's points, then the
 * boreholes of the logs (a well when screened).
 */
export function ouvragesConnus(sources: Source[], points: PointRef[]): PointRef[] {
  const vus = new Set(points.map((p) => p.nom.toUpperCase()))
  const liste = [...points]
  for (const s of sources)
    for (const f of s.forages) {
      if (vus.has(f.nom.toUpperCase())) continue
      vus.add(f.nom.toUpperCase())
      liste.push({ nom: f.nom, famille: f.equipement.some((e) => e.element === 'CREPINE') ? 'piezometre' : 'sondage' })
    }
  return liste
}

/** For the sources the dossier has not already placed (files dropped in the tool, former tools' files). */
export function placerParNom(ref: PointRef[]): Placer {
  return (echantillon, matrice) => {
    if (!ref.length) return null
    const a = associer(echantillon, matrice, ref)
    return a ? { ouvrage: a.point } : { ecarte: 'aucun ouvrage du modèle dans son nom' }
  }
}
