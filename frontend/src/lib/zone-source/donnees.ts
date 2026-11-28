/**
 * The soil data of the tool, as the 3D model reads them (lib/modele3d):
 * the dossier's Logs de forage and Résultats labo (soils), dropped log
 * workbooks and soil lab reports, the example. A lab report needs no log:
 * its samples named after their borehole and depths (« S3 (0,5-1 m) »)
 * make the boreholes, placed by the dossier's investigation points or by
 * the coordinates entered here.
 */

import { cleOuvrage } from '../resultats/campagnes.ts'
import { lireProfondeur } from '../resultats/expert/profondeur.ts'
import { trouverCritere, CRITERES_ISDI } from '../resultats/expert/isdi.ts'
import { facteurUnite, valeurGuideEn } from '../resultats/guides.ts'
import type { Donnees } from '../modele3d/assemblage.ts'
import type { Forage, ParametreSol, Source } from '../modele3d/types.ts'

/** Boreholes named by the soil samples of the sources and found in no log. */
export function sourceDesEchantillons(sources: Source[]): Source | null {
  const connus = new Set(sources.flatMap((s) => s.forages.map((f) => f.cle)))
  const nouveaux = new Map<string, Forage>()
  for (const s of sources)
    for (const l of s.sols)
      for (const pt of l.lecture.points) {
        const p = lireProfondeur(pt.nom)
        if (!p) continue
        const cle = cleOuvrage(p.sondage)
        if (connus.has(cle)) continue
        const f = nouveaux.get(cle)
        if (f) f.profondeur = Math.max(f.profondeur, p.bas)
        else
          nouveaux.set(cle, {
            nom: p.sondage,
            cle,
            x: null,
            y: null,
            z: null,
            profondeur: p.bas,
            lithologie: [],
            equipement: [],
            pid: [],
            observations: [],
            niveauEau: null,
            echantillons: [],
            date: l.date,
          })
      }
  if (!nouveaux.size) return null
  const forages = [...nouveaux.values()]
  return {
    id: 'echantillons',
    origine: 'fichier',
    nom: 'Sondages des échantillons',
    resume: `${forages.length} sondage(s) nommé(s) par les échantillons du laboratoire, sans log`,
    forages,
    parametresSol: [],
    sols: [],
    eaux: null,
    avertissements: [],
  }
}

/** The sources that carry soils: logs, soil reports, the example. */
export const porteSols = (s: Source) => s.forages.some((f) => f.echantillons.length) || s.sols.length > 0

const aParametre = (p: ParametreSol) => ({ cle: p.cle, famille: p.famille, nom: p.nom, cas: p.cas, unite: p.unite, versMicrogrammes: 1, somme: false })

/** The ISDI criterion of a raw-soil parameter (HCT 500 mg/kg…), as a reference line. */
export function critereIsdi(p: ParametreSol): { libelle: string; valeur: number } | null {
  if (p.eluat) return null
  for (const c of CRITERES_ISDI) {
    if (c.eluat) continue
    if (trouverCritere([aParametre(p)], c)) return { libelle: `${c.libelle} : critère ISDI`, valeur: c.valeur }
  }
  return null
}

export interface Indicateur {
  parametre: ParametreSol
  /** Results with a value, all boreholes. */
  resultats: number
  quantifies: number
  max: number
  /** Highest result over the ERM soil guide value, when there is one. */
  rapportGuide: number | null
}

/** Raw-soil parameters in a mass per mass, with three results at least: the candidates for the indicator. */
export function indicateurs(d: Pick<Donnees, 'forages' | 'parametresSol'>): Indicateur[] {
  const liste: Indicateur[] = []
  for (const p of d.parametresSol) {
    if (p.eluat) continue
    const f = facteurUnite(p.unite, 'mg/kg')
    if (f === null) continue
    const valeurs = d.forages.flatMap((x) => x.echantillons.flatMap((e) => (e.resultats[p.cle]?.valeur != null ? [e.resultats[p.cle]] : [])))
    if (valeurs.length < 3) continue
    const quantifies = valeurs.filter((v) => !v.inferieur)
    const max = quantifies.length ? Math.max(...quantifies.map((v) => v.valeur! * f)) : 0
    const g = valeurGuideEn('sol', aParametre(p), { metaux: 'sur site', repere: 'r1' }, 'mg/kg')
    liste.push({ parametre: p, resultats: valeurs.length, quantifies: quantifies.length, max, rapportGuide: g && g.valeur > 0 ? max / g.valeur : null })
  }
  return liste.sort((a, b) => a.parametre.nom.localeCompare(b.parametre.nom, 'fr'))
}

/** The indicator proposed: total hydrocarbons when measured, else the parameter furthest above its guide value, else the most quantified. */
export function indicateurParDefaut(liste: Indicateur[]): Indicateur | null {
  const hct = liste.find((i) => /hydrocarbures.*c10.*c40|\bhct\b/i.test(i.parametre.nom) && i.quantifies >= 3)
  if (hct) return hct
  const guides = liste.filter((i) => i.rapportGuide !== null && i.quantifies >= 3).sort((a, b) => b.rapportGuide! - a.rapportGuide!)
  if (guides.length) return guides[0]
  return [...liste].sort((a, b) => b.quantifies - a.quantifies)[0] ?? null
}

/** Slices of one metre from the ground to the deepest sample (ten at most). */
export function tranchesAuto(d: Pick<Donnees, 'forages'>, cle: string | null): number[] {
  const bas = Math.max(0, ...d.forages.flatMap((f) => f.echantillons.filter((e) => !cle || e.resultats[cle]).map((e) => e.a)))
  const n = Math.min(10, Math.max(1, Math.ceil(bas - 1e-6)))
  return Array.from({ length: n + 1 }, (_, i) => i)
}
