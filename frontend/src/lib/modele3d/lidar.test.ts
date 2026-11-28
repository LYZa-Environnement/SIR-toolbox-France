import { describe, expect, it } from 'vitest'
import { dimensions, grilleDeRaster, hauteurDansEmprise, lireBil, raster, urlLidar, valeurRaster } from './lidar.ts'
import { valeurEn } from './interpolation.ts'

/** A BIL image as the service sends it: little-endian 32-bit floats. */
function bil(valeurs: number[]): ArrayBuffer {
  const b = new ArrayBuffer(valeurs.length * 4)
  const v = new DataView(b)
  valeurs.forEach((x, i) => v.setFloat32(i * 4, x, true))
  return b
}

describe('LiDAR HD de l’IGN', () => {
  it('URL du WMS-R en valeurs brutes, pixels de 50 cm au moins', () => {
    const u = urlLidar('MNH', 842000, 6519000, 842200, 6519200, 400, 400)
    expect(u).toContain('LAYERS=IGNF_LIDAR-HD_MNH_ELEVATION.ELEVATIONGRIDCOVERAGE.LAMB93')
    expect(u).toContain('FORMAT=image/x-bil;bits=32')
    expect(u).toContain('CRS=EPSG:2154')
    expect(dimensions(0, 0, 100, 50, 0.1)).toEqual({ nx: 200, ny: 100 })
    // Capped at 1 024 pixels a side.
    expect(dimensions(0, 0, 2048, 1024, 0.5)).toEqual({ nx: 1024, ny: 512 })
  })

  it('lit le BIL, sans donnée à −9999, la première ligne au nord', () => {
    // 3 × 2 pixels over (0, 0)–(3, 2): north row 10 11 12, south row 20 nodata 22.
    const r = raster(0, 0, 3, 2, 3, 2, lireBil(bil([10, 11, 12, 20, -9999, 22]), 6))
    expect(r.couverture).toBeCloseTo(5 / 6)
    expect(valeurRaster(r, 0.5, 1.5)).toBe(10)
    expect(valeurRaster(r, 2.5, 0.5)).toBe(22)
    expect(valeurRaster(r, 1.5, 0.5)).toBeNaN()
    expect(valeurRaster(r, 4, 0.5)).toBeNaN()
    // As a grid of the model: rows from the south, the hole filled with the mean around it.
    expect(grilleDeRaster(r, 0.9)).toBeNull()
    const g = grilleDeRaster(r, 0.5)!
    expect(valeurEn(g, 0.5, 1.5)).toBeCloseTo(10)
    expect(valeurEn(g, 0.5, 0.5)).toBeCloseTo(20)
    expect(valeurEn(g, 1.5, 0.5)).toBeCloseTo((10 + 11 + 12 + 20 + 22) / 5)
  })

  it('hauteur d’un bâtiment : 90e centile du MNH dans son emprise', () => {
    // 10 × 10 pixels of 1 m; a 4 × 4 m building at 8 m, one 30 m antenna pixel, ground at 0 around.
    const v = new Float32Array(100)
    for (let j = 3; j < 7; j++) for (let i = 3; i < 7; i++) v[j * 10 + i] = 8
    v[4 * 10 + 4] = 30
    const r = raster(0, 0, 10, 10, 10, 10, v)
    const h = hauteurDansEmprise(r, [
      [3, 3],
      [7, 3],
      [7, 7],
      [3, 7],
    ])!
    expect(h.pixels).toBe(16)
    expect(h.mediane).toBe(8)
    // 15 pixels at 8 m, one at 30 m: the 90th percentile stays at 8, the antenna is left out.
    expect(h.hauteur).toBe(8)
    // A shed of 2 × 2 m: too few pixels.
    expect(hauteurDansEmprise(r, [[1, 1], [3, 1], [3, 3], [1, 3]])).toBeNull()
  })
})
