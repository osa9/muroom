import type { Atlas } from '../../../src/core/atlas.ts'
export type SavedLight = { atlas: Atlas; light: ImageBitmap; dir: ImageBitmap }
/** Light that was baked when the room was published: colours above their multiplier in one picture, directions in the other. */
export async function loadLight(url: (file: string) => string): Promise<SavedLight> {
  const get = async (f: string) => { const r = await fetch(url(f)); if (!r.ok) throw Error(`${f}: ${r.status}`); return r }, picture = async (f: string) => createImageBitmap(await (await get(f)).blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
  const [a, light, dir] = await Promise.all([get('atlas.json').then(r => r.json() as Promise<{ size: number; density: number; rects: string }>), picture('light.png'), picture('dir.png')])
  const bytes = Uint8Array.from(atob(a.rects), c => c.charCodeAt(0)); return { atlas: { size: a.size, density: a.density, rects: new Uint16Array(bytes.buffer) }, light, dir }
}
export async function toBlob(px: Uint8ClampedArray<ArrayBuffer>, w: number, h: number, type: string): Promise<Blob> {
  const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d')!.putImageData(new ImageData(px, w, h), 0, 0); return new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(Error('image encoding failed')), type))
}
