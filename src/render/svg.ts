// Drawings and pictures in textures, turned into pixels by svg.wasm.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { TextureLayer } from '../core/schema.ts'

type Api = { memory: WebAssembly.Memory; reserve(n: number): number; font(p: number, n: number, role: number): void; draw(p: number, n: number, w: number, h: number): number }
const ROLES: [number, RegExp[]][] = [ // for each kind of letter, the first font found is used
  [1, [/^(NotoSans-Regular|NotoSans\[.*|DejaVuSans|LiberationSans-Regular|Arial|Helvetica)\.(ttf|otf|ttc)$/i]],
  [2, [/^(NotoSansMono-Regular|DejaVuSansMono|LiberationMono-Regular|UbuntuMono-R|Menlo|Courier New)\.(ttf|otf|ttc)$/i]],
  [3, [/^(NotoSerif-Regular|DejaVuSerif|LiberationSerif-Regular|Times New Roman|Times)\.(ttf|otf|ttc)$/i]],
  [0, [/^(NotoSansCJK-Regular|NotoSansJP.*|NotoSansCJKjp-Regular|ipag|ipagp|TakaoGothic|fonts-japanese-gothic|ヒラギノ角ゴシック W3|Hiragino Sans GB)\.(ttf|otf|ttc)$/iu]],
]
export const FONT_DIRS = [process.env.MUSE_ROOM_FONTS, join(homedir(), '.local/share/fonts'), join(homedir(), '.fonts'), '/usr/local/share/fonts', '/usr/share/fonts', '/System/Library/Fonts', '/Library/Fonts'].filter((d): d is string => !!d && existsSync(d))
export function findFonts() {
  const files = FONT_DIRS.flatMap(d => { try { return readdirSync(d, { recursive: true, withFileTypes: true }).filter(f => !f.isDirectory()).map(f => ({ name: f.name.normalize('NFC'), path: join(f.parentPath, f.name) })) } catch { return [] } })
  return ROLES.flatMap(([role, names]) => { const f = names.map(n => files.find(f => n.test(f.name))).find(Boolean); return f ? [{ role, path: f.path }] : [] })
}

export class Drawer {
  readonly notes: string[] = []; private api: Api; private lettered = false; private asset: (hash: string) => Uint8Array | null
  constructor(asset: (hash: string) => Uint8Array | null) { this.asset = asset; this.api = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(new URL('./svg.wasm', import.meta.url))), {}).exports as unknown as Api }
  private give(data: Uint8Array) { const p = this.api.reserve(data.length); new Uint8Array(this.api.memory.buffer, p, data.length).set(data); return p }
  private letters(text: string) {
    if (!this.lettered) { this.lettered = true; const found = findFonts(); if (!found.some(f => f.role)) this.notes.push('no fonts were found, so text in drawings is missing (install fonts-dejavu-core, or set MUSE_ROOM_FONTS to a folder with fonts)'); for (const f of found) { const d = readFileSync(f.path); this.api.font(this.give(d), d.length, f.role) } this.cjk = found.some(f => !f.role) }
    if (!this.cjk && /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(text) && !this.notes.some(n => n.includes('Japanese'))) this.notes.push('no font with Japanese letters was found, so they are missing in drawings (install fonts-noto-cjk, or set MUSE_ROOM_FONTS)')
  }
  private cjk = false
  draw = (l: TextureLayer, W: number, H: number): Uint8Array | null => {
    let svg = ''
    if (l.svg) {
      svg = l.svg.trim(); if (!/^<[^>]*xmlns=/.test(svg.replace(/^<\?xml[^>]*>\s*/, ''))) svg = svg.replace(/<svg/, '<svg xmlns="http://www.w3.org/2000/svg"')
      const open = svg.match(/<svg[^>]*>/)![0], box = /viewBox=/.test(open), size = [/\swidth="([\d.]+)/, /\sheight="([\d.]+)/].map(q => Number(open.match(q)?.[1] ?? 0))
      let next = open.replace(/\s(width|height|preserveAspectRatio)=("[^"]*"|'[^']*')/g, '').replace('<svg', `<svg width="${W}" height="${H}" preserveAspectRatio="${/preserveAspectRatio=["']([^"']*)/.exec(open)?.[1] ?? 'none'}"`); if (!box && size[0] && size[1]) next = next.replace('<svg', `<svg viewBox="0 0 ${size[0]} ${size[1]}"`)
      svg = svg.replace(open, next); if (/<text/.test(svg)) this.letters(svg)
    } else {
      const d = l.asset ? this.asset(l.asset) : null; if (!d) return null; const type = d[0] === 0x89 ? 'png' : d[0] === 0xff ? 'jpeg' : 'webp'
      svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}"><image width="${W}" height="${H}" preserveAspectRatio="none" xlink:href="data:image/${type};base64,${Buffer.from(d).toString('base64')}"/></svg>`
    }
    const data = new TextEncoder().encode(svg), p = this.api.draw(this.give(data), data.length, W, H); return p ? new Uint8Array(this.api.memory.buffer, p, W * H * 4).slice() : null
  }
}
