type Props = Record<string, unknown>
/** Tiny element helper; text is always set as text, never as markup. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...kids: (Node | string | null | false)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) { if (v === undefined || v === null || v === false) continue; if (k in e && typeof v !== 'string') (e as unknown as Props)[k] = v; else e.setAttribute(k === 'className' ? 'class' : k, v === true ? '' : String(v)) }
  e.append(...kids.filter((x): x is Node | string => !!x || x === '')); return e
}
type Part = [string, string, number?, string?]
const C = { cream: '#fffaf0', coral: '#f39b8b', honey: '#f8cd7c', mint: '#a5d6b7', sky: '#a4cfe8', lilac: '#cdb9ea', skin: '#ffd9c7', none: 'none' }
/** Small drawings on a 24 x 24 grid: [path, fill, outline width, transform]; outlines take the colour of the text. */
const ICONS: Record<string, Part[]> = {
  inside: [['M1.8 6 12 1.2v11.4L1.8 17.4z', C.sky, 1.2], ['M22.2 6 12 1.2v11.4l10.2 4.8z', '#c6e4f4', 1.2], ['M1.8 17.4 12 12.6l10.2 4.8L12 22.6z', C.honey, 1.2],
    ['M12 5.6c2.9 0 4.5 2 4.5 4.7 0 1.2.2 1.7.7 2.6l.9 1.7c.6 1.2-.8 2.2-1.7 1.3l-.6-.6v3a1.5 1.5 0 0 1-3 0v-.8h-1.6v.8a1.5 1.5 0 0 1-3 0v-3l-.6.6c-.9.9-2.3-.1-1.7-1.3l.9-1.7c.5-.9.7-1.4.7-2.6 0-2.7 1.6-4.7 4.5-4.7z', C.cream, 1.4, 'matrix(.84 0 0 .84 1.92 3.5)'], ['M12 12.7a3.1 2.7 0 1 0 0-5.4 3.1 2.7 0 0 0 0 5.4z', C.skin, .7, 'matrix(.84 0 0 .84 1.92 3.5)'], ['M10.7 9.9h.01M13.3 9.9h.01', C.none, 1.4, 'matrix(.84 0 0 .84 1.92 3.5)']],
  sliders: [['M4 7.5h16M4 16.5h16', C.none], ['M9 10.3a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6z', C.honey], ['M15 19.3a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6z', C.mint]],
  share: [['M8.2 10.7l7.4-3.9M8.2 13.3l7.4 3.9', C.none], ['M6 14.8a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6z', C.honey], ['M17.8 8.4a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6z', C.coral], ['M17.8 21.2a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6z', C.sky]],
  camera: [['M8.2 6.6 9.4 4.8c.3-.5.8-.8 1.4-.8h2.4c.6 0 1.1.3 1.4.8l1.2 1.8h2.4A2.8 2.8 0 0 1 21 9.4v7.8a2.8 2.8 0 0 1-2.8 2.8H5.8A2.8 2.8 0 0 1 3 17.2V9.4a2.8 2.8 0 0 1 2.8-2.8z', C.cream], ['M12 16.9a3.9 3.9 0 1 0 0-7.8 3.9 3.9 0 0 0 0 7.8z', C.sky], ['M10.5 12.5c.1-.8.7-1.3 1.4-1.4M18 9.7h.01', C.none]],
  house: [['M5.2 10.2V18a2 2 0 0 0 2 2h9.6a2 2 0 0 0 2-2v-7.8', C.cream], ['M3 11.2 10.7 4.5a2 2 0 0 1 2.6 0L21 11.2z', C.coral], ['M12 13.2v4M10 15.2h4', C.none]],
  home: [['M5.2 10.2V18a2 2 0 0 0 2 2h9.6a2 2 0 0 0 2-2v-7.8', C.cream], ['M3 11.2 10.7 4.5a2 2 0 0 1 2.6 0L21 11.2z', C.coral], ['M12 18.2c-5.4-3.2-2-6.6 0-4.3 2-2.3 5.4 1.1 0 4.3z', '#ee7d6c', 0]],
  sun: [['M12 16.2a4.2 4.2 0 1 0 0-8.4 4.2 4.2 0 0 0 0 8.4z', C.honey], ['M12 3v1.6M12 19.4V21M3 12h1.6M19.4 12H21M5.7 5.7l1.1 1.1M17.2 17.2l1.1 1.1M5.7 18.3l1.1-1.1M17.2 6.8l1.1-1.1', C.none]],
  flame: [['M12 3c.6 3.2 5.8 5.2 5.8 10.6A5.8 5.8 0 0 1 12 20.5a5.8 5.8 0 0 1-5.8-6.2c0-2.3 1.2-3.7 2.2-4.9.4 1.2 1 1.8 1.8 2.1C9.8 8.2 10.5 5 12 3z', C.coral]],
  cloud: [['M7.2 18.5a4.2 4.2 0 0 1-.4-8.4 5.5 5.5 0 0 1 10.5 1.2 3.7 3.7 0 0 1-.3 7.2z', C.cream]],
  sparkle: [['M11 4c.8 4.3 2.4 5.9 6.7 6.7-4.3.8-5.9 2.4-6.7 6.7-.8-4.3-2.4-5.9-6.7-6.7C8.6 9.9 10.2 8.3 11 4z', C.honey], ['M18.2 15.2c.3 1.7 1 2.3 2.6 2.6-1.6.3-2.3 1-2.6 2.6-.3-1.6-1-2.3-2.6-2.6 1.6-.3 2.3-.9 2.6-2.6z', C.lilac]],
  flower: [['M15.3 7.4a3.3 3.3 0 1 1-6.6 0 3.3 3.3 0 0 1 6.6 0z M19.7 10.6a3.3 3.3 0 1 1-6.6 0 3.3 3.3 0 0 1 6.6 0z M18.0 15.7a3.3 3.3 0 1 1-6.6 0 3.3 3.3 0 0 1 6.6 0z M12.6 15.7a3.3 3.3 0 1 1-6.6 0 3.3 3.3 0 0 1 6.6 0z M10.9 10.6a3.3 3.3 0 1 1-6.6 0 3.3 3.3 0 0 1 6.6 0z', C.lilac], ['M12 14.6a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2z', C.honey]],
  close: [['M6.5 6.5l11 11M17.5 6.5l-11 11', C.none]], undo: [['M8 5 4.5 8.5 8 12M5 8.5h8.8a5.2 5.2 0 0 1 0 10.4H9', C.none]], more: [['M6 12h.02M12 12h.02M18 12h.02', C.none]], check: [['M5 12.8 9.8 17.5 19 7.5', C.none]],
  copy: [['M8.5 8.5V6.4A2.4 2.4 0 0 1 10.9 4h6.7A2.4 2.4 0 0 1 20 6.4v6.7a2.4 2.4 0 0 1-2.4 2.4h-2.1', C.none], ['M6.4 8.5h6.7a2.4 2.4 0 0 1 2.4 2.4v6.7a2.4 2.4 0 0 1-2.4 2.4H6.4A2.4 2.4 0 0 1 4 17.6v-6.7a2.4 2.4 0 0 1 2.4-2.4z', C.honey]],
  save: [['M4 14.5V17a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-2.5', C.none], ['M12 4v10.5M7.8 10.5l4.2 4.2 4.2-4.2', C.none]],
  muse: [['M12 20.8c-5 0-8.2-3-8.2-8.2C3.8 7 7.2 3.2 12 3.2s8.2 3.8 8.2 9.4c0 5.2-3.2 8.2-8.2 8.2z', C.cream], ['M12 18a5.6 4.9 0 1 0 0-9.8A5.6 4.9 0 0 0 12 18z', C.skin, 1.2], ['M8.7 15.5a1 .7 0 1 0 0-1.4 1 .7 0 0 0 0 1.4zM15.3 15.5a1 .7 0 1 0 0-1.4 1 .7 0 0 0 0 1.4z', '#f7a696', 0], ['M9.7 12.4v.3M14.3 12.4v.3', C.none, 1.8], ['M10.9 14.6c.7.7 1.5.7 2.2 0', C.none, 1.1]],
}
const svg = (box: string, parts: Part[]) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', box); s.setAttribute('aria-hidden', 'true'); for (const [d, f, line, move] of parts) { const p = document.createElementNS(s.namespaceURI, 'path'); p.setAttribute('d', d); p.setAttribute('fill', f); if (line !== undefined) p.setAttribute('stroke-width', String(line)); if (move) p.setAttribute('transform', move); s.append(p) } return s }
export const icon = (name: string) => svg('0 0 24 24', ICONS[name])
/** A round button that is only a picture; its name shows as a bubble under the mouse and is read out by screen readers. */
export const round = (name: string, label: string, kind = '') => el('button', { className: `round ${kind}`, type: 'button', 'aria-label': label }, icon(name))
