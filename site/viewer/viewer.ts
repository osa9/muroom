// A published room. Visitors move the camera, try different looks on their own
// screen and take photos. Nothing here can change the room.
import * as T from 'three'
import type { Bundle, RenderDoc } from '../../src/core/schema.ts'
import { Controls } from './controls.ts'
import { el, icon, round } from './dom.ts'
import { Engine } from './engine/engine.ts'
import { loadLight, toBlob } from './engine/saved.ts'
import './style.css'

/** What the page brings along: which files belong to this room. File addresses contain their hash, so they never change. */
type Page = { id: string; name: string; muse: string; files: Record<string, string>; fork: boolean; from: { id: string; name: string; muse: string } | null }
const phone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 900
/** The ones with a picture are always there, the others behind the three dots. */
const SLIDERS: [keyof RenderDoc, string, number, number, number, string?][] = [['exposure', '明るさ', 0.2, 3, 0.01, 'sun'], ['temperature', 'あたたかさ', -1, 1, 0.01, 'flame'], ['bloom', 'きらきら', 0, 1.5, 0.01, 'sparkle'], ['softFocus', 'ふんわり', 0, 1, 0.01, 'cloud'], ['contrast', 'コントラスト', 0.6, 1.6, 0.01], ['saturation', '彩度', 0, 2, 0.01], ['vignette', '周辺の暗さ', 0, 1, 0.01], ['giIntensity', '間接光', 0, 2, 0.01], ['reflections', '映り込み', 0, 2, 0.01], ['whiteEdges', '白い縁', 0, 1, 0.01], ['grain', '粒子', 0, 1, 0.01]]

async function start(page: Page) {
  const url = (file: string) => `/d/${page.id}/${page.files[file]}/${file}`
  const canvas = el('canvas', { tabIndex: 0, 'aria-label': '部屋の3D表示。ドラッグで回転、ホイールで拡大、WASDキーで移動' }), waitName = el('b'), waitText = el('span'), hop = el('i', {}, icon('home')), wait = el('div', { className: 'wait', role: 'status' }, hop, waitName, waitText), cover = page.files['cover.png'] ? el('img', { className: 'cover', src: url('cover.png'), alt: '' }) : null, root = el('div', { className: 'room' }, cover, canvas, wait); document.getElementById('app')!.replaceChildren(root)
  const fail = (t: string, why = '') => { waitName.textContent = t; waitText.textContent = why; root.classList.remove('ready'); canvas.remove(); hop.remove() }
  waitName.textContent = page.name; waitText.textContent = page.muse
  let bundle: Bundle, light: Awaited<ReturnType<typeof loadLight>>
  try { [bundle, light] = await Promise.all([fetch(url('room.json')).then(r => { if (!r.ok) throw Error(String(r.status)); return r.json() as Promise<Bundle> }), loadLight(url)]) } catch (e) { console.error(e); return fail('部屋を読み込めませんでした', '少し待ってから、もう一度開いてください') }
  let engine: Engine
  try { engine = new Engine(canvas, { pixelRatio: Math.min(devicePixelRatio, phone ? 1.6 : 2), maxTexture: phone ? 1024 : 2048, msaa: 4, shadow: phone ? 2048 : 4096 }, asset => url(page.files[`a-${asset}.png`] ? `a-${asset}.png` : page.files[`a-${asset}.jpg`] ? `a-${asset}.jpg` : `a-${asset}.webp`)) } catch { return fail('このブラウザではWebGL 2を使えないため、部屋を表示できません') }
  const controls = new Controls(engine.camera, canvas), resize = () => { if (root.clientWidth) engine.resize(root.clientWidth, root.clientHeight); dirty = 3 }; let dirty = 3

  // ---- interface
  const title = el('button', { type: 'button', 'aria-expanded': 'false' }), who = el('div', { className: 'by' }, icon('muse'), page.muse), about = el('p'), from = page.from ? el('a', { href: `/r/${page.from.id}`, 'aria-label': `もとの部屋: ${page.from.name}（${page.from.muse}）` }, icon('home'), page.from.name) : null, details = el('div', { className: 'details', hidden: true }, about, from), plate = el('div', { className: 'plate ui' }, el('h1', {}, title), who, details), views = el('nav', { className: 'views ui', 'aria-label': 'カメラ' }), note = el('div', { className: 'note', role: 'status', hidden: true })
  const inside = round('door', '中に入る'), look = round('palette', '見え方'), shoot = round('camera', '写真', 'big'), copy = page.fork ? round('house', 'この部屋をもとに作る') : null, panel = el('section', { className: 'card look ui', hidden: true, 'aria-label': '見え方' }), ask = el('section', { className: 'card ask ui', hidden: true, 'aria-label': 'この部屋をもとに作る' })
  root.append(views, plate, el('div', { className: 'bar ui' }, copy, look, inside, shoot), panel, ask, note)
  const show = (which: HTMLElement | null) => { for (const [card, button] of [[panel, look], [ask, copy]] as const) { card.hidden = card !== which || !card.hidden; button?.setAttribute('aria-expanded', String(!card.hidden)) } }
  title.onclick = () => { if (!about.textContent && !from) return; details.hidden = !details.hidden; title.setAttribute('aria-expanded', String(!details.hidden)) }
  if (copy) {
    const words = `https://github.com/osa9/muroom を使って、この部屋をforkして、私たちの部屋に作り替えて。\n${location.origin}/r/${page.id}`, text = el('textarea', { readOnly: true, rows: 5, 'aria-label': 'Museへの頼み方' }), take = round('copy', 'コピー'); text.value = words
    take.onclick = () => { text.select(); void navigator.clipboard.writeText(words).then(() => { take.replaceChildren(icon('check')); setTimeout(() => take.replaceChildren(icon('copy')), 1600) }, () => say('選択された文をコピーしてください')) }
    copy.onclick = () => show(ask); ask.append(el('h2', {}, icon('muse'), 'Museにわたしてね'), text, take)
  }
  let noteTimer = 0; const say = (t: string) => { note.textContent = t; note.hidden = false; clearTimeout(noteTimer); noteTimer = window.setTimeout(() => { note.hidden = true }, 3200) }
  const mine: Partial<RenderDoc> = {}, marked = (which: string | null) => { for (const b of views.children) b.setAttribute('aria-current', String((b as HTMLElement).dataset.id === which)) }
  const insideLabel = () => { inside.replaceChildren(icon(controls.inside ? 'open' : 'door')); inside.setAttribute('aria-label', controls.inside ? '外から見る' : '中に入る') }
  controls.onUser = () => { marked(null); controls.autoRotate = false; dirty = 3 }
  inside.onclick = () => { if (controls.inside) { controls.go(bundle.room.cameras[0], true); marked(bundle.room.cameras[0].id) } else { controls.enter(); marked(null); say(phone ? '2本指で歩く' : 'WASDで歩く') } controls.autoRotate = false; insideLabel(); dirty = 3 }
  look.onclick = () => show(panel); let all = false; let original: RenderDoc
  function describe() {
    const r = bundle.room; document.title = `${r.name} — ${bundle.muse.name}`; title.disabled = !r.description && !from; title.replaceChildren(r.name, ...(title.disabled ? [] : [icon('down')])); about.textContent = r.description; about.hidden = !r.description
    const at = [...views.children].find(b => b.getAttribute('aria-current') === 'true') as HTMLElement | undefined; views.replaceChildren(...r.cameras.map((c, i) => { const b = el('button', { type: 'button', 'data-id': c.id, 'aria-label': c.name ?? (i ? `カメラ ${i + 1}` : '全景') }); b.onclick = () => { controls.autoRotate = false; controls.go(c); marked(c.id); say(b.getAttribute('aria-label')!); insideLabel(); dirty = 3 }; return b })); views.hidden = r.cameras.length < 2; marked(at?.dataset.id ?? null)
    original ??= structuredClone(r.render); const base = () => original, value = (k: keyof RenderDoc) => (mine[k] ?? base()[k]) as number, rows = SLIDERS.map(([k, name, min, max, step, picture]) => { const input = el('input', { type: 'range', min: String(min), max: String(max), step: String(step), 'aria-label': name }); input.value = String(value(k)); input.oninput = () => { (mine as Record<string, unknown>)[k] = Number(input.value); engine.adjust(mine); dirty = 3 }; return el('label', { className: 'row', title: name, hidden: !picture && !all, 'data-extra': picture ? null : '1' }, picture ? icon(picture) : name, input) })
    const tone = el('select', { 'aria-label': '色の仕上げ' }, ...[['agx', 'フィルム（AgX）'], ['aces', 'くっきり（ACES）'], ['neutral', '色に忠実'], ['linear', '加工なし']].map(([v, t]) => el('option', { value: v }, t))); tone.value = mine.toneMapping ?? base().toneMapping; tone.onchange = () => { mine.toneMapping = tone.value as RenderDoc['toneMapping']; engine.adjust(mine); dirty = 3 }
    const reset = round('undo', 'もとに戻す'), rest = round('more', 'もっと'), last = el('label', { className: 'row', hidden: !all, 'data-extra': '1' }, '仕上げ', tone); rest.setAttribute('aria-expanded', String(all)); rest.onclick = () => { all = !all; rest.setAttribute('aria-expanded', String(all)); for (const r of panel.querySelectorAll<HTMLElement>('[data-extra]')) r.hidden = !all }; reset.onclick = () => { for (const k of Object.keys(mine)) delete mine[k as keyof RenderDoc]; engine.adjust(structuredClone(base())); describe(); dirty = 3 }
    panel.replaceChildren(...rows, last, el('div', { className: 'ends' }, reset, rest))
  }
  try { describe(); await engine.load(bundle, light) } catch (e) { console.error(e); return fail('この部屋は表示できませんでした') }
  controls.limits(bundle.room); resize(); controls.go(bundle.room.cameras[0], true); controls.autoRotate = bundle.room.view.autoRotate !== 0; marked(bundle.room.cameras[0].id); insideLabel(); dirty = 3; root.classList.add('ready')

  // ---- photos
  const finder = el('div', { className: 'finder', hidden: true }); root.append(finder); let taking = false, focusAt: [number, number] | null = null
  const aspect = { value: phone ? 0.8 : 1.5 }, shapes = ([[1.7778, '横長'], [1.5, '横'], [1, '正方形'], [0.8, '縦'], [0.5625, '縦長']] as const).map(([a, name]) => { const b = el('button', { type: 'button', 'aria-label': name, 'aria-pressed': String(a === aspect.value) }, el('i', { style: `width:${Math.round(20 * Math.sqrt(a))}px;height:${Math.round(20 / Math.sqrt(a))}px` })); b.onclick = () => { aspect.value = a; for (const x of shapes) x.setAttribute('aria-pressed', String(x === b)); frame() }; return b }), blur: HTMLInputElement = el('input', { type: 'range', min: '0', max: '1', step: '0.01', 'aria-label': 'ぼけ' }), hole = el('div', { className: 'hole' }), mark = el('div', { className: 'focus', hidden: true }), press = el('button', { className: 'press', type: 'button', 'aria-label': '撮る' }), quit = round('close', 'やめる')
  finder.append(hole, mark, el('div', { className: 'shutter' }, el('div', { className: 'shapes', role: 'group', 'aria-label': '写真の形' }, ...shapes), press, el('label', { title: 'ぼけ' }, icon('flower'), blur)), quit)
  const frame = () => { const W = root.clientWidth, H = root.clientHeight, low = W <= 720 ? 176 : 112, a = aspect.value, w = Math.min(W - 24, (H - low - 24) * a), h = w / a, x = (W - w) / 2, y = Math.max(12, (H - low - h) / 2); Object.assign(hole.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` }); return { x, y, w, h, W, H } }
  const photoMode = (on: boolean) => { finder.hidden = !on; root.classList.toggle('photo', on); if (on) { controls.autoRotate = false; const at = [...views.children].find(b => b.getAttribute('aria-current') === 'true') as HTMLElement | undefined; blur.value = String(bundle.room.cameras.find(c => c.id === at?.dataset.id)?.dof ?? bundle.room.render.dof); frame() } mark.hidden = true; focusAt = null }
  shoot.onclick = () => { show(null); photoMode(true); say(phone ? 'タップでピント' : 'クリックでピント') }; quit.onclick = () => photoMode(false)
  let down: [number, number] | null = null; canvas.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY] }); canvas.addEventListener('pointerup', e => { if (!finder.hidden && down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 6) { focusAt = [e.clientX / root.clientWidth * 2 - 1, 1 - e.clientY / root.clientHeight * 2]; Object.assign(mark.style, { left: `${e.clientX}px`, top: `${e.clientY}px` }); mark.hidden = false; if (blur.value === '0') blur.value = '0.4' } })
  canvas.addEventListener('dblclick', e => { if (!finder.hidden || controls.inside) return; const x = e.clientX / root.clientWidth * 2 - 1, y = 1 - e.clientY / root.clientHeight * 2, d = engine.distanceAt(x, y); if (d) { const p = new T.Vector3(x, y, 0.5).unproject(engine.camera).sub(engine.camera.position).normalize().multiplyScalar(d).add(engine.camera.position); controls.focus(p); marked(null); dirty = 3 } })
  press.onclick = async () => {
    if (taking) return; taking = true; press.disabled = quit.disabled = true; const { w, h, x, y, W, H } = frame(), a = w / h, long = phone ? 1920 : 3000, width = Math.round(a >= 1 ? long : long * a), height = Math.round(a >= 1 ? long / a : long), cam = engine.camera, full = cam.fov, tan = Math.tan(full * Math.PI / 360)
    try {
      const f = focusAt ? engine.distanceAt(...focusAt) : engine.distanceAt((x + w / 2) / W * 2 - 1, 1 - (y + h / 2) / H * 2)
      // The finder shows a part of the screen: narrow the lens to it and shift to its centre.
      cam.fov = Math.atan(tan * h / H) * 360 / Math.PI; const tilt = Math.atan(tan * (1 - (y + h / 2) / H * 2)), q = cam.quaternion.clone(); cam.rotateX(tilt)
      const px = await engine.photo({ width, height, samples: phone ? 24 : 48, dof: Number(blur.value), focus: f ?? controls.target.distanceTo(cam.position), progress: p => press.style.setProperty('--done', `${Math.round(p * 100)}%`) }); cam.quaternion.copy(q)
      const blob = await toBlob(px, width, height, 'image/png'), url = URL.createObjectURL(blob), name = `${bundle.room.name.replace(/[\\/:*?"<>|]/g, '_')}-by-${bundle.muse.name.replace(/[\\/:*?"<>|]/g, '_')}.png`, save = el('a', { className: 'round big', href: url, download: name, 'aria-label': '保存' }, icon('save')), close = round('camera', 'もう一枚'), done = round('close', '部屋に戻る'), actions = el('div', {}, close, save, done), result = el('div', { className: 'result', role: 'dialog', 'aria-label': '撮れた写真' }, el('img', { src: url, alt: '撮れた写真' }), actions), shared = new File([blob], name, { type: 'image/png' })
      if (navigator.canShare?.({ files: [shared] }) && phone) { const b = round('send', '共有'); b.onclick = () => { void navigator.share({ files: [shared], title: bundle.room.name, url: location.href }).catch(() => {}) }; actions.insertBefore(b, done) }
      const end = (stay: boolean) => { result.remove(); URL.revokeObjectURL(url); if (!stay) photoMode(false) }; close.onclick = () => end(true); done.onclick = () => end(false); root.append(result); save.focus()
    } catch (e) { console.error(e); say('撮影できませんでした。もう一度お試しください') } finally { cam.fov = full; cam.updateProjectionMatrix(); press.style.removeProperty('--done'); press.disabled = quit.disabled = false; taking = false; dirty = 3 }
  }
  addEventListener('keydown', e => { if (e.key !== 'Escape') return; const r = root.querySelector('.result'); if (r) (r.querySelector('button:last-child') as HTMLButtonElement).click(); else if (!finder.hidden && !taking) photoMode(false); else show(null) })

  // ---- drawing: only when something changed, and lighter if the device struggles
  let last = performance.now(), clock = 0, slow = 0, pose = ''; new ResizeObserver(() => { resize(); if (!finder.hidden) frame() }).observe(root)
  const tick = (now: number) => {
    requestAnimationFrame(tick); const dt = Math.min(0.1, (now - last) / 1000); last = now; if (taking || document.hidden) return
    controls.update(dt); const c = engine.camera, next = [...c.position.toArray(), ...c.quaternion.toArray(), c.fov].map(x => x.toFixed(5)).join(); if (next !== pose) { pose = next; dirty = 3 }
    if (finder.hidden) clock += dt; if (!engine.animated && dirty <= 0) return
    dirty--; engine.frame(clock)
    { slow = dt > 0.034 ? slow + 1 : Math.max(0, slow - 0.25); if (slow > 45 && engine.options.pixelRatio > 0.8) { engine.options.pixelRatio *= 0.8; slow = 0; resize() } }
  }
  requestAnimationFrame(tick); Object.assign(window, { muroom: { engine, controls } })
}
void start(JSON.parse(document.getElementById('room')!.textContent!) as Page)
