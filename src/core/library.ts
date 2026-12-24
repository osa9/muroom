// Ready-made textures, materials and skies. They use the same documents a Muse
// writes, so every one of them doubles as an example to copy and modify.
import { texture, material, type Bundle, type EnvironmentDoc, type MaterialDoc, type MaterialUse, type ObjectDoc, type RoomDoc, type TextureDoc } from './schema.ts'
import type { z } from 'zod'

const T = (doc: z.input<typeof texture>) => texture.parse(doc)
const plank = (colors: string[], extra = {}) => T({ size: 2048, layers: [
  { type: 'planks', colors, count: [2, 16], gap: 0.016, bevel: 0.02, variation: 0.55, grain: 0.7, roughness: 0.42, ...extra },
  { type: 'noise', colors: ['#000000', '#ffffff'], count: [3, 3], opacity: 0.12, blend: 'overlay', height: 0 },
] })
export const TEXTURES: Record<string, TextureDoc> = {
  oak_floor: plank(['#b98252', '#9a6539', '#cf9d6b']),
  walnut_floor: plank(['#6d4630', '#4e2f20', '#835a3e']),
  pale_floor: plank(['#d9bf9b', '#c7a97f', '#e6d2b3']),
  grey_floor: plank(['#8d8a86', '#74716d', '#a19e99']),
  herringbone: T({ size: 2048, layers: [{ type: 'herringbone', colors: ['#b27b4c', '#8f5d35', '#c99865'], count: [4, 4], gap: 0.02, variation: 0.6, grain: 0.7, roughness: 0.4 }] }),
  wood: T({ layers: [{ type: 'wood', colors: ['#b98455', '#8c5a33'], count: [2, 14], grain: 0.7, roughness: 0.5 }] }),
  wood_pale: T({ layers: [{ type: 'wood', colors: ['#e0c49c', '#c39d6b'], count: [2, 14], grain: 0.6, roughness: 0.52 }] }),
  wood_dark: T({ layers: [{ type: 'wood', colors: ['#5e3a26', '#3b2216'], count: [2, 14], grain: 0.7, roughness: 0.45 }] }),
  wood_red: T({ layers: [{ type: 'wood', colors: ['#a2502f', '#6f2f1b'], count: [2, 14], grain: 0.65, roughness: 0.45 }] }),
  plaster: T({ layers: [{ type: 'plaster', colors: ['#ffffff', '#ece8e2'], count: [7, 7], roughness: 0.9, height: 0.5 }] }),
  tatami: T({ size: 2048, aspect: 2, layers: [{ type: 'tatami', colors: ['#b7b878', '#9ba463', '#3f5a3a'], count: [1, 1], gap: 0.03, grain: 0.6, roughness: 0.8 }] }),
  tiles_white: T({ layers: [{ type: 'tiles', colors: ['#f3f1ec', '#e6e3dc', '#b9b4aa'], count: [6, 6], gap: 0.03, bevel: 0.03, variation: 0.3, roughness: 0.16 }] }),
  subway: T({ layers: [{ type: 'brick', colors: ['#f4f2ee', '#e9e6df', '#c5c0b6'], count: [4, 8], gap: 0.03, bevel: 0.05, variation: 0.25, roughness: 0.14 }] }),
  brick: T({ layers: [{ type: 'brick', colors: ['#a4553b', '#7f3d2b', '#c9bcae'], count: [4, 12], gap: 0.06, bevel: 0.05, variation: 0.7, grain: 0.7, roughness: 0.88 }] }),
  brick_white: T({ layers: [{ type: 'brick', colors: ['#ece8e0', '#d6d0c5', '#bdb6aa'], count: [4, 12], gap: 0.06, bevel: 0.05, variation: 0.6, grain: 0.6, roughness: 0.88 }] }),
  concrete: T({ layers: [{ type: 'concrete', colors: ['#a9a7a3', '#86847f'], count: [4, 4], grain: 0.6, roughness: 0.82 }] }),
  marble: T({ size: 2048, layers: [{ type: 'marble', colors: ['#f4f2ef', '#8d8b8c'], count: [2, 2], roughness: 0.12 }] }),
  weave: T({ size: 512, layers: [{ type: 'weave', colors: ['#ffffff', '#d5d5d5'], count: [48, 48], variation: 0.35, roughness: 0.92 }] }),
  carpet: T({ layers: [{ type: 'carpet', colors: ['#ffffff', '#c6c6c6'], count: [90, 90], roughness: 1 }] }),
  leather: T({ layers: [{ type: 'leather', colors: ['#ffffff', '#cfcfcf'], count: [26, 26], roughness: 0.46 }] }),
  checker_rug: T({ layers: [{ type: 'checker', colors: ['#c98f5b', '#f0dcc0'], count: [4, 4], roughness: 0.95 }, { type: 'carpet', colors: ['#ffffff', '#b5b5b5'], count: [70, 70], blend: 'multiply', roughness: 1 }] }),
  brushed: T({ layers: [{ type: 'scratches', colors: ['#ffffff', '#cfcfcf'], count: [1, 120], roughness: 0.32 }] }),
  screen_game: T({ aspect: 1.775, layers: [{ type: 'svg', svg: "<svg viewBox='0 0 320 180'><defs><linearGradient id='g' x2='0' y2='1'><stop stop-color='#ffb45c'/><stop offset='1' stop-color='#ef6a34'/></linearGradient></defs><rect width='320' height='180' fill='url(#g)'/><g transform='translate(160 100)'><path d='M0-46 92 0 0 46-92 0Z' fill='#ffd9a0'/><path d='M-92 0 0 46V60L-92 14Z' fill='#d8752f'/><path d='M92 0 0 46V60L92 14Z' fill='#b95a24'/><path d='M-30-22 0-37 30-22 0-7Z' fill='#fff3dc'/><path d='M-30-22 0-7V22L-30 7Z' fill='#f2b06b'/><path d='M30-22 0-7V22L30 7Z' fill='#c9713a'/><path d='M34 6 50-2 66 6 50 14Z' fill='#7a3b8f'/><path d='M34 6 50 14V26L34 18Z' fill='#5b2a70'/><path d='M66 6 50 14V26L66 18Z' fill='#43205a'/><ellipse cx='-56' cy='4' rx='12' ry='6' fill='#4fa08b'/><path d='M-56 4-64-20h16Z' fill='#6cc4a6'/></g><g fill='#fff' opacity='.85'><rect x='14' y='12' width='46' height='5' rx='2'/><rect x='14' y='21' width='30' height='4' rx='2'/><circle cx='300' cy='18' r='7'/></g></svg>" }] }),
  screen_code: T({ aspect: 1.585, layers: [{ type: 'svg', svg: "<svg viewBox='0 0 190 120'><rect width='190' height='120' fill='#12141d'/><rect width='34' height='120' fill='#0c0e15'/><g fill='#3a4157'><rect x='5' y='8' width='20' height='3'/><rect x='8' y='15' width='18' height='3'/><rect x='8' y='22' width='14' height='3'/><rect x='5' y='29' width='22' height='3'/></g><g><rect x='42' y='10' width='22' height='3' fill='#c678dd'/><rect x='67' y='10' width='34' height='3' fill='#e5c07b'/><rect x='48' y='18' width='30' height='3' fill='#61afef'/><rect x='81' y='18' width='18' height='3' fill='#98c379'/><rect x='48' y='26' width='46' height='3' fill='#abb2bf'/><rect x='54' y='34' width='24' height='3' fill='#e06c75'/><rect x='81' y='34' width='30' height='3' fill='#98c379'/><rect x='54' y='42' width='40' height='3' fill='#61afef'/><rect x='48' y='50' width='12' height='3' fill='#c678dd'/><rect x='42' y='66' width='28' height='3' fill='#c678dd'/><rect x='73' y='66' width='22' height='3' fill='#e5c07b'/><rect x='48' y='74' width='52' height='3' fill='#abb2bf'/><rect x='48' y='82' width='34' height='3' fill='#98c379'/></g><rect x='124' y='8' width='60' height='46' rx='2' fill='#26314f'/><path d='M154 16 174 26 154 36 134 26Z' fill='#e6b36a'/><path d='M134 26 154 36V48L134 38Z' fill='#c4634a'/><path d='M174 26 154 36V48L174 38Z' fill='#4b7f94'/></svg>" }] }),
  screen_logo: T({ size: 512, aspect: 3.4, layers: [{ type: 'svg', svg: "<svg viewBox='0 0 136 40'><path d='M20 4 6 11v16l14 8 14-8V11z' fill='#e6b36a'/><path d='M20 4v15L6 27V11z' fill='#ff5a78'/><path d='M20 4v15l14 8V11z' fill='#5fa8ff'/><text x='42' y='27' font-size='20' font-weight='700' font-family='Helvetica,Arial,sans-serif' fill='#fff'>room tv</text></svg>" }] }),
  record_label: T({ size: 256, layers: [{ type: 'svg', svg: "<svg viewBox='0 0 100 100'><rect width='100' height='100' fill='#d9502e'/><path d='M0 50h100v50H0z' fill='#f0dcc0'/><circle cx='50' cy='50' r='4' fill='#111'/><rect x='30' y='66' width='40' height='4' fill='#333'/><rect x='36' y='74' width='28' height='3' fill='#777'/></svg>" }] }),
  poster_sun: T({ aspect: 0.71, layers: [{ type: 'svg', svg: "<svg viewBox='0 0 71 100'><rect width='71' height='100' fill='#f1e4cb'/><circle cx='35.5' cy='38' r='20' fill='#d9502e'/><path d='M0 60 14 50 26 58 40 46 56 60 71 52V100H0Z' fill='#2f4858'/><path d='M0 72 18 62 34 74 50 62 71 74V100H0Z' fill='#33658a'/><g stroke='#f1e4cb' stroke-width='.7' fill='none'><path d='M6 84q6-3 12 0t12 0 12 0 12 0 12 0'/><path d='M6 90q6-3 12 0t12 0 12 0 12 0 12 0'/></g></svg>" }] }),
}

const P = (doc: z.input<typeof material>) => material.parse(doc)
const b = (name: string) => 'builtin:' + name
export const MATERIALS: Record<string, MaterialDoc> = {
  white: P({ color: '#eceae6', roughness: 0.48 }),
  black: P({ color: '#17171a', roughness: 0.42 }),
  grey: P({ color: '#77777b', roughness: 0.55 }),
  plastic: P({ color: '#d8d6d2', roughness: 0.32 }),
  oak_floor: P({ texture: b('oak_floor'), tile: 1.8 }),
  walnut_floor: P({ texture: b('walnut_floor'), tile: 1.8 }),
  pale_floor: P({ texture: b('pale_floor'), tile: 1.8 }),
  grey_floor: P({ texture: b('grey_floor'), tile: 1.8 }),
  herringbone: P({ texture: b('herringbone'), tile: 1.6 }),
  tatami: P({ texture: b('tatami'), tile: [1.76, 0.88] }),
  plaster_white: P({ texture: b('plaster'), color: '#efece6', tile: 1.8 }),
  plaster_warm: P({ texture: b('plaster'), color: '#e6d6bf', tile: 1.8 }),
  plaster_blue: P({ texture: b('plaster'), color: '#7f93b8', tile: 1.8 }),
  plaster_red: P({ texture: b('plaster'), color: '#a8323f', tile: 1.8 }),
  plaster_green: P({ texture: b('plaster'), color: '#6f8a72', tile: 1.8 }),
  plaster_dark: P({ texture: b('plaster'), color: '#2b2c36', tile: 1.8 }),
  concrete: P({ texture: b('concrete'), tile: 2.4 }),
  brick: P({ texture: b('brick'), tile: 0.96 }),
  brick_white: P({ texture: b('brick_white'), tile: 0.96 }),
  tiles_white: P({ texture: b('tiles_white'), tile: 1.2 }),
  subway: P({ texture: b('subway'), tile: 0.8 }),
  marble: P({ texture: b('marble'), tile: 1.6, clearcoat: 0.4 }),
  oak: P({ texture: b('wood'), tile: 0.9 }),
  pale_wood: P({ texture: b('wood_pale'), tile: 0.9 }),
  walnut: P({ texture: b('wood_dark'), tile: 0.9 }),
  red_wood: P({ texture: b('wood_red'), tile: 0.9 }),
  fabric: P({ texture: b('weave'), color: '#8a8d96', tile: 0.12, sheen: 0.35 }),
  linen: P({ texture: b('weave'), color: '#d9cfbe', tile: 0.16, sheen: 0.2 }),
  velvet: P({ color: '#5a2440', roughness: 0.85, sheen: 1, sheenColor: '#d08aa8' }),
  carpet: P({ texture: b('carpet'), color: '#c9bfb2', tile: 0.7, sheen: 0.3 }),
  checker_rug: P({ texture: b('checker_rug'), tile: 0.8 }),
  leather: P({ texture: b('leather'), color: '#3a2a22', tile: 0.35 }),
  leather_black: P({ texture: b('leather'), color: '#1c1c1f', tile: 0.35 }),
  steel: P({ texture: b('brushed'), color: '#c9ccd1', metalness: 1, tile: 0.4, roughness: 0.3 }),
  chrome: P({ color: '#e8eaee', metalness: 1, roughness: 0.06 }),
  brass: P({ color: '#c99a48', metalness: 1, roughness: 0.24 }),
  copper: P({ color: '#c27350', metalness: 1, roughness: 0.28 }),
  black_metal: P({ color: '#232327', metalness: 0.6, roughness: 0.42 }),
  glass: P({ color: '#eaf4f5', roughness: 0.03, glass: true, opacity: 0.14 }),
  frosted_glass: P({ color: '#f2f6f6', roughness: 0.7, glass: true, opacity: 0.6 }),
  water: P({ color: '#8fc4cc', roughness: 0.02, glass: true, opacity: 0.35 }),
  screen_off: P({ color: '#08080a', roughness: 0.09, clearcoat: 0.6 }),
  ceramic: P({ color: '#f1efe9', roughness: 0.2, clearcoat: 0.7 }),
  terracotta: P({ color: '#b56542', roughness: 0.9 }),
  soil: P({ texture: b('carpet'), color: '#4a3527', tile: 0.2 }),
  leaf: P({ color: '#3f7a45', roughness: 0.42, doubleSided: true, sheen: 0.15 }),
  leaf_dark: P({ color: '#245138', roughness: 0.36, doubleSided: true, sheen: 0.15 }),
  paper: P({ color: '#f5f1e6', roughness: 0.95 }),
  shoji: P({ color: '#fbf6ea', roughness: 0.95, emissive: '#fff4dd', emissiveIntensity: 0.25 }),
  rubber: P({ color: '#1b1b1d', roughness: 0.92 }),
  glow_warm: P({ color: '#fff1dc', emissive: '#ffb766', emissiveIntensity: 6 }),
  glow_white: P({ color: '#ffffff', emissive: '#fff6ea', emissiveIntensity: 6 }),
  glow_blue: P({ color: '#cfe0ff', emissive: '#4a7dff', emissiveIntensity: 8 }),
  glow_pink: P({ color: '#ffd5e4', emissive: '#ff2d6f', emissiveIntensity: 8 }),
}

type Env = Required<Omit<EnvironmentDoc, 'preset'>>
const base: Env = {
  sunAzimuth: 135, sunElevation: 38, sunColor: '#fff1dc', sunIntensity: 0, sunSoftness: 1, skyTop: '#0b0d18', skyHorizon: '#1a1d30', ground: '#0a0a0e', skyIntensity: 1, glow: '#ffffff', glowIntensity: 0,
  clouds: 0, stars: 0, moon: 0, aurora: 0, backdrop: 'none', backdropColor: '#10131f', backdropLights: 0, backdropHeight: 0.35, weather: 'none', weatherAmount: 0.5,
  background: 'environment', backgroundColor: '#000000', backgroundColor2: '#000000', bounce: 1,
}
const E = (e: Partial<Env>): Env => ({ ...base, ...e })
/** sunAzimuth: 0 = north (behind the back wall), 90 = east, 180 = south (the viewer), 270 = west. */
export const ENVIRONMENT_PRESETS: Record<EnvironmentDoc['preset'], Env> = {
  void: E({ skyTop: '#06060a', skyHorizon: '#06060a', ground: '#030304', background: 'color', backgroundColor: '#050507' }),
  studio: E({ skyTop: '#dfe3ea', skyHorizon: '#c9ccd4', ground: '#6b6a6a', skyIntensity: 0.55, background: 'color', backgroundColor: '#d9d6d0', backgroundColor2: '#b8b3aa' }),
  day: E({ sunAzimuth: 292, sunElevation: 38, sunIntensity: 5, skyTop: '#3f7fd0', skyHorizon: '#c4dcf0', ground: '#7d8370', skyIntensity: 1.25, clouds: 0.42, backdrop: 'hills', backdropColor: '#5d7d58' }),
  morning: E({ sunAzimuth: 295, sunElevation: 20, sunColor: '#ffd9ac', sunIntensity: 4.2, skyTop: '#6f9fd6', skyHorizon: '#ffe6cd', ground: '#8a8578', skyIntensity: 1.0, glow: '#ffd2a0', glowIntensity: 0.8, clouds: 0.3, backdrop: 'mountains', backdropColor: '#8fa3b8' }),
  sunset: E({ sunAzimuth: 300, sunElevation: 9, sunColor: '#ff9a55', sunIntensity: 4, skyTop: '#3b3f7d', skyHorizon: '#ff9f6b', ground: '#3d2f35', skyIntensity: 0.75, glow: '#ff6a35', glowIntensity: 1.6, clouds: 0.5, backdrop: 'mountains', backdropColor: '#4b3557' }),
  overcast: E({ skyTop: '#aeb6bf', skyHorizon: '#cfd3d6', ground: '#6e6f6c', skyIntensity: 0.85, clouds: 0.85, backdrop: 'city', backdropColor: '#8d959d', backdropHeight: 0.3 }),
  night: E({ sunAzimuth: 300, sunElevation: 42, sunColor: '#9db7ff', sunIntensity: 0.22, skyTop: '#070b1c', skyHorizon: '#1b2647', ground: '#07080d', skyIntensity: 0.6, stars: 0.6, moon: 0.7, clouds: 0.2, backdrop: 'hills', backdropColor: '#0a0f1c' }),
  night_city: E({ skyTop: '#080a1a', skyHorizon: '#3a2b52', ground: '#08080e', skyIntensity: 0.55, glow: '#ff7a4a', glowIntensity: 0.25, stars: 0.15, backdrop: 'city', backdropColor: '#0c0e1a', backdropLights: 1.6, backdropHeight: 0.42 }),
  starry: E({ skyTop: '#03050f', skyHorizon: '#122042', ground: '#04050a', skyIntensity: 0.6, stars: 1, backdrop: 'mountains', backdropColor: '#060a14' }),
  snow: E({ skyTop: '#aab7c8', skyHorizon: '#dbe2ea', ground: '#dfe6ee', skyIntensity: 0.9, clouds: 0.8, backdrop: 'forest', backdropColor: '#8d9cab', weather: 'snow', weatherAmount: 0.6 }),
  rain: E({ skyTop: '#39434f', skyHorizon: '#66727d', ground: '#2a2e32', skyIntensity: 0.55, clouds: 0.95, backdrop: 'city', backdropColor: '#2f3841', backdropLights: 0.7, weather: 'rain', weatherAmount: 0.7 }),
  forest: E({ sunAzimuth: 290, sunElevation: 46, sunColor: '#fff0c8', sunIntensity: 3.4, skyTop: '#79a9c9', skyHorizon: '#d6e6cf', ground: '#4c5a35', skyIntensity: 0.9, clouds: 0.2, backdrop: 'forest', backdropColor: '#3d5f38', backdropHeight: 0.6 }),
  ocean: E({ sunAzimuth: 300, sunElevation: 34, sunIntensity: 5, skyTop: '#2f79cc', skyHorizon: '#cbe8f2', ground: '#2f7f96', skyIntensity: 1.25, clouds: 0.35, backdrop: 'ocean', backdropColor: '#1f7391' }),
  space: E({ sunAzimuth: 300, sunElevation: 25, sunColor: '#ffffff', sunIntensity: 2.4, skyTop: '#010104', skyHorizon: '#05040f', ground: '#010104', skyIntensity: 0.8, stars: 1, glow: '#6a3dff', glowIntensity: 0.15 }),
  aurora: E({ skyTop: '#040a18', skyHorizon: '#0e2a3c', ground: '#0a1018', skyIntensity: 0.7, stars: 0.8, aurora: 1, backdrop: 'mountains', backdropColor: '#07101a' }),
}
export function resolveEnvironment(e: EnvironmentDoc): Env {
  const out = { ...ENVIRONMENT_PRESETS[e.preset] } as Record<string, unknown>
  for (const [k, v] of Object.entries(e)) if (v !== undefined && k !== 'preset') out[k] = v
  return out as Env
}
export type Environment = Env

/** Follows `base` links until a material is self-contained. */
export function resolveMaterial(use: MaterialUse, library: Record<string, MaterialDoc>, depth = 0): MaterialDoc {
  const own = typeof use === 'string' ? (use.startsWith('builtin:') ? MATERIALS[use.slice(8)] : library[use]) : use
  if (!own) return P({ color: '#ff00ff' })
  if (!own.base || depth > 8) return own
  const { base: _, ...rest } = own
  return { ...resolveMaterial(own.base, library, depth + 1), ...Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)) } as MaterialDoc
}
export const resolveTexture = (ref: string, library: Record<string, TextureDoc>): TextureDoc | undefined => ref.startsWith('builtin:') ? TEXTURES[ref.slice(8)] : library[ref]

// ------------------------------------------------------------- references
export type Refs = { objects: Set<string>; materials: Set<string>; textures: Set<string> }
export const noRefs = (): Refs => ({ objects: new Set(), materials: new Set(), textures: new Set() })
export function materialRefs(use: MaterialUse | null | undefined, out: Refs) {
  if (!use) return
  if (typeof use === 'string') { out.materials.add(use); return }
  if (use.base) out.materials.add(use.base)
  if (use.texture) out.textures.add(use.texture)
}
export function objectRefs(o: ObjectDoc, out: Refs) { for (const l of o.layers) if (l.type === 'mesh') materialRefs(l.material as MaterialUse, out) }
export function roomRefs(r: RoomDoc, out: Refs) {
  const l = r.layout, m = (u: unknown) => materialRefs(u as MaterialUse, out)
  m(l.floor.material); m(l.floor.edgeMaterial); l.floor.zones.forEach(z => m(z.material)); m(l.ceiling.material); m(l.baseboard?.material)
  for (const w of l.walls) { m(w.material); m(w.outerMaterial); m(w.edgeMaterial); m(w.wainscot?.material); for (const o of w.openings) { m(o.frameMaterial); m(o.pane) } }
  for (const p of r.placements) { out.objects.add(p.object); for (const u of Object.values(p.materials ?? {})) m(u) }
}
/** Copies with every reference to the library passed through `to`; used when things from another room get other ids here. */
export type Rename = { objects: (id: string) => string; materials: (id: string) => string; textures: (id: string) => string }
export const renameMaterial = <U extends MaterialUse | null | undefined>(use: U, to: Rename): U => !use ? use : typeof use === 'string' ? to.materials(use) as U : { ...use as object, ...(use.base ? { base: to.materials(use.base) } : {}), ...(use.texture ? { texture: to.textures(use.texture) } : {}) } as U
export const renameObject = (o: ObjectDoc, to: Rename): ObjectDoc => ({ ...o, layers: o.layers.map(l => l.type === 'mesh' ? { ...l, material: renameMaterial(l.material as MaterialUse, to) } : l) }) as ObjectDoc
export function renameRoom(doc: RoomDoc, to: Rename): RoomDoc {
  const r = structuredClone(doc), l = r.layout, m = <K extends string>(o: { [k in K]?: unknown } | null | undefined, ...keys: K[]) => { for (const k of keys) if (o?.[k]) o[k] = renameMaterial(o[k] as MaterialUse, to) }
  m(l.floor, 'material', 'edgeMaterial'); l.floor.zones.forEach(z => m(z, 'material')); m(l.ceiling, 'material'); m(l.baseboard, 'material')
  for (const w of l.walls) { m(w, 'material', 'outerMaterial', 'edgeMaterial'); m(w.wainscot, 'material'); for (const o of w.openings) m(o, 'frameMaterial', 'pane') }
  for (const p of r.placements) { p.object = to.objects(p.object); if (p.materials) m(p.materials as Record<string, unknown>, ...Object.keys(p.materials)) } return r
}
export type { Bundle }
