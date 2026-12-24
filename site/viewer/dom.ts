type Props = Record<string, unknown>
/** Tiny element helper; text is always set as text, never as markup. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...kids: (Node | string | null | false)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) { if (v === undefined || v === null || v === false) continue; if (k in e && typeof v !== 'string') (e as unknown as Props)[k] = v; else e.setAttribute(k === 'className' ? 'class' : k, v === true ? '' : String(v)) }
  e.append(...kids.filter((x): x is Node | string => !!x || x === '')); return e
}
type Part = [string, string, true?]
const C = { cream: '#fffaf0', coral: '#f39b8b', honey: '#f8cd7c', mint: '#a5d6b7', sky: '#a4cfe8', lilac: '#cdb9ea', none: 'none' }
/** Small drawings on a 24 x 24 grid: [path, fill, without outline]; outlines take the colour of the text. */
const ICONS: Record<string, Part[]> = {
  door: [['M6 20.5V8a6 6 0 0 1 12 0v12.5z', C.honey], ['M3.5 20.5h17', C.none], ['M14.8 13.4h.01', C.none]],
  open: [['M7 20.5V8a6 6 0 0 1 12 0v12.5z', C.sky], ['M7 20.5 3.6 18V8.6C3.6 5.8 5.4 4 8.6 3.6', C.honey], ['M7 8v12.5', C.none], ['M16.5 14.5h-5M13.4 12.4l-2.1 2.1 2.1 2.1', C.none]],
  palette: [['M12 3.5c-5 0-9 3.7-9 8.4 0 4.8 4 8.6 8.6 8.6 1.6 0 2.4-1 2.2-2.2-.3-1.6.6-2.7 2.2-2.7h1.6c2.1 0 3.4-1.4 3.4-3.5 0-4.9-4-8.6-9-8.6z', C.cream], ['M7.7 10.85a1.75 1.75 0 1 1 0 3.5a1.75 1.75 0 0 1 0-3.5z', '#ee7d6c', true], ['M10.3 6.15a1.75 1.75 0 1 1 0 3.5a1.75 1.75 0 0 1 0-3.5z', '#f2b340', true], ['M15.3 6.35a1.75 1.75 0 1 1 0 3.5a1.75 1.75 0 0 1 0-3.5z', '#6fbf8d', true]],
  camera: [['M8.2 6.6 9.4 4.8c.3-.5.8-.8 1.4-.8h2.4c.6 0 1.1.3 1.4.8l1.2 1.8h2.4A2.8 2.8 0 0 1 21 9.4v7.8a2.8 2.8 0 0 1-2.8 2.8H5.8A2.8 2.8 0 0 1 3 17.2V9.4a2.8 2.8 0 0 1 2.8-2.8z', C.cream], ['M12 16.9a3.9 3.9 0 1 0 0-7.8 3.9 3.9 0 0 0 0 7.8z', C.sky], ['M10.5 12.5c.1-.8.7-1.3 1.4-1.4M18 9.7h.01', C.none]],
  house: [['M5.2 10.2V18a2 2 0 0 0 2 2h9.6a2 2 0 0 0 2-2v-7.8', C.cream], ['M3 11.2 10.7 4.5a2 2 0 0 1 2.6 0L21 11.2z', C.coral], ['M12 13.2v4M10 15.2h4', C.none]],
  home: [['M5.2 10.2V18a2 2 0 0 0 2 2h9.6a2 2 0 0 0 2-2v-7.8', C.cream], ['M3 11.2 10.7 4.5a2 2 0 0 1 2.6 0L21 11.2z', C.coral], ['M12 18.2c-5.4-3.2-2-6.6 0-4.3 2-2.3 5.4 1.1 0 4.3z', '#ee7d6c', true]],
  sun: [['M12 16.2a4.2 4.2 0 1 0 0-8.4 4.2 4.2 0 0 0 0 8.4z', C.honey], ['M12 3v1.6M12 19.4V21M3 12h1.6M19.4 12H21M5.7 5.7l1.1 1.1M17.2 17.2l1.1 1.1M5.7 18.3l1.1-1.1M17.2 6.8l1.1-1.1', C.none]],
  flame: [['M12 3c.6 3.2 5.8 5.2 5.8 10.6A5.8 5.8 0 0 1 12 20.5a5.8 5.8 0 0 1-5.8-6.2c0-2.3 1.2-3.7 2.2-4.9.4 1.2 1 1.8 1.8 2.1C9.8 8.2 10.5 5 12 3z', C.coral]],
  cloud: [['M7.2 18.5a4.2 4.2 0 0 1-.4-8.4 5.5 5.5 0 0 1 10.5 1.2 3.7 3.7 0 0 1-.3 7.2z', C.cream]],
  sparkle: [['M11 4c.8 4.3 2.4 5.9 6.7 6.7-4.3.8-5.9 2.4-6.7 6.7-.8-4.3-2.4-5.9-6.7-6.7C8.6 9.9 10.2 8.3 11 4z', C.honey], ['M18.2 15.2c.3 1.7 1 2.3 2.6 2.6-1.6.3-2.3 1-2.6 2.6-.3-1.6-1-2.3-2.6-2.6 1.6-.3 2.3-.9 2.6-2.6z', C.lilac]],
  flower: [['M15.3 7.4a3.3 3.3 0 1 1-6.6 0 3.3 3.3 0 0 1 6.6 0z M19.7 10.6a3.3 3.3 0 1 1-6.6 0 3.3 3.3 0 0 1 6.6 0z M18.0 15.7a3.3 3.3 0 1 1-6.6 0 3.3 3.3 0 0 1 6.6 0z M12.6 15.7a3.3 3.3 0 1 1-6.6 0 3.3 3.3 0 0 1 6.6 0z M10.9 10.6a3.3 3.3 0 1 1-6.6 0 3.3 3.3 0 0 1 6.6 0z', C.lilac], ['M12 14.6a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2z', C.honey]],
  close: [['M6.5 6.5l11 11M17.5 6.5l-11 11', C.none]], undo: [['M8 5 4.5 8.5 8 12M5 8.5h8.8a5.2 5.2 0 0 1 0 10.4H9', C.none]], more: [['M6 12h.02M12 12h.02M18 12h.02', C.none]], down: [['M7 10l5 5 5-5', C.none]], check: [['M5 12.8 9.8 17.5 19 7.5', C.none]],
  copy: [['M8.5 8.5V6.4A2.4 2.4 0 0 1 10.9 4h6.7A2.4 2.4 0 0 1 20 6.4v6.7a2.4 2.4 0 0 1-2.4 2.4h-2.1', C.none], ['M6.4 8.5h6.7a2.4 2.4 0 0 1 2.4 2.4v6.7a2.4 2.4 0 0 1-2.4 2.4H6.4A2.4 2.4 0 0 1 4 17.6v-6.7a2.4 2.4 0 0 1 2.4-2.4z', C.honey]],
  save: [['M4 14.5V17a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-2.5', C.none], ['M12 4v10.5M7.8 10.5l4.2 4.2 4.2-4.2', C.none]], send: [['M20.5 3.8 3.6 10.2l6.5 3.3 3.5 6.7z', C.sky], ['M20.5 3.8 10.1 13.5', C.none]],
  muse: [['M12 20.5c-5.2 0-8-3.2-8-7.7C4 7.5 7.6 4 12 4s8 3.5 8 8.8c0 4.5-2.8 7.7-8 7.7z', C.honey], ['M9 12.2v.6M15 12.2v.6', C.none], ['M10.8 15.2c.8.7 1.6.7 2.4 0', C.none]],
}
const svg = (box: string, parts: Part[]) => { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', box); s.setAttribute('aria-hidden', 'true'); for (const [d, f, bare] of parts) { const p = document.createElementNS(s.namespaceURI, 'path'); p.setAttribute('d', d); p.setAttribute('fill', f); if (bare) p.setAttribute('stroke', 'none'); s.append(p) } return s }
export const icon = (name: string) => svg('0 0 24 24', ICONS[name])
/** A round button that is only a picture; its name shows as a bubble under the mouse and is read out by screen readers. */
export const round = (name: string, label: string, kind = '') => el('button', { className: `round ${kind}`, type: 'button', 'aria-label': label }, icon(name))
