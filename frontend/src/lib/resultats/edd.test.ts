import { describe, expect, it } from 'vitest'
import { estEdd, extraireEdd, libelleExtrait, lireEdd, nomDuCode, nomExtrait, uniteEdd } from './edd'
import { lireClasseur, type Cell } from './parse'
import { somme } from './campagnes'
import { finaliser } from './lectureFichier'

// A small EFW2 workbook as ALcontrol / Eurofins deliver it: results, lab samples, field samples.
const RES_ENTETE = ['#"sys_sample_code"', 'lab_anl_method_name', 'analysis_date', 'total_or_dissolved', 'cas_rn', 'chemical_name', 'result_value', 'result_type_code', 'reportable_result', 'detect_flag', 'lab_qualifiers', 'method_detection_limit', 'reporting_detection_limit', 'result_unit']
const res = (code: string, cas: string, nom: string, valeur: string | null, limite: string, unite = 'ug/l', fraction = 'N'): Cell[] => [
  code, 'AL-1', '20230101', fraction, cas, nom, valeur, 'TRG', 'YES', valeur === null ? 'N' : 'Y', valeur === null ? 'U' : null, limite, limite, unite,
]
const RES: Cell[][] = [
  RES_ENTETE,
  // December 2018: two wells, groundwater.
  res('PZ1-WG-20181207', '127-18-4', 'tetrachloroethene', '12', '0.1'),
  res('PZ1-WG-20181207', '79-01-6', 'trichloroethene', null, '0.1'),
  res('PZ1-WG-20181207', '75-01-4', 'vinylchloride', '0.4', '0.1'),
  res('PZ1-WG-20181207', '7440-38-2', 'arsenic', '5.2', '5', 'ug/l', 'D'),
  res('PZ1-WG-20181207', 'C10-C40-TOT', 'total oil C10-C40', null, '50'),
  res('PZ2-WG-20181207', '127-18-4', 'tetrachloroethene', null, '0.1'),
  // Same sample in a second report: the detected value wins.
  res('PZ2-WG-20181207', '127-18-4', 'tetrachloroethene', '3.3', '0.1'),
  // A spike is not a result.
  ['PZ2-WG-20181207', 'AL-1', '20230101', 'N', '127-18-4', 'tetrachloroethene', '99', 'SUR', 'YES', 'Y', null, '0.1', '0.1', 'ug/l'],
  // October 2023, two days: wells and, the same days, soil gas, indoor air and a trip blank.
  res('Pz1-WG-20231019', '127-18-4', 'tetrachloroethene', '8', '0.1'),
  res('Pz1-WG-20231020', '71-43-2', 'benzene', '0.5', '0.2'),
  res('SS1-A-20231019', '127-18-4', 'tetrachloroethene', '1.2', '0.1', 'ug/sample'),
  res('AA1-A-20231019', '127-18-4', 'tetrachloroethene', '0.05', '0.02', 'ug/sample'),
  res('TB-A-20231019', '127-18-4', 'tetrachloroethene', null, '0.02', 'ug/sample'),
]
const SMP: Cell[][] = [
  ['#sys_sample_code', 'sample_name', 'sample_matrix_code', 'sample_type_code', 'sample_date'],
  ['PZ1-WG-20181207', 'PZ1', 'WG', '\n  N\n  ', '20181207'],
  ['PZ2-WG-20181207', 'PZ2', 'WG', 'N', '20181207'],
  ['Pz1-WG-20231019', 'Pz1', 'WG', 'N', '20231019'],
  ['Pz1-WG-20231020', 'Pz1-20231020', 'WG', 'N', '20231020'],
  ['SS1-A-20231019', 'SS1', 'A', 'N', '20231019'],
  ['AA1-A-20231019', 'AA1', 'A', 'N', '20231019'],
  ['TB-A-20231019', 'TB', 'A', 'TB', '20231019'],
]
const FEUILLES = [
  { nom: 'EFW2LabRES', grille: RES },
  { nom: 'EFW2FSample', grille: SMP },
]

describe('EQuIS EDD', () => {
  it('reconnaît un export EQuIS, pas un rapport en colonnes', () => {
    expect(estEdd(FEUILLES)).toBe(true)
    expect(estEdd([{ nom: 'x', grille: [['Paramètre', 'Unité', 'PZ1'], ['Benzène', 'µg/l', '<0,5']] }])).toBe(false)
  })

  it('nomme les points sans matrice ni date', () => {
    expect(nomDuCode('PZ1-WG-20181207', 'WG')).toBe('PZ1')
    expect(nomDuCode('Pz1-20261104')).toBe('Pz1')
    expect(nomDuCode('Pz9-20241217-J1-1200')).toBe('Pz9-20241217-J1-1200')
    expect(uniteEdd('ug/sample')).toBe('µg/support')
    expect(uniteEdd('ug/L')).toBe('µg/l')
  })

  it('découpe en campagnes et matrices, la plus récente en premier', () => {
    const { parties } = lireEdd(FEUILLES)
    expect(parties.map((p) => p.extrait)).toEqual(['2023-10-19|eau', '2023-10-19|gaz', '2023-10-19|air', '2018-12-07|eau'])
    const [eau23, gaz, air, eau18] = parties
    // A well sampled twice in the campaign: told apart by its date.
    expect(eau23.lecture.points.map((p) => p.nom)).toEqual(['Pz1 (19/10)', 'Pz1 (20/10)'])
    expect(eau23.fin).toBe('2023-10-20')
    // The trip blank goes with every air part of its campaign.
    expect(gaz.lecture.points.map((p) => p.nom)).toEqual(['SS1', 'TB'])
    expect(air.lecture.points.map((p) => p.nom)).toEqual(['AA1', 'TB'])
    expect(gaz.lecture.mode).toBe('support')
    expect(eau18.lecture.points.map((p) => [p.nom, p.date])).toEqual([
      ['PZ1', '2018-12-07'],
      ['PZ2', '2018-12-07'],
    ])
  })

  it('donne les noms et familles des rapports français, les limites de quantification', () => {
    const p = lireEdd(FEUILLES).parties.find((x) => x.extrait === '2018-12-07|eau')!
    const l = p.lecture
    const nom = (n: string) => l.parametres.CM.find((x) => x.nom === n)!
    expect(nom('Tétrachloroéthylène').famille).toBe('COHV')
    expect(nom('Arsenic').famille).toBe('Métaux dissous')
    expect(nom('Hydrocarbures totaux C10-C40').famille).toBe('Hydrocarbures totaux')
    const v = l.valeurs.CM
    expect(v.PZ1[nom('Trichloroéthylène').cle]).toEqual({ brut: '<0,1', valeur: 0.1, inferieur: true })
    expect(v.PZ1[nom('Tétrachloroéthylène').cle]).toEqual({ brut: '12', valeur: 12, inferieur: false })
    // Detected value of the second report, not the spike.
    expect(v.PZ2[nom('Tétrachloroéthylène').cle].valeur).toBe(3.3)
    // COHV sum as for any report: 12 + 0.4 (TCE below the LQ).
    const f = finaliser(l, 'eau')
    expect(somme(f, 'COHV', 'PZ1')?.valeur).toBeCloseTo(12.4)
  })

  it('lit un export par lireClasseur : la campagne la plus récente de la matrice', () => {
    expect(lireClasseur(FEUILLES, 'tout').points.map((p) => p.nom)).toEqual(['Pz1 (19/10)', 'Pz1 (20/10)'])
    expect(lireClasseur(FEUILLES, 'support').points.map((p) => p.nom)).toEqual(['SS1', 'TB'])
  })

  it('extrait une partie en CSV qui se relit seule', () => {
    const csv = extraireEdd(FEUILLES, '2018-12-07|eau')!
    const grille = csv.split('\r\n').map((l) => l.split(';'))
    const relu = lireEdd([{ nom: 'csv', grille }])
    expect(relu.parties.map((p) => p.extrait)).toEqual(['2018-12-07|eau'])
    expect(relu.parties[0].lecture.points.map((p) => p.nom)).toEqual(['PZ1', 'PZ2'])
    expect(relu.parties[0].lecture.parametres.CM.length).toBe(lireEdd(FEUILLES).parties[3].lecture.parametres.CM.length)
    expect(extraireEdd(FEUILLES, '2001-01-01|eau')).toBeNull()
    expect(libelleExtrait('2018-12-07|eau')).toBe('7 déc. 2018, eaux')
    expect(nomExtrait('export.xlsx', '2023-10-19|gaz')).toBe('export (19 oct. 2023, gaz du sol).csv')
  })
})
