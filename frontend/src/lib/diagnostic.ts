/**
 * The diagnostic journal: what the page did, step by step, with durations,
 * the size of the data, the page's long tasks (with the step running at the
 * time) and a heartbeat every second. Written to localStorage as it goes, so
 * that after a freeze — even a tab closed by the browser — the Diagnostic page
 * shows where it stopped.
 *
 * Runs in the browser; every call is harmless where storage is unavailable.
 */

const CLE = 'sir-diagnostic'
const MAX = 400

export type TypeEntree = 'session' | 'debut' | 'fin' | 'erreur' | 'note' | 'blocage' | 'pouls'

export interface Entree {
  /** Milliseconds since the session's start. */
  t: number
  type: TypeEntree
  nom: string
  details?: string
  duree?: number
  /** JS memory in MB, where the browser gives it. */
  memoire?: number
}

export interface Journal {
  debut: string
  page: string
  agent: string
  entrees: Entree[]
}

let journal: Journal | null = null
let origine = 0
const enCours: string[] = []
let observateur: PerformanceObserver | null = null
let pouls: ReturnType<typeof setInterval> | null = null

function memoire(): number | undefined {
  const m = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory
  return m ? Math.round(m.usedJSHeapSize / 1048576) : undefined
}

function ecrire() {
  if (!journal) return
  try {
    localStorage.setItem(CLE, JSON.stringify(journal))
  } catch {
    /* storage full or blocked */
  }
}

function ajouter(e: Omit<Entree, 't' | 'memoire'>, persister = true) {
  if (!journal) return
  const entree: Entree = { t: Math.round(performance.now() - origine), memoire: memoire(), ...e }
  // The heartbeat replaces the previous one: the journal keeps the steps, not 1 000 beats.
  const dernier = journal.entrees.at(-1)
  if (entree.type === 'pouls' && dernier?.type === 'pouls') journal.entrees[journal.entrees.length - 1] = entree
  else journal.entrees.push(entree)
  if (journal.entrees.length > MAX) journal.entrees.splice(1, journal.entrees.length - MAX)
  if (persister) ecrire()
}

/** Starts a new journal (the previous one is replaced). */
export function demarrerDiagnostic(page: string) {
  arreterDiagnostic()
  origine = performance.now()
  enCours.length = 0
  journal = { debut: new Date().toISOString(), page, agent: typeof navigator !== 'undefined' ? navigator.userAgent : '', entrees: [] }
  ajouter({ type: 'session', nom: page })
  try {
    observateur = new PerformanceObserver((liste) => {
      for (const e of liste.getEntries()) {
        if (e.duration < 200) continue
        ajouter({ type: 'blocage', nom: enCours.at(-1) ?? '(hors étape suivie)', duree: Math.round(e.duration), details: `commencé à ${Math.round(e.startTime - origine)} ms` })
      }
    })
    observateur.observe({ type: 'longtask', buffered: false })
  } catch {
    observateur = null
  }
  pouls = setInterval(() => ajouter({ type: 'pouls', nom: enCours.at(-1) ?? '' }), 1000)
}

export function arreterDiagnostic() {
  observateur?.disconnect()
  observateur = null
  if (pouls) clearInterval(pouls)
  pouls = null
}

/** A note in the journal (sizes, a decision). */
export function noter(nom: string, details?: string) {
  ajouter({ type: 'note', nom, details })
}

/** A synchronous step: written before it runs, so that a freeze inside it shows. */
export function etape<T>(nom: string, fn: () => T, details?: () => string): T {
  if (!journal) return fn()
  ajouter({ type: 'debut', nom })
  enCours.push(nom)
  const t0 = performance.now()
  try {
    const r = fn()
    ajouter({ type: 'fin', nom, duree: Math.round(performance.now() - t0), details: details?.() })
    return r
  } catch (e) {
    ajouter({ type: 'erreur', nom, duree: Math.round(performance.now() - t0), details: (e as Error)?.message })
    throw e
  } finally {
    const i = enCours.lastIndexOf(nom)
    if (i >= 0) enCours.splice(i, 1)
  }
}

/** An asynchronous step (a reading, a calculation in a worker). */
export async function etapeAsync<T>(nom: string, fn: () => Promise<T>, details?: (r: T) => string): Promise<T> {
  if (!journal) return fn()
  ajouter({ type: 'debut', nom })
  const t0 = performance.now()
  try {
    const r = await fn()
    ajouter({ type: 'fin', nom, duree: Math.round(performance.now() - t0), details: details?.(r) })
    return r
  } catch (e) {
    ajouter({ type: 'erreur', nom, duree: Math.round(performance.now() - t0), details: (e as Error)?.message })
    throw e
  }
}

/** The journal saved by the last session (possibly one that froze). */
export function journalEnregistre(): Journal | null {
  try {
    const t = localStorage.getItem(CLE)
    return t ? (JSON.parse(t) as Journal) : null
  } catch {
    return null
  }
}

/** The journal as text, to send. */
export function rapport(j: Journal): string {
  const lignes = [`Diagnostic — ${j.page} — ${j.debut}`, j.agent, '']
  for (const e of j.entrees) {
    const t = `${(e.t / 1000).toFixed(1).padStart(7)} s`
    const mem = e.memoire !== undefined ? ` [${e.memoire} Mo]` : ''
    const duree = e.duree !== undefined ? ` (${e.duree} ms)` : ''
    const det = e.details ? ` — ${e.details}` : ''
    lignes.push(`${t}  ${e.type.padEnd(7)} ${e.nom}${duree}${det}${mem}`)
  }
  return lignes.join('\n')
}

/** Runs often (a frame): not written, only named in the long tasks it causes. */
export function marquer<T>(nom: string, fn: () => T): T {
  if (!journal) return fn()
  enCours.push(nom)
  try {
    return fn()
  } finally {
    enCours.pop()
  }
}
