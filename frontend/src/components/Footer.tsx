import { Link } from 'react-router-dom'

const SOURCES = [
  { label: 'Géorisques — Bureau de recherches géologiques et minières', href: 'https://www.georisques.gouv.fr/' },
  { label: "Hub'Eau", href: 'https://hubeau.eaufrance.fr/' },
  { label: 'Géoplateforme de l’Institut national de l’information géographique et forestière', href: 'https://geoservices.ign.fr/' },
  { label: 'Inventaire national du patrimoine naturel — Muséum national d’histoire naturelle', href: 'https://inpn.mnhn.fr/' },
  { label: 'VigiEau', href: 'https://vigieau.gouv.fr/' },
  { label: 'Copernicus / CAMS', href: 'https://atmosphere.copernicus.eu/' },
]

const lien = { color: 'var(--color-accent-ink)' } as const

export default function Footer() {
  return (
    <footer className="pied">
      <div className="container pied__ligne">
        <Link to="/" style={lien} className="pied__marque">
          <strong>ERM</strong> SIR Toolbox France
        </Link>
        <details className="pied__sources">
          <summary>Sources des données</summary>
          <p>
            {SOURCES.map((source, index) => (
              <span key={source.href}>
                <a href={source.href} target="_blank" rel="noopener noreferrer" style={lien}>
                  {source.label}
                </a>
                {index < SOURCES.length - 1 && ' · '}
              </span>
            ))}
          </p>
        </details>
      </div>
      <div className="container pied__mention">
        Les données restituées appartiennent à leurs producteurs respectifs. Lecture documentaire : ne remplace ni une étude réglementaire, ni un avis
        d'expert.
      </div>
    </footer>
  )
}
