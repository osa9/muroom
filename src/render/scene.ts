// Room document -> the plain numbers the renderer reads. The layouts here must
// match engine/src/scene.rs, effects.rs, texture.rs and lib.rs.
import { Matrix3, Matrix4, ShapeUtils, Vector2, Vector3 } from 'three'
import { PATTERNS, type Bundle, type MaterialDoc, type TextureDoc, type TextureLayer, type Vec3 } from '../core/schema.ts'
import { compileRoom, floorPoints, type Part } from '../core/compile.ts'
import { bounds } from '../core/geometry.ts'
import { atlasUv, lightCharts, packAtlas } from '../core/atlas.ts'
import { resolveEnvironment, resolveMaterial, resolveTexture } from '../core/library.ts'
import { pose, REST, type Look } from './pose.ts'

export type Shot = { position: Vec3; target: Vec3; fov: number; width: number; height: number; time: number; dof?: number; soft?: number; edges?: number; focus?: Vec3 | null; maxTexture: number; now?: number; /** Prepare the light of every surface instead of a picture: width and height are the size of the lightmap. */ bake?: boolean }
/** Where each surface lies in the lightmap; the viewer needs it back. */
export type AtlasInfo = { size: number; density: number; rects: string }
export type Raster = (layer: TextureLayer, width: number, height: number) => Uint8Array | null
export const SLOTS = ['params', 'position', 'normal', 'uv', 'index', 'triangle', 'material', 'lamp', 'portal', 'texture', 'layer', 'picture', 'pixels', 'volume', 'particle', 'ids', 'lift'] as const
export type SceneData = { arrays: (Float32Array | Uint32Array)[]; triangles: number; warnings: string[]; atlas?: AtlasInfo }

const CAMERA = 1, MIRROR = 2, LIGHT = 4, CULL = 8, CUTOUT = 16, GLASS = 1, CUT = 2, GLOW = 4, ROUGH_SET = 8, TWO_SIDED = 16, WINDOW = 32

/** "#rrggbb" or "2700K" -> 0..1 as stored in pictures */
export function srgb(s: string): Vec3 {
  if (s.endsWith('K')) { const t = Math.max(1000, Math.min(20000, parseInt(s))) / 100, c = (x: number) => Math.max(0, Math.min(255, x)) / 255; return [t <= 66 ? 1 : c(329.7 * (t - 60) ** -0.1332), c(t <= 66 ? 99.47 * Math.log(t) - 161.12 : 288.12 * (t - 60) ** -0.0755), t >= 66 ? 1 : t <= 19 ? 0 : c(138.52 * Math.log(t - 10) - 305.04)] }
  const n = parseInt(s.length === 4 ? s.slice(1).replace(/./g, '$&$&') : s.slice(1), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}
/** The same colour as amounts of light. */
const linear = (s: string, k = 1) => srgb(s).map(x => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4) * k) as Vec3

const DEFAULTS: Partial<Record<TextureLayer['type'], Partial<{ gap: number; bevel: number; variation: number; grain: number; count: [number, number]; colors: string[]; rough: number }>>> = {
  planks: { gap: 0.012, bevel: 0.02, count: [2, 10], colors: ['#b98252', '#8d5c35'], rough: 0.45 }, herringbone: { gap: 0.02, bevel: 0.03, count: [4, 4], colors: ['#b27b4c', '#8f5d35'], rough: 0.42 }, wood: { count: [2, 12], colors: ['#b98455', '#8c5a33'], rough: 0.5, grain: 0.7 },
  tiles: { gap: 0.03, bevel: 0.03, count: [6, 6], colors: ['#f3f1ec', '#e6e3dc', '#b9b4aa'], rough: 0.2, grain: 0 }, brick: { gap: 0.06, bevel: 0.05, count: [4, 12], colors: ['#a4553b', '#7f3d2b', '#c9bcae'], rough: 0.88, grain: 0.6 },
  dots: { gap: 0.25, count: [8, 8], variation: 0 }, stripes: { gap: 0.5, count: [8, 8] }, checker: { count: [8, 8] }, weave: { count: [48, 48], rough: 0.92 }, tatami: { gap: 0.03, rough: 0.8, colors: ['#b7b878', '#9ba463', '#3f5a3a'] }, carpet: { count: [90, 90], rough: 1 },
  plaster: { count: [7, 7], rough: 0.9 }, concrete: { rough: 0.82, colors: ['#a9a7a3', '#86847f'] }, marble: { count: [2, 2], rough: 0.12, colors: ['#f4f2ef', '#8d8b8c'] }, scratches: { count: [1, 120], rough: 0.32 }, leather: { count: [26, 26], rough: 0.46 },
}
function layerNumbers(l: TextureLayer, i: number, picture: number): number[] {
  const d = DEFAULTS[l.type] ?? {}, colors = (l.colors ?? d.colors ?? ['#ffffff']).map(srgb), out = new Array<number>(40).fill(0), count = [...(l.count ?? d.count ?? [4, 4])]; if (l.type === 'brick') count[1] += count[1] % 2
  out.splice(0, 32, PATTERNS.indexOf(l.type), ['normal', 'multiply', 'screen', 'overlay', 'add'].indexOf(l.blend), colors.length, ...[0, 1, 2, 3].flatMap(k => colors[Math.min(k, colors.length - 1)]), ...count, ...(l.rect ?? [0, 0, 1, 1]), l.opacity, l.gap ?? d.gap ?? 0, l.bevel ?? d.bevel ?? 0.02, l.variation ?? d.variation ?? 0.5, l.grain ?? d.grain ?? 0.6, l.contrast ?? 1, l.angle ?? 0, l.seed, l.height, l.roughness ?? d.rough ?? (i ? -1 : 0.6), picture)
  return out
}

export function buildScene(b: Pick<Bundle, 'room' | 'objects' | 'materials' | 'textures'>, shot: Shot, raster: Raster): SceneData {
  const room = b.room, c = compileRoom(b), env = resolveEnvironment(room.environment), r = room.render, l = room.layout, warnings = [...c.warnings], now = shot.now ?? Date.now()
  const cam = new Vector3(...shot.position), view = new Matrix4().lookAt(cam, new Vector3(...shot.target), new Vector3(0, 1, 0)), right = new Vector3().setFromMatrixColumn(view, 0), up = new Vector3().setFromMatrixColumn(view, 1), fwd = new Vector3().setFromMatrixColumn(view, 2).negate(), tan = Math.tan(shot.fov * Math.PI / 360), pixel = 2 * tan / shot.height

  // Animated things take the pose of this moment.
  const poses = c.pivots.map(p => pose(p, shot.time, now)), worlds: Matrix4[] = []; c.pivots.forEach((p, i) => worlds.push(p.parent < 0 ? poses[i].matrix : worlds[p.parent].clone().multiply(poses[i].matrix)))
  // Light is baked for things at rest: the viewer moves them later.
  const placeOf = (x: { pivot: number; matrix: Matrix4; world?: Matrix4 }) => shot.bake && x.world ? x.world : x.pivot < 0 ? x.matrix : worlds[x.pivot].clone().multiply(x.matrix), lookOf = (x: { pivot: number }): Look => shot.bake || x.pivot < 0 ? REST : poses[x.pivot].look
  const hidden = (cut?: string) => { const q = cut ? c.cuts[cut] : undefined; return !!q && (cam.x - q.point[0]) * q.normal[0] + (cam.y - q.point[1]) * q.normal[1] + (cam.z - q.point[2]) * q.normal[2] <= 0 }

  // ---- materials
  const mats: number[][] = [], matKeys = new Map<string, number>(), textures: { doc: TextureDoc; need: number }[] = [], texKeys = new Map<string, number>()
  const texOf = (ref: string | null | undefined) => { const doc = ref ? resolveTexture(ref, b.textures) : undefined; if (!doc) return -1; const k = JSON.stringify(doc); let i = texKeys.get(k); if (i === undefined) { texKeys.set(k, i = textures.length); textures.push({ doc, need: 0 }) } return i }
  const matOf = (p: Part, d: MaterialDoc, tex: number, look: Look) => {
    const glass = !!d.glass, cutout = !!d.cutout && tex >= 0, two = !!d.doubleSided || p.sheet, opacity = (d.opacity ?? (glass ? 0.18 : 1)) * look.opacity, solid = !glass && (opacity >= 0.999 || cutout), white = d.color ?? '#ffffff'
    const rays = (hidden(p.cut) ? 0 : CAMERA) | MIRROR | (solid && p.shadow && !(shot.bake && p.moves) ? LIGHT : 0) | (two || glass ? 0 : CULL) | (cutout ? CUTOUT : 0), flags = (glass ? GLASS : 0) | (cutout ? CUT : 0) | (d.emissiveMap && tex >= 0 ? GLOW : 0) | (tex >= 0 && d.roughness !== undefined ? ROUGH_SET : 0) | (two ? TWO_SIDED : 0)
    const m = [...linear(white), d.roughness ?? 0.6, d.metalness ?? 0, ...(d.emissive ? linear(d.emissive, (d.emissiveIntensity ?? 1) * look.emissive) : [0, 0, 0]), opacity, tex, flags, d.normalStrength ?? 1, d.clearcoat ?? 0, ...linear(d.sheenColor ?? white, d.sheen ?? 0), rays, 0, 0, 0]; while (m.length < 28) m.push(0)
    const k = m.join(); let i = matKeys.get(k); if (i === undefined) { matKeys.set(k, i = mats.length); mats.push(m) } return i
  }

  // ---- triangles
  let nv = 0, ni = 0; for (const p of c.parts) { nv += p.geo.position.length / 3; ni += p.geo.index.length }
  const panes = c.portals.map(p => { const tris = ShapeUtils.triangulateShape(p.outline.map(q => new Vector2(...q)), []); nv += p.outline.length; ni += tris.length * 3; return { p, tris } })
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), U = new Float32Array(nv * 2), L = new Float32Array(nv), I = new Uint32Array(ni), M = new Uint32Array(ni / 3), a = new Vector3(), nm = new Matrix3(); let v = 0, q = 0
  for (const part of c.parts) {
    const g = part.geo, world = placeOf(part), look = lookOf(part), doc = resolveMaterial(part.material, b.materials), tex = texOf(doc.texture), mat = matOf(part, doc, tex, look), count = g.position.length / 3; nm.getNormalMatrix(world)
    for (let i = 0; i < count; i++) { a.fromArray(g.position, i * 3).applyMatrix4(world).toArray(P, (v + i) * 3); a.fromArray(g.normal, i * 3).applyMatrix3(nm).normalize().toArray(N, (v + i) * 3) }
    if (part.lift) L.set(part.lift, v)
    // Texture coordinates: metres divided by the tile size, or stretched once over the face.
    const td = tex >= 0 ? textures[tex].doc : null, fit = doc.mapping === 'fit', src = fit ? g.fit : g.uv, tile = doc.tile ?? 1, [tx, ty] = Array.isArray(tile) ? tile : [tile, tile / (td?.aspect ?? 1)], k = fit ? 1 : Math.cbrt(Math.abs(part.world.determinant())) || 1, turn = (doc.rotate ?? 0) * Math.PI / 180, co = Math.cos(turn), si = Math.sin(turn), o = doc.offset ?? [0, 0], mid = fit ? 0.5 : 0
    const own = !fit && !!td && !td.layers.some(x => x.type === 'svg' || x.type === 'image') && part.owner !== 'room', sx = (own ? (part.seed % 977) / 97.7 : 0) + look.u, sy = (own ? (part.seed % 733) / 73.3 : 0) + look.v
    for (let i = 0; i < count * 2; i += 2) { const x0 = src[i] - mid, y0 = src[i + 1] - mid, x = x0 * co - y0 * si + mid, y = x0 * si + y0 * co + mid; U[v * 2 + i] = (fit ? x : x * k / tx) + o[0] + sx; U[v * 2 + i + 1] = (fit ? y : y * k / ty) + o[1] + sy }
    const swap = world.determinant() < 0; for (let i = 0; i < g.index.length; i += 3) { I[q + i] = g.index[i] + v; I[q + i + 1] = g.index[i + (swap ? 2 : 1)] + v; I[q + i + 2] = g.index[i + (swap ? 1 : 2)] + v; M[(q + i) / 3] = mat }
    if (tex >= 0) { // how finely this texture will be seen
      const s = bounds(P.subarray(v * 3, (v + count) * 3)), near = Math.max(0.15, Math.hypot(...[0, 1, 2].map(j => { const x = [cam.x, cam.y, cam.z][j]; return Math.max(s.min[j] - x, 0, x - s.max[j]) }))); let metres = 0; const e = (i: number, j: number) => [P[I[i] * 3] - P[I[j] * 3], P[I[i] * 3 + 1] - P[I[j] * 3 + 1], P[I[i] * 3 + 2] - P[I[j] * 3 + 2], U[I[i] * 2] - U[I[j] * 2], U[I[i] * 2 + 1] - U[I[j] * 2 + 1]]
      for (let i = q; i < q + g.index.length; i += Math.max(3, Math.floor(g.index.length / 120) * 3)) { const x = e(i + 1, i), w = e(i + 2, i), area = Math.hypot(x[1] * w[2] - x[2] * w[1], x[2] * w[0] - x[0] * w[2], x[0] * w[1] - x[1] * w[0]), flat = Math.abs(x[3] * w[4] - x[4] * w[3]); if (flat > 1e-9 && area > 1e-9) metres = Math.max(metres, Math.sqrt(area / flat)) }
      textures[tex].need = Math.max(textures[tex].need, metres * Math.max(1, Math.sqrt(td!.aspect)) / (near * pixel))
    }
    v += count; q += g.index.length
  }
  for (const { p, tris } of panes) { // what is seen through a window, even when a distant camera covers only a sliver of sky
    const mid = new Vector3(p.outline.reduce((s, o) => s + o[0], 0) / p.outline.length, p.outline.reduce((s, o) => s + o[1], 0) / p.outline.length, 0).applyMatrix4(p.matrix), n = new Vector3().setFromMatrixColumn(p.matrix, 2).normalize(), m = new Array<number>(28).fill(0); m[8] = 1; m[9] = -1; m[10] = WINDOW; m[16] = (hidden(p.cut) ? 0 : CAMERA) | MIRROR | CULL; m[17] = mid.x; m[18] = mid.y; m[19] = mid.z
    p.outline.forEach((o, i) => { a.set(o[0], o[1], 0).applyMatrix4(p.matrix).toArray(P, (v + i) * 3); n.toArray(N, (v + i) * 3) }); for (const t of tris) { M[q / 3] = mats.length; const flip = ShapeUtils.area(t.map(i => new Vector2(...p.outline[i]))) < 0; I[q] = t[0] + v; I[q + 1] = t[flip ? 2 : 1] + v; I[q + 2] = t[flip ? 1 : 2] + v; q += 3 } v += p.outline.length; mats.push(m)
  }

  // ---- where every corner lies in the lightmap: front, then back
  let place = new Float32Array(0), atlas: AtlasInfo | undefined
  if (shot.bake) {
    const { sides, charts } = lightCharts(c.parts, i => resolveMaterial(c.parts[i].material, b.materials)), at = packAtlas(charts, shot.width), from: number[] = []; let n = 0; for (const p of c.parts) { from.push(n); n += p.geo.position.length / 3 }
    place = new Float32Array(nv * 4).fill(-1); const uv = new Float32Array(2)
    for (const s of sides) { const g = c.parts[s.part].geo; g.charts.forEach((chart, i) => { for (let k = chart.start; k < chart.start + chart.count; k++) { atlasUv(at, s.first + i, chart, g.lm[k * 2], g.lm[k * 2 + 1], uv, 0); place.set(uv, (from[s.part] + k) * 4 + (s.back ? 2 : 0)) } }) }
    atlas = { size: at.size, density: at.density, rects: Buffer.from(at.rects.buffer, at.rects.byteOffset, at.rects.byteLength).toString('base64') }
  }

  // ---- textures, only as fine as this picture can show
  const texList: number[] = [], layers: number[] = [], pictures: number[] = [], pixels: Uint8Array[] = []; let bytes = 0
  for (const { doc, need } of textures) {
    const size = Math.max(32, Math.min(doc.size, shot.maxTexture, 2 ** Math.ceil(Math.log2(Math.max(1, need * 0.9))))), over = Math.max(1, Math.min(4, doc.size / size)), from = layers.length / 40
    doc.layers.forEach((x, i) => {
      let at = -1; if (x.type === 'svg' || x.type === 'image') { const [, , w, h] = x.rect ?? [0, 0, 1, 1], W = Math.max(8, Math.min(2048, Math.round(size * over * w))), H = Math.max(8, Math.min(2048, Math.round(size * over * h))), px = raster(x, W, H); if (px) { at = pictures.length / 3; pictures.push(W, H, bytes / 4); pixels.push(px); bytes += px.length } else warnings.push('a picture layer could not be read and was left out') }
      layers.push(...layerNumbers(x, i, at < 0 ? 1e6 : at))
    }); texList.push(size, over, doc.aspect, doc.normalStrength, from, layers.length / 40)
  }
  const pix = new Uint8Array(Math.max(4, bytes)); let at = 0; for (const p of pixels) { pix.set(p, at); at += p.length }

  // ---- lamps, windows
  const lamps = c.lights.flatMap(x => { if (shot.bake && x.animated) return []; const k = x.intensity * lookOf(x).intensity; if (k <= 0) return []; const w = placeOf(x), col = (i: number) => new Vector3().setFromMatrixColumn(w, i).normalize(), d = col(1).negate(), t = x.angle * Math.PI / 180, at = new Vector3().setFromMatrixPosition(w); return [...[['point', 'spot', 'area'].indexOf(x.kind), ...at.toArray(), ...d.toArray(), ...col(0).toArray(), ...linear(x.color, k), x.radius, Math.cos(t), Math.cos(t * (1 - x.penumbra * 0.95)), ...x.size], 0, 0] })
  const closed = l.ceiling.enabled && l.walls.length >= 3, portals = closed ? c.portals.flatMap(p => { const s = bounds(p.outline.flatMap(o => [o[0], o[1], 0])), o = new Vector3(s.min[0], s.min[1], 0).applyMatrix4(p.matrix); return [o, new Vector3(s.max[0], s.min[1], 0).applyMatrix4(p.matrix).sub(o), new Vector3(s.min[0], s.max[1], 0).applyMatrix4(p.matrix).sub(o)].flatMap(x => x.toArray()) }) : []

  // ---- smoke and particles
  const volumes: number[] = [], systems: number[] = [], ids: number[] = []
  const particles = (o: { kind: string; size: readonly number[]; count: number; color: string; color2?: string; particleSize: number; speed: number; emissive: number }, seed: number, m: Matrix4, alpha: number, hole?: [Vec3, Vec3], lit?: Vec3) => {
    let s = seed || 1; const rnd = () => { s = Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9 | 0; return ((s ^ (s >>> 13)) >>> 0) / 4294967296 }; for (let i = 0; i < o.count * 4; i++) ids.push(rnd())
    systems.push(['dust', 'sparks', 'bubbles', 'snow', 'petals', 'fireflies', 'rain'].indexOf(o.kind), ...o.size, ...linear(o.color), ...linear(o.color2 ?? o.color), o.particleSize, o.speed, o.emissive || (o.kind === 'sparks' ? 8 : o.kind === 'fireflies' ? 5 : 0), alpha, ...(hole ?? [[1, 1, 1], [-1, -1, -1]]).flat(), ...m.elements, lit ? 1 : 0, ...(lit ?? [0, 0, 0]), o.count)
  }
  for (const e of c.effects) {
    if (hidden(e.cut)) continue; const m = placeOf(e), k = lookOf(e), alpha = k.opacity * k.intensity, x = e.layer; if (x.type === 'particles') { particles(x, e.seed, m, alpha); continue }
    volumes.push(['steam', 'smoke', 'fire', 'fog', 'beam', 'glow'].indexOf(x.kind), ['box', 'cylinder', 'cone', 'sphere'].indexOf(x.shape), ...x.size, ...linear(x.color), ...linear(x.color2 ?? (x.kind === 'fire' ? '#ff3b0a' : x.color)), x.density, x.speed, x.noise, x.noiseScale, x.emissive || (x.kind === 'fire' ? 6 : x.kind === 'glow' ? 1 : 0), x.softness, (e.seed % 997) / 7, alpha, 0, ...m.clone().invert().elements, 0, 0, 0, 0)
  }
  const pts = floorPoints(l), xs = pts.map(p => p[0]), zs = pts.map(p => p[1]), lo: Vec3 = [Math.min(...xs), 0, Math.min(...zs)], hi: Vec3 = [Math.max(...xs), l.height, Math.max(...zs)]
  if (env.weather !== 'none') { const w = env.weather, t = (l.walls.length ? Math.max(...l.walls.map(x => x.thickness)) : 0) + 0.05; particles({ kind: w, size: [26, 15, 26], count: Math.round({ rain: 5000, snow: 4200, petals: 900, fireflies: 260 }[w] * env.weatherAmount), color: { rain: '#b9c9da', snow: '#ffffff', petals: '#ffc4d4', fireflies: '#d8ff7a' }[w], color2: { rain: '#d5e2ee', snow: '#e8f0fa', petals: '#ff9dbb', fireflies: '#ffe27a' }[w], particleSize: { rain: 0.02, snow: 0.028, petals: 0.035, fireflies: 0.02 }[w], speed: 1, emissive: 0 }, 77, new Matrix4().setPosition(0, 5, 0), 1, [[lo[0] - t, -0.4, lo[2] - t], [hi[0] + t, hi[1] + t, hi[2] + t]], linear(env.skyHorizon, env.skyIntensity * 1.6).map(x => x + 0.05) as Vec3) }

  // ---- everything that is a single number
  const g = new Float32Array(96), put = (i: number, ...x: number[]) => g.set(x, i), az = env.sunAzimuth * Math.PI / 180, el = env.sunElevation * Math.PI / 180, sun = [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)], f = shot.focus ?? r.focus ?? shot.target, focus = Math.max(0.05, cam.distanceTo(new Vector3(...f)))
  put(0, shot.width, shot.height, ...cam.toArray(), ...right.toArray(), ...up.toArray(), ...fwd.toArray(), tan, (shot.dof ?? r.dof) * focus * 0.022, focus); put(17, ...linear(env.sunColor, env.sunIntensity), env.sunSoftness * 0.035, env.bounce, r.giBounces + 1, ...linear(r.ambientColor, r.ambient), r.giIntensity, r.reflections, env.background === 'environment' ? 0 : 1, r.exposure)
  put(32, ...linear(env.skyTop), ...linear(env.skyHorizon), ...linear(env.ground), ...linear(env.glow), ...linear(env.sunColor), ...sun, ...linear(env.backdropColor), env.skyIntensity, env.glowIntensity, env.clouds, env.stars, env.moon, env.aurora, ['none', 'city', 'mountains', 'forest', 'ocean', 'hills'].indexOf(env.backdrop), env.backdropLights, env.backdropHeight, env.sunIntensity, 5)
  put(64, ...linear(env.backgroundColor), ...linear(env.backgroundColor2 === '#000000' ? env.backgroundColor : env.backgroundColor2), shot.time); put(72, r.exposure, ['agx', 'aces', 'neutral', 'linear'].indexOf(r.toneMapping), r.contrast, r.saturation, r.temperature, r.tint, r.bloom, r.bloomRadius, r.bloomThreshold, r.vignette, r.grain, shot.soft ?? r.softFocus, shot.edges ?? r.whiteEdges); if (atlas) put(90, atlas.density)
  const F = (x: number[]) => Float32Array.from(x)
  return { arrays: [g, P, N, U, I, M, F(mats.flat()), F(lamps), F(portals), F(texList), F(layers), F(pictures), new Uint32Array(pix.buffer), F(volumes), F(systems), F(ids), L, place], triangles: ni / 3, warnings, atlas }
}
