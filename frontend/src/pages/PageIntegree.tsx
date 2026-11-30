import { useEffect, useRef } from 'react'

/**
 * A standalone page (Logs de forage, Création maillage, Données
 * environnementales publiques) inside the application: same header, same
 * dossier banner, files dropped in it filed in the dossier like any other.
 * The page itself stays a plain HTML page (public/), shown in a frame.
 */
export default function PageIntegree({ page, titre }: { page: string; titre: string }) {
  const cadre = useRef<HTMLIFrameElement>(null)
  useEffect(() => {
    document.title = `${titre} — SIR Toolbox France`
  }, [titre])
  return (
    <iframe
      ref={cadre}
      title={titre}
      src={`${import.meta.env.BASE_URL}${page}`}
      className="page-integree"
      // The frame keeps the keyboard focus in the page it shows.
      onLoad={() => cadre.current?.contentWindow?.focus()}
    />
  )
}
