/**
 * The plume in plan, campaign after campaign: the same kriged fields as the
 * 3D view (interpolation, stretch along the flow, aquifer), one map per
 * campaign on one extent and one colour scale, so that they compare.
 *
 * `cartesPanache` computes (in the worker); `carteSvg` draws a map as SVG
 * text and `plancheSvg` all of them on one sheet, for the screen and the
 * exports alike.
 */

import type { Base } from '../suivi/modele.ts'
import { formatDate } from '../suivi/dates.ts'
import { COULEUR_NQ, COULEUR_SOUS_PALIERS, couleurValeur, RAMPE, type Echelle } from './couleurs.ts'
import { fr } from './format.ts'
import { RAPPORT_ANISOTROPIE } from './hydrogeologie.ts'
import { pasRond, type Grille, type PointValeur } from './interpolation.ts'
import { isolignes, nappeCampagne, niveauxIsolignes, panache, CLASSES_CONCENTRATION, type Modele, type ValeurPoint } from './modele.ts'

export interface CartePanache {
  campagne: string
  date: string
  regime: 'HE' | 'BE' | null
  valeurs: ValeurPoint[]
  /** On the ground grid's nodes: log10 of the concentration, or the value (field readings). */
  champ: Float64Array | null
  /** Wells the field rests on. */
  n: number
  isopiezes: ReturnType<typeof isolignes>
  /** Direction the water flows to at this campaign (degrees from north). */
  azimut: number | null
}

/**
 * One map per campaign where the compound was analysed. `azimutDefaut`: the
 * flow used when a campaign has none of its own, as in the 3D view.
 */
export function cartesPanache(
  m: Modele,
  base: Base,
  compose: string,
  limites: PointValeur[],
  o: { lineaire: boolean; anisotropie: boolean; azimutDefaut: number | null; garder: Uint8Array | null },
): CartePanache[] {
  const out: CartePanache[] = []
  for (const c of base.campagnes) {
    if (!base.resultats.some((r) => r.compose === compose && r.campagne === c.id && !r.exclu)) continue
    const nappe = nappeCampagne(m, base, c.id, limites)
    const propre = nappe.ecoulement?.azimut ?? null
    const azimut = propre ?? o.azimutDefaut
    const p = panache(m, base, compose, c.id, o.lineaire, false, {
      anisotropie: o.anisotropie && azimut !== null ? { azimut, rapport: RAPPORT_ANISOTROPIE } : null,
      garder: o.garder,
    })
    if (!p.valeurs.length) continue
    const places = new Set(m.points.filter((x) => x.place).map((x) => x.cle))
    out.push({
      campagne: c.id,
      date: c.date,
      regime: c.regime,
      valeurs: p.valeurs,
      champ: p.champ,
      n: p.valeurs.filter((v) => places.has(v.cle)).length,
      isopiezes: nappe.grille ? isolignes(nappe.grille, niveauxIsolignes(nappe.grille)) : [],
      azimut: propre,
    })
  }
  return out
}

export interface Cadre {
  xmin: number
  xmax: number
  ymin: number
  ymax: number
}

/** The extent common to all the maps: everything estimated at any campaign and every sampled well, with a margin. */
export function cadreCartes(m: Modele, cartes: CartePanache[]): Cadre {
  const g = m.sol
  const c = { xmin: Infinity, xmax: -Infinity, ymin: Infinity, ymax: -Infinity }
  const voir = (x: number, y: number) => {
    c.xmin = Math.min(c.xmin, x)
    c.xmax = Math.max(c.xmax, x)
    c.ymin = Math.min(c.ymin, y)
    c.ymax = Math.max(c.ymax, y)
  }
  for (const k of cartes) {
    for (const v of k.valeurs) voir(v.x, v.y)
    k.champ?.forEach((v, q) => {
      if (Number.isFinite(v)) voir(g.x0 + (q % g.nx) * g.dx, g.y0 + Math.floor(q / g.nx) * g.dy)
    })
  }
  if (!Number.isFinite(c.xmin)) return m.emprise
  const marge = Math.max(5, 0.04 * Math.max(c.xmax - c.xmin, c.ymax - c.ymin))
  return { xmin: c.xmin - marge, xmax: c.xmax + marge, ymin: c.ymin - marge, ymax: c.ymax + marge }
}

/** Height of a map `largeur` wide on this extent, kept between a strip and a column. */
export const hauteurCarte = (c: Cadre, largeur: number) => Math.round(Math.min(1.1, Math.max(0.45, (c.ymax - c.ymin) / (c.xmax - c.xmin))) * largeur)

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const n1 = (x: number) => Math.round(x * 10) / 10

/** The field as filled runs of small cells, bilinear between the nodes: classes with clean edges, no raster needed. */
function plages(g: Grille, champ: Float64Array, e: Echelle, X: (x: number) => number, Y: (y: number) => number, finesse: number): string {
  const parCouleur = new Map<string, string[]>()
  const pas = 1 / finesse
  for (let j = 0; j < g.ny - 1; j++)
    for (let l = 0; l < finesse; l++) {
      const w = (l + 0.5) * pas
      const y = g.y0 + (j + l * pas) * g.dy
      let debut = 0
      let courante: string | null = null
      const fermer = (fin: number) => {
        if (courante === null) return
        const x0 = n1(X(g.x0 + debut * g.dx))
        const x1 = n1(X(g.x0 + fin * g.dx) + 0.4)
        const haut = n1(Y(y + pas * g.dy))
        const bas = n1(Y(y) + 0.4)
        ;(parCouleur.get(courante) ?? parCouleur.set(courante, []).get(courante)!).push(`M${x0} ${haut}H${x1}V${bas}H${x0}z`)
      }
      for (let i = 0; i < g.nx - 1; i++) {
        const a = champ[j * g.nx + i]
        const b = champ[j * g.nx + i + 1]
        const c = champ[(j + 1) * g.nx + i]
        const d = champ[(j + 1) * g.nx + i + 1]
        for (let k = 0; k < finesse; k++) {
          const u = (k + 0.5) * pas
          const v = (1 - w) * ((1 - u) * a + u * b) + w * ((1 - u) * c + u * d)
          const couleur = Number.isFinite(v) ? couleurValeur(e.lineaire ? v : 10 ** v, false, e) : null
          if (couleur === courante) continue
          fermer(i + k * pas)
          courante = couleur
          debut = i + k * pas
        }
      }
      fermer(g.nx - 1)
    }
  return [...parCouleur].map(([c, d]) => `<path fill="${c}" d="${d.join('')}"/>`).join('')
}

export interface OptionsCarte {
  modele: Modele
  carte: CartePanache
  cadre: Cadre
  echelle: Echelle
  unite: string
  largeur: number
  /** Names and values at the wells, water table, flow, scale bar: the large map; else a thumbnail. */
  detail: boolean
  /** Ground image over the model's extent (URL, or data URL for the exports). */
  fond?: string | null
  /** Contours of the water table. */
  isopiezes?: boolean
}

/** One map, as the inside of an SVG `largeur` × `hauteurCarte(cadre, largeur)`. */
function dessin(o: OptionsCarte, id: string): string {
  const { modele: m, carte: k, cadre: c, echelle: e, largeur, detail } = o
  const hauteur = hauteurCarte(c, largeur)
  // One scale on both axes, centred: a plan is not distorted.
  const s = Math.min(largeur / (c.xmax - c.xmin), hauteur / (c.ymax - c.ymin))
  const ox = (largeur - s * (c.xmax - c.xmin)) / 2
  const oy = (hauteur - s * (c.ymax - c.ymin)) / 2
  const X = (x: number) => ox + (x - c.xmin) * s
  const Y = (y: number) => hauteur - oy - (y - c.ymin) * s
  const g = m.sol
  const t: string[] = [`<clipPath id="${id}"><rect width="${largeur}" height="${hauteur}"/></clipPath><g clip-path="url(#${id})"><rect width="${largeur}" height="${hauteur}" fill="#f7f9f9"/>`]
  if (o.fond) {
    const p = m.emprise
    t.push(`<image href="${xml(o.fond)}" x="${n1(X(p.xmin))}" y="${n1(Y(p.ymax))}" width="${n1((p.xmax - p.xmin) * s)}" height="${n1((p.ymax - p.ymin) * s)}" preserveAspectRatio="none"/>`)
  }
  if (k.champ) {
    // Cells of about 3 px on the large map, 2 on a thumbnail's coarser drawing.
    const finesse = Math.min(8, Math.max(1, Math.round((g.dx * s) / (detail ? 3 : 2.5))))
    t.push(`<g opacity="${o.fond ? 0.68 : 0.85}">${plages(g, k.champ, e, X, Y, finesse)}</g>`)
    if (e.reference && !e.lineaire) {
      const segments = isolignes({ ...g, valeurs: k.champ }, [Math.log10(e.reference)]).flatMap((l) => l.segments)
      if (segments.length) t.push(`<path d="${segments.map(([a, b, x, y]) => `M${n1(X(a))} ${n1(Y(b))}L${n1(X(x))} ${n1(Y(y))}`).join('')}" fill="none" stroke="#7a120c" stroke-width="${detail ? 2.2 : 1.4}" stroke-linecap="round"/>`)
    }
  }
  for (const anneau of m.parcelles ?? []) t.push(`<path d="M${anneau.map(([x, y]) => `${n1(X(x))} ${n1(Y(y))}`).join('L')}z" fill="none" stroke="#0d2421" stroke-width="${detail ? 1.6 : 1}" stroke-dasharray="${detail ? '7 4' : '4 3'}"/>`)
  if (detail && o.isopiezes) {
    for (const l of k.isopiezes) {
      t.push(`<path d="${l.segments.map(([a, b, x, y]) => `M${n1(X(a))} ${n1(Y(b))}L${n1(X(x))} ${n1(Y(y))}`).join('')}" fill="none" stroke="#1f5f9c" stroke-width="1.2"/>`)
      const [a, b] = l.segments[Math.floor(l.segments.length / 2)]
      t.push(`<text x="${n1(X(a))}" y="${n1(Y(b))}" font-size="11" fill="#1f5f9c" ${HALO}>${xml(fr(l.niveau))}</text>`)
    }
  }
  const mesures = new Map(k.valeurs.map((v) => [v.cle, v]))
  // Wells of the monitoring not sampled at this campaign: hollow, the field does not rest on them.
  for (const p of m.points) {
    if (!p.place || !p.ouvrage || mesures.has(p.cle)) continue
    t.push(`<circle cx="${n1(X(p.x))}" cy="${n1(Y(p.y))}" r="${detail ? 4 : 2}" fill="#fff" stroke="#8f9c9a"/>`)
    if (detail) t.push(`<text x="${n1(X(p.x) + 7)}" y="${n1(Y(p.y) + 4)}" font-size="11" fill="#5f6b6b" ${HALO}>${xml(p.nom)}</text>`)
  }
  for (const v of k.valeurs) {
    const [x, y] = [n1(X(v.x)), n1(Y(v.y))]
    const texte = `${v.resultat.brut} ${o.unite}`
    t.push(
      `<g${detail ? ` data-cle="${xml(v.cle)}" style="cursor:pointer"` : ''}><title>${xml(`${v.nom} : ${texte}`)}</title><circle cx="${x}" cy="${y}" r="${detail ? 6 : 2.8}" fill="${couleurValeur(v.resultat.valeur, v.resultat.inferieur, e)}" stroke="#fff" stroke-width="${detail ? 2 : 0.8}"/><circle cx="${x}" cy="${y}" r="${detail ? 7 : 3.2}" fill="none" stroke="#0d2421" stroke-width="${detail ? 1 : 0.6}"/>`,
    )
    if (detail) {
      // Label on the side with room.
      const gauche = x > largeur - 110
      const ancre = `x="${gauche ? x - 11 : x + 11}" text-anchor="${gauche ? 'end' : 'start'}" ${HALO}`
      t.push(`<text ${ancre} y="${y - 1}" font-size="13" font-weight="700" fill="#0d2421">${xml(v.nom)}</text><text ${ancre} y="${y + 12}" font-size="12" fill="#0d2421">${xml(texte)}</text>`)
    }
    t.push('</g>')
  }
  if (detail) {
    // Scale bar, north, flow.
    const pas = pasRond((c.xmax - c.xmin) / 6)
    const yb = hauteur - 16
    t.push(
      `<g><rect x="8" y="${yb - 20}" width="${n1(pas * s + 24)}" height="30" rx="3" fill="#fff" opacity="0.85"/><path d="M20 ${yb - 4}v5h${n1(pas * s)}v-5" fill="none" stroke="#0d2421" stroke-width="1.6"/><text x="${n1(20 + (pas * s) / 2)}" y="${yb - 6}" font-size="11" text-anchor="middle" fill="#0d2421">${xml(fr(pas))} m</text></g>`,
      `<g transform="translate(${largeur - 26} 30)"><circle r="19" fill="#fff" opacity="0.85"/><path d="M0 -13L5 5L0 1L-5 5z" fill="#0d2421"/><text y="16" font-size="10" font-weight="700" text-anchor="middle" fill="#0d2421">N</text></g>`,
    )
    if (k.azimut !== null)
      t.push(
        `<g transform="translate(${largeur - 74} 30)"><title>Écoulement de la nappe</title><circle r="19" fill="#fff" opacity="0.85"/><path transform="rotate(${Math.round(k.azimut)})" d="M0 14V-8M-5 -5L0 -14L5 -5z" fill="#1f5f9c" stroke="#1f5f9c" stroke-width="2.4"/></g>`,
      )
  }
  t.push('</g>')
  return t.join('')
}

const HALO = 'paint-order="stroke" stroke="#fff" stroke-width="3" stroke-linejoin="round"'
const POLICE = 'font-family="Verdana, Arial, Helvetica, sans-serif"'

export const titreCarte = (k: CartePanache) => `${formatDate(k.date)}${k.regime === 'HE' ? ' · hautes eaux' : k.regime === 'BE' ? ' · basses eaux' : ''}`

const LARGEUR_LIBELLE = 6.8

/** The colours in a row, from (16, y). */
function rangeeLegende(legende: { couleur: string; libelle: string }[], y: number): string {
  let x = 16
  return legende
    .map((e) => {
      const t = `<rect x="${n1(x)}" y="${y}" width="13" height="13" fill="${e.couleur}"/><text x="${n1(x + 18)}" y="${y + 11}" font-size="11" fill="#0d2421">${xml(e.libelle)}</text>`
      x += 34 + e.libelle.length * LARGEUR_LIBELLE
      return t
    })
    .join('')
}

/** A map on its own; with a title and legend above it (64 px more) for the exports. */
export function carteSvg(o: OptionsCarte & { titre?: string; legende?: { couleur: string; libelle: string }[] }): string {
  const h = hauteurCarte(o.cadre, o.largeur)
  const haut = o.titre ? 64 : 0
  // Several maps on one page: the clip needs a name of its own.
  const carte = dessin(o, `m2d-${o.detail ? 'd' : 'v'}-${o.carte.campagne.replace(/\W/g, '')}`)
  const tete = o.titre ? `<rect width="${o.largeur}" height="${h + haut}" fill="#fff"/><text x="16" y="26" font-size="17" font-weight="700" fill="#0d2421">${xml(o.titre)}</text>${rangeeLegende(o.legende ?? [], 40)}` : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${o.largeur} ${h + haut}" ${haut ? `width="${o.largeur}" height="${h + haut}" ` : ''}${POLICE}>${tete}${haut ? `<g transform="translate(0 ${haut})">${carte}</g>` : carte}</svg>`
}

/** Every campaign on one sheet, titled: for the report. */
export function plancheSvg(o: Omit<OptionsCarte, 'carte' | 'detail' | 'largeur'> & { cartes: CartePanache[]; titre: string; legende: { couleur: string; libelle: string }[] }): { svg: string; largeur: number; hauteur: number } {
  const colonnes = Math.min(4, Math.max(1, Math.ceil(Math.sqrt(o.cartes.length))))
  const l = 380
  const h = hauteurCarte(o.cadre, l)
  const lignes = Math.ceil(o.cartes.length / colonnes)
  // Wide enough for the legend's row, whatever the number of maps.
  const largeur = Math.max(760, 32 + o.legende.reduce((a, e) => a + 34 + e.libelle.length * LARGEUR_LIBELLE, 0), colonnes * (l + 16) + 16)
  const haut = 74
  const hauteur = haut + lignes * (h + 40)
  const t = [`<rect width="${largeur}" height="${hauteur}" fill="#fff"/><text x="16" y="30" font-size="18" font-weight="700" fill="#0d2421">${xml(o.titre)}</text>`]
  t.push(rangeeLegende(o.legende, 44))
  o.cartes.forEach((carte, i) => {
    const cx = 16 + (i % colonnes) * (l + 16)
    const cy = haut + Math.floor(i / colonnes) * (h + 40)
    t.push(
      `<g transform="translate(${cx} ${cy})"><text y="14" font-size="13" font-weight="700" fill="#0d2421">${xml(titreCarte(carte))}</text><g transform="translate(0 20)">${dessin({ ...o, carte, largeur: l, detail: false }, `m2d-p-${i}`)}<rect width="${l}" height="${h}" fill="none" stroke="#b8c2c0"/></g></g>`,
    )
  })
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${largeur} ${hauteur}" width="${largeur}" height="${hauteur}" ${POLICE}>${t.join('')}</svg>`, largeur, hauteur }
}

/** What the colours of the maps mean, as in the 3D view's legend. */
export function legendeCartes(e: Echelle, unite: string): { couleur: string; libelle: string }[] {
  const nq = { couleur: COULEUR_NQ, libelle: 'Non quantifié (< LQ)' }
  if (e.paliers?.length) return [nq, { couleur: COULEUR_SOUS_PALIERS, libelle: `< ${fr(e.paliers[0].min)} ${unite}` }, ...e.paliers.map((p) => ({ couleur: p.couleur, libelle: `≥ ${fr(p.min)} ${unite}` }))]
  if (e.reference) return Object.values(CLASSES_CONCENTRATION)
  return [...(e.lineaire ? [] : [nq]), { couleur: RAMPE[0], libelle: `${fr(e.min)} ${unite}` }, { couleur: RAMPE[RAMPE.length - 1], libelle: `${fr(e.max)} ${unite}` }]
}
