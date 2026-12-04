/**
 * The dossier's settings (Réglages), read and written by the tools: the
 * comparison values (metals on or off site, air reference level), the
 * tables' titles, the upgradient wells. Chosen once for the dossier, taken
 * up by every tool opened in it; a change made in a tool goes back to the
 * dossier. Used on the fly, a tool keeps its own choice and writes nothing.
 */
import type { OptionsGuides } from '../resultats/guides'
import type { ReglagesDossier } from './format'
import { dossierOuvert, modifierFiche } from './session'

/** The open dossier's settings; null on the fly or without a dossier. */
export function reglagesDossier(): ReglagesDossier | null {
  const d = dossierOuvert()
  return d ? (d.fiche.reglages ?? {}) : null
}

/** Comparison options of the open dossier, else the defaults (metals: background on site; air: R1). */
export function optionsGuidesDossier(): OptionsGuides {
  const r = reglagesDossier()
  return { metaux: r?.metaux ?? 'sur site', repere: r?.repere ?? 'r1' }
}

/** Writes settings back to the open dossier; nothing on the fly. Resolves to whether they were saved. */
export async function enregistrerReglages(m: Partial<ReglagesDossier>): Promise<boolean> {
  const r = reglagesDossier()
  if (!r) return false
  if (Object.entries(m).every(([k, v]) => JSON.stringify(r[k as keyof ReglagesDossier]) === JSON.stringify(v))) return true
  await modifierFiche((f) => ({ ...f, reglages: { ...f.reglages, ...m } }))
  return true
}
