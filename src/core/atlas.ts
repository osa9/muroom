// Places every surface of a room in one square picture that holds its light.
import type { Part } from './compile.ts'
import type { Chart } from './geometry.ts'
/** Lightmap placement of every chart: x, y, w, h in texels, flagged when turned by 90 degrees. */
export type Atlas = { size: number; rects: Uint16Array; density: number }
export type AtlasChart = { chart: Chart; scale: number }
const PAD = 2
export function packAtlas(charts: AtlasChart[], size: number): Atlas {
  const q = (x: number) => Math.round(x * 1e4) / 1e4 // sizes must not depend on the last bits of sin()
  const dims = charts.map(c => [q(c.chart.w * c.scale), q(c.chart.h * c.scale)]), area = dims.reduce((s, d) => s + d[0] * d[1], 0) || 1
  const turned = dims.map(d => d[1] > d[0]), rects = new Uint16Array(charts.length * 5)
  let density = Math.min(260, Math.sqrt(size * size * 0.86 / area))
  for (let tries = 0; tries < 80; tries++, density *= 0.95) {
    const wh = dims.map((d, i) => { const t = (x: number) => Math.min(size - 2 * PAD, Math.max(2, Math.ceil(x * density) + 1)); return turned[i] ? [t(d[1]), t(d[0])] : [t(d[0]), t(d[1])] })
    const order = wh.map((_, i) => i).sort((a, b) => wh[b][1] - wh[a][1] || wh[b][0] - wh[a][0] || a - b)
    // Shelves, reusing the free end of earlier shelves for smaller pieces.
    const shelves: { y: number; h: number; x: number }[] = []; let top = 0, ok = true, first = 0
    for (const i of order) {
      const w = wh[i][0] + PAD, h = wh[i][1] + PAD
      while (first < shelves.length && size - shelves[first].x < 2 + PAD) first++
      let s = shelves.slice(first).find(s => s.x + w <= size && s.h >= h)
      if (!s) { if (top + h > size) { ok = false; break } s = { y: top, h, x: 0 }; shelves.push(s); top += h }
      rects.set([s.x + 1, s.y + 1, wh[i][0], wh[i][1], turned[i] ? 1 : 0], i * 5); s.x += w
    }
    if (ok) return { size, rects, density }
  }
  throw Error('the room has too many separate surfaces for one lightmap')
}
/** Chart-local metres -> atlas uv. Chart edges land on texel centres, so filtering never reads outside. */
export function atlasUv(a: Atlas, i: number, c: Chart, x: number, y: number, out: Float32Array, at: number) {
  const [X, Y, W, H, turn] = a.rects.subarray(i * 5, i * 5 + 5), u = c.w > 0 ? x / c.w : 0, v = c.h > 0 ? y / c.h : 0
  out[at] = (X + 0.5 + (turn ? v : u) * (W - 1)) / a.size; out[at + 1] = (Y + 0.5 + (turn ? u : v) * (H - 1)) / a.size
}
type Solid = { glass?: boolean | null; opacity?: number | null; doubleSided?: boolean | null }
/** One lit side of a part, and the number of its first chart. The renderer and the viewer must agree on this list. */
export type LitSide = { part: number; back: boolean; first: number }
export function lightCharts(parts: Part[], material: (part: number) => Solid): { sides: LitSide[]; charts: AtlasChart[] } {
  const sides: LitSide[] = [], charts: AtlasChart[] = []
  parts.forEach((part, i) => {
    const m = material(i); if (m.glass || (m.opacity ?? 1) < 1) return
    for (const back of m.doubleSided || part.sheet ? [false, true] : [false]) {
      sides.push({ part: i, back, first: charts.length }); const s = Math.cbrt(Math.abs(part.world.determinant())) || 1, hidden = part.owner === 'room' && /_outer$|floor_edge/.test(part.layer) ? 0.3 : 1
      // Small things get finer light than walls.
      for (const chart of part.geo.charts) charts.push({ chart, scale: s * hidden * (part.owner === 'room' ? 1 : Math.max(1, Math.min(2.4, Math.sqrt(0.32 / Math.max(chart.w * s, chart.h * s, 0.01))))) })
    }
  }); return { sides, charts }
}
