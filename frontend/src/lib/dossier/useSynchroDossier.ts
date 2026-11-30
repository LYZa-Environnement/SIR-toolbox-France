import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { abonnerPoints, lireEtatPoints, rafraichirPoints, suivrePoints, type EtatPoints } from './points'
import { abonnerInventaire, activerInventaire, lireEtatInventaire, type EtatInventaire } from './inventaire'
import { abonner, demarrer, enVolee, lireEtat, type EtatSession } from './session'
import { synchroActive, SynchroOutil, type EtatSynchro, type OptionsSynchro } from './synchro'
import { recevoir, type Transmission } from './transmission'

/**
 * Keeps a tool's work in the open dossier.
 *
 *   const sauve = useMemo(() => ({ fichiers, reglages }), [fichiers, reglages])
 *   useSynchroDossier({ outil: 'suivi-temporel', version: 1, etat: sauve, appliquer, estVide: fichiers.length === 0 })
 *
 * `etat` must be memoised: every new value is a change, saved a moment later
 * (nothing is written when it encodes to what is already on disk).
 */
export function useSynchroDossier<T>({
  outil,
  version,
  etat,
  appliquer,
  estVide,
  migrer,
}: {
  outil: string
  version: number
  etat: T
  appliquer: (donnees: T) => void
  estVide: boolean
  migrer?: OptionsSynchro<T>['migrer']
}): EtatSynchro {
  const options: OptionsSynchro<T> = { outil, version, lire: () => etat, appliquer, estVide: () => estVide, migrer }
  const [synchro] = useState(() => new SynchroOutil<T>(options))
  // The callbacks of this render, before any effect can call them.
  useLayoutEffect(() => synchro.configurer(options))
  useEffect(() => {
    synchro.attacher()
    return () => synchro.detacher()
  }, [synchro])
  useEffect(() => synchro.signaler(), [synchro, etat])
  return useSyncExternalStore(synchro.abonner, synchro.lireEtat)
}

const AUCUN: EtatSession = { etat: 'aucun' }
const lireEtatOutils = (): EtatSession => (enVolee() ? AUCUN : lireEtat())

/** The dossier the tools of this tab work in: none while they are used on the fly. */
export function useDossier(): EtatSession {
  useEffect(() => void demarrer(), [])
  return useSyncExternalStore(abonner, lireEtatOutils)
}

/** The dossier open in this tab, even while tools are used on the fly (home page, dossier page). */
export function useDossierReel(): EtatSession {
  useEffect(() => void demarrer(), [])
  return useSyncExternalStore(abonner, lireEtat)
}

/** Whether tools are used on the fly in this tab. */
export function useVolee(): boolean {
  useEffect(() => void demarrer(), [])
  return useSyncExternalStore(abonner, enVolee)
}

/** The datasets of the open dossier (donnees/), read again when coming back to the tab. */
export function useInventaire(): EtatInventaire {
  useEffect(() => {
    void demarrer().then(activerInventaire)
  }, [])
  return useSyncExternalStore(abonnerInventaire, lireEtatInventaire)
}

/**
 * Files handed to this tool by the dossier ("Analyser et exporter"): `recevoir`
 * is called once, after the tool has taken up its saved work (it would
 * otherwise ask which one to keep), with the files and the options.
 */
export function useTransmission<O>(outil: string, surReception: (t: Transmission<O>) => void) {
  const [recue, setRecue] = useState<Transmission<O> | null>(null)
  useEffect(() => {
    let actif = true
    let essais = 0
    let minuteur: ReturnType<typeof setTimeout> | undefined
    const essayer = () => {
      if (!actif) return
      // Wait (a few seconds at most) for the dossier's own copy of the tool to be read.
      if (synchroActive()?.lireEtat().statut.etat === 'chargement' && essais++ < 100) {
        minuteur = setTimeout(essayer, 100)
        return
      }
      void recevoir<O>(outil).then((t) => {
        if (actif && t) setRecue(t)
      })
    }
    void demarrer().then(() => {
      minuteur = setTimeout(essayer, 100)
    })
    return () => {
      actif = false
      clearTimeout(minuteur)
    }
  }, [outil])
  const rappel = useRef(surReception)
  useLayoutEffect(() => {
    rappel.current = surReception
  })
  useEffect(() => {
    if (recue) rappel.current(recue)
  }, [recue])
}

/**
 * The investigation points of the open dossier (see points.ts), read again
 * when the tool opens and when the tab comes back to the front.
 */
export function usePointsDossier(): EtatPoints {
  useEffect(() => {
    void demarrer().then(() => {
      suivrePoints()
      void rafraichirPoints()
    })
  }, [])
  return useSyncExternalStore(abonnerPoints, lireEtatPoints)
}
