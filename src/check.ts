// Measuring rooms, finding likely mistakes, and the neutral set for previews.
import { Vector3 } from 'three'
import { bounds, transform } from './core/geometry.ts'
import { compileObject, compileRoom, empty, measure, measureObject, r3, floorPoints, hidden, leanAt, surfaceBelow, toEdge, wallFrames, within, type Part } from './core/compile.ts'
import { object as objectShape, roomDoc, type Bundle, type ObjectDoc, type Placement, type RoomDoc, type Vec3 } from './core/schema.ts'
import type { Kind, Store } from './store.ts'

/** Size and triangle count of an object. */
export const describe = (o: ObjectDoc) => { const m = measureObject(o), b = m.bounds; return { bounds: b, size: b && b.max.map((x, i) => r3(x - b.min[i])), triangles: m.triangles, ...(m.warnings.length ? { warnings: m.warnings } : {}), ...(b && Math.abs(b.min[1]) > 0.02 ? { note: `lowest point is y=${b.min[1]}; fine for things that hang on a wall, but things that stand should start at 0` } : {}) } }
function parts(p: Placement, doc: ObjectDoc): Part[] { const out = empty(), world = transform(p.position, p.rotation, p.scale as number | Vec3); compileObject(out, doc, { id: p.id, world, matrix: world, pivot: -1, moves: false }); return out.parts }
/** Lowers a placement onto the highest thing under its footprint. */
export function settle(room: RoomDoc, p: Placement, lib: (id: string) => ObjectDoc): number[] {
  const own = measure(parts(p, lib(p.object))); if (!own) return p.position
  const below = compileRoom({ room, objects: Object.fromEntries([...new Set(room.placements.map(q => q.object))].map(id => [id, lib(id)])) }).parts.filter(q => !/^(wall|ceiling)/.test(q.layer) || q.owner !== 'room'), [ax, , az] = own.min, [bx, , bz] = own.max, cx = (ax + bx) / 2, cz = (az + bz) / 2, kx = (bx - ax) * 0.35, kz = (bz - az) * 0.35
  let top: number | null = null; for (const [x, z] of [[cx, cz], [cx - kx, cz - kz], [cx + kx, cz - kz], [cx - kx, cz + kz], [cx + kx, cz + kz]]) { const y = surfaceBelow(below, x, z, own.min[1] + 0.02); if (y !== null && (top === null || y > top)) top = y }
  return [p.position[0], r3(p.position[1] + (top ?? 0) - own.min[1]), p.position[2]]
}
/** Finds the mistakes that are easy to make when placing things by numbers. */
export function inspect(b: Bundle) {
  const all = compileRoom(b), problems: { ids: string[]; text: string }[] = all.warnings.map(t => ({ ids: [], text: t })), groups = Map.groupBy(all.parts, p => p.owner), l = b.room.layout, frames = wallFrames(l), floor = floorPoints(l), bent = !!l.floor.points || l.walls.some(w => w.from), solid = all.parts.filter(p => p.owner !== 'room' || !/^(wall|ceiling)/.test(p.layer))
  const boxes = b.room.placements.filter(p => !p.hidden).flatMap(p => { const m = measure(groups.get(p.id) ?? []); return m ? [{ p, ...m }] : [] })
  for (const { p, min, max } of boxes) {
    const near = (e: number) => frames.some(f => { const d = [[min[0], min[2]], [max[0], max[2]], [min[0], max[2]], [max[0], min[2]]].map(([x, z]) => (x - f.left[0]) * f.normal[0] + (z - f.left[1]) * f.normal[2]); return Math.min(...d) < e })
    const out = (x: number, z: number) => !within(floor, x, z) && toEdge(floor, x, z) > 0.3
    if ([[min[0], min[2]], [max[0], max[2]], [min[0], max[2]], [max[0], min[2]], [(min[0] + max[0]) / 2, (min[2] + max[2]) / 2]].every(([x, z]) => out(x, z))) problems.push({ ids: [p.id], text: `${p.id} is outside the room` })
    else if (frames.some(f => { const d = [[min[0], min[2]], [max[0], max[2]], [min[0], max[2]], [max[0], min[2]]].map(([x, z]) => (x - f.left[0]) * f.normal[0] + (z - f.left[1]) * f.normal[2]); return f.wall.align === 'outside' && !bent && !f.wall.lean && Math.min(...d) < -0.04 && p.wall !== f.wall.id }) || frames.some(f => (bent || f.wall.lean) && p.wall !== f.wall.id && through(f, groups.get(p.id)!))) problems.push({ ids: [p.id], text: `${p.id} goes through a wall` })
    if (min[1] < -0.03 && !l.floor.zones.some(z => z.raise < 0)) problems.push({ ids: [p.id], text: `${p.id} sinks ${r3(-min[1])} m into the floor` })
    if (min[1] > 0.02 && !p.wall && !p.animate && !near(0.05) && !(l.ceiling.enabled && max[1] > l.height - 0.06)) {
      const others = solid.filter(q => q.owner !== p.id), cx = (min[0] + max[0]) / 2, cz = (min[2] + max[2]) / 2, kx = (max[0] - min[0]) * 0.4, kz = (max[2] - min[2]) * 0.4; let gap = Infinity
      for (const [x, z] of [[cx, cz], [cx - kx, cz - kz], [cx + kx, cz - kz], [cx - kx, cz + kz], [cx + kx, cz + kz]]) { const y = surfaceBelow(others, x, z, min[1] + 0.05); if (y !== null) gap = Math.min(gap, min[1] - y) }
      if (gap > 0.02 && gap < Infinity) problems.push({ ids: [p.id], text: `${p.id} floats ${r3(gap)} m above what is below it (use "drop":true, or set "wall" if it hangs on one)` })
    }
  }
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], c = boxes[j], o = [0, 1, 2].map(k => Math.min(a.max[k], c.max[k]) - Math.max(a.min[k], c.min[k])); if (o.some(x => x <= 0.015)) continue
    const v = (q: typeof a) => q.max.reduce((s, x, k) => s * Math.max(0.01, x - q.min[k]), 1), share = o[0] * o[1] * o[2] / Math.min(v(a), v(c)); if (share > 0.5 && Math.max(v(a), v(c)) < 8 * Math.min(v(a), v(c)) && meet(groups.get(a.p.id)!, groups.get(c.p.id)!)) problems.push({ ids: [a.p.id, c.p.id], text: `${a.p.id} and ${c.p.id} occupy the same space` })
  }
  // Seen from outside, walls in front are left out; big things that stand there stay, unless their Muse says otherwise.
  const views = b.room.cameras.filter(c => !within(floor, c.position[0], c.position[2]) || c.position[1] > l.height), hints = boxes.flatMap(({ p, min, max }) => {
    if (p.cutaway || p.wall || max[1] - min[1] < 0.9 || max[1] < 1.1) return []; const x = (min[0] + max[0]) / 2, z = (min[2] + max[2]) / 2, near = (f: (typeof frames)[number]) => { const e = f.matrix.elements, u = (x - e[12]) * e[0] + (z - e[14]) * e[2], v = (x - e[12]) * e[8] + (z - e[14]) * e[10]; return u > -0.2 && u < f.length + 0.2 && v > 0 && v < 1 }
    const c = views.find(c => frames.some(f => near(f) && hidden(all, 'wall:' + f.wall.id, ...c.position as Vec3))); return c ? [`${p.id} stands in front in the view "${c.id}". If it is in the way there, give it "cutaway":true: it is then left out while it stands in front, and still seen from inside the room`] : []
  })
  return { hints, triangles: Math.round(all.parts.reduce((n, p) => n + p.geo.index.length / 3, 0)), placements: boxes.map(({ p, min, max }) => ({ id: p.id, object: p.object, min: min.map(r3), max: max.map(r3) })), problems }
}

/** Whether something is on both sides of a wall's face, somewhere along that wall. */
function through(f: ReturnType<typeof wallFrames>[number], list: Part[]) {
  let inside = false, beyond = false; const e = f.matrix.elements, v = new Vector3()
  for (const p of list) for (let i = 0; i < p.geo.position.length; i += 9) {
    v.fromArray(p.geo.position, i).applyMatrix4(p.world); const u = (v.x - e[12]) * e[0] + (v.z - e[14]) * e[2], z = (v.x - e[12]) * e[8] + (v.z - e[14]) * e[10] - (f.wall.lean ? leanAt(f, v.y) : 0)
    if (u < 0.02 || u > f.length - 0.02 || v.y < f.wall.base || v.y > f.wall.base + f.height || z < -f.wall.thickness * 3) continue; if (z > 0.02) inside = true; if (z < -0.04) beyond = true
  } return inside && beyond
}
/** Whether solid parts really overlap: drawers under a desk are inside its outline but touch nothing. */
function meet(a: Part[], b: Part[]) {
  const boxes = (l: Part[]) => l.map(p => bounds(p.geo.position, p.world)), A = boxes(a), B = boxes(b)
  return A.some(p => B.some(q => [0, 1, 2].every(k => Math.min(p.max[k], q.max[k]) - Math.max(p.min[k], q.min[k]) > 0.015)))
}

/** A neutral set for looking at one asset. */
export function studio(store: Store, kind: 'object' | 'material' | 'texture', id: string, d: unknown) {
  const lib: Pick<Bundle, 'objects' | 'materials' | 'textures'> = { objects: {}, materials: {}, textures: {} }, seen = new Set<string>()
  const pull = (k: Kind, i: string) => { if (seen.has(k + i)) return; seen.add(k + i); let v: unknown; try { v = store.asset(k, i) } catch { return } (lib[k] as Record<string, unknown>)[i] = v; const t = JSON.stringify(v); for (const [, name] of t.matchAll(/"(?:material|base)":"([^"]+)"/g)) pull('materials', name); for (const [, name] of t.matchAll(/"texture":"([^"]+)"/g)) pull('textures', name) }
  let size: Vec3 = [1, 1, 1], mid: Vec3 = [0, 0.5, 0], flat = false
  if (kind === 'object') { pull('objects', id); const b = measureObject(d as ObjectDoc).bounds; if (b) { size = b.max.map((x, i) => Math.max(0.02, x - b.min[i])) as Vec3; mid = b.max.map((x, i) => (x + b.min[i]) / 2) as Vec3 } lib.objects.subject = { name: '', layers: (d as ObjectDoc).layers } }
  else {
    if (kind === 'material') pull('materials', id); else pull('textures', id)
    const m = kind === 'material' ? id : { texture: id, mapping: 'fit' as const, roughness: 0.6 }, aspect = kind === 'texture' ? (d as { aspect: number }).aspect : 1; flat = kind === 'texture'
    lib.objects.subject = objectShape.parse({ layers: flat ? [{ id: 'sheet', type: 'mesh', geometry: { type: 'box', size: [aspect >= 1 ? 1.2 : 1.2 * aspect, aspect >= 1 ? 1.2 / aspect : 1.2, 0.02] }, position: [0, 0.6, 0], material: m }] : [{ id: 'ball', type: 'mesh', geometry: { type: 'sphere', radius: 0.28 }, position: [-0.42, 0.28, 0.1], material: m }, { id: 'block', type: 'mesh', geometry: { type: 'box', size: [0.45, 0.45, 0.45], bevel: 0.02 }, position: [0.3, 0.225, 0], rotation: [0, 25, 0], material: m }, { id: 'sheet', type: 'mesh', geometry: { type: 'box', size: [1.7, 1.1, 0.03] }, position: [0, 0.55, -0.55], material: m }] }); size = [1.7, 1.1, 1]; mid = [0, 0.5, 0]
  }
  const R = Math.hypot(...size) / 2, W = Math.min(40, Math.max(0.8, R * 7)), hang = mid[1] - size[1] / 2 < -0.01 ? size[1] / 2 - mid[1] : 0, target: Vec3 = [mid[0], mid[1] + hang, mid[2]]
  const room = roomDoc.parse({ layout: { width: W, depth: W, height: 2, walls: [], floor: { thickness: 0.02, material: { color: '#c9c6c0', roughness: 0.75 } } }, environment: { preset: 'studio', skyIntensity: 0.5 }, render: { ambient: 0.1, bloom: 0.12, vignette: 0, grain: 0 }, lights: [{ id: 'key', kind: 'area', position: [target[0] + R * 2.2, target[1] + R * 3, target[2] + R * 2.4], target, size: [R * 2, R * 2], color: '#fff6ea', intensity: 3.4 }], placements: [{ id: 'subject', object: 'subject', position: [0, Math.min(20, hang), 0] }] })
  const D = R / Math.sin(15 * Math.PI / 180) * 1.02, view = (yaw: number, pitch: number) => { const a = yaw * Math.PI / 180, e = pitch * Math.PI / 180; return { position: [target[0] + Math.sin(a) * Math.cos(e) * D, target[1] + Math.sin(e) * D, target[2] + Math.cos(a) * Math.cos(e) * D] as Vec3, target, fov: 30 } }
  const views = kind === 'object' ? [view(35, 22), view(-40, 18), view(215, 25), view(1, 82)] : [view(flat ? 0 : 18, flat ? 4 : 20)], px = kind === 'object' ? 480 : 720
  return { bundle: { room, ...lib }, views, px }
}
