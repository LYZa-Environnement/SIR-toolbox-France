import { lazy } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import Accueil from './pages/Accueil'
// Each tool is loaded only when opened: the home page no longer downloads
// every tool, their reference data and their libraries up front.
const SiteSetting = lazy(() => import('./pages/SiteSetting'))
const ResultatsLabo = lazy(() => import('./pages/ResultatsLabo'))
const SuiviTemporel = lazy(() => import('./pages/SuiviTemporel'))
const ConformiteRejets = lazy(() => import('./pages/ConformiteRejets'))
const VerificationLivrables = lazy(() => import('./pages/VerificationLivrables'))
const InterpretationPfas = lazy(() => import('./pages/InterpretationPfas'))
const Chromatogrammes = lazy(() => import('./pages/Chromatogrammes'))
const Reseaux = lazy(() => import('./pages/Reseaux'))
const Modele3D = lazy(() => import('./pages/Modele3D'))
const Cartographie = lazy(() => import('./pages/Cartographie'))
const Localisations = lazy(() => import('./pages/Localisations'))
const Dossier = lazy(() => import('./pages/Dossier'))
const PageIntegree = lazy(() => import('./pages/PageIntegree'))
const Diagnostic = lazy(() => import('./pages/Diagnostic'))

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Accueil />} />
        <Route path="/site-setting" element={<SiteSetting />} />
        <Route path="/resultats-labo" element={<ResultatsLabo />} />
        <Route path="/suivi-temporel" element={<SuiviTemporel />} />
        <Route path="/conformite-rejets" element={<ConformiteRejets />} />
        <Route path="/verification-livrables" element={<VerificationLivrables />} />
        <Route path="/interpretation-pfas" element={<InterpretationPfas />} />
        <Route path="/chromatogrammes" element={<Chromatogrammes />} />
        <Route path="/reseaux" element={<Reseaux />} />
        <Route path="/modele-3d" element={<Modele3D />} />
        <Route path="/cartographie" element={<Cartographie />} />
        <Route path="/points" element={<Localisations />} />
        <Route path="/dossier" element={<Dossier />} />
        <Route path="/diagnostic" element={<Diagnostic />} />
        <Route path="/logs-forage" element={<PageIntegree page="logs-forage.html" titre="Logs de forage" />} />
        <Route path="/creation-maillage" element={<PageIntegree page="creation-maillage.html" titre="Création maillage" />} />
        <Route path="/donnees-environnementales" element={<PageIntegree page="donnees-environnementales.html" titre="Données environnementales publiques" />} />
        {/* Conditions de la nappe now lives in Résultats labo (groundwater). */}
        <Route path="/conditions-nappe" element={<Navigate to="/resultats-labo" replace />} />
        <Route path="/declaration-iota" element={<Navigate to="/verification-livrables" replace />} />
        <Route path="/conversion" element={<Navigate to="/resultats-labo" replace />} />

        {/* Former pages no longer exist; old links land on the home page
            rather than a blank screen. */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
