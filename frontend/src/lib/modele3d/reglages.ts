/**
 * Settings of the 3D model page: what is shown and how, their defaults and
 * the presets of the view menu.
 */
import type { Couches, Coupe, NomCouche, Vue } from '../../components/modele3d/rendu'
import type { Systeme } from './coordonnees'
import type { ModeZonage } from './conditions'
import type { Palier } from './couleurs'
import { HYDRO_DEFAUT, type ReglagesHydro } from './hydrogeologie'
import type { ConfigFormations } from './formations'
import type { FondSol } from './ign'
import type { Methode } from './krigeage'
import type { CoucheTexte, Representation, SaisiePoint } from './modele'

export interface Reglages {
  /** The model in three dimensions, or the plume in plan at every campaign. */
  affichage: '3d' | '2d'
  couches: Couches
  fond: FondSol
  opaciteSol: number
  /** null: chosen from the model's proportions. */
  exag: number | null
  classesMasquees: string[]
  pointsMasques: string[]
  /** null: the compound that exceeds most often; '': none. */
  compose: string | null
  panache: boolean
  parametreSol: string | null
  seuilSol: string
  enveloppe: boolean
  coupe: { axe: Coupe['axe']; valeur: number | null; inverse: boolean }
  /** null: the latest date. */
  etape: number | null
  /** Date compared with the one shown (index), or null. */
  comparaison: number | null
  solsALaDate: boolean
  etendre: boolean
  systeme: Systeme | 'auto'
  saisies: Record<string, SaisiePoint>
  methode: Methode
  representation: Representation
  formations: ConfigFormations | null
  /** Exploded view: metres between formations. */
  ecart: number
  parametreGaz: string | null
  incertitude: boolean
  /** Water table coloured by the probability of exceeding the comparison value. */
  probabilite: boolean
  /** Water table coloured by the zones of the groundwater conditions (oxygen, redox, redox indicators). */
  conditions: boolean
  zonage: ModeZonage
  /** Site's geological section typed in the tool (depths below ground, as typed): for the points without a log. */
  couchesGeol: CoucheTexte[]
  /** Groundwater plume in depth (each result at its sampling depth, kriged in three dimensions). */
  panacheVolume: boolean
  /** A vertical metre weighs this many horizontal ones in the plume in depth. */
  anisotropieVerticale: number
  /** Number of wells proposed to delineate the plume. */
  propositions: number
  /** Hydrogeology and behaviour of the compound for the plume and its delineation. */
  hydro: ReglagesHydro
  limitesCoursEau: boolean
  revanche: number
  porosite: number
  epaisseur: number
  densite: number
  valeursSurvol: boolean
  /** Neighbouring buildings raised to their height (else flat footprints). */
  voisinsEnVolume: boolean
  /** Items of the conceptual model kept or set aside by the user. */
  schema: Record<string, boolean>
  /** Colour scales of the groundwater set by hand, by compound key (absent: automatic). */
  echellesEaux: Record<string, Palier[]>
}

export const COUCHES_DEFAUT: Couches = {
  sol: true,
  geologie: true,
  forages: true,
  equipement: true,
  pid: false,
  observations: true,
  nappe: true,
  isopiezes: true,
  eaux: true,
  echantillons: true,
  enveloppe: true,
  panache3d: true,
  filieres: false,
  gaz: true,
  delimitation: true,
  batiments: false,
  coursdeau: true,
  etiquettes: true,
  cadre: true,
}

export const REGLAGES_DEFAUT: Reglages = {
  affichage: '3d',
  couches: COUCHES_DEFAUT,
  fond: 'aucun',
  opaciteSol: 0.45,
  exag: null,
  classesMasquees: [],
  pointsMasques: [],
  compose: null,
  panache: true,
  parametreSol: null,
  seuilSol: '',
  enveloppe: false,
  coupe: { axe: 'aucune', valeur: null, inverse: false },
  etape: null,
  comparaison: null,
  solsALaDate: false,
  etendre: false,
  systeme: 'auto',
  saisies: {},
  methode: 'krigeage',
  representation: 'formations',
  formations: null,
  ecart: 0,
  parametreGaz: null,
  incertitude: false,
  probabilite: false,
  conditions: false,
  zonage: 'etat',
  couchesGeol: [],
  panacheVolume: true,
  anisotropieVerticale: 10,
  propositions: 3,
  hydro: HYDRO_DEFAUT,
  limitesCoursEau: false,
  revanche: 0.5,
  porosite: 0.2,
  epaisseur: 5,
  densite: 1.8,
  valeursSurvol: false,
  voisinsEnVolume: true,
  schema: {},
  echellesEaux: {},
}

export const LIBELLES_COUCHES: [NomCouche, string][] = [
  ['sol', 'Surface du sol'],
  ['geologie', 'Géologie'],
  ['forages', 'Forages (lithologie)'],
  ['equipement', 'Crépines et tubes'],
  ['pid', 'Mesures PID'],
  ['observations', 'Observations organoleptiques'],
  ['nappe', 'Surface de la nappe'],
  ['isopiezes', 'Isopièzes'],
  ['eaux', 'Ouvrages : niveau et concentration'],
  ['echantillons', 'Échantillons de sol'],
  ['gaz', 'Gaz du sol'],
  ['filieres', 'Terres par filière'],
  ['delimitation', 'Délimitation du panache (limite des ouvrages, emplacements proposés)'],
  ['batiments', 'Bâtiments et usages (BD TOPO)'],
  ['coursdeau', 'Cours d’eau (BD TOPO)'],
  ['etiquettes', 'Noms des forages'],
  ['cadre', 'Cadre, cotes, parcelles et nord'],
]

export const VUES: [Vue, string][] = [
  ['3d', 'Perspective'],
  ['dessus', 'Plan'],
  ['sud', 'Depuis le sud'],
  ['est', 'Depuis l’est'],
]

export type Preset = 'geologie' | 'nappe' | 'sols' | 'cibles' | 'ensemble'

export const PRESETS: Record<Preset, { libelle: string; couches: Partial<Couches>; opaciteSol: number; coupe: Reglages['coupe']; vue: Vue }> = {
  geologie: {
    libelle: 'Géologie',
    couches: { geologie: true, forages: true, nappe: false, isopiezes: false, eaux: false, echantillons: false, gaz: false, filieres: false, observations: false, pid: false, batiments: false, delimitation: false },
    opaciteSol: 0.25,
    coupe: { axe: 'y', valeur: null, inverse: false },
    vue: 'sud',
  },
  nappe: {
    libelle: 'Nappe et panache',
    couches: { geologie: false, forages: true, equipement: true, nappe: true, isopiezes: true, eaux: true, echantillons: false, gaz: false, filieres: false, observations: false, pid: false, coursdeau: true, delimitation: true },
    opaciteSol: 0.35,
    coupe: { axe: 'aucune', valeur: null, inverse: false },
    vue: '3d',
  },
  sols: {
    libelle: 'Sols et gaz',
    couches: { geologie: false, forages: true, nappe: false, isopiezes: false, eaux: false, echantillons: true, gaz: true, observations: true, pid: true, filieres: false, delimitation: false },
    opaciteSol: 0.3,
    coupe: { axe: 'aucune', valeur: null, inverse: false },
    vue: '3d',
  },
  cibles: {
    libelle: 'Bâtiments et usages',
    couches: { geologie: false, forages: true, equipement: false, nappe: true, isopiezes: false, eaux: true, echantillons: false, gaz: false, filieres: false, observations: false, pid: false, batiments: true, coursdeau: true },
    opaciteSol: 0.6,
    coupe: { axe: 'aucune', valeur: null, inverse: false },
    vue: '3d',
  },
  ensemble: {
    libelle: 'Vue d’ensemble',
    couches: { ...COUCHES_DEFAUT, batiments: false },
    opaciteSol: 0.45,
    coupe: { axe: 'aucune', valeur: null, inverse: false },
    vue: '3d',
  },
}
