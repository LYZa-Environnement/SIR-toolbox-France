/**
 * Excel workbook of the tool: the concentrated pollution for the cut-off
 * chosen, the mass balance by range of concentrations (as the
 * methodology's table 7), the distribution, the soil by depth slice and
 * route, the treatment sites, the costs, the samples and the method.
 */

import type { Workbook, Worksheet } from 'exceljs'
import { telechargerClasseurExcel } from '../fichiers.ts'
import { BANDEAU } from '../resultats/couleurs.ts'
import { ecrire, VERT_ENTETE, type Style } from '../resultats/export.ts'
import { LIBELLES_METHODE, type Bilan, type EchantillonIndicateur, type LigneTranche, type Maille, type Methode, type SeuilPropose, type Zone } from './bilan.ts'
import type { Estimation, PointCout } from './couts.ts'
import type { Distribution } from './distribution.ts'
import { FILIERES, ORDRE_FILIERES, type ClassementEchantillon, type Filiere } from './filieres.ts'
import type { Installation } from './installations.ts'

export interface RapportZoneSource {
  titre: string
  indicateur: string
  contexte: [string, string][]
  distribution: Distribution | null
  bilan: Bilan
  seuils: SeuilPropose[]
  zone: Zone | null
  tranches: number[]
  volumesZone: LigneTranche[] | null
  volumesTout: LigneTranche[]
  densiteHumide: number
  echantillons: EchantillonIndicateur[]
  mailles: Maille[]
  classements: ClassementEchantillon[] | null
  installations: { filiere: Filiere; liste: (Installation & { km: number })[] }[]
  estimation: Estimation | null
  couts: PointCout[]
  comparaison: { methode: Methode; volume: number; masse: number; zone: Zone | null }[]
}

const n3 = (x: number) => Number(x.toPrecision(3))
const pct = (x: number) => Math.round(x * 1000) / 10
const tr = (de: number, a: number) => `${String(de).replace('.', ',')} – ${String(a).replace('.', ',')} m`

function bandeau(ws: Worksheet, r: number, t: string, largeur: number) {
  ws.mergeCells(r, 1, r, largeur)
  ecrire(ws, r, 1, t, { gras: true, fond: BANDEAU.fond, couleur: BANDEAU.texte })
  return r + 1
}

function entetes(ws: Worksheet, r: number, titres: [string, number][]) {
  titres.forEach(([t, l], j) => {
    if (l) ws.getColumn(j + 1).width = Math.max(ws.getColumn(j + 1).width ?? 0, l)
    ecrire(ws, r, j + 1, t, { gras: true, taille: 9, fond: VERT_ENTETE, h: 'center', wrap: true })
  })
  ws.getRow(r).height = 32
  return r + 1
}

function ligne(ws: Worksheet, r: number, valeurs: (string | number | null)[], o: Style = {}) {
  valeurs.forEach((v, j) => ecrire(ws, r, j + 1, v ?? '-', { taille: 9, ...o, h: typeof v === 'number' ? 'right' : o.h }))
  return r + 1
}

function note(ws: Worksheet, r: number, t: string) {
  ecrire(ws, r, 1, t, { taille: 8, italique: true, bord: false, couleur: 'FF555555' })
  return r + 1
}

function feuilleSynthese(wb: Workbook, rp: RapportZoneSource) {
  const ws = wb.addWorksheet('Synthèse', { views: [{ showGridLines: false }] })
  ws.getColumn(1).width = 34
  ecrire(ws, 1, 1, rp.titre, { gras: true, taille: 12, bord: false })
  let r = note(ws, 2, 'Délimitation de la pollution concentrée par bilan massique (méthodologie nationale de gestion des sites et sols pollués, avril 2017, § 3.2.1).')
  r++
  for (const [k, v] of rp.contexte) {
    ecrire(ws, r, 1, k, { gras: true, taille: 9, fond: 'FFF2F2F2' })
    ws.mergeCells(r, 2, r, 7)
    ecrire(ws, r++, 2, v, { taille: 9 })
  }
  r++
  if (rp.zone) {
    r = bandeau(ws, r, `Pollution concentrée : ${rp.indicateur} ≥ ${String(rp.zone.seuil).replace('.', ',')} mg/kg MS (seuil de coupure théorique)`, 7)
    r = entetes(ws, r, [
      ['Tranche', 0],
      ['Volume (m³)', 14],
      ['Tonnage (t)', 14],
      ['Masse de polluant (kg)', 16],
      ['Part du volume (%)', 14],
      ['Part de la masse (%)', 14],
      ['% masse / % volume', 14],
    ])
    rp.zone.parTranche.forEach((z, t) => {
      r = ligne(ws, r, [tr(rp.tranches[t], rp.tranches[t + 1]), Math.round(z.volume), Math.round(z.volume * rp.densiteHumide), n3(z.masse), null, null, null])
    })
    r = ligne(
      ws,
      r,
      ['Total', Math.round(rp.zone.volume), Math.round(rp.zone.volume * rp.densiteHumide), n3(rp.zone.masse), pct(rp.zone.partVolume), pct(rp.zone.partMasse), rp.zone.rapport === null ? null : n3(rp.zone.rapport)],
      { gras: true },
    )
    r = note(ws, r, `Sur ${Math.round(rp.bilan.volume)} m³ de terres caractérisées contenant ${n3(rp.bilan.masse)} kg de polluant (concentration moyenne ${n3(rp.bilan.moyenne)} mg/kg MS).`)
    r++
  }
  r = bandeau(ws, r, 'Seuils de coupure proposés', 7)
  r = entetes(ws, r, [
    ['Seuil', 0],
    ['Valeur (mg/kg MS)', 0],
    ['Valeur exacte', 0],
    ['Justification', 0],
  ])
  ws.getColumn(4).width = Math.max(ws.getColumn(4).width ?? 0, 16)
  for (const s of rp.seuils) {
    r = ligne(ws, r, [s.libelle, s.valeur, n3(s.exact), s.detail])
    ws.getRow(r - 1).getCell(4).alignment = { wrapText: true, vertical: 'middle' }
  }
  r = note(ws, r, 'Le seuil de coupure théorique est défini indépendamment de la mobilité, des techniques, des usages, des risques et des coûts ; les objectifs de réhabilitation en tiennent compte ensuite (§ 3.3).')
  if (rp.comparaison.length > 1) {
    r++
    r = bandeau(ws, r, 'Convergence des méthodes de cartographie', 7)
    r = entetes(ws, r, [
      ['Méthode', 0],
      ['Volume (m³)', 0],
      ['Masse (kg)', 0],
      ['Zone : volume (m³)', 0],
      ['Zone : part du volume (%)', 0],
      ['Zone : part de la masse (%)', 0],
    ])
    for (const c of rp.comparaison)
      r = ligne(ws, r, [LIBELLES_METHODE[c.methode], Math.round(c.volume), n3(c.masse), c.zone ? Math.round(c.zone.volume) : null, c.zone ? pct(c.zone.partVolume) : null, c.zone ? pct(c.zone.partMasse) : null])
  }
}

function feuilleBilan(wb: Workbook, rp: RapportZoneSource) {
  const ws = wb.addWorksheet('Bilan massique', { views: [{ showGridLines: false, state: 'frozen', ySplit: 3 }] })
  ecrire(ws, 1, 1, `Bilan massique — ${rp.indicateur} (méthodologie nationale, avril 2017, § 3.2.1.d, tableau 7)`, { gras: true, taille: 11, bord: false })
  let r = entetes(ws, 3, [
    ['Gamme de concentrations (mg/kg MS)', 22],
    ['Volume de sol par gamme (m³)', 14],
    ['% volume de sol par gamme', 12],
    ['Volume cumulé (m³)', 14],
    ['% volume cumulé', 12],
    ['Masse de polluant par gamme (kg)', 16],
    ['% masse par gamme', 12],
    ['Masse cumulée (kg)', 14],
    ['% masse cumulée', 12],
    ['% masse / % volume', 12],
  ])
  for (const l of rp.bilan.classes)
    r = ligne(ws, r, [
      l.a === null ? `≥ ${String(l.de).replace('.', ',')}` : `${String(l.de).replace('.', ',')} – ${String(l.a).replace('.', ',')}`,
      Math.round(l.volume),
      pct(l.partVolume),
      Math.round(l.volumeCumule),
      pct(l.partVolumeCumulee),
      n3(l.masse),
      pct(l.partMasse),
      n3(l.masseCumulee),
      pct(l.partMasseCumulee),
      l.rapport === null ? null : n3(l.rapport),
    ])
  r = ligne(ws, r, ['Total', Math.round(rp.bilan.volume), 100, null, null, n3(rp.bilan.masse), 100, null, null, null], { gras: true })
  note(ws, r + 1, 'Cumuls depuis la gamme la plus concentrée, comme dans le tableau 7 de la méthodologie. Masse = volume × masse volumique sèche × concentration.')
}

function feuilleDistribution(wb: Workbook, rp: RapportZoneSource) {
  const d = rp.distribution
  if (!d) return
  const ws = wb.addWorksheet('Distribution', { views: [{ showGridLines: false }] })
  ecrire(ws, 1, 1, `Distribution des concentrations — ${rp.indicateur} (méthodologie, § 3.2.1.b)`, { gras: true, taille: 11, bord: false })
  let r = 3
  const stats: [string, number | string][] = [
    ['Analyses', d.n],
    ['Dont quantifiées', d.quantifies],
    ['Minimum', n3(d.min)],
    ['Maximum', n3(d.max)],
    ['Moyenne arithmétique', n3(d.moyenne)],
    ...d.percentiles.map((p) => [`Percentile ${Math.round(p.p * 100)}`, n3(p.valeur)] as [string, number]),
    ['Ruptures de pente', d.ruptures.length ? d.ruptures.map((x) => String(x).replace('.', ',')).join(' ; ') : 'aucune'],
  ]
  ws.getColumn(1).width = 26
  ws.getColumn(2).width = 16
  for (const [k, v] of stats) r = ligne(ws, r, [k, v])
  r++
  r = entetes(ws, r, [
    ['Concentration retenue (mg/kg MS)', 0],
    ['Fréquence cumulée (%)', 0],
    ['< LQ', 10],
  ])
  for (const p of d.points) r = ligne(ws, r, [n3(p.valeur), pct(p.frequence / 100), p.inferieur ? 'oui' : ''])
}

function tableauTranches(ws: Worksheet, r: number, lignes: LigneTranche[], densite: number, titre: string) {
  const presentes = ORDRE_FILIERES.filter((f) => lignes.some((l) => l.parFiliere[f] > 0))
  r = bandeau(ws, r, titre, 2 + 2 * presentes.length)
  r = entetes(ws, r, [['Tranche', 16], ['Volume total (m³)', 12], ...presentes.flatMap((f) => [[`${FILIERES[f].court} (m³)`, 12], [`${FILIERES[f].court} (t)`, 12]] as [string, number][])])
  for (const l of lignes) r = ligne(ws, r, [tr(l.de, l.a), Math.round(l.volume), ...presentes.flatMap((f) => [Math.round(l.parFiliere[f]), Math.round(l.parFiliere[f] * densite)])])
  const tot = (f: Filiere) => lignes.reduce((s, l) => s + l.parFiliere[f], 0)
  r = ligne(ws, r, ['Total', Math.round(lignes.reduce((s, l) => s + l.volume, 0)), ...presentes.flatMap((f) => [Math.round(tot(f)), Math.round(tot(f) * densite)])], { gras: true })
  return r + 1
}

function feuilleTerres(wb: Workbook, rp: RapportZoneSource) {
  const ws = wb.addWorksheet('Terres par filière', { views: [{ showGridLines: false }] })
  ecrire(ws, 1, 1, 'Terres par tranche de profondeur et par filière d’évacuation (volumes en place, tonnages à la masse volumique en place)', { gras: true, taille: 11, bord: false })
  let r = 3
  if (rp.volumesZone && rp.zone) r = tableauTranches(ws, r, rp.volumesZone, rp.densiteHumide, `Pollution concentrée (≥ ${String(rp.zone.seuil).replace('.', ',')} mg/kg MS)`)
  r = tableauTranches(ws, r, rp.volumesTout, rp.densiteHumide, 'Toutes les terres caractérisées des tranches')
  r = note(ws, r, 'Orientation indicative : le caractère dangereux dépend des propriétés HP 1 à HP 15, et l’exploitant de l’installation receveuse a le dernier mot.')
  r++
  r = bandeau(ws, r, 'Filières retenues', 3)
  r = entetes(ws, r, [
    ['Filière', 0],
    ['Libellé', 40],
    ['Référence', 50],
  ])
  for (const f of ORDRE_FILIERES) r = ligne(ws, r, [FILIERES[f].court, FILIERES[f].libelle, FILIERES[f].detail])
}

function feuilleInstallations(wb: Workbook, rp: RapportZoneSource) {
  const ws = wb.addWorksheet('Installations', { views: [{ showGridLines: false }] })
  ecrire(ws, 1, 1, 'Installations de traitement les plus proches, par filière', { gras: true, taille: 11, bord: false })
  let r = entetes(ws, 3, [
    ['Filière', 14],
    ['Installation', 34],
    ['Commune', 20],
    ['Distance à vol d’oiseau (km)', 12],
    ['Distance par la route (km)', 12],
    ['Rubriques', 18],
    ['Régime', 14],
    ['À confirmer', 10],
    ['Fiche', 40],
  ])
  for (const { filiere, liste } of rp.installations)
    for (const i of liste)
      r = ligne(ws, r, [
        FILIERES[filiere].court,
        i.nom,
        i.commune,
        Math.round(i.km * 10) / 10,
        i.routeKm != null ? Math.round(i.routeKm * 10) / 10 : null,
        i.rubriques.join(', ') || (i.source === 'saisie' ? 'saisie' : ''),
        i.regime,
        i.sures.includes(filiere) ? '' : 'oui',
        i.ficheUrl,
      ])
  note(ws, r + 1, 'Géorisques, installations classées (rubriques de la nomenclature ICPE) ; une rubrique dit ce que l’installation peut faire, pas qu’elle accepte des terres ni à quelles conditions.')
}

function feuilleCouts(wb: Workbook, rp: RapportZoneSource) {
  const ws = wb.addWorksheet('Coûts', { views: [{ showGridLines: false }] })
  ecrire(ws, 1, 1, 'Estimation des coûts d’évacuation (ordre de grandeur, prix saisis)', { gras: true, taille: 11, bord: false })
  let r = 3
  if (rp.estimation) {
    r = entetes(ws, r, [
      ['Filière', 14],
      ['Volume (m³)', 12],
      ['Tonnage (t)', 12],
      ['Rotations', 10],
      ['Installation', 30],
      ['Distance retenue (km)', 12],
      ['Acceptation (€)', 14],
      ['Transport (€)', 14],
      ['Terrassement (€)', 14],
      ['Total (€)', 14],
      ['Manque', 30],
    ])
    for (const l of rp.estimation.lignes)
      r = ligne(ws, r, [
        FILIERES[l.filiere].court,
        Math.round(l.volume),
        Math.round(l.tonnage),
        l.rotations,
        l.destination?.nom ?? null,
        l.distance === null ? null : Math.round(l.distance * 10) / 10,
        l.acceptation === null ? null : Math.round(l.acceptation),
        l.transport === null ? null : Math.round(l.transport),
        l.terrassement === null ? null : Math.round(l.terrassement),
        l.total === null ? null : Math.round(l.total),
        l.manque.join(', '),
      ])
    r = ligne(ws, r, ['Total', Math.round(rp.estimation.volume), Math.round(rp.estimation.tonnage), null, null, null, null, null, null, Math.round(rp.estimation.total), rp.estimation.complet ? '' : 'incomplet'], { gras: true })
    r++
  }
  if (rp.couts.length) {
    r = bandeau(ws, r, 'Coût et masse retirée selon le seuil de coupure', 6)
    r = entetes(ws, r, [
      ['Seuil (mg/kg MS)', 0],
      ['Volume (m³)', 0],
      ['Part du volume (%)', 0],
      ['Part de la masse retirée (%)', 0],
      ['Coût (€)', 0],
      ['Complet', 0],
    ])
    for (const p of rp.couts) r = ligne(ws, r, [p.seuil, Math.round(p.volume), pct(p.partVolume), pct(p.partMasse), Math.round(p.cout), p.complet ? 'oui' : 'non'])
  }
}

function feuilleEchantillons(wb: Workbook, rp: RapportZoneSource) {
  const ws = wb.addWorksheet('Échantillons', { views: [{ showGridLines: false, state: 'frozen', ySplit: 1 }] })
  let r = entetes(ws, 1, [
    ['Sondage', 12],
    ['Échantillon', 22],
    ['De (m)', 8],
    ['À (m)', 8],
    [`${rp.indicateur} (résultat)`, 14],
    ['Valeur retenue (mg/kg MS)', 14],
    ['Filière', 14],
    ['Pack complet', 10],
    ['Motifs', 60],
    ['Remarques', 60],
  ])
  const cl = new Map((rp.classements ?? []).map((c) => [`${c.cle}\u0001${c.echantillon}`, c]))
  for (const e of [...rp.echantillons].sort((a, b) => a.forage.localeCompare(b.forage, 'fr', { numeric: true }) || a.de - b.de)) {
    const c = cl.get(`${e.cle}\u0001${e.id}`)
    r = ligne(ws, r, [e.forage, e.id, e.de, e.a, e.brut.replace('.', ','), n3(e.valeur), c ? FILIERES[c.filiere].court : null, c ? (c.complet ? 'oui' : 'non') : null, c?.motifs.join(' ; ') ?? '', c?.remarques.join(' ; ') ?? ''])
  }
}

function feuilleMethode(wb: Workbook) {
  const ws = wb.addWorksheet('Méthode', { views: [{ showGridLines: false }] })
  ws.getColumn(1).width = 140
  const lignes = [
    'Méthodologie nationale de gestion des sites et sols pollués (ministère de la Transition écologique, avril 2017), § 3.1 et 3.2.1.',
    'Une pollution concentrée est un volume fini de milieu souterrain dont les concentrations sont significativement supérieures à celles de son voisinage immédiat (§ 3.1.1).',
    '§ 3.2.1.b : distribution des concentrations (fréquences cumulées) et ruptures de pente — recherchées ici sur le diagramme de probabilité log-normal (Sinclair, 1974).',
    '§ 3.2.1.c : cartographie par tranche de profondeur — polygones de Thiessen (plus proche voisin), inverse des distances ou krigeage ; chaque sondage représente sa cellule jusqu’à la portée choisie.',
    '§ 3.2.1.d : volume de chaque gamme × masse volumique × concentration = masse de polluant ; courbe de la masse cumulée en fonction du volume cumulé (Pareto).',
    'Seuils proposés : la pente de la courbe vaut C / C̄ (C̄ concentration moyenne des terres) ; au-delà de C̄, chaque m³ porte plus que sa part de la masse.',
    'Le seuil de coupure théorique est indépendant de la mobilité, des techniques, des usages, des objectifs de qualité, des risques et des aspects financiers ; les objectifs de réhabilitation en tiennent compte (§ 3.3).',
    'Filières : arrêté du 12 décembre 2014 (ISDI, annexe II ; ISDI+, article 6), décision 2003/33/CE (ISDND, ISDD), règlement (UE) 2019/1021 (PCB ≥ 50 mg/kg) ; biocentre et traitement thermique selon les conditions des installations.',
    'Installations : Géorisques (installations classées, rubriques 2760, 2770, 2771, 2790, 2791, 3510, 3520, 3532, 3540) ; distances par la route : IGN Géoplateforme (service d’itinéraire).',
    'Coûts : prix saisis par l’utilisateur ; ordre de grandeur pour le bilan coûts-avantages du plan de gestion, pas un chiffrage de travaux.',
  ]
  lignes.forEach((t, i) => {
    ecrire(ws, i + 1, 1, t, { taille: 9, bord: false, wrap: true })
    ws.getRow(i + 1).height = 26
  })
}

export async function telechargerZoneSource(rp: RapportZoneSource, nomFichier: string): Promise<void> {
  const ExcelJS = (await import('exceljs')).default
  const wb = new ExcelJS.Workbook()
  wb.creator = 'ERM SIR Toolbox France'
  feuilleSynthese(wb, rp)
  feuilleBilan(wb, rp)
  feuilleDistribution(wb, rp)
  feuilleTerres(wb, rp)
  if (rp.installations.some((x) => x.liste.length)) feuilleInstallations(wb, rp)
  if (rp.estimation || rp.couts.length) feuilleCouts(wb, rp)
  feuilleEchantillons(wb, rp)
  feuilleMethode(wb)
  await telechargerClasseurExcel(wb, nomFichier)
}
