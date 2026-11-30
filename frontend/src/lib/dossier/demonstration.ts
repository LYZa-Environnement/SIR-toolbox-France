/**
 * The demonstration dossier: a fictitious site (the example of the 3D model
 * and of Suivi temporel) written as the files a study really receives —
 * an ERM logs workbook, a soil lab report, groundwater lab reports of six
 * campaigns, a soil gas report, a table of points — and dropped in a dossier
 * kept in the browser's own storage (nothing on the disk, nothing shared).
 * Opened in one click to discover the tool or to train.
 */

import type { Cell } from '../resultats/parse.ts'
import type { Forage, ParametreSol, ValeurSol } from '../modele3d/types.ts'
import { ecrire, type Repertoire } from './acces'
import { APPLICATION, ecrireEnveloppe, ecrireFiche, FICHIER_FICHE, FORMAT, nouvelleFiche } from './format'
import { ajouterAuDossier } from './inventaire'
import { ouvrirRepertoire, signature } from './session'
import { rafraichirPoints } from './points'

export const NOM_DEMONSTRATION = 'Dossier de démonstration'

const virgule = (x: number) => String(Number(x.toPrecision(4))).replace('.', ',')

async function classeur(nom: string, feuilles: [string, Cell[][]][]): Promise<File> {
  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()
  for (const [titre, grille] of feuilles) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(grille), titre)
  const octets = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
  return new File([octets], nom, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}

/** A lab report as labs lay it out: samples in columns, a sampling date row, parameters by family. */
function rapport(echantillons: string[], date: string, parametres: { nom: string; cas: string; unite: string; famille: string; valeurs: (string | null)[] }[]): Cell[][] {
  const grille: Cell[][] = [['Rapport d’analyses — données fictives (démonstration SIR Toolbox)'], ["Désignation de l'échantillon", 'N° CAS', 'Unité', ...echantillons], ['Date de prélèvement', null, null, ...echantillons.map(() => date)]]
  let famille = ''
  for (const p of parametres) {
    if (!p.valeurs.some((v) => v !== null)) continue
    if (p.famille !== famille) {
      famille = p.famille
      grille.push([famille])
    }
    grille.push([p.nom, p.cas, p.unite, ...p.valeurs])
  }
  return grille
}

function logs(forages: Forage[]): [string, Cell[][]][] {
  return [
    ['Collars', [['Hole ID', 'Easting', 'Northing', 'Elevation', 'Ending Depth'], ...forages.map((f) => [f.nom, f.x, f.y, f.z, f.profondeur])]],
    ['Log Info', [['Hole ID', 'Starting Date'], ...forages.map((f) => [f.nom, f.date])]],
    ['Lithology', [['Hole ID', 'From', 'To', 'Lithology Keyword', 'Lithology Description'], ...forages.flatMap((f) => f.lithologie.map((l) => [f.nom, l.de, l.a, l.cle, l.description]))]],
    ['Well Construction', [['Hole ID', 'From', 'To', 'Item'], ...forages.flatMap((f) => f.equipement.map((e) => [f.nom, e.de, e.a, e.element]))]],
    ['PID', [['Hole ID', 'From', 'To', 'PID (ppm)'], ...forages.flatMap((f) => f.pid.map((p) => [f.nom, p.de, p.a, p.valeur]))]],
    ['Water Level', [['Hole ID', 'Depth'], ...forages.filter((f) => f.niveauEau !== null).map((f) => [f.nom, f.niveauEau])]],
    ['Samples', [['Hole ID', 'From', 'To', 'Sample ID'], ...forages.flatMap((f) => f.echantillons.map((e) => [f.nom, e.de, e.a, e.id]))]],
  ]
}

const brut = (v: ValeurSol | undefined) => (!v || v.valeur === null ? null : v.inferieur ? `<${virgule(v.valeur)}` : virgule(v.valeur))

function sols(forages: Forage[], parametres: ParametreSol[]): Cell[][] {
  const echantillons = forages.flatMap((f) => f.echantillons.filter((e) => Object.keys(e.resultats).length))
  return rapport(
    echantillons.map((e) => e.id),
    '2018-11-22',
    parametres.map((p) => ({ nom: p.eluat ? `${p.nom} (éluat)` : p.nom, cas: p.cas, unite: p.unite, famille: p.famille, valeurs: echantillons.map((e) => brut(e.resultats[p.cle])) })),
  )
}

/** Clears a folder of the browser's storage (a demonstration made again starts afresh). */
async function vider(rep: Repertoire) {
  const noms: string[] = []
  for await (const nom of rep.keys()) noms.push(nom)
  for (const nom of noms) await rep.removeEntry(nom, { recursive: true })
}

export const demonstrationDisponible = () => typeof navigator !== 'undefined' && !!navigator.storage?.getDirectory

/** Makes the demonstration dossier (again) and opens it; `surProgres` follows the files. */
export async function creerDemonstration(surProgres?: (texte: string) => void): Promise<void> {
  const racine = await navigator.storage.getDirectory()
  const rep = await racine.getDirectoryHandle(NOM_DEMONSTRATION, { create: true })
  surProgres?.('Préparation des fichiers…')
  await vider(rep)
  const fiche = nouvelleFiche('Démonstration — site fictif', 'DEMO', signature())
  await ecrire(rep, FICHIER_FICHE, ecrireFiche({ ...fiche, reglages: { amont: ['PZ1'], sousTitre: 'Site fictif — démonstration' } }))
  await ouvrirRepertoire(rep)

  const { exemple } = await import('../modele3d/exemple.ts')
  const ex = exemple()
  const fichiers: File[] = []
  fichiers.push(await classeur('Logs sondages et piézomètres.xlsx', logs(ex.forages)))
  fichiers.push(await classeur('Rapport labo sols 18-112201.xlsx', [['Résultats', sols(ex.forages, ex.parametresSol)]]))
  // The last six groundwater campaigns.
  const lots = [...(ex.eaux?.lots ?? [])].filter((l) => l.date).sort((a, b) => a.date.localeCompare(b.date)).slice(-6)
  for (const lot of lots) {
    const l = lot.lecture
    const grille = rapport(
      l.points.map((p) => p.nom),
      lot.date,
      l.parametres.CM.map((p) => ({ nom: p.nom, cas: p.cas, unite: p.unite, famille: p.famille, valeurs: l.points.map((pt) => l.valeurs.CM[pt.nom]?.[p.cle]?.brut ?? null) })),
    )
    fichiers.push(await classeur(`Rapport labo eaux ${lot.date}.xlsx`, [['Résultats', grille]]))
  }
  for (const g of ex.gaz ?? []) {
    const points = Object.keys(g.points)
    fichiers.push(
      await classeur(`Rapport labo gaz du sol ${g.date || '2019-03-14'}.xlsx`, [
        ['Résultats', rapport(points, g.date || '2019-03-14', g.parametres.map((p) => ({ nom: p.nom, cas: p.cas, unite: p.unite, famille: p.famille, valeurs: points.map((pt) => brut(g.points[pt][p.cle])) })))],
      ]),
    )
  }
  const lignes = ['Nom;Type;X;Y;Altitude', ...ex.forages.map((f) => `${f.nom};${/^(PZA|PA)\d/i.test(f.nom) ? 'Piézair' : f.equipement.some((e) => e.element === 'CREPINE') ? 'Piézomètre' : 'Sondage'};${f.x};${f.y};${f.z ?? ''}`)]
  fichiers.push(new File([lignes.join('\n')], 'Points levé géomètre.csv', { type: 'text/csv' }))
  // The points of the dossier (points.json), as Points d'investigation makes them from that file.
  const csv = fichiers[fichiers.length - 1]
  const { lireFichiers } = await import('../localisations/lecture.ts')
  const { synthese, pointsPourDossier } = await import('../localisations/synthese.ts')
  const { couches } = await lireFichiers([csv])
  const t = { le: new Date().toISOString(), par: signature() }
  await ecrire(
    rep,
    'points.json',
    ecrireEnveloppe({ application: APPLICATION, format: FORMAT, outil: 'points', version: 1, revision: 1, modifie: t, donnees: { couches, choix: {}, points: pointsPourDossier(synthese(couches, {})) } }),
  )

  void rafraichirPoints()
  surProgres?.(`Rangement de ${fichiers.length} fichiers…`)
  await ajouterAuDossier(
    fichiers.map((fichier) => ({ fichier })),
    (n) => surProgres?.(`Rangement : ${n} / ${fichiers.length}…`),
  )
}
