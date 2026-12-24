// Floor plans other than a rectangle, with a wall on every side, as the start of a room.
import { standing, within } from './core/compile.ts'
import { layout as shape, type Layout, type Vec2 } from './core/schema.ts'

const PLANS: Record<string, { say: string; size: Vec2; height?: number; plan: (w: number, d: number) => Vec2[] }> = {
  rectangle: { say: 'four sides', size: [5, 5], plan: (w, d) => [[-w, -d], [w, -d], [w, d], [-w, d]] },
  l: { say: 'a corner is missing at the front', size: [6, 5.4], plan: (w, d) => [[-w, -d], [w, -d], [w, 0], [0, 0], [0, d], [-w, d]] },
  t: { say: 'an alcove in the back wall', size: [6, 5.4], plan: (w, d) => [[-w * 0.4, -d], [w * 0.4, -d], [w * 0.4, -d * 0.3], [w, -d * 0.3], [w, d], [-w, d], [-w, -d * 0.3], [-w * 0.4, -d * 0.3]] },
  u: { say: 'two arms around a gap at the front', size: [7, 5.4], plan: (w, d) => [[-w, -d], [w, -d], [w, d], [w * 0.3, d], [w * 0.3, 0], [-w * 0.3, 0], [-w * 0.3, d], [-w, d]] },
  plus: { say: 'a cross', size: [6.6, 6.6], plan: (w, d) => { const a = 0.38; return [[-w * a, -d], [w * a, -d], [w * a, -d * a], [w, -d * a], [w, d * a], [w * a, d * a], [w * a, d], [-w * a, d], [-w * a, d * a], [-w, d * a], [-w, -d * a], [-w * a, -d * a]] } },
  cut: { say: 'five sides, one corner cut off', size: [5, 5], plan: (w, d) => [[-w, -d], [w, -d], [w, d * 0.3], [w * 0.3, d], [-w, d]] },
  wedge: { say: 'one side longer than the other', size: [5.4, 5], plan: (w, d) => [[-w, -d], [w, -d * 0.45], [w, d], [-w, d]] },
  hexagon: { say: 'six sides', size: [5.6, 5.6], plan: (w, d) => ring(6, w, d) }, octagon: { say: 'eight sides', size: [5.4, 5.4], plan: (w, d) => ring(8, w, d, 22.5) }, round: { say: 'a tower room', size: [5, 5], plan: (w, d) => ring(20, w, d, 9) },
  tunnel: { say: 'round overhead, like a submarine, a train or a cellar', size: [2.8, 7], height: 2.4, plan: (w, d) => [[-w, -d], [w, -d], [w, d], [-w, d]] }, attic: { say: 'under a sloping roof', size: [4.6, 5.4], height: 2.6, plan: (w, d) => [[-w, -d], [w, -d], [w, d], [-w, d]] },
}
const ring = (n: number, w: number, d: number, turn = 0): Vec2[] => Array.from({ length: n }, (_, i) => { const a = (i * 360 / n + turn) * Math.PI / 180; return [Math.sin(a) * w, -Math.cos(a) * d] })
export const SHAPE_NAMES = Object.entries(PLANS).map(([k, v]) => `${k} (${v.say})`)
const SIDES = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'], r2 = (x: number) => Math.round(x * 1000) / 1000 + 0

/** The layout part of a room document. Walls are named after the side they are on. */
export function shaped(kind: string | Vec2[], size?: Vec2, height?: number) {
  const p = typeof kind === 'string' ? PLANS[kind.toLowerCase()] : null; if (!p && typeof kind === 'string') return null
  const [w, d] = size ?? p?.size ?? [0, 0], points = (p ? p.plan(w / 2, d / 2) : kind as Vec2[]).map(q => [r2(q[0]), r2(q[1])] as Vec2), h = height ?? p?.height ?? 2.6, xs = points.map(q => q[0]), zs = points.map(q => q[1]), count = new Map<string, number>()
  const walls = points.map((a, i) => {
    const b = points[(i + 1) % points.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); let n: Vec2 = [(b[1] - a[1]) / L, -(b[0] - a[0]) / L]; if (within(points, (a[0] + b[0]) / 2 + n[0] * 0.02, (a[1] + b[1]) / 2 + n[1] * 0.02)) n = [-n[0], -n[1]] // outwards
    const side = SIDES[Math.round(Math.atan2(n[0], -n[1]) / Math.PI * 4 + 8) % 8], k = (count.get(side) ?? 0) + 1, long = kind === 'tunnel' || kind === 'attic' ? Math.abs(n[0]) > 0.5 : false; count.set(side, k)
    // Front walls let the light through, so the room looks from outside as if they were not there.
    return { id: k > 1 ? `${side}-${k}` : side, edge: i, ...(n[0] + n[1] > 0.1 ? { shadow: false } : {}), ...(long ? { lean: kind === 'tunnel' ? { in: r2(w / 2), shape: 'round' } : { in: r2(w * 0.3), from: 1.1, shape: 'straight' } } : {}) }
  })
  return { width: r2(Math.max(...xs) - Math.min(...xs)), depth: r2(Math.max(...zs) - Math.min(...zs)), height: h, floor: { points }, ceiling: { enabled: true, shadow: false }, walls }
}
/** Views that suit a layout: from outside, and standing in it. */
export function views(l: object) {
  const L = shape.parse(l) as Layout, k = Math.max(2.4, Math.hypot(L.width, L.depth) / 2) * 1.95, { from, to } = standing(L), eye = Math.min(1.5, L.height * 0.6)
  return [{ id: 'main', name: '外から', position: [r2(k * 1.05), r2(k * 0.9), r2(k * 1.05)], target: [0, r2(L.height * 0.3), 0], fov: 32 }, { id: 'inside', name: '中から', position: [r2(from[0]), r2(eye), r2(from[1])], target: [r2(to[0]), r2(eye * 0.8), r2(to[1])], fov: 68 }]
}
