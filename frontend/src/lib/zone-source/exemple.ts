/**
 * A made-up site to try the tool with: twenty soil borings on an 8-metre
 * grid, sampled metre by metre down to 3 m, around an old fuel tank — a
 * hydrocarbon spot centred under the tank, strongest between 1 and 2 m;
 * gypsum-rich fill along the west side (sulphates above the ISDI
 * criterion, within « ISDI+ »), a lead-bearing fill by S20, an
 * antimony-bearing one by S5. The pack of the arrêté du 12 décembre 2014
 * (annexe II) on every sample. Coordinates in Lambert 93, in an industrial
 * area east of Lyon; every figure is fictitious and the same each time.
 */

import { cleOuvrage } from '../resultats/campagnes.ts'
import { cleSol } from '../modele3d/logs.ts'
import type { EchantillonSol, Forage, ParametreSol, Source, ValeurSol } from '../modele3d/types.ts'

const MS = 'mg/kg MS'
const ELU = 'Lixiviation (éluat L/S 10)'

/** [name, family, LQ, leachate] */
const DEFS: [string, string, number, boolean][] = [
  ['Hydrocarbures C10-C40', 'Hydrocarbures', 15, false],
  ['Somme des 16 HAP', 'HAP', 0.8, false],
  ['BTEX', 'BTEX', 0.25, false],
  ['PCB 7', 'PCB', 0.007, false],
  ['COT', 'Paramètres globaux', 1000, false],
  ['Arsenic', ELU, 0.05, true],
  ['Baryum', ELU, 0.1, true],
  ['Cadmium', ELU, 0.002, true],
  ['Chrome', ELU, 0.02, true],
  ['Cuivre', ELU, 0.02, true],
  ['Mercure', ELU, 0.001, true],
  ['Molybdène', ELU, 0.01, true],
  ['Nickel', ELU, 0.02, true],
  ['Plomb', ELU, 0.02, true],
  ['Antimoine', ELU, 0.005, true],
  ['Sélénium', ELU, 0.01, true],
  ['Zinc', ELU, 0.05, true],
  ['Chlorures', ELU, 10, true],
  ['Fluorures', ELU, 1, true],
  ['Sulfates', ELU, 50, true],
  ['Indice phénols', ELU, 0.1, true],
  ['COT sur éluat', ELU, 10, true],
  ['Fraction soluble', ELU, 1000, true],
]

const PARAMS: ParametreSol[] = DEFS.map(([nom, famille, , eluat]) => ({ nom, cas: '', famille, unite: MS, cle: cleSol(nom, '', eluat), eluat }))
const LQ = new Map(DEFS.map(([nom, , lq, eluat]) => [`${eluat ? 'e:' : ''}${nom}`, lq]))

/** A deterministic pseudo-random sequence (the example never changes). */
function aleas(graine: number): () => number {
  let s = graine >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 2 ** 32
  }
}

const X0 = 851200
const Y0 = 6517400
const PAS = 8
const TANK = { x: X0 + 13, y: Y0 + 10 }

const ecrire = (v: number) => String(Number(v.toPrecision(3))).replace('.', ',')

function valeur(nom: string, eluat: boolean, v: number): ValeurSol {
  const lq = LQ.get(`${eluat ? 'e:' : ''}${nom}`) ?? 0
  return v < lq ? { valeur: lq, inferieur: true, brut: `<${ecrire(lq)}` } : { valeur: Number(v.toPrecision(3)), inferieur: false, brut: ecrire(v) }
}

function echantillon(nomForage: string, x: number, y: number, de: number, a: number, alea: () => number): EchantillonSol {
  const d2 = (x - TANK.x) ** 2 + (y - TANK.y) ** 2
  // Strongest between 1 and 2 m under the tank, fading with depth and distance.
  const profondeur = de === 0 ? 0.55 : de === 1 ? 1 : 0.4
  const hct = 40 + 120 * alea() + 32000 * profondeur * Math.exp(-d2 / (2 * 4 ** 2)) * (0.75 + 0.5 * alea())
  const v: Record<string, number> = {
    'Hydrocarbures C10-C40': hct,
    'Somme des 16 HAP': 0.5 + hct / 70,
    BTEX: hct > 4000 ? hct / 1500 : 0.1,
    'PCB 7': 0.003,
    COT: 4000 + 0.8 * hct + 3000 * alea(),
    'e:Arsenic': 0.03,
    'e:Baryum': 0.3 + 0.4 * alea(),
    'e:Cadmium': 0.001,
    'e:Chrome': 0.03,
    'e:Cuivre': 0.05 + 0.1 * alea(),
    'e:Mercure': 0.0005,
    'e:Molybdène': 0.02,
    'e:Nickel': 0.03,
    'e:Plomb': 0.03,
    'e:Antimoine': 0.01,
    'e:Sélénium': 0.005,
    'e:Zinc': 0.1 + 0.2 * alea(),
    'e:Chlorures': 30 + 40 * alea(),
    'e:Fluorures': 2 + 2 * alea(),
    'e:Sulfates': 200 + 300 * alea(),
    'e:Indice phénols': 0.05,
    'e:COT sur éluat': 40 + hct / 120,
    'e:Fraction soluble': 1500 + 1000 * alea(),
  }
  // Gypsum-rich fill along the west side, north: sulphates and soluble fraction within « ISDI+ ».
  if (de === 0 && x < X0 + 4 && y > Y0 + 12) {
    v['e:Sulfates'] = 1700 + 600 * alea()
    v['e:Fraction soluble'] = 5200 + 1500 * alea()
  }
  // Lead-bearing fill by S20, antimony-bearing by S5.
  if (de === 0 && nomForage === 'S20') v['e:Plomb'] = 2.4
  if (de === 0 && nomForage === 'S5') v['e:Antimoine'] = 1.3
  const resultats: Record<string, ValeurSol> = {}
  for (const [nom, , , eluat] of DEFS) {
    const p = PARAMS.find((q) => q.nom === nom && q.eluat === eluat)!
    resultats[p.cle] = valeur(nom, eluat, v[`${eluat ? 'e:' : ''}${nom}`])
  }
  return { id: `${nomForage} (${de}-${a})`, de, a, date: '2026-09-15', resultats }
}

function forages(): Forage[] {
  const alea = aleas(20260915)
  const liste: Forage[] = []
  let n = 0
  for (let j = 0; j < 4; j++)
    for (let i = 0; i < 5; i++) {
      n++
      const nom = `S${n}`
      // A grid as staked out: a few decimetres off each node.
      const x = X0 + i * PAS + (alea() - 0.5) * 1.2
      const y = Y0 + j * PAS + (alea() - 0.5) * 1.2
      liste.push({
        nom,
        cle: cleOuvrage(nom),
        x: Math.round(x * 100) / 100,
        y: Math.round(y * 100) / 100,
        z: Math.round((171.2 - 0.02 * i * PAS + 0.01 * j * PAS) * 100) / 100,
        profondeur: 3,
        lithologie: [],
        equipement: [],
        pid: [],
        observations: [],
        niveauEau: null,
        echantillons: [0, 1, 2].map((de) => echantillon(nom, x, y, de, de + 1, alea)),
        date: '2026-09-15',
      })
    }
  return liste
}

/** The site's parcel: the grid and four metres around. */
const PARCELLE: [number, number][] = [
  [X0 - 4, Y0 - 4],
  [X0 + 4 * PAS + 4, Y0 - 4],
  [X0 + 4 * PAS + 4, Y0 + 3 * PAS + 4],
  [X0 - 4, Y0 + 3 * PAS + 4],
]

export function exemple(): Source {
  const f = forages()
  return {
    id: 'exemple:zone-source',
    origine: 'exemple',
    nom: 'Exemple (données fictives)',
    resume: `${f.length} sondages à 3 m, ${f.length * 3} échantillons au pack ISDI complet · tache d’hydrocarbures sous une ancienne cuve · parcelle du site — données fictives`,
    forages: f,
    parametresSol: PARAMS,
    sols: [],
    eaux: null,
    parcelles: [PARCELLE],
    avertissements: [],
  }
}
