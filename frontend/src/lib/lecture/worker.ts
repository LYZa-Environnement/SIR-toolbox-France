/// <reference lib="webworker" />
/** Worker of the file readings (fonctions.ts). */

import { LECTURES, type NomLecture } from './fonctions.ts'

self.onmessage = async (e: MessageEvent<{ id: number; nom: NomLecture; args: unknown[] }>) => {
  const { id, nom, args } = e.data
  try {
    const resultat = await (LECTURES[nom] as (...a: unknown[]) => unknown)(...args)
    self.postMessage({ id, resultat })
  } catch (err) {
    self.postMessage({ id, erreur: err instanceof Error ? err.message : String(err), nomErreur: err instanceof Error ? err.name : '' })
  }
}
