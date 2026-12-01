import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { cleOuvrage } from '../../lib/dossier/controles'
import type { JeuDonnees } from '../../lib/dossier/donnees'
import { fichierDuJeu } from '../../lib/dossier/inventaire'
import { chargerOuvrage, depasse, type DonneesOuvrage, type Tableau } from '../../lib/dossier/ouvrage'
import type { PointDossier } from '../../lib/dossier/points'
import type { ReglagesDossier } from '../../lib/dossier/format'
import type { PointRef } from '../../lib/dossier/association'
import { PastilleMatrice } from './JeuDonnees'

const fr = (x: number | null | undefined, unite = '') => (x === null || x === undefined ? '—' : `${x.toLocaleString('fr-FR', { maximumFractionDigits: 2 })}${unite}`)
const dateFr = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC' }) : iso)

const FAMILLES_POINT: Record<string, string> = {
  piezometre: 'Piézomètre',
  sondage: 'Sondage de sol',
  'gaz-sol': 'Piézair',
  'sous-dalle': 'Vapor pin',
  air: "Point de prélèvement d'air",
  traitement: 'Ouvrage de traitement',
  'eau-surface': "Point de prélèvement d'eau de surface",
  autre: 'Ouvrage',
}

function TableauResultats({ titre, t, seulementQuantifies }: { titre: string; t: Tableau; seulementQuantifies: boolean }) {
  if (!t.colonnes.length) return null
  const lignes = seulementQuantifies ? t.lignes.filter((l) => Object.values(l.valeurs).some((m) => !m.inferieur && m.valeur !== null)) : t.lignes
  const nbDep = t.lignes.reduce((n, l) => n + Object.values(l.valeurs).filter((m) => depasse(m, l.guide)).length, 0)
  return (
    <section className="dos-carte">
      <div className="dos-carte__entete">
        <h3 className="dos-h3">{titre}</h3>
        <span className="dos-note">
          {t.colonnes.length} colonne{t.colonnes.length > 1 ? 's' : ''} · {nbDep ? `${nbDep} dépassement${nbDep > 1 ? 's' : ''} de la valeur de comparaison` : 'aucun dépassement'}
        </span>
      </div>
      <div className="dos-table-boite">
        <table className="dos-table dos-table--resultats">
          <thead>
            <tr>
              <th scope="col">Composé</th>
              <th scope="col">Comparaison</th>
              {t.colonnes.map((c) => (
                <th key={c.id} scope="col" className="dos-nombre" title={c.profondeurFiche ? `Profondeur de prélèvement d’après la fiche : ${c.profondeurFiche}` : undefined}>
                  {c.libelle}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {lignes.map((l) => (
              <tr key={l.cle}>
                <th scope="row">
                  <span className="dos-table__titre dos-table__titre--petit">{l.nom}</span>
                  <span className="dos-note">
                    {l.famille} · {l.unite}
                  </span>
                </th>
                <td className="dos-note" title={l.guide?.source}>
                  {l.guide ? fr(l.guide.valeur) : '—'}
                </td>
                {t.colonnes.map((c) => {
                  const m = l.valeurs[c.id]
                  return (
                    <td key={c.id} className={`dos-nombre${depasse(m, l.guide) ? ' dos-depasse' : m?.inferieur ? ' dos-lq' : ''}`}>
                      {m ? m.brut.replace('.', ',') : ''}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {seulementQuantifies && lignes.length < t.lignes.length && (
        <p className="dos-note">
          {t.lignes.length - lignes.length} composé{t.lignes.length - lignes.length > 1 ? 's' : ''} jamais quantifié{t.lignes.length - lignes.length > 1 ? 's' : ''} masqué{t.lignes.length - lignes.length > 1 ? 's' : ''}.
        </p>
      )}
    </section>
  )
}

/** Everything the dossier knows of one well, borehole or probe. */
export default function FicheOuvrage({
  nom,
  jeux,
  place,
  points,
  reglages,
  refPoints,
  fermer,
}: {
  nom: string
  jeux: JeuDonnees[]
  place: Map<string, string | null>
  points: PointDossier[]
  reglages: ReglagesDossier
  refPoints: PointRef[]
  fermer: () => void
}) {
  const [donnees, setDonnees] = useState<{ cle: string; d: DonneesOuvrage } | null>(null)
  const [tout, setTout] = useState(false)
  const point = points.find((p) => cleOuvrage(p.nom) === cleOuvrage(nom)) ?? null
  const signature = `${nom}|${jeux.map((j) => `${j.id}:${j.modifie.le}`).join(',')}|${reglages.metaux}|${reglages.repere}`
  useEffect(() => {
    let actif = true
    chargerOuvrage(nom, jeux, place, fichierDuJeu, { metaux: reglages.metaux ?? 'sur site', repere: reglages.repere ?? 'r1' }, refPoints)
      .then((d) => actif && setDonnees({ cle: signature, d }))
      .catch((e) => actif && setDonnees({ cle: signature, d: { nom, fichiers: [], log: null, eaux: { colonnes: [], lignes: [] }, sols: { colonnes: [], lignes: [] }, gaz: { colonnes: [], lignes: [] }, niveaux: [], erreurs: [(e as Error).message] } }))
    return () => {
      actif = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature])
  const d = donnees?.cle === signature ? donnees.d : null
  const amont = reglages.amont?.some((a) => cleOuvrage(a) === cleOuvrage(nom))

  return (
    <div className="dos-fiche">
      <button type="button" className="dos-lien" onClick={fermer}>
        ← Tous les ouvrages
      </button>
      <div className="dos-fiche__tete">
        <div>
          <p className="dos-etape">{point ? FAMILLES_POINT[point.famille] ?? 'Ouvrage' : 'Ouvrage'}{amont ? ' · référence amont' : ''}</p>
          <h2 className="dos-h2">{nom}</h2>
          {point?.description && <p className="dos-note">{point.description}</p>}
        </div>
        <dl className="dos-caracteristiques">
          <div>
            <dt>Lambert 93</dt>
            <dd>{point ? `${fr(point.x93)} / ${fr(point.y93)}` : <Link to="/points">à ajouter aux points d'investigation</Link>}</dd>
          </div>
          <div>
            <dt>Terrain naturel</dt>
            <dd>{fr(point?.altitude ?? d?.log?.z, ' m NGF')}</dd>
          </div>
          <div>
            <dt>Repère</dt>
            <dd>{fr(point?.repere, ' m NGF')}</dd>
          </div>
          <div>
            <dt>Profondeur</dt>
            <dd>{fr(point?.profondeur ?? d?.log?.profondeur, ' m')}</dd>
          </div>
        </dl>
      </div>

      {!d ? (
        <p className="dos-note">Lecture des fichiers du dossier…</p>
      ) : (
        <>
          {d.erreurs.length > 0 && <p className="alerte">{d.erreurs.join(' ')}</p>}
          <label className="dos-case dos-case--ligne">
            <input type="checkbox" checked={tout} onChange={() => setTout((t) => !t)} />
            <span>Afficher aussi les composés jamais quantifiés</span>
          </label>
          <TableauResultats titre="Eaux souterraines" t={d.eaux} seulementQuantifies={!tout} />
          <TableauResultats titre="Sols" t={d.sols} seulementQuantifies={!tout} />
          <TableauResultats titre="Gaz du sol et air" t={d.gaz} seulementQuantifies={!tout} />

          <div className="dos-colonnes">
            {d.log && (
              <section className="dos-carte dos-principal">
                <h3 className="dos-h3">Log</h3>
                <p className="dos-note">
                  {fr(d.log.profondeur, ' m')} de profondeur{d.log.date ? ` · foré le ${dateFr(d.log.date)}` : ''}
                  {d.log.niveauEau !== null ? ` · eau à ${fr(d.log.niveauEau, ' m')} à la foration` : ''}
                  {d.log.equipement.some((e) => e.element === 'CREPINE')
                    ? ` · crépiné de ${d.log.equipement
                        .filter((e) => e.element === 'CREPINE')
                        .map((e) => `${fr(e.de)} à ${fr(e.a, ' m')}`)
                        .join(', ')}`
                    : ''}
                </p>
                <ul className="dos-log">
                  {d.log.lithologie.map((l, i) => (
                    <li key={i}>
                      <span className="dos-log__prof">
                        {fr(l.de)} – {fr(l.a)} m
                      </span>
                      <span>
                        <strong>{l.cle}</strong>
                        {l.description ? ` — ${l.description}` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {d.niveaux.length > 0 && (
              <section className="dos-carte dos-lateral">
                <h3 className="dos-h3">Niveaux d'eau</h3>
                <table className="dos-table dos-table--compacte">
                  <thead>
                    <tr>
                      <th scope="col">Date</th>
                      <th scope="col" className="dos-nombre">
                        Profondeur
                      </th>
                      <th scope="col" className="dos-nombre">
                        Cote
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.niveaux.map((n, i) => (
                      <tr key={i} title={n.source}>
                        <td>{dateFr(n.date)}</td>
                        <td className="dos-nombre">{fr(n.profondeur, ' m')}</td>
                        <td className="dos-nombre">{fr(n.charge, ' m NGF')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            )}
          </div>

          <section className="dos-carte">
            <h3 className="dos-h3">Fichiers où il apparaît</h3>
            {d.fichiers.length ? (
              <ul className="dos-exports">
                {d.fichiers.map((j) => (
                  <li key={j.id}>
                    <span>
                      <PastilleMatrice jeu={j} /> {j.fichier}
                    </span>
                    <span className="dos-note">{j.date ? dateFr(j.date) : ''}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="dos-note">Aucun fichier du dossier ne le cite encore.</p>
            )}
          </section>
        </>
      )}
    </div>
  )
}
