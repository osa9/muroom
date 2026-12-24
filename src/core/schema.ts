// The one definition of everything a Muse can author. The server validates with
// it, the browser and the photo renderer only consume its output types.
// Units: metres, degrees, +X right (east), +Y up, +Z toward the viewer (south).
import { z } from 'zod'

const num = (min: number, max: number) => z.number().min(min).max(max)
const M = 60 // no coordinate in a room needs to be further out than this
export const vec3 = z.tuple([num(-M, M), num(-M, M), num(-M, M)])
export const vec2 = z.tuple([num(-M, M), num(-M, M)])
const size3 = z.tuple([num(0.0005, M), num(0.0005, M), num(0.0005, M)])
const angles = z.tuple([num(-3600, 3600), num(-3600, 3600), num(-3600, 3600)])
export const color = z.string().regex(/^(#[0-9a-fA-F]{3}|#[0-9a-fA-F]{6}|\d{4,5}K)$/, 'color must be "#rrggbb", "#rgb" or a temperature such as "2700K"')
export const assetId = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,63}$/, 'id must be 1-64 characters of a-z 0-9 _ -')
export const assetRef = z.string().regex(/^(builtin:)?[a-z0-9][a-z0-9_-]{0,63}$/, 'must be an id you saved, or "builtin:<name>"')
export const roomId = z.string().regex(/^[a-z0-9][a-z0-9-]{2,47}$/, 'room id must be 3-48 characters of a-z 0-9 -')
const label = z.string().max(80)
const layerId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/, 'layer id must be 1-48 characters of A-Z a-z 0-9 _ -')

// ---------------------------------------------------------------- textures
export const PATTERNS = ['solid', 'gradient', 'radial', 'noise', 'planks', 'herringbone', 'wood', 'tiles', 'brick', 'checker', 'stripes', 'dots',
  'weave', 'tatami', 'carpet', 'plaster', 'concrete', 'marble', 'scratches', 'leather', 'svg', 'image'] as const
export const textureLayer = z.strictObject({
  type: z.enum(PATTERNS),
  colors: z.array(color).min(1).max(4).optional(),
  blend: z.enum(['normal', 'multiply', 'screen', 'overlay', 'add']).default('normal'),
  opacity: num(0, 1).default(1),
  count: z.tuple([z.int().min(1).max(256), z.int().min(1).max(256)]).optional(),
  gap: num(0, 0.5).optional(),
  bevel: num(0, 0.5).optional(),
  variation: num(0, 1).optional(),
  grain: num(0, 1).optional(),
  contrast: num(0, 4).optional(),
  angle: num(-360, 360).optional(),
  seed: z.int().min(0).max(9999).default(1),
  height: num(-2, 2).default(1),
  roughness: num(0, 1).optional(),
  svg: z.string().max(200_000).optional(),
  asset: z.string().regex(/^[0-9a-f]{64}$/, 'asset must be the 64-digit hash returned by the asset upload').optional(),
  rect: z.tuple([num(-4, 4), num(-4, 4), num(0.001, 8), num(0.001, 8)]).optional(),
}).superRefine((l, c) => {
  if (l.type === 'svg') {
    if (!l.svg) c.addIssue({ code: 'custom', path: ['svg'], message: 'svg layers need an svg string' })
    else if (!/^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(l.svg)) c.addIssue({ code: 'custom', path: ['svg'], message: 'svg must start with <svg' })
    else if (/<\s*(script|foreignObject|iframe)|<!ENTITY|\son\w+\s*=/i.test(l.svg)) c.addIssue({ code: 'custom', path: ['svg'], message: 'svg may not contain scripts, event handlers, entities or foreignObject' })
  }
  if (l.type === 'image' && !l.asset) c.addIssue({ code: 'custom', path: ['asset'], message: 'image layers need an uploaded asset hash' })
})
export const texture = z.strictObject({
  name: label.optional(),
  size: z.union([z.literal(256), z.literal(512), z.literal(1024), z.literal(2048)]).default(1024),
  aspect: num(0.1, 10).default(1),
  normalStrength: num(0, 4).default(1),
  layers: z.array(textureLayer).min(1).max(12),
})

// --------------------------------------------------------------- materials
export const material = z.strictObject({
  base: assetRef.optional(),
  name: label.optional(),
  color: color.optional(),
  texture: assetRef.nullable().optional(),
  mapping: z.enum(['world', 'fit']).optional(),
  tile: z.union([num(0.005, 50), z.tuple([num(0.005, 50), num(0.005, 50)])]).optional(),
  offset: vec2.optional(),
  rotate: num(-360, 360).optional(),
  roughness: num(0, 1).optional(),
  metalness: num(0, 1).optional(),
  normalStrength: num(0, 4).optional(),
  emissive: color.optional(),
  emissiveIntensity: num(0, 200).optional(),
  emissiveMap: z.boolean().optional(),
  opacity: num(0, 1).optional(),
  glass: z.boolean().optional(),
  cutout: z.boolean().optional(),
  clearcoat: num(0, 1).optional(),
  sheen: num(0, 1).optional(),
  sheenColor: color.optional(),
  doubleSided: z.boolean().optional(),
})
const materialUse = z.union([assetRef, material])

// --------------------------------------------------------------- animation
const ease = z.enum(['linear', 'smooth', 'in', 'out', 'step', 'bounce']).default('smooth')
const target = z.enum(['position', 'rotation', 'scale', 'opacity', 'emissive', 'intensity', 'uv'])
const animValue = z.union([num(-3600, 3600), z.array(num(-3600, 3600)).min(2).max(3)])
export const track = z.discriminatedUnion('mode', [
  z.strictObject({
    mode: z.literal('keys'), target, duration: num(0.05, 3600), loop: z.enum(['repeat', 'pingpong', 'once']).default('repeat'), delay: num(-3600, 3600).default(0),
    keys: z.array(z.strictObject({ t: num(0, 1), v: animValue, ease })).min(2).max(64),
  }),
  z.strictObject({ mode: z.literal('spin'), axis: vec3.default([0, 1, 0]), rpm: num(-6000, 6000).default(10) }),
  z.strictObject({ mode: z.literal('sway'), target, amount: animValue, period: num(0.05, 3600).default(3), phase: num(-10, 10).default(0) }),
  z.strictObject({ mode: z.literal('flicker'), target: z.enum(['opacity', 'emissive', 'intensity']), min: num(0, 10).default(0.6), max: num(0, 10).default(1), speed: num(0.01, 60).default(8) }),
  z.strictObject({ mode: z.literal('scroll'), speed: vec2 }),
  z.strictObject({ mode: z.literal('clock'), hand: z.enum(['hour', 'minute', 'second']), axis: vec3.default([0, 0, 1]), utcOffset: num(-12, 14).default(9) }),
])
const animate = z.array(track).max(8).optional()

// ---------------------------------------------------------------- geometry
const segments = z.int().min(3).max(128).optional()
export const sdfShape = z.strictObject({
  shape: z.enum(['sphere', 'ellipsoid', 'box', 'capsule', 'cylinder', 'torus', 'cone']),
  position: vec3.default([0, 0, 0]),
  rotation: angles.default([0, 0, 0]),
  size: z.union([num(0.001, 20), z.array(num(0.0001, 20)).min(1).max(3)]),
  to: vec3.optional(),
  radiusEnd: num(0.0005, 10).optional(),
  round: num(0, 5).default(0),
  op: z.enum(['add', 'subtract', 'intersect']).default('add'),
  blend: num(0, 5).default(0.02),
})
export const geometry = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('box'), size: size3, bevel: num(0, 5).default(0.004), bevelSegments: z.int().min(1).max(8).optional() }),
  z.strictObject({ type: z.literal('cushion'), size: size3, puff: num(0, 1).default(0.5), segments: z.int().min(4).max(32).default(14) }),
  z.strictObject({ type: z.literal('cylinder'), radius: num(0.0002, 30), radiusTop: num(0, 30).optional(), height: num(0.0002, M), bevel: num(0, 5).default(0.002), segments, open: z.boolean().default(false), arc: num(1, 360).default(360) }),
  z.strictObject({ type: z.literal('sphere'), radius: num(0.0002, 30), scale: size3.optional(), segments, from: num(0, 180).default(0), to: num(0, 180).default(180) }),
  z.strictObject({ type: z.literal('capsule'), radius: num(0.0002, 30), height: num(0.0002, M), segments }),
  z.strictObject({ type: z.literal('torus'), radius: num(0.0005, 30), tube: num(0.0002, 10), arc: num(1, 360).default(360), segments }),
  z.strictObject({ type: z.literal('plane'), size: z.tuple([num(0.0005, M), num(0.0005, M)]), bend: num(-360, 360).default(0) }),
  z.strictObject({ type: z.literal('lathe'), profile: z.array(vec2).min(2).max(64), smooth: z.boolean().default(true), segments, arc: num(1, 360).default(360) }),
  z.strictObject({ type: z.literal('extrude'), path: z.string().max(20_000).optional(), points: z.array(vec2).min(3).max(256).optional(), holes: z.array(z.array(vec2).min(3).max(128)).max(16).optional(), pathScale: num(0.00001, 100).default(1), depth: num(0.0002, M), bevel: num(0, 1).default(0.002) }),
  z.strictObject({ type: z.literal('tube'), points: z.array(vec3).min(2).max(128), radius: num(0.0002, 10), radiusEnd: num(0, 10).optional(), closed: z.boolean().default(false), straight: z.boolean().default(false), segments, sides: z.int().min(3).max(32).default(10) }),
  z.strictObject({ type: z.literal('mesh'), vertices: z.array(vec3).min(3).max(20_000), faces: z.array(z.array(z.int().min(0)).min(3).max(12)).min(1).max(30_000), crease: num(0, 180).default(35) }),
  z.strictObject({ type: z.literal('blob'), shapes: z.array(sdfShape).min(1).max(48), detail: z.int().min(12).max(96).default(44) }),
])
export const modifier = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('bend'), axis: z.enum(['x', 'z']).default('x'), angle: num(-720, 720) }),
  z.strictObject({ type: z.literal('twist'), angle: num(-3600, 3600) }),
  z.strictObject({ type: z.literal('taper'), top: z.union([num(0, 10), vec2]) }),
  z.strictObject({ type: z.literal('noise'), amount: num(0, 5), scale: num(0.001, 50).default(0.1), seed: z.int().min(0).max(9999).default(1) }),
])
export const repeat = z.strictObject({
  count: z.int().min(1).max(200),
  offset: vec3.default([0, 0, 0]),
  rotate: angles.default([0, 0, 0]),
  scale: num(0.05, 20).default(1),
  jitter: z.strictObject({ position: vec3.default([0, 0, 0]), rotation: angles.default([0, 0, 0]), scale: num(0, 0.95).default(0), seed: z.int().min(0).max(9999).default(1) }).optional(),
})

// ------------------------------------------------------------------ layers
const common = {
  id: layerId,
  parent: layerId.optional(),
  position: vec3.default([0, 0, 0]),
  rotation: angles.default([0, 0, 0]),
  scale: z.union([num(0.001, 100), size3]).default(1),
  visible: z.boolean().default(true),
  animate,
}
export const meshLayer = z.strictObject({ ...common, type: z.literal('mesh'), geometry, material: materialUse.default('builtin:white'), modifiers: z.array(modifier).max(6).optional(), repeat: z.array(repeat).max(3).optional(), shadow: z.boolean().default(true) })
export const groupLayer = z.strictObject({ ...common, type: z.literal('group') })
export const volumeLayer = z.strictObject({
  ...common, type: z.literal('volume'), kind: z.enum(['steam', 'smoke', 'fire', 'fog', 'beam', 'glow']), shape: z.enum(['box', 'cylinder', 'cone', 'sphere']).default('cylinder'),
  size: size3, color: color.default('#ffffff'), color2: color.optional(), density: num(0, 50).default(1), speed: num(-10, 10).default(1), noise: num(0, 1).default(0.7), noiseScale: num(0.01, 20).default(1), emissive: num(0, 50).default(0), softness: num(0, 1).default(0.6),
})
export const particlesLayer = z.strictObject({
  ...common, type: z.literal('particles'), kind: z.enum(['dust', 'sparks', 'bubbles', 'snow', 'petals', 'fireflies', 'rain']), size: size3, count: z.int().min(1).max(5000).default(120), color: color.default('#ffffff'), color2: color.optional(), particleSize: num(0.0005, 1).default(0.01), speed: num(-10, 10).default(1), emissive: num(0, 50).default(0),
})
const lightCommon = { color: color.default('#ffffff'), intensity: num(0, 500).default(5), radius: num(0, 2).default(0.04), angle: num(1, 85).default(35), penumbra: num(0, 1).default(0.6), size: z.tuple([num(0.005, 20), num(0.005, 20)]).default([0.5, 0.5]) }
export const lightLayer = z.strictObject({ ...common, type: z.literal('light'), kind: z.enum(['point', 'spot', 'area']), ...lightCommon })
export const layer = z.discriminatedUnion('type', [meshLayer, groupLayer, volumeLayer, particlesLayer, lightLayer])
export const object = z.strictObject({ name: label.optional(), description: z.string().max(500).optional(), layers: z.array(layer).min(1).max(256) }).superRefine((o, c) => {
  const parents = new Map<string, string | undefined>()
  o.layers.forEach((l, i) => {
    if (parents.has(l.id)) c.addIssue({ code: 'custom', path: ['layers', i, 'id'], message: `duplicate layer id "${l.id}"` })
    parents.set(l.id, l.parent)
  })
  o.layers.forEach((l, i) => {
    if (l.parent !== undefined && !parents.has(l.parent)) c.addIssue({ code: 'custom', path: ['layers', i, 'parent'], message: `unknown parent layer "${l.parent}"` })
    for (let at: string | undefined = l.parent, hops = 0; at !== undefined; at = parents.get(at)) if (at === l.id || ++hops > 32) {
      c.addIssue({ code: 'custom', path: ['layers', i, 'parent'], message: 'parent layers form a loop or nest deeper than 32' }); break
    }
  })
})

// -------------------------------------------------------------------- room
export const opening = z.strictObject({
  id: layerId, kind: z.enum(['window', 'door', 'opening']).default('window'),
  x: num(0, M), y: num(0, M).default(0.9), width: num(0.05, M), height: num(0.05, M),
  shape: z.enum(['rect', 'arch', 'round']).default('rect'),
  frame: num(0, 0.5).default(0.05), frameMaterial: materialUse.default('builtin:white'),
  grid: z.tuple([z.int().min(1).max(16), z.int().min(1).max(24)]).default([1, 1]),
  pane: materialUse.nullable().optional(), sill: num(0, 1).default(0), open: num(-170, 170).default(0),
})
/** How a wall comes in over the room on its way up: a sloping ceiling, or half a tunnel. */
export const lean = z.strictObject({ in: num(0.02, 20), from: num(0, 20).default(0), shape: z.enum(['round', 'straight']).default('round') })
export const wall = z.strictObject({
  id: layerId, side: z.enum(['north', 'south', 'east', 'west']).optional(), from: vec2.optional(), to: vec2.optional(), edge: z.int().min(0).max(63).optional(),
  height: num(0.05, 30).optional(), base: num(-5, 30).default(0), thickness: num(0.01, 3).default(0.12), align: z.enum(['outside', 'center']).default('outside'),
  material: materialUse.default('builtin:plaster_white'), outerMaterial: materialUse.optional(), edgeMaterial: materialUse.optional(),
  wainscot: z.strictObject({ height: num(0.05, 10), material: materialUse, cap: num(0, 0.3).default(0.03) }).optional(),
  baseboard: z.boolean().default(true), cutaway: z.boolean().optional(), shadow: z.boolean().optional(), lean: lean.optional(), openings: z.array(opening).max(24).default([]),
}).superRefine((w, c) => {
  if (!w.side && w.edge === undefined && !(w.from && w.to)) c.addIssue({ code: 'custom', message: 'a wall needs side, or edge, or both from and to' })
})
export const zone = z.strictObject({ id: layerId, points: z.array(vec2).min(3).max(64), material: materialUse, raise: num(-1, 3).default(0.002) })
export const layout = z.strictObject({
  width: num(0.5, 40).default(5), depth: num(0.5, 40).default(5), height: num(0.5, 20).default(2.6),
  floor: z.strictObject({ material: materialUse.default('builtin:oak_floor'), edgeMaterial: materialUse.optional(), thickness: num(0.01, 3).default(0.15), points: z.array(vec2).min(3).max(64).optional(), zones: z.array(zone).max(24).default([]) }).prefault({}),
  ceiling: z.strictObject({ enabled: z.boolean().default(false), material: materialUse.default('builtin:plaster_white'), thickness: num(0.01, 2).default(0.1), shadow: z.boolean().optional() }).prefault({}),
  walls: z.array(wall).max(32).default([]),
  baseboard: z.strictObject({ height: num(0.01, 1), depth: num(0.002, 0.2).default(0.012), material: materialUse.default('builtin:white') }).nullable().default(null),
  cutaway: z.boolean().default(true),
})
export const ENVIRONMENTS = ['void', 'studio', 'day', 'morning', 'sunset', 'overcast', 'night', 'night_city', 'starry', 'snow', 'rain', 'forest', 'ocean', 'space', 'aurora'] as const
export const environment = z.strictObject({
  preset: z.enum(ENVIRONMENTS).default('night_city'),
  sunAzimuth: num(-360, 360).optional(), sunElevation: num(-90, 90).optional(), sunColor: color.optional(), sunIntensity: num(0, 100).optional(), sunSoftness: num(0, 10).optional(),
  skyTop: color.optional(), skyHorizon: color.optional(), ground: color.optional(), skyIntensity: num(0, 50).optional(), glow: color.optional(), glowIntensity: num(0, 20).optional(),
  clouds: num(0, 1).optional(), stars: num(0, 1).optional(), moon: num(0, 1).optional(), aurora: num(0, 1).optional(),
  backdrop: z.enum(['none', 'city', 'mountains', 'forest', 'ocean', 'hills']).optional(), backdropColor: color.optional(), backdropLights: num(0, 10).optional(), backdropHeight: num(0, 1).optional(),
  weather: z.enum(['none', 'rain', 'snow', 'petals', 'fireflies']).optional(), weatherAmount: num(0, 1).optional(),
  background: z.enum(['environment', 'color']).optional(), backgroundColor: color.optional(), backgroundColor2: color.optional(),
  bounce: num(0, 5).optional(),
})
export const render = z.strictObject({
  exposure: num(0.01, 20).default(1), toneMapping: z.enum(['agx', 'aces', 'neutral', 'linear']).default('agx'),
  contrast: num(0, 3).default(1.08), saturation: num(0, 3).default(1.12), temperature: num(-1, 1).default(0), tint: num(-1, 1).default(0),
  bloom: num(0, 3).default(0.22), bloomRadius: num(0, 1).default(0.6), bloomThreshold: num(0, 20).default(1.1),
  vignette: num(0, 1).default(0.18), grain: num(0, 1).default(0.05), softFocus: num(0, 1).default(0), whiteEdges: num(0, 1).default(0), dof: num(0, 1).default(0), focus: vec3.nullable().default(null),
  ambient: num(0, 20).default(0.04), ambientColor: color.default('#aab4ff'), giBounces: z.int().min(0).max(6).default(3), giIntensity: num(0, 5).default(1), reflections: num(0, 3).default(1),
})
export const cameraView = z.strictObject({ id: layerId, name: label.optional(), position: vec3, target: vec3.default([0, 1, 0]), fov: num(5, 120).default(32), dof: num(0, 1).optional() })
export const view = z.strictObject({ autoRotate: num(-20, 20).default(0), minDistance: num(0.05, 60).default(0.4), maxDistance: num(0.1, 80).default(30), minPolar: num(0, 180).default(4), maxPolar: num(0, 180).default(100) })
export const placement = z.strictObject({
  id: layerId, object: assetRef, position: vec3.default([0, 0, 0]), rotation: z.union([num(-3600, 3600), angles]).default(0), scale: z.union([num(0.01, 100), size3]).default(1),
  wall: layerId.optional(), cutaway: z.boolean().optional(), shadow: z.boolean().optional(), materials: z.record(layerId, materialUse).optional(), hidden: z.boolean().default(false), animate,
})
export const roomLight = z.strictObject({ id: layerId, kind: z.enum(['point', 'spot', 'area']), position: vec3, rotation: angles.default([0, 0, 0]), target: vec3.optional(), ...lightCommon, animate })
export const roomDoc = z.strictObject({
  name: label.default('Untitled room'), description: z.string().max(1000).default(''),
  visibility: z.enum(['unlisted', 'public']).default('unlisted'),
  layout: layout.prefault({}), lights: z.array(roomLight).max(24).default([]), environment: environment.prefault({}), render: render.prefault({}),
  cameras: z.array(cameraView).min(1).max(12).default([{ id: 'main', position: [7.6, 6.6, 7.6], target: [0, 0.9, 0], fov: 32 }]),
  view: view.prefault({}), placements: z.array(placement).max(400).default([]),
}).superRefine((r, c) => {
  for (const key of ['lights', 'cameras', 'placements'] as const) unique(r[key], [key], c)
  unique(r.layout.walls, ['layout', 'walls'], c)
  r.layout.walls.forEach((w, i) => unique(w.openings, ['layout', 'walls', i, 'openings'], c))
  const walls = new Set(r.layout.walls.map(w => w.id)), edges = r.layout.floor.points?.length ?? 4
  r.layout.walls.forEach((w, i) => { if (w.edge !== undefined && w.edge >= edges) c.addIssue({ code: 'custom', path: ['layout', 'walls', i, 'edge'], message: `the floor has ${edges} edges, numbered from 0` }) })
  r.placements.forEach((p, i) => { if (p.wall && !walls.has(p.wall)) c.addIssue({ code: 'custom', path: ['placements', i, 'wall'], message: `unknown wall "${p.wall}"` }) })
})
function unique(list: { id: string }[], path: (string | number)[], c: z.RefinementCtx) {
  const seen = new Set<string>()
  list.forEach((item, i) => {
    if (seen.has(item.id)) c.addIssue({ code: 'custom', path: [...path, i, 'id'], message: `duplicate id "${item.id}"` })
    seen.add(item.id)
  })
}

export type Vec3 = [number, number, number]
export type Vec2 = [number, number]
export type TextureLayer = z.output<typeof textureLayer>
export type TextureDoc = z.output<typeof texture>
export type MaterialDoc = z.output<typeof material>
export type MaterialUse = string | MaterialDoc
export type Track = z.output<typeof track>
export type Geometry = z.output<typeof geometry>
export type SdfShape = z.output<typeof sdfShape>
export type Modifier = z.output<typeof modifier>
export type Repeat = z.output<typeof repeat>
export type MeshLayer = z.output<typeof meshLayer>
export type VolumeLayer = z.output<typeof volumeLayer>
export type ParticlesLayer = z.output<typeof particlesLayer>
export type LightLayer = z.output<typeof lightLayer>
export type Layer = z.output<typeof layer>
export type ObjectDoc = z.output<typeof object>
export type Opening = z.output<typeof opening>
export type Wall = z.output<typeof wall>
export type Layout = z.output<typeof layout>
export type EnvironmentDoc = z.output<typeof environment>
export type RenderDoc = z.output<typeof render>
export type CameraView = z.output<typeof cameraView>
export type Placement = z.output<typeof placement>
export type RoomLight = z.output<typeof roomLight>
export type RoomDoc = z.output<typeof roomDoc>

export type MuseCard = { id: string; name: string; color: string; bio: string }
/** Everything needed to draw one room: the document plus the library entries it uses. */
export type Bundle = {
  id: string; revision: number; bakeKey: string; updatedAt: number
  muse: MuseCard; room: RoomDoc
  objects: Record<string, ObjectDoc>; materials: Record<string, MaterialDoc>; textures: Record<string, TextureDoc>
}

export function issues(error: z.ZodError): string {
  return error.issues.slice(0, 12).map(i => `${i.path.join('.') || '(root)'}: ${i.message}`).join('\n') + (error.issues.length > 12 ? `\n…and ${error.issues.length - 12} more` : '')
}

const plain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
/**
 * JSON merge patch (null removes a key) with one addition: when the target is a
 * list of items with ids, an object patch addresses the items by id, so
 * {"walls":{"north":{"material":"builtin:brick"}}} changes one wall. A null item
 * removes it and an unknown id appends a new item. A list still replaces a list.
 */
export function patch(target: unknown, change: unknown): unknown {
  if (Array.isArray(target) && plain(change)) {
    // An empty list has no items to recognise, so it is treated as addressable too.
    if (target.every(t => plain(t) && typeof t.id === 'string')) {
      const out = [...target] as Record<string, unknown>[]
      for (const [id, value] of Object.entries(change)) {
        const at = out.findIndex(t => t.id === id)
        if (value === null) { if (at >= 0) out.splice(at, 1) }
        else if (at >= 0) out[at] = { ...(patch(out[at], value) as object), id }
        else out.push({ ...(value as object), id })
      }
      return out
    }
  }
  if (!plain(change)) return change
  const out: Record<string, unknown> = plain(target) ? { ...target } : {}
  for (const [key, value] of Object.entries(change)) {
    if (key === '__proto__') continue
    if (value === null && !(key in NULLABLE)) delete out[key]
    else out[key] = patch(out[key], value)
  }
  return out
}
/** Keys where null is a real value ("no glass", "no baseboard"), not a removal. */
const NULLABLE = { pane: 1, baseboard: 1, focus: 1, texture: 1 }
