// Bundle -> a flat list of things to draw. No WebGL and no DOM, so the server
// can measure and check rooms with exactly the geometry the browser draws.
import { Matrix4, Vector3 } from 'three'
import { bend, bounds, buildGeometry, copies, slab, splitAt, transform, type Geo } from './geometry.ts'
import type { Bundle, Geometry, Layer, Layout, MaterialUse, MeshLayer, ObjectDoc, Opening, ParticlesLayer, RoomDoc, Track, Vec2, Vec3, VolumeLayer, Wall } from './schema.ts'

export type Pivot = { parent: number; pre: Matrix4; position: Vec3; rotation: Vec3; scale: Vec3; tracks: Track[]; seed: number }
export type Part = { geo: Geo; matrix: Matrix4; world: Matrix4; pivot: number; material: MaterialUse; owner: string; layer: string; cut?: string; shadow: boolean; moves: boolean; seed: number; sheet: boolean; /** Per vertex: metres to step outwards before gathering light, so a face that a removable wall covers is not black. */ lift?: Float32Array }
export type LightSource = { kind: 'point' | 'spot' | 'area'; matrix: Matrix4; world: Matrix4; pivot: number; color: string; intensity: number; radius: number; angle: number; penumbra: number; size: Vec2; animated: boolean; owner: string }
export type Effect = { layer: VolumeLayer | ParticlesLayer; matrix: Matrix4; world: Matrix4; pivot: number; owner: string; cut?: string; seed: number }
export type Portal = { matrix: Matrix4; outline: Vec2[]; cut: string }
/** Something that is left out while it is in the way: a wall (or ceiling) for cameras behind it, furniture for cameras it stands in front of. */
export type Cut = { point: Vec3; /** Into the room; furniture has none. */ normal?: Vec3 }
export type Compiled = { parts: Part[]; pivots: Pivot[]; lights: LightSource[]; effects: Effect[]; portals: Portal[]; cuts: Record<string, Cut>; /** The floor and height of the room, to know whether a camera is in it. */ room?: { floor: Vec2[]; heart: Vec2; height: number }; warnings: string[] }

const v3 = (s: number | readonly number[]): Vec3 => typeof s === 'number' ? [s, s, s] : [s[0], s[1], s[2]]
const seedOf = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0 }
const spread = (v: number | readonly number[]) => Math.max(...(typeof v === 'number' ? [Math.abs(v)] : v.map(Math.abs)))
/** Things that really travel must not leave a baked shadow behind. */
function travels(tracks: Track[] = []) {
  return tracks.some(t => t.mode === 'spin' || t.mode === 'clock' ||
    (t.mode === 'sway' && (t.target === 'position' ? spread(t.amount) > 0.04 : t.target === 'rotation' && spread(t.amount) > 20)) ||
    (t.mode === 'keys' && (t.target === 'position' ? t.keys.some(k => spread(k.v) > 0.04) : t.target === 'rotation' && t.keys.some(k => spread(k.v) > 20))))
}

export function compileObject(out: Compiled, doc: ObjectDoc, place: { id: string; world: Matrix4; pivot: number; matrix: Matrix4; moves: boolean; cut?: string; materials?: Record<string, MaterialUse> }) {
  const byId = new Map(doc.layers.map(l => [l.id, l]))
  type Frame = { matrix: Matrix4; world: Matrix4; pivot: number; moves: boolean; visible: boolean }
  const frames = new Map<string, Frame>(), root: Frame = { matrix: place.matrix, world: place.world, pivot: place.pivot, moves: place.moves, visible: true }
  const local = (l: Layer) => transform(l.position, l.rotation, l.scale as number | Vec3)
  const enter = (l: Layer, up: Frame, pre: Matrix4, seed: number): Frame => {
    const world = up.world.clone().multiply(pre).multiply(local(l))
    if (!l.animate?.length) return { ...up, matrix: up.matrix.clone().multiply(pre).multiply(local(l)), world, visible: up.visible && l.visible }
    out.pivots.push({ parent: up.pivot, pre: up.matrix.clone().multiply(pre), position: l.position as Vec3, rotation: l.rotation as Vec3, scale: v3(l.scale), tracks: l.animate, seed })
    return { matrix: new Matrix4(), world, pivot: out.pivots.length - 1, moves: up.moves || travels(l.animate), visible: up.visible && l.visible }
  }
  const frame = (l: Layer): Frame => {
    let f = frames.get(l.id)
    if (!f) frames.set(l.id, f = enter(l, l.parent ? frame(byId.get(l.parent)!) : root, new Matrix4(), seedOf(place.id + l.id)))
    return f
  }
  for (const l of doc.layers) {
    const f = frame(l); if (!f.visible) continue
    const seed = seedOf(place.id + '/' + l.id)
    if (l.type === 'mesh') {
      const geo = buildGeometry(l.geometry as Geometry, l.modifiers)
      if (!geo.index.length) { out.warnings.push(`${place.id}/${l.id}: the geometry is empty`); continue }
      const sheet = l.geometry.type === 'plane' || (l.geometry.type === 'cylinder' && l.geometry.open), material = place.materials?.[l.id] ?? (l.material as MaterialUse), push = (g: Frame, i: number) => out.parts.push({ geo, matrix: g.matrix, world: g.world, pivot: g.pivot, material, owner: place.id, layer: l.id, cut: place.cut, shadow: l.shadow, moves: g.moves, seed: seed + i * 7919, sheet })
      if (!l.repeat?.length) push(f, 0)
      else {
        const up = l.parent ? frame(byId.get(l.parent)!) : root
        if (l.animate?.length) copies(new Matrix4(), l.repeat).slice(0, 64).forEach((m, i) => push(i ? enter(l, up, m, seed + i) : f, i))
        else copies(local(l), l.repeat).forEach((m, i) => push({ ...f, matrix: up.matrix.clone().multiply(m), world: up.world.clone().multiply(m) }, i))
      }
    } else if (l.type === 'light') out.lights.push({ kind: l.kind, matrix: f.matrix, world: f.world, pivot: f.pivot, color: l.color, intensity: l.intensity, radius: l.radius, angle: l.angle, penumbra: l.penumbra, size: l.size, animated: f.pivot >= 0, owner: place.id })
    else if (l.type !== 'group') out.effects.push({ layer: l as VolumeLayer | ParticlesLayer, matrix: f.matrix, world: f.world, pivot: f.pivot, owner: place.id, cut: place.cut, seed })
  }
}

const rect = (x: number, y: number, w: number, h: number): Vec2[] => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
function outline(o: { x: number; y: number; width: number; height: number; shape: Opening['shape'] }, inset = 0): Vec2[] {
  const x = o.x + inset, y = o.y + inset, w = Math.max(0.01, o.width - 2 * inset), h = Math.max(0.01, o.height - 2 * inset)
  if (o.shape === 'round') return Array.from({ length: 40 }, (_, i) => { const t = i / 40 * 2 * Math.PI; return [x + w / 2 + Math.cos(t) * w / 2, y + h / 2 + Math.sin(t) * h / 2] })
  if (o.shape === 'arch') { const r = Math.min(w / 2, h * 0.9); return [[x, y], [x + w, y], ...Array.from({ length: 21 }, (_, i): Vec2 => { const t = i / 20 * Math.PI; return [x + w / 2 + Math.cos(t) * w / 2, y + h - r + Math.sin(t) * r] })] }
  return rect(x, y, w, h)
}
export function floorPoints(l: Layout): Vec2[] {
  const w = l.width / 2, d = l.depth / 2
  return (l.floor.points as Vec2[] | undefined) ?? [[-w, -d], [w, -d], [w, d], [-w, d]]
}
export const area2 = (p: Vec2[]) => p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1] }, 0) / 2
export function within(p: Vec2[], x: number, z: number) { let on = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const [a, b] = p[i], [c, d] = p[j]; if (b > z !== d > z && x < (c - a) * (z - b) / (d - b) + a) on = !on } return on }
/** How far a point is from the nearest edge of a floor. */
export const toEdge = (p: Vec2[], x: number, z: number) => Math.min(...p.map((a, i) => { const b = p[(i + 1) % p.length], ex = b[0] - a[0], ez = b[1] - a[1], t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1))); return Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t) }))
/** The middle of a floor, or for bent rooms the point with the most space around it. */
export function heart(l: Layout): Vec2 {
  const p = floorPoints(l), xs = p.map(q => q[0]), zs = p.map(q => q[1]), x0 = Math.min(...xs), z0 = Math.min(...zs), w = Math.max(...xs) - x0, d = Math.max(...zs) - z0, mid: Vec2 = [x0 + w / 2, z0 + d / 2]
  let best = mid, most = within(p, ...mid) ? toEdge(p, ...mid) : -1; if (most >= Math.min(w, d) * 0.3) return mid
  for (let i = 1; i < 24; i++) for (let j = 1; j < 24; j++) { const q: Vec2 = [x0 + w * i / 24, z0 + d * j / 24], r = within(p, ...q) ? toEdge(p, ...q) : -1; if (r > most + 1e-6) { most = r; best = q } } return best
}
/** Two spots on the floor at eye level: the longest free view through a room. */
export function standing(l: Layout): { from: Vec2; to: Vec2 } {
  const floor = floorPoints(l), h = heart(l), free = (a: Vec2, b: Vec2) => { for (let i = 0; i <= 20; i++) if (!within(floor, a[0] + (b[0] - a[0]) * i / 20, a[1] + (b[1] - a[1]) * i / 20)) return false; return true }, near = (p: Vec2, k: number): Vec2 => [p[0] + (h[0] - p[0]) * k, p[1] + (h[1] - p[1]) * k]
  let from = h, to = near(floor[0], 0.15), most = -1
  for (const p of floor) for (const q of floor) { const a = near(p, 0.24), b = near(q, 0.15), d = Math.hypot(b[0] - a[0], b[1] - a[1]) + (a[0] + a[1]) * 0.05; if (d > most && free(a, b)) { most = d; from = a; to = b } } return { from, to }
}
/** Whether something with this cut is left out for a camera at x, y, z. Cameras in the room see everything. */
export function hidden(c: Compiled, cut: string | undefined, x: number, y: number, z: number) {
  const q = cut ? c.cuts[cut] : undefined; if (!q || (c.room && y < c.room.height && y > -0.5 && within(c.room.floor, x, z))) return false
  if (q.normal) return (x - q.point[0]) * q.normal[0] + (y - q.point[1]) * q.normal[1] + (z - q.point[2]) * q.normal[2] <= 0
  const [hx, hz] = c.room!.heart, dx = x - hx, dz = z - hz; return ((q.point[0] - hx) * dx + (q.point[2] - hz) * dz) / Math.hypot(dx, y - 1, dz) > 0.25
}
const cutOf = (l: Layout, w: Wall) => (w.cutaway ?? (l.cutaway && w.align === 'outside')) ? 'wall:' + w.id : undefined
export type WallFrame = { wall: Wall; matrix: Matrix4; length: number; height: number; normal: Vec3; left: Vec2; right: Vec2 }
/** Wall frame: x runs left to right as seen from inside, y is up, z points into the room; the inner face is z = 0. */
export function wallFrames(l: Layout, old = false): WallFrame[] {
  const pts = floorPoints(l), w = l.width / 2, d = l.depth / 2
  const mid = pts.reduce((a, p) => [a[0] + p[0] / pts.length, a[1] + p[1] / pts.length], [0, 0])
  const sides: Record<string, [Vec2, Vec2]> = { north: [[-w, -d], [w, -d]], west: [[-w, d], [-w, -d]], east: [[w, -d], [w, d]], south: [[w, d], [-w, d]] }
  return l.walls.map(wall => {
    let [a, b] = wall.from && wall.to ? [wall.from as Vec2, wall.to as Vec2] : wall.edge !== undefined && !wall.side ? [pts[wall.edge % pts.length], pts[(wall.edge + 1) % pts.length]] : sides[wall.side ?? 'north']
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-3
    let r: Vec2 = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]
    // inward = right x up = (-rz, rx) in the XZ plane: where the floor is, or for a wall with floor on both sides, where its middle is
    const cx = (a[0] + b[0]) / 2, cz = (a[1] + b[1]) / 2, ahead = !old && within(pts, cx - r[1] * 0.02, cz + r[0] * 0.02), behind = !old && within(pts, cx + r[1] * 0.02, cz - r[0] * 0.02)
    if (ahead !== behind ? behind : (mid[0] - a[0]) * -r[1] + (mid[1] - a[1]) * r[0] < 0) { [a, b] = [b, a]; r = [-r[0], -r[1]] }
    const n: Vec3 = [-r[1], 0, r[0]], off = wall.align === 'center' ? wall.thickness / 2 : 0
    const m = new Matrix4().makeBasis(new Vector3(r[0], 0, r[1]), new Vector3(0, 1, 0), new Vector3(...n)).setPosition(a[0] + n[0] * off, 0, a[1] + n[2] * off)
    return { wall, matrix: m, length: L, height: wall.height ?? l.height, normal: n, left: a, right: b }
  })
}
/** The way a leaning wall goes, from its base up: `v` along its face, `y` upwards, `x` into the room, `a` its angle, `o` where its thickness goes. */
type Side = { c: NonNullable<ReturnType<typeof curve>>; base: number; turn: number } | null
type Knot = { v: number; y: number; x: number; a: number; o: Vec2 }
function curve(w: Wall, height: number) {
  if (!w.lean) return null; const { in: into, from, shape } = w.lean, F = Math.min(from, height - 0.02), H = height - F, n = shape === 'round' ? 14 : 1, k: Knot[] = [], push = (y: number, x: number, a: number) => { const q = k.at(-1); k.push({ v: q ? q.v + Math.hypot(y - q.y, x - q.x) : 0, y, x, a, o: [-Math.sin(a), Math.cos(a)] }) }
  if (F > 0) push(0, 0, 0)
  for (let i = 0; i <= n; i++) { const t = i / n * Math.PI / 2; if (shape === 'round') push(F + H * Math.sin(t), into * (1 - Math.cos(t)), Math.atan2(into * Math.sin(t), H * Math.cos(t))); else push(F + H * i, into * i, Math.atan2(into, H)) }
  if (shape === 'straight' && F > 0) { const a = k[1].a / 2; k[1].o = [-Math.sin(a) / Math.cos(a), 1] }
  const find = (key: 'v' | 'y', q: number) => { let i = 1; while (i < k.length - 1 && k[i][key] < q) i++; const A = k[i - 1], B = k[i], t = Math.max(0, Math.min(1, (q - A[key]) / (B[key] - A[key] || 1))), mix = (p: number, r: number) => p + (r - p) * t; return { v: mix(A.v, B.v), y: mix(A.y, B.y), x: mix(A.x, B.x), a: shape === 'round' ? mix(A.a, B.a) : q <= F ? 0 : B.a, o: [mix(A.o[0], B.o[0]), mix(A.o[1], B.o[1])] as Vec2 } }
  return { knots: k, top: k.at(-1)!.v, height, smooth: shape === 'round', at: (v: number) => find('v', v), up: (y: number) => find('y', y) }
}
/** How far a wall has come into the room at a height. */
export const leanAt = (f: Pick<WallFrame, 'wall' | 'height'>, y: number) => curve(f.wall, f.height)?.up(y - f.wall.base).x ?? 0
/** What the leaning walls leave of the floor's outline at the ceiling; null when they close the room. */
function opening(l: Layout, frames: WallFrame[]): Vec2[] | null {
  const p = floorPoints(l), same = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.02, sign = Math.sign(area2(p)) || 1
  const by = p.map((a, i) => { const b = p[(i + 1) % p.length], f = frames.find(f => f.wall.lean && f.wall.align === 'outside' && ((same(f.left, a) && same(f.right, b)) || (same(f.left, b) && same(f.right, a)))); return f ? leanAt(f, l.height) : 0 }); if (by.every(x => !x)) return p
  const lines = p.map((a, i) => { const b = p[(i + 1) % p.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), d: Vec2 = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; return { p: [a[0] - d[1] * by[i] * sign, a[1] + d[0] * by[i] * sign] as Vec2, d } })
  const out = lines.map((B, i): Vec2 => { const A = lines[(i + p.length - 1) % p.length], c = A.d[0] * B.d[1] - A.d[1] * B.d[0]; if (Math.abs(c) < 1e-6) return B.p; const t = ((B.p[0] - A.p[0]) * B.d[1] - (B.p[1] - A.p[1]) * B.d[0]) / c; return [A.p[0] + A.d[0] * t, A.p[1] + A.d[1] * t] })
  return area2(out) * sign < 0.02 || out.some((a, i) => { const b = out[(i + 1) % p.length], d = lines[i].d; return (b[0] - a[0]) * d[0] + (b[1] - a[1]) * d[1] < 0.01 }) ? null : out
}
function compileLayout(out: Compiled, l: Layout, old: boolean) {
  if (!old) out.room = { floor: floorPoints(l), heart: heart(l), height: l.height }
  const add = (geo: Geo, matrix: Matrix4, material: MaterialUse, layer: string, cut?: string, lift?: Float32Array, shadow = true) => { if (geo.index.length) out.parts.push({ geo, matrix, world: matrix, pivot: -1, material, owner: 'room', layer, cut, shadow, moves: false, seed: 0, sheet: false, lift }) }
  const all = (g: Geo, by: number) => new Float32Array(g.position.length / 3).fill(by), widest = Math.max(0, ...l.walls.map(w => w.thickness)) + 0.05
  const box = (size: Vec3, at: Vec3, bevel = 0.003) => ({ geo: buildGeometry({ type: 'box', size: size.map(x => Math.max(0.0005, x)) as Vec3, bevel }), at: new Matrix4().makeTranslation(...at) })
  // Floors are drawn in a frame whose x is world x and whose y is world -z, facing up.
  const flat = (y: number) => new Matrix4().makeRotationX(-Math.PI / 2).setPosition(0, y, 0), toPlan = (p: Vec2[]) => p.map(([x, z]) => [x, -z] as Vec2)
  const corner = (p: Vec2[]) => { const x = Math.min(...p.map(q => q[0])), y = Math.max(...p.map(q => q[1])); return (a: number, b: number): Vec2 => [a - x, b - y] }
  const plan = toPlan(floorPoints(l)), f = l.floor, edge = (f.edgeMaterial ?? f.material) as MaterialUse
  const pits = f.zones.filter(z => z.raise < 0)
  const ground = slab(plan, pits.map(z => toPlan(z.points as Vec2[])), -f.thickness, 0, corner(plan))
  add(ground.front, flat(0), f.material as MaterialUse, 'floor'); add(ground.side, flat(0), edge, 'floor_edge', undefined, all(ground.side, widest)); add(ground.back, flat(0), edge, 'floor_edge')
  for (const z of f.zones) {
    const p = toPlan(z.points as Vec2[]), up = z.raise >= 0, s = slab(p, [], up ? 0 : z.raise - 0.01, z.raise, corner(p))
    add(s.front, flat(0), z.material as MaterialUse, 'zone_' + z.id)
    if (up) add(s.side, flat(0), z.material as MaterialUse, 'zone_' + z.id)
    else add(slab([[-60, -60], [60, -60], [60, 60], [-60, 60]], [p], z.raise, 0).reveal, flat(0), edge, 'zone_' + z.id)
  }
  const frames = wallFrames(l, old), top = l.ceiling.enabled ? opening(l, frames) : null
  if (l.ceiling.enabled) {
    out.cuts.ceiling = { point: [0, l.height, 0], normal: [0, -1, 0] }
    const over = top ? toPlan(top) : plan, s = slab(over, [], 0, l.ceiling.thickness, corner(over)), m = l.ceiling.material as MaterialUse
    if (top) for (const g of [s.front, s.back, s.side]) add(g, flat(l.height), m, 'ceiling', 'ceiling', g === s.side ? all(g, widest) : undefined, l.ceiling.shadow)
  }
  frames.forEach(({ wall: w, matrix, length: L, height, normal, left, right }, index) => {
    const cut = cutOf(l, w), id = 'wall_' + w.id
    if (cut) out.cuts[cut] = { point: [left[0], 0, left[1]], normal }
    const own = curve(w, height); let lean = new Matrix4() // the place on a leaning wall that frames, panes and rails stand on
    const stand = (v: number) => { const q = own?.at(v - w.base); lean = q && v > w.base ? new Matrix4().makeTranslation(0, w.base + q.y, q.x).multiply(new Matrix4().makeRotationX(q.a)).multiply(new Matrix4().makeTranslation(0, -v, 0)) : new Matrix4() }
    const put = (g: { geo: Geo; at: Matrix4 }, material: MaterialUse, layer: string, lift?: Float32Array) => add(g.geo, matrix.clone().multiply(lean).multiply(g.at), material, layer, cut, lift, w.shadow)
    // Walls that share a corner meet halfway (at 45 degrees in a square one), so either one looks finished when the other is hidden.
    const reach = (p: Vec2, end: 1 | -1) => { let e = 0, side: Side = null; frames.forEach((o, j) => { if (j !== index && w.align === 'outside' && o.wall.align === 'outside' && [o.left, o.right].some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.02) && Math.abs(o.normal[0] * normal[0] + o.normal[2] * normal[2]) < 0.99) {
      if (old) { e = Math.max(e, o.wall.thickness); return }
      const square = o.normal[0] * normal[0] + o.normal[2] * normal[2], turn = -(normal[2] * o.normal[0] - normal[0] * o.normal[2]) * end, most = 4 * Math.max(o.wall.thickness, w.thickness), x = Math.max(-most, Math.min(most, (o.wall.thickness - w.thickness * square) / turn)); if (Math.abs(x) > Math.abs(e)) e = x; const c = curve(o.wall, o.height); if (c) side = { c, base: o.wall.base, turn: Math.abs(turn) } // where the outer faces meet; negative at a corner that points into the room
    } }); return { e, side: side as Side } }
    const { e: e0, side: s0 } = reach(left, -1), { e: e1, side: s1 } = reach(right, 1), y0 = w.base === 0 ? -f.thickness : w.base, y1 = w.base + (own ? own.top : height), t = w.thickness, flat = (y: number) => own && y > 0 ? own.up(y).v : y
    // A wall next to a leaning one ends where that one comes in. Heights are along the face, as a leaning wall is flat until the end.
    const yOf = (v: number) => own && v > w.base ? w.base + own.at(v - w.base).y : v, comes = (s: Side, v: number) => { const y = s ? yOf(v) - s.base : 0; return s && y > 0 ? s.c.up(y).x / s.turn : 0 }, tilt = (s: Side, v: number) => { const y = s ? yOf(v) - s.base : 0; return s && y > 0 ? s.c.up(y).a : 0 }
    const steps = [...new Set([y0, y1, ...(s0 || s1 ? [...(own?.knots.map(k => w.base + k.v) ?? []), ...[s0, s1].flatMap(s => s ? s.c.knots.map(k => w.base + flat(k.y + s.base - w.base)) : [])] : [])].filter(v => v >= y0 && v <= y1).map(v => Math.round(v * 1e5) / 1e5))].sort((a, b) => a - b), rims: [Vec2[], Vec2[]] = [[], []]
    for (const v of steps) { const a = comes(s0, v), b = L - comes(s1, v); if (b - a > 1e-3) { rims[0].push([a, v]); rims[1].push([b, v]); continue } const p = rims[0].at(-1)!, q = rims[1].at(-1)!, k = (q[0] - p[0]) / (q[0] - p[0] + a - b || 1); rims[0].push([p[0] + (a - p[0]) * k, p[1] + (v - p[1]) * k]); break }
    const rim2 = (list: Vec2[], v: number) => { let i = 1; while (i < list.length - 1 && list[i][1] < v) i++; const [A, B] = [list[i - 1], list[i]]; return A[0] + (B[0] - A[0]) * Math.max(0, Math.min(1, (v - A[1]) / (B[1] - A[1] || 1))) }, edgeAt = (s: Side, k: 0 | 1, v: number) => s ? rim2(rims[k].length > 1 && k === 1 && rims[0].length > rims[1].length ? [...rims[1], rims[0].at(-1)!] : rims[k], v) : k ? L : 0
    const holes = w.openings.map(o => ({ ...o, x: Math.max(0.002, Math.min(L - 0.05, o.x)), y: Math.max(y0 + 0.002, flat(o.y) + w.base) })).map(o => ({ ...o, width: Math.min(o.width, L - o.x - 0.002), height: Math.min(o.height, y1 - o.y - 0.002) })).filter(o => o.width > 0.03 && o.height > 0.03)
    const s = slab([rims[0][0], ...rims[1], ...rims[0].slice(1).reverse()], holes.map(o => outline(o)), -t, 0, (x, y) => [x, y - w.base])
    // Leaning walls are cut in strips and bent along their curve.
    const lines = own ? own.knots.slice(1, -1).map(k => w.base + k.v) : [], bands = new Map<Geo, number[]>(), strips = (g: Geo) => { if (!own) return g; const list: number[] = [], r = bend(g, lines, (x, y, z, n, band) => { list.push(band); return { p: [x, y, z], n } }); bands.set(r, list); return r }
    const bent = (g: Geo) => {
      if (own) for (let i = 0, P = g.position, N = g.normal; i < P.length; i += 3) {
        const v = P[i + 1], z = P[i + 2], ny = N[i + 1], nz = N[i + 2]; if (v <= w.base) continue
        const at = bands.get(g)![i / 3], A = own.knots[at], B = own.knots[at + 1], k = Math.max(0, (v - w.base - A.v) / (B.v - A.v)), mix = (p: number, q: number) => p + (q - p) * k, a = own.smooth ? mix(A.a, B.a) : Math.atan2(B.x - A.x, B.y - A.y), c = Math.cos(a), d = Math.sin(a)
        P[i + 1] = w.base + mix(A.y, B.y) + mix(A.o[0], B.o[0]) * z; P[i + 2] = mix(A.x, B.x) + mix(A.o[1], B.o[1]) * z; N[i + 1] = ny * c - nz * d; N[i + 2] = ny * d + nz * c
      } return g
    }
    s.back = strips(s.back); s.side = strips(s.side); s.reveal = strips(s.reveal)
    const lift = new Float32Array(s.side.position.length / 3)
    for (const g of [s.back, s.side]) for (let i = 0; i < g.position.length; i += 3) {
      const P = g.position, N = g.normal, v = P[i + 1], low = Math.abs(P[i] - edgeAt(s0, 0, v)) < (s0 ? 1e-4 : 1e-5), e = low ? e0 : Math.abs(P[i] - edgeAt(s1, 1, v)) < (s1 ? 1e-4 : 1e-5) ? e1 : 0; if (!e) continue
      const a = tilt(low ? s0 : s1, v), dx = low ? -Math.cos(a) : Math.cos(a), dy = Math.sin(a) // away from the room
      if (P[i + 2] < -t / 2) { P[i] += dx * e; P[i + 1] += dy * e }
      if (g === s.side && N[i] * dx + N[i + 1] * dy > (a ? 0.9 : 0.5)) { const q = Math.hypot(t, e); N[i] = dx * t / q; N[i + 1] = dy * t / q; N[i + 2] = e / q; lift[i / 3] = (Math.max(t, Math.abs(e)) + 0.05) * 1.6 }
    }
    const inner = w.material as MaterialUse, outer = (w.outerMaterial ?? w.edgeMaterial ?? inner) as MaterialUse, rim = (w.edgeMaterial ?? outer) as MaterialUse, I = new Matrix4()
    const gaps = (a: number, b: number) => holes.filter(o => o.y < b && o.y + o.height > a).map(o => [o.x - (o.kind === 'window' ? 0 : o.frame), o.x + o.width + (o.kind === 'window' ? 0 : o.frame)]).sort((p, q) => p[0] - q[0])
    const runs = (a: number, b: number) => { const list: Vec2[] = [], L1 = L - comes(s1, b); let at = comes(s0, b); for (const [p, q] of gaps(a, b)) { if (p > at + 0.01) list.push([at, p]); at = Math.max(at, q) } if (L1 > at + 0.01) list.push([at, L1]); return list }
    if (w.wainscot) {
      const y = w.base + flat(w.wainscot.height), cutAt = splitAt(s.front, y), m = w.wainscot.material as MaterialUse
      put({ geo: bent(strips(cutAt.high)), at: I }, inner, id); put({ geo: bent(strips(cutAt.low)), at: I }, m, id + '_wainscot'); stand(y)
      if (w.wainscot.cap) for (const [a, b] of runs(y - 0.02, y + 0.02)) put(box([b - a, w.wainscot.cap, 0.024], [(a + b) / 2, y, 0.01]), m, id + '_wainscot')
    } else put({ geo: bent(strips(s.front)), at: I }, inner, id)
    stand(0); put({ geo: bent(s.back), at: I }, outer, id + '_outer'); put({ geo: bent(s.side), at: I }, rim, id + '_edge', lift); put({ geo: bent(s.reveal), at: I }, rim === outer ? inner : rim, id + '_edge')
    if (l.baseboard && w.baseboard && w.base === 0) for (const [a, b] of runs(0, l.baseboard.height)) put(box([b - a, l.baseboard.height, l.baseboard.depth], [(a + b) / 2, l.baseboard.height / 2, l.baseboard.depth / 2]), l.baseboard.material as MaterialUse, 'baseboard')
    for (const o of holes) {
      stand(o.y + o.height / 2); const fm = o.frameMaterial as MaterialUse, name = `${id}_${o.id}`, fw = o.frame, depth = Math.min(0.09, t * 0.8), mid = -t / 2
      if (fw > 0) {
        const ring = outline(o, 0), hole = outline(o, fw)
        if (o.kind === 'window') put({ geo: buildGeometry({ type: 'extrude', points: ring, holes: [hole], depth, bevel: 0.003, pathScale: 1 }), at: new Matrix4().makeTranslation(0, 0, mid) }, fm, name)
        else { // casing on three sides, standing slightly proud of the wall
          const big = outline({ ...o, x: o.x - fw, width: o.width + 2 * fw, height: o.height + fw }), hole2 = outline({ ...o, y: o.y - 1, height: o.height + 1 })
          const shape = o.shape === 'rect' ? [big[0], [o.x, o.y], [o.x, o.y + o.height], [o.x + o.width, o.y + o.height], [o.x + o.width, o.y], big[1], big[2], big[3]] as Vec2[] : null
          if (shape) put({ geo: buildGeometry({ type: 'extrude', points: shape, depth: t + 0.024, bevel: 0.003, pathScale: 1 }), at: new Matrix4().makeTranslation(0, 0, mid) }, fm, name)
          else void hole2
        }
        if (o.kind === 'window') {
          const [cx, cy] = o.grid, bar = Math.max(0.012, fw * 0.45), iw = o.width - 2 * fw, ih = o.height - 2 * fw
          for (let i = 1; i < cx; i++) put(box([bar, ih, depth * 0.6], [o.x + fw + iw * i / cx, o.y + o.height / 2, mid], 0.002), fm, name)
          for (let i = 1; i < cy; i++) put(box([iw, bar, depth * 0.55], [o.x + o.width / 2, o.y + fw + ih * i / cy, mid], 0.002), fm, name)
        }
      }
      if (o.sill > 0) put(box([o.width + 0.1, 0.028, o.sill + t * 0.5], [o.x + o.width / 2, o.y - 0.012, (o.sill - t * 0.5) / 2], 0.005), fm, name)
      if (o.kind === 'window' && o.pane !== null) { const p = slab(outline(o, fw * 0.8), [], -0.002, 0.002), m = (o.pane ?? 'builtin:glass') as MaterialUse, at = new Matrix4().makeTranslation(0, 0, mid - depth * 0.1); put({ geo: p.front, at }, m, name + '_pane'); put({ geo: p.back, at }, m, name + '_pane') }
      if (o.kind === 'door' && o.pane !== null) {
        const hinge = new Matrix4().makeTranslation(o.x + 0.004, o.y, mid).multiply(new Matrix4().makeRotationY(-o.open * Math.PI / 180)), m = (o.pane ?? 'builtin:pale_wood') as MaterialUse
        const leaf = box([o.width - 0.008, o.height - 0.012, 0.038], [o.width / 2 - 0.004, o.height / 2, 0]); put({ geo: leaf.geo, at: hinge.clone().multiply(leaf.at) }, m, name + '_pane')
        for (const z of [1, -1]) {
          const lever = buildGeometry({ type: 'tube', points: [[0, 0, 0], [0, 0, 0.045 * z], [-0.1, 0, 0.045 * z]], radius: 0.008, closed: false, straight: true, sides: 10 })
          put({ geo: lever, at: hinge.clone().multiply(new Matrix4().makeTranslation(o.width - 0.075, Math.min(1, o.height * 0.5), 0.018 * z)) }, 'builtin:steel', name + '_handle')
        }
      }
      if (o.kind !== 'door' || Math.abs(o.open) > 5) out.portals.push({ matrix: matrix.clone().multiply(lean).multiply(new Matrix4().makeTranslation(0, 0, -t + 0.001)), outline: outline(o), cut: cut ?? '' })
    }
  })
}

export const empty = (): Compiled => ({ parts: [], pivots: [], lights: [], effects: [], portals: [], cuts: {}, warnings: [] })
export function compileRoom(b: Pick<Bundle, 'room' | 'objects'>, only?: string, /** As rooms published with viewer 1 were built. */ old = false): Compiled {
  const out = empty(), r: RoomDoc = b.room
  if (!only) compileLayout(out, r.layout, old)
  for (const p of r.placements) {
    const first = out.parts.length; if (p.hidden || (only && p.id !== only)) continue
    const doc = b.objects[p.object]
    if (!doc) { out.warnings.push(`placement ${p.id}: object ${p.object} does not exist`); continue }
    const world = transform(p.position, p.rotation, p.scale as number | Vec3), wall = r.layout.walls.find(w => w.id === p.wall),
      own = p.cutaway && out.room ? 'thing:' + p.id : undefined, cut = own ?? (wall && cutOf(r.layout, wall)); if (own) out.cuts[own] = { point: world.elements.slice(12, 15) as Vec3 }
    if (p.animate?.length) {
      out.pivots.push({ parent: -1, pre: new Matrix4(), position: p.position as Vec3, rotation: typeof p.rotation === 'number' ? [0, p.rotation, 0] : p.rotation as Vec3, scale: v3(p.scale), tracks: p.animate, seed: seedOf(p.id) })
      compileObject(out, doc, { id: p.id, world, pivot: out.pivots.length - 1, matrix: new Matrix4(), moves: travels(p.animate), cut, materials: p.materials as Record<string, MaterialUse> })
    } else compileObject(out, doc, { id: p.id, world, pivot: -1, matrix: world, moves: false, cut, materials: p.materials as Record<string, MaterialUse> })
    if (!(p.shadow ?? (p.cutaway ? false : wall?.shadow) ?? true)) for (const q of out.parts.slice(first)) q.shadow = false
  }
  if (!only) for (const l of r.lights) {
    const world = transform(l.position, l.rotation, 1)
    if (l.target) { const p = new Vector3(...l.position), m = new Matrix4().lookAt(p, new Vector3(...l.target), Math.abs(l.target[0] - l.position[0]) + Math.abs(l.target[2] - l.position[2]) < 1e-3 ? new Vector3(0, 0, 1) : new Vector3(0, 1, 0)); world.copy(m.multiply(new Matrix4().makeRotationX(Math.PI / 2))).setPosition(p) }
    let pivot = -1
    if (l.animate?.length) { out.pivots.push({ parent: -1, pre: world, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], tracks: l.animate, seed: seedOf(l.id) }); pivot = out.pivots.length - 1 }
    out.lights.push({ kind: l.kind, matrix: pivot < 0 ? world : new Matrix4(), world, pivot, color: l.color, intensity: l.intensity, radius: l.radius, angle: l.angle, penumbra: l.penumbra, size: l.size, animated: pivot >= 0, owner: 'room' })
  }
  return out
}

// ------------------------------------------------------------ measurements
export function measure(parts: Part[]) {
  const min: Vec3 = [Infinity, Infinity, Infinity], max: Vec3 = [-Infinity, -Infinity, -Infinity]; let triangles = 0
  for (const p of parts) { const b = bounds(p.geo.position, p.world); triangles += p.geo.index.length / 3; for (let q = 0; q < 3; q++) { min[q] = Math.min(min[q], b.min[q]); max[q] = Math.max(max[q], b.max[q]) } }
  return parts.length ? { min, max, triangles } : null
}
export function measureObject(doc: ObjectDoc) {
  const out = empty(); compileObject(out, doc, { id: 'object', world: new Matrix4(), matrix: new Matrix4(), pivot: -1, moves: false })
  const m = measure(out.parts); return { bounds: m && { min: m.min.map(r3) as Vec3, max: m.max.map(r3) as Vec3 }, triangles: m?.triangles ?? 0, parts: out.parts.length, warnings: out.warnings }
}
export const r3 = (x: number) => Math.round(x * 1000) / 1000 + 0
/** Height of the highest upward surface under a point, not above `from`. */
export function surfaceBelow(parts: Part[], x: number, z: number, from: number): number | null {
  let best: number | null = null; const a = new Vector3(), b = new Vector3(), c = new Vector3()
  for (const p of parts) {
    const { min, max } = bounds(p.geo.position, p.world); if (x < min[0] || x > max[0] || z < min[2] || z > max[2] || min[1] > from) continue
    const P = p.geo.position, I = p.geo.index, get = (v: Vector3, i: number) => v.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]).applyMatrix4(p.world)
    for (let i = 0; i < I.length; i += 3) {
      get(a, I[i]); get(b, I[i + 1]); get(c, I[i + 2])
      const d = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z); if (Math.abs(d) < 1e-12) continue
      const u = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / d, v = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / d, w = 1 - u - v
      if (u < -1e-6 || v < -1e-6 || w < -1e-6) continue
      const y = u * a.y + v * b.y + w * c.y
      if (y <= from + 1e-4 && (best === null || y > best)) best = y
    }
  }
  return best
}
