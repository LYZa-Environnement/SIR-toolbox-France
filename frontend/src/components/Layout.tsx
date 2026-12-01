import { Suspense, useEffect } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import ErreurOutil from './ErreurOutil'
import BandeauDossier from './dossier/BandeauDossier'
import Footer from './Footer'
import Nav from './Nav'
import DepotGlobal from './dossier/DepotGlobal'
import './dossier/dossier.css'
import { activerInventaire } from '../lib/dossier/inventaire'
import { demarrer } from '../lib/dossier/session'

/** Shown while a tool's code is being downloaded (tools are loaded on demand). */
function Chargement() {
  return (
    <section className="section">
      <div className="container">
        <p className="lede" role="status">
          Chargement de l'outil…
        </p>
      </div>
    </section>
  )
}

export default function Layout() {
  const location = useLocation()
  // Files handed to the tools of the open dossier become datasets of the dossier.
  useEffect(() => {
    void demarrer().then(activerInventaire)
  }, [])
  return (
    <div style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
      <Nav />
      <BandeauDossier />
      <main style={{ flex: 1 }}>
        <ErreurOutil key={location.pathname}>
          <Suspense fallback={<Chargement />}>
            <Outlet />
          </Suspense>
        </ErreurOutil>
      </main>
      <Footer />
      <DepotGlobal />
    </div>
  )
}
