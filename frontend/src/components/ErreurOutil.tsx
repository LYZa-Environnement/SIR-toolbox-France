import { Component, type ErrorInfo, type ReactNode } from 'react'

interface Etat {
  erreur: Error | null
}

/**
 * An error in a tool shows a message instead of a blank page: what happened,
 * and a way back. The rest of the site (header, dossier banner) stays.
 */
/** Keyed by the page in the layout: another page starts without the error. */
export default class ErreurOutil extends Component<{ children: ReactNode }, Etat> {
  state: Etat = { erreur: null }

  static getDerivedStateFromError(erreur: Error): Etat {
    return { erreur }
  }

  componentDidCatch(erreur: Error, info: ErrorInfo) {
    console.error('Erreur dans l’outil :', erreur, info.componentStack)
  }

  render() {
    const { erreur } = this.state
    if (!erreur) return this.props.children
    return (
      <section className="section">
        <div className="container">
          <p className="eyebrow">Erreur</p>
          <h1 style={{ maxWidth: '24ch' }}>Cet outil a rencontré une erreur</h1>
          <p className="lede">
            L’affichage s’est interrompu. Votre travail enregistré dans le dossier n’est pas touché. Rechargez la page ; si l’erreur revient, transmettez le message
            ci-dessous.
          </p>
          <pre style={{ whiteSpace: 'pre-wrap', padding: '0.8rem 1rem', background: 'var(--color-section)', borderRadius: 6, fontSize: '0.85rem' }}>{erreur.message}</pre>
          <p style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
            <button type="button" className="btn" onClick={() => window.location.reload()}>
              Recharger la page
            </button>
            <a className="btn btn--ghost" href={`${import.meta.env.BASE_URL}#/`}>
              Accueil
            </a>
            <a className="btn btn--ghost" href={`${import.meta.env.BASE_URL}#/diagnostic`}>
              Diagnostic
            </a>
          </p>
        </div>
      </section>
    )
  }
}
