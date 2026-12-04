import { useCallback, useEffect, useState } from 'react'
import AddressSearch from '../components/AddressSearch'
import FriseAerienne from '../components/FriseAerienne'
import RoseDesVents from '../components/RoseDesVents'
import SelecteurParcelles from '../components/SelecteurParcelles'
import ThemeSection from '../components/ThemeSection'
import { formatSurface, libelleParcelle } from '../lib/cadastre'
import { enregistrerSite, tracerOutil } from '../lib/dossier/session'
import { useDossier } from '../lib/dossier/useSynchroDossier'
import { RUBRIQUES } from '../themes'
import type { Site } from '../types/site'
import Chapo from '../components/Chapo'

const STORAGE_KEY = 'erm.site'

function loadSite(): Site | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    return raw ? (JSON.parse(raw) as Site) : null
  } catch {
    return null
  }
}

/** Jumps to a rubrique. The rubriques above it load as they come into view
 * and grow, pushing the target down, so the jump is re-aligned a few times
 * while the layout settles (a smooth scroll stops short of a moving target). */
function allerALaRubrique(id: string) {
  const cible = document.getElementById(id)
  if (!cible) return
  cible.scrollIntoView({ block: 'start' })
  for (const delai of [250, 700, 1500]) {
    setTimeout(() => {
      if (Math.abs(cible.getBoundingClientRect().top) > 40) cible.scrollIntoView({ block: 'start' })
    }, delai)
  }
}

export default function SiteSetting() {
  const [site, setSite] = useState<Site | null>(loadSite)
  // The site goes through two steps: an address, then the parcels that give it
  // a surface. Keeping them apart means the reader can come back and redraw
  // the footprint without losing the address, and that a restored session
  // lands on the readings rather than back in the selector.
  const [etape, setEtape] = useState<'adresse' | 'parcelles' | 'lecture'>(() => (loadSite() ? 'lecture' : 'adresse'))

  useEffect(() => {
    try {
      if (site) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(site))
      else sessionStorage.removeItem(STORAGE_KEY)
    } catch {
      // A blocked sessionStorage only costs the convenience of keeping the
      // address across a reload — never the page itself.
    }
  }, [site])

  // The site of the open dossier is the one shown: on opening the dossier,
  // and when a colleague changes it. Adjusted during render, once per change.
  const dossier = useDossier()
  const siteDossier = dossier.etat === 'ouvert' ? dossier.dossier.fiche.site : null
  const cleDossier = dossier.etat === 'ouvert' ? `${dossier.dossier.fiche.id}:${JSON.stringify(siteDossier)}` : null
  const [cleSuivie, setCleSuivie] = useState<string | null>(null)
  if (cleDossier !== cleSuivie) {
    setCleSuivie(cleDossier)
    if (siteDossier && JSON.stringify(siteDossier) !== JSON.stringify(site)) {
      setSite(siteDossier)
      setEtape('lecture')
    }
  }

  // A site chosen here becomes the dossier's site, taken up by the other tools.
  const garderDansLeDossier = useCallback((s: Site) => {
    void enregistrerSite(s)
      .then((f) => f && tracerOutil('site-setting'))
      .catch(() => undefined)
  }, [])

  // A dossier opened with no site yet takes the one already on screen.
  useEffect(() => {
    if (cleDossier && !siteDossier && site && etape === 'lecture') garderDansLeDossier(site)
    // Only when another dossier is opened or its site changes, not on each change of the screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cleDossier])

  const handleSelect = useCallback(
    (selected: Site) => {
      const s = { ...selected, adresseLat: selected.lat, adresseLon: selected.lon }
      setSite(s)
      setEtape('parcelles')
      garderDansLeDossier(s)
    },
    [garderDansLeDossier],
  )

  const handleValider = useCallback(
    (valide: Site) => {
      setSite(valide)
      setEtape('lecture')
      garderDansLeDossier(valide)
    },
    [garderDansLeDossier],
  )

  const handleAnnuler = useCallback(() => {
    setSite(null)
    setEtape('adresse')
  }, [])

  return (
    <>
      <section className="section">
        <div className="container">
          <p className="eyebrow">Assistant Site Setting</p>
          <h1 style={{ maxWidth: '20ch' }}>Ce que les données publiques disent d'une adresse</h1>
          <Chapo>
            Saisissez une adresse : la plateforme interroge les bases publiques françaises et européennes — Géorisques, Hub'Eau, IGN, INPN,
            GIS Sol, Copernicus — et restitue cinq lectures cartographiées de son environnement, avec les sources, les distances et les
            limites de chaque donnée.
          </Chapo>

          <div style={{ maxWidth: '36rem', margin: '2rem 0 1rem' }}>
            <AddressSearch onSelect={handleSelect} />
          </div>

          {site ? (
            <div className="card" style={{ maxWidth: '36rem' }}>
              <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--color-muted)' }}>Site étudié</p>
              <strong style={{ fontSize: '1.05rem' }}>{site.label}</strong>
              <p style={{ margin: '0.5rem 0 0', fontSize: '0.85rem', color: 'var(--color-muted)' }}>
                {site.parcelles && site.parcelles.length > 0 ? (
                  <>
                    {site.parcelles.length > 1 ? `${site.parcelles.length} parcelles` : 'Parcelle'}{' '}
                    {site.parcelles.map(libelleParcelle).join(', ')} — {formatSurface(site.surfaceM2 ?? 0)} — commune {site.city} (
                    {site.citycode})
                  </>
                ) : (
                  <>
                    Point d'adresse : {site.lat.toFixed(5)}, {site.lon.toFixed(5)} — commune {site.city} ({site.citycode})
                  </>
                )}
              </p>
              {etape === 'lecture' && (
                <button
                  type="button"
                  className="btn btn--ghost"
                  style={{ marginTop: '0.9rem' }}
                  onClick={() => setEtape('parcelles')}
                >
                  Modifier l'emprise
                </button>
              )}
            </div>
          ) : (
            <p style={{ margin: '0.5rem 0 0', fontSize: '0.92rem', color: 'var(--color-muted)', maxWidth: '36rem' }}>
              L'ensemble des données présentées est consulté en direct depuis des sources officielles publiques.
            </p>
          )}

          {site && etape === 'lecture' && (
            <nav style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', marginTop: '1.5rem' }}>
              {RUBRIQUES.map((rubrique) => (
                // The app routes on the URL hash, so a plain "#eau" anchor would be
                // read as a route and land on the home page: scroll instead.
                <a
                  key={rubrique.id}
                  href={`#${rubrique.id}`}
                  onClick={(e) => {
                    e.preventDefault()
                    allerALaRubrique(rubrique.id)
                  }}
                  className="badge"
                  style={{ textDecoration: 'none', color: 'var(--color-accent)', background: 'var(--color-accent-soft)' }}
                >
                  {rubrique.titre}
                </a>
              ))}
            </nav>
          )}
        </div>
      </section>

      {site && etape === 'parcelles' && <SelecteurParcelles key={`${site.adresseLat ?? site.lat},${site.adresseLon ?? site.lon}`} site={site} onValider={handleValider} onAnnuler={handleAnnuler} />}

      {site &&
        etape === 'lecture' &&
        RUBRIQUES.map((rubrique) => (
          <ThemeSection
            key={rubrique.id}
            id={rubrique.id}
            titre={rubrique.titre}
            sousTitre={rubrique.sousTitre}
            site={site}
            build={rubrique.build}
          >
            {() => (
              <>
                {rubrique.id === 'air' && <RoseDesVents site={site} />}
                {rubrique.id === 'sol' && <FriseAerienne site={site} />}
              </>
            )}
          </ThemeSection>
        ))}
    </>
  )
}
