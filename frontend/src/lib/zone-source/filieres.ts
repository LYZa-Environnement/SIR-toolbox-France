/**
 * Disposal routes of excavated soil, sample by sample: an orientation for
 * the management plan and its cost estimate, not an acceptance decision.
 *
 * Regulatory criteria:
 * - ISDI: arrêté du 12 décembre 2014, annexe II and its notes, as
 *   Résultats labo applies them (lib/resultats/expert/isdi.ts);
 * - « ISDI+ »: the same ISDI whose arrêté préfectoral raises the limits as
 *   article 6 of that arrêté allows — leaching limits up to three times the
 *   annex II values, except the COT on eluate, and, for the total content,
 *   the COT only, up to twice its value. The factors of the receiving site
 *   are entered (at most 3 and 2);
 * - ISDND / ISDD: leaching limits of the décision 2003/33/CE du Conseil,
 *   annexe, points 2.2.2 and 2.4.1 (lib/modele3d/filieres.ts); beyond the
 *   ISDD limits on a mineral parameter, a stabilisation first;
 * - PCB at or above 50 mg/kg: persistent organic pollutant, to be destroyed
 *   (règlement (UE) 2019/1021, article 7 and annexe IV) — thermal treatment.
 *
 * Biological treatment centres (biocentres) and thermal treatment
 * (désorption thermique, incinération) have no regulatory acceptance
 * values: each site's arrêté préfectoral and acceptance conditions decide.
 * The limits used here are defaults to adjust to the sites consulted.
 *
 * Order: destruction of POP; beyond the ISDD leaching limits, stabilisation;
 * above the ISDND leaching limits, ISDD; all ISDI criteria met, ISDI; within
 * the raised limits, ISDI+; exceedances on biodegradable organics only and
 * within the biocentre's limits, biocentre; organics beyond them, thermal
 * treatment; else ISDND. A sample whose pack is incomplete is classed on
 * what was measured (a minimum route), undecided when nothing exceeds.
 * Whether a soil is a hazardous waste depends on its hazardous properties
 * (HP 1 to HP 15), not on leaching alone, and the receiving site has the
 * last word. Pure.
 */

import { admissibiliteISDI, CRITERES_ISDI, trouverCritere, type VerdictISDI } from '../resultats/expert/isdi.ts'
import { LIXIVIATION, lectureSols } from '../modele3d/filieres.ts'
import type { Modele } from '../modele3d/modele.ts'
import type { ParametreSol } from '../modele3d/types.ts'

export type Filiere = 'isdi' | 'isdi-plus' | 'biocentre' | 'isdnd' | 'isdd' | 'stabilisation' | 'thermique' | 'indetermine'

export const FILIERES: Record<Filiere, { libelle: string; court: string; couleur: string; detail: string }> = {
  isdi: { libelle: 'Inerte : ISDI', court: 'ISDI', couleur: '#2f8f5b', detail: 'arrêté du 12 décembre 2014, annexe II' },
  'isdi-plus': { libelle: 'ISDI à seuils adaptés : « ISDI+ »', court: 'ISDI+', couleur: '#7fae3e', detail: 'arrêté du 12 décembre 2014, article 6 (arrêté préfectoral du site receveur)' },
  biocentre: { libelle: 'Biocentre : traitement biologique', court: 'Biocentre', couleur: '#3f8fb0', detail: 'conditions d’acceptation de l’installation' },
  isdnd: { libelle: 'Non inerte, non dangereux : ISDND', court: 'ISDND', couleur: '#d9a521', detail: 'décision 2003/33/CE, annexe, 2.2.2' },
  isdd: { libelle: 'Dangereux au vu de la lixiviation : ISDD', court: 'ISDD', couleur: '#e0662f', detail: 'décision 2003/33/CE, annexe, 2.4.1' },
  stabilisation: { libelle: 'Au-delà des seuils ISDD : stabilisation puis ISDD', court: 'Stabilisation', couleur: '#8c1d18', detail: 'décision 2003/33/CE, annexe, 2.4.1' },
  thermique: { libelle: 'Traitement thermique : désorption ou incinération', court: 'Thermique', couleur: '#6b3d8f', detail: 'règlement (UE) 2019/1021 (PCB) ; conditions de l’installation' },
  indetermine: { libelle: 'Indéterminé (analyses incomplètes)', court: 'Indéterminé', couleur: '#8f9c9a', detail: 'pack d’analyses à compléter' },
}

/** From the least to the most constraining; undecided last. */
export const ORDRE_FILIERES: Filiere[] = ['isdi', 'isdi-plus', 'biocentre', 'isdnd', 'isdd', 'stabilisation', 'thermique', 'indetermine']

export interface CriteresFilieres {
  isdiPlus: {
    actif: boolean
    /** Factor on the leaching limits (COT on eluate excepted), at most 3. */
    facteurLixiviation: number
    /** Factor on the total COT, at most 2. */
    facteurCot: number
  }
  biocentre: {
    actif: boolean
    /** mg/kg MS: above, the soil goes to thermal treatment. */
    hctMax: number
    hapMax: number
    btexMax: number
  }
  /** PCB (sum measured) at or above which the soil is a POP waste, mg/kg MS. */
  pcbPop: number
}

export const CRITERES_DEFAUT: CriteresFilieres = {
  isdiPlus: { actif: true, facteurLixiviation: 3, facteurCot: 2 },
  // Defaults only, to be set from the biocentres consulted.
  biocentre: { actif: true, hctMax: 10000, hapMax: 500, btexMax: 100 },
  pcbPop: 50,
}

/** Bounded by article 6 of the arrêté du 12 décembre 2014. */
export function criteresBornes(c: CriteresFilieres): CriteresFilieres {
  return {
    ...c,
    isdiPlus: {
      ...c.isdiPlus,
      facteurLixiviation: Math.min(3, Math.max(1, c.isdiPlus.facteurLixiviation || 1)),
      facteurCot: Math.min(2, Math.max(1, c.isdiPlus.facteurCot || 1)),
    },
  }
}

/** ISDI criteria a biocentre treats: biodegradable organics and what goes with them. */
const ORGANIQUES = new Set(['HCT', 'BTEX', 'HAP', 'COT', 'COTe', 'Phenols'])

export interface ClassementEchantillon {
  cle: string
  forage: string
  echantillon: string
  filiere: Filiere
  /** What decided it. */
  motifs: string[]
  /** Every ISDI criterion measured: the route is not a minimum. */
  complet: boolean
  manquants: string[]
  remarques: string[]
}

const fr = (x: number) => String(Number(x.toPrecision(3))).replace('.', ',')

/** The value compared by the ISDI module, in mg/kg MS ("<" for a result under the LQ). */
function valeurDe(v: VerdictISDI, code: string): number | null {
  const r = v.resultats[code]
  if (!r || r.statut === 'manquant' || r.affichage.startsWith('<')) return null
  const n = Number(r.affichage.replace(',', '.'))
  return Number.isFinite(n) ? n : null
}

/** Classes one sample's ISDI verdict and leaching results. */
export function classerVerdict(v: VerdictISDI, lix: Record<string, number | null>, criteres: CriteresFilieres): Pick<ClassementEchantillon, 'filiere' | 'motifs' | 'complet' | 'manquants' | 'remarques'> {
  const c = criteresBornes(criteres)
  const motifs: string[] = []
  const remarques = [...v.remarques]
  const complet = v.manquants.length === 0
  const val = (code: string) => valeurDe(v, code)
  const depasse = CRITERES_ISDI.filter((k) => v.resultats[k.code]?.statut === 'depassement')

  // POP: destruction.
  const pcb = val('PCB')
  if (pcb !== null && pcb >= c.pcbPop) {
    motifs.push(`PCB ${fr(pcb)} ≥ ${fr(c.pcbPop)} mg/kg : déchet POP à détruire (règlement (UE) 2019/1021)`)
    return { filiere: 'thermique', motifs, complet, manquants: v.manquants, remarques: [...remarques, 'La somme des 7 PCB indicateurs sous-estime les PCB totaux visés par le règlement.'] }
  }

  // Leaching against the ISDND / ISDD limits, mineral parameters apart from the COT on eluate.
  let niveauMineral = 0
  let niveauCote = 0
  for (const [code, valeur] of Object.entries(lix)) {
    const l = LIXIVIATION[code]
    if (!l || valeur === null) continue
    const libelle = CRITERES_ISDI.find((k) => k.code === code)?.libelle ?? code
    const niveau = valeur > l.isdd ? 2 : valeur > l.isdnd ? 1 : 0
    if (!niveau) continue
    motifs.push(`${libelle} ${fr(valeur)} > ${fr(niveau === 2 ? l.isdd : l.isdnd)} (${niveau === 2 ? 'ISDD' : 'ISDND'})`)
    if (code === 'COTe') niveauCote = Math.max(niveauCote, niveau)
    else niveauMineral = Math.max(niveauMineral, niveau)
  }
  if (niveauMineral === 2) return { filiere: 'stabilisation', motifs, complet, manquants: v.manquants, remarques }
  if (niveauMineral === 1) return { filiere: 'isdd', motifs, complet, manquants: v.manquants, remarques }

  if (!depasse.length && !niveauCote) {
    if (complet) return { filiere: 'isdi', motifs, complet, manquants: v.manquants, remarques }
    return { filiere: 'indetermine', motifs: [`${v.manquants.length} critère(s) ISDI non analysé(s)`], complet, manquants: v.manquants, remarques }
  }
  motifs.unshift(...depasse.map((k) => `${k.libelle} ${v.resultats[k.code].affichage} > ${fr(k.valeur)} (ISDI)`))

  // ISDI+: leaching (COT on eluate excepted) within the raised factor, total COT within its own.
  if (c.isdiPlus.actif && !niveauCote) {
    const dansIsdiPlus = depasse.every((k) => {
      const x = val(k.code)
      if (x === null) return false
      if (k.eluat && k.code !== 'COTe') return x <= k.valeur * c.isdiPlus.facteurLixiviation
      if (k.code === 'COT') return x <= k.valeur * c.isdiPlus.facteurCot
      return false
    })
    if (dansIsdiPlus)
      return {
        filiere: 'isdi-plus',
        motifs: [...motifs, `dans les seuils adaptés (×${fr(c.isdiPlus.facteurLixiviation)} en lixiviation, ×${fr(c.isdiPlus.facteurCot)} sur le COT)`],
        complet,
        manquants: v.manquants,
        remarques,
      }
  }

  // Organics only: biological treatment within the biocentre's limits, thermal beyond.
  const organiquesSeules = depasse.every((k) => ORGANIQUES.has(k.code))
  if (organiquesSeules) {
    const hct = val('HCT') ?? 0
    const hap = val('HAP') ?? 0
    const btex = val('BTEX') ?? 0
    const au_dela = [
      hct > c.biocentre.hctMax ? `HCT ${fr(hct)} > ${fr(c.biocentre.hctMax)}` : null,
      hap > c.biocentre.hapMax ? `HAP ${fr(hap)} > ${fr(c.biocentre.hapMax)}` : null,
      btex > c.biocentre.btexMax ? `BTEX ${fr(btex)} > ${fr(c.biocentre.btexMax)}` : null,
    ].filter((x): x is string => !!x)
    if (c.biocentre.actif && !au_dela.length) return { filiere: 'biocentre', motifs, complet, manquants: v.manquants, remarques }
    if (au_dela.length) return { filiere: 'thermique', motifs: [...motifs, `au-delà des limites du biocentre (${au_dela.join(', ')} mg/kg)`], complet, manquants: v.manquants, remarques }
  }
  if (niveauCote) return { filiere: 'isdd', motifs, complet, manquants: v.manquants, remarques }
  return { filiere: 'isdnd', motifs, complet, manquants: v.manquants, remarques }
}

/** Route of every soil sample of the model. Null when the soil results hold too few ISDI criteria (3 at least). */
export function classerEchantillons(m: Pick<Modele, 'points'>, parametres: ParametreSol[], criteres: CriteresFilieres = CRITERES_DEFAUT): ClassementEchantillon[] | null {
  const { lecture, ids } = lectureSols(m as Modele, parametres)
  const isdi = admissibiliteISDI(lecture, ids.map((i) => i.nom))
  if (!isdi) return null
  const parNom = new Map(isdi.verdicts.map((v) => [v.echantillon, v]))
  const params = lecture.parametres.CM
  const eluats = CRITERES_ISDI.filter((k) => k.eluat && LIXIVIATION[k.code]).map((k) => ({ k, p: trouverCritere(params, k) }))
  const cohv = parametres.filter((p) => /COHV|chlor/i.test(p.famille) && !p.eluat)
  return ids.flatMap((id) => {
    const v = parNom.get(id.nom)
    if (!v) return []
    const lix: Record<string, number | null> = {}
    for (const { k, p } of eluats) {
      const r = p ? lecture.valeurs.CM[id.nom]?.[p.cle] : undefined
      lix[k.code] = r && r.valeur !== null && !r.inferieur ? r.valeur : null
    }
    const c = classerVerdict(v, lix, criteres)
    const avecCohv = cohv.some((p) => {
      const r = lecture.valeurs.CM[id.nom]?.[p.cle]
      return r && !r.inferieur && r.valeur !== null
    })
    if (avecCohv) c.remarques.push('COHV quantifiés : non visés par l’annexe II ; l’acceptation reste à l’appréciation de l’exploitant (biocentre avec confinement, désorption thermique).')
    return [{ cle: id.cle, forage: id.forage, echantillon: id.echantillon, ...c }]
  })
}

/**
 * The route of several samples taken together (a borehole within a depth
 * slice): the most constraining; undecided when one of them is undecided
 * and the others would all go to an ISDI.
 */
export function filiereCommune(filieres: Filiere[]): Filiere {
  if (!filieres.length) return 'indetermine'
  const decidees = filieres.filter((f) => f !== 'indetermine')
  if (!decidees.length) return 'indetermine'
  const pire = decidees.reduce((a, b) => (ORDRE_FILIERES.indexOf(b) > ORDRE_FILIERES.indexOf(a) ? b : a))
  return decidees.length < filieres.length && (pire === 'isdi' || pire === 'isdi-plus') ? 'indetermine' : pire
}
