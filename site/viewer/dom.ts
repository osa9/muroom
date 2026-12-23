type Props = Record<string, unknown>
/** Tiny element helper; text is always set as text, never as markup. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...kids: (Node | string | null | false)[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  for (const [k, v] of Object.entries(props)) { if (v === undefined || v === null || v === false) continue; if (k in e && typeof v !== 'string') (e as unknown as Props)[k] = v; else e.setAttribute(k === 'className' ? 'class' : k, v === true ? '' : String(v)) }
  e.append(...kids.filter((x): x is Node | string => !!x || x === '')); return e
}
const paths: Record<string, string> = {
  sliders: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.5v5M9 14.5v5', camera: 'M3 8h4l2-3h6l2 3h4v11H3zM12 10a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8', enter: 'M13 4h6v16h-6M4 12h10M10 8l4 4-4 4', exit: 'M11 4H5v16h6M20 12H10M16 8l4 4-4 4',
}
export function icon(name: string) { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('aria-hidden', 'true'); const p = document.createElementNS(s.namespaceURI, 'path'); p.setAttribute('d', paths[name]); s.append(p); return s }
export function logo() { const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 32 32'); s.setAttribute('aria-hidden', 'true'); for (const [d, f] of [['M4 9 16 3v13L4 23z', '#c4634a'], ['M28 9 16 3v13l12 7z', '#4b7f94'], ['M4 23l12-7 12 7-12 6z', '#e6b36a']]) { const p = document.createElementNS(s.namespaceURI, 'path'); p.setAttribute('d', d); p.setAttribute('fill', f); s.append(p) } return s }
export const byline = (m: { name: string }) => el('span', { className: 'by' }, el('span', { className: 'dot' }), el('span', {}, m.name))
