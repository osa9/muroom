// A published room. Visitors move the camera, try different looks on their own
// screen and take photos. Nothing here can change the room.
import * as T from 'three'
import type { Bundle, RenderDoc } from '../../src/core/schema.ts'
import { Controls } from './controls.ts'
import { byline, el, icon, logo } from './dom.ts'
import { Engine } from './engine/engine.ts'
import { loadLight, toBlob } from './engine/saved.ts'
import './style.css'

/** What the page brings along: which files belong to this room. File addresses contain their hash, so they never change. */
type Page = { id: string; name: string; muse: string; files: Record<string, string>; fork: boolean; from: { id: string; name: string; muse: string } | null }
const phone = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 900
const SLIDERS: [keyof RenderDoc, string, number, number, number][] = [['exposure', '明るさ', 0.2, 3, 0.01], ['contrast', 'コントラスト', 0.6, 1.6, 0.01], ['saturation', '彩度', 0, 2, 0.01], ['temperature', '色温度', -1, 1, 0.01], ['bloom', '光のにじみ', 0, 1.5, 0.01], ['vignette', '周辺の暗さ', 0, 1, 0.01], ['giIntensity', '間接光', 0, 2, 0.01], ['reflections', '映り込み', 0, 2, 0.01], ['softFocus', 'ふんわり', 0, 1, 0.01], ['whiteEdges', '白い縁', 0, 1, 0.01], ['grain', '粒子', 0, 1, 0.01]]

async function start(page: Page) {
  const url = (file: string) => `/d/${page.id}/${page.files[file]}/${file}`
  const canvas = el('canvas', { tabIndex: 0, 'aria-label': '部屋の3D表示。ドラッグで回転、ホイールで拡大、WASDキーで移動' }), waitName = el('b'), waitText = el('span', {}, '部屋をひらいています'), wait = el('div', { className: 'wait', role: 'status' }, waitName, waitText), cover = page.files['cover.png'] ? el('img', { className: 'cover', src: url('cover.png'), alt: '' }) : null, root = el('div', { className: 'room' }, cover, canvas, wait); document.getElementById('app')!.replaceChildren(root)
  const fail = (t: string, why = '') => { waitName.textContent = t; waitText.textContent = why; root.classList.remove('ready'); canvas.remove() }
  waitName.textContent = page.name; waitText.textContent = `${page.muse} の部屋をひらいています`
  let bundle: Bundle, light: Awaited<ReturnType<typeof loadLight>>
  try { [bundle, light] = await Promise.all([fetch(url('room.json')).then(r => { if (!r.ok) throw Error(String(r.status)); return r.json() as Promise<Bundle> }), loadLight(url)]) } catch (e) { console.error(e); return fail('部屋を読み込めませんでした', '少し待ってから、もう一度開いてください') }
  let engine: Engine
  try { engine = new Engine(canvas, { pixelRatio: Math.min(devicePixelRatio, phone ? 1.6 : 2), maxTexture: phone ? 1024 : 2048, msaa: 4, shadow: phone ? 2048 : 4096 }, asset => url(page.files[`a-${asset}.png`] ? `a-${asset}.png` : page.files[`a-${asset}.jpg`] ? `a-${asset}.jpg` : `a-${asset}.webp`)) } catch { return fail('このブラウザではWebGL 2を使えないため、部屋を表示できません') }
  const controls = new Controls(engine.camera, canvas), resize = () => { if (root.clientWidth) engine.resize(root.clientWidth, root.clientHeight); dirty = 3 }; let dirty = 3

  // ---- interface
  const h1 = el('h1'), who = el('div'), about = el('p'), more = el('div', { className: 'more' }), plate = el('div', { className: 'plate ui' }, h1, who, about, more), views = el('div', { role: 'group', 'aria-label': 'カメラ' }), viewsBar = el('nav', { className: 'views ui' }, views), note = el('div', { className: 'note', role: 'status', hidden: true })
  const inside = el('button', { className: 'tool', type: 'button', 'aria-pressed': 'false' }), look = el('button', { className: 'tool', type: 'button', 'aria-expanded': 'false' }, icon('sliders'), '見え方'), shoot = el('button', { className: 'tool main', type: 'button' }, icon('camera'), '撮影'), panel = el('section', { className: 'look ui', hidden: true, 'aria-label': '見え方' })
  root.append(el('a', { className: 'homelink ui', href: '/', 'aria-label': 'muroomについて' }, logo()), viewsBar, plate, el('div', { className: 'bar ui' }, inside, look, shoot), panel, note)
  if (page.from) more.append(el('a', { href: `/r/${page.from.id}` }, `もとの部屋: ${page.from.name}（${page.from.muse}）`))
  if (page.fork) {
    const words = `https://github.com/osa9/muroom を使って、この部屋をforkして、私たちの部屋に作り替えて。\n${location.origin}/r/${page.id}`, text = el('textarea', { readOnly: true, rows: 4, 'aria-label': 'Museへの頼み方' }), copy = el('button', { className: 'tool', type: 'button' }, 'コピー'), close = el('button', { className: 'tool', type: 'button' }, 'とじる'), box = el('section', { className: 'fork ui', hidden: true, 'aria-label': 'この部屋をもとに作る' }, el('h2', {}, 'この部屋をもとに作る'), el('small', {}, 'あなたのMuseに、こう頼んでください。元の部屋は変わりません。'), text, el('div', {}, copy, close)), open = el('button', { type: 'button' }, 'この部屋をもとに作る')
    text.value = words; open.onclick = () => { box.hidden = !box.hidden }; close.onclick = () => { box.hidden = true; open.focus() }; copy.onclick = () => { text.select(); void navigator.clipboard.writeText(words).then(() => say('コピーしました'), () => say('選択された文をコピーしてください')) }; more.append(open); root.append(box)
  }
  let noteTimer = 0; const say = (t: string) => { note.textContent = t; note.hidden = false; clearTimeout(noteTimer); noteTimer = window.setTimeout(() => { note.hidden = true }, 3200) }
  const mine: Partial<RenderDoc> = {}, marked = (which: string | null) => { for (const b of views.children) b.setAttribute('aria-current', String((b as HTMLElement).dataset.id === which)) }
  const insideLabel = () => { inside.replaceChildren(icon(controls.inside ? 'exit' : 'enter'), controls.inside ? '外から見る' : '中に入る'); inside.setAttribute('aria-pressed', String(controls.inside)) }
  controls.onUser = () => { marked(null); controls.autoRotate = false; dirty = 3 }
  inside.onclick = () => { if (controls.inside) { controls.go(bundle.room.cameras[0], true); marked(bundle.room.cameras[0].id) } else { controls.enter(); marked(null); say(phone ? '1本指で見回す・2本指で歩く' : 'ドラッグで見回す・WASDで歩く・Q / Eで上下') } controls.autoRotate = false; insideLabel(); dirty = 3 }
  look.onclick = () => { panel.hidden = !panel.hidden; look.setAttribute('aria-expanded', String(!panel.hidden)) }
  function describe() {
    const r = bundle.room; document.title = `${r.name} — ${bundle.muse.name}`; h1.textContent = r.name; who.replaceChildren(byline(bundle.muse)); about.textContent = r.description; about.hidden = !r.description
    views.replaceChildren(...r.cameras.map((c, i) => { const b = el('button', { type: 'button', 'data-id': c.id }, c.name ?? (i ? `カメラ ${i + 1}` : '全景')); b.onclick = () => { controls.autoRotate = false; controls.go(c); marked(c.id); insideLabel(); dirty = 3 }; return b })); viewsBar.hidden = r.cameras.length < 2
    const base = () => bundle.room.render, value = (k: keyof RenderDoc) => (mine[k] ?? base()[k]) as number, rows = SLIDERS.map(([k, name, min, max, step]) => { const out = el('output', {}, value(k).toFixed(2)), input = el('input', { type: 'range', min: String(min), max: String(max), step: String(step), 'aria-label': name }); input.value = String(value(k)); input.oninput = () => { (mine as Record<string, unknown>)[k] = Number(input.value); out.textContent = Number(input.value).toFixed(2); engine.adjust(mine); dirty = 3 }; return el('label', { className: 'row' }, name, input, out) })
    const tone = el('select', { 'aria-label': '色の仕上げ' }, ...[['agx', 'フィルム（AgX）'], ['aces', 'くっきり（ACES）'], ['neutral', '色に忠実'], ['linear', '加工なし']].map(([v, t]) => el('option', { value: v }, t))); tone.value = mine.toneMapping ?? base().toneMapping; tone.onchange = () => { mine.toneMapping = tone.value as RenderDoc['toneMapping']; engine.adjust(mine); dirty = 3 }
    const reset = el('button', { className: 'tool', type: 'button' }, 'Museの設定に戻す'); reset.onclick = () => { for (const k of Object.keys(mine)) delete mine[k as keyof RenderDoc]; engine.adjust(structuredClone(base())); describe(); dirty = 3 }
    panel.replaceChildren(el('h2', {}, '見え方'), el('small', {}, 'この画面と、ここで撮る写真だけに反映されます。'), ...rows, el('label', { className: 'row' }, '仕上げ', tone), reset)
  }
  try { describe(); await engine.load(bundle, light) } catch (e) { console.error(e); return fail('この部屋は表示できませんでした') }
  controls.limits(bundle.room); resize(); controls.go(bundle.room.cameras[0], true); controls.autoRotate = bundle.room.view.autoRotate !== 0; marked(bundle.room.cameras[0].id); insideLabel(); dirty = 3; root.classList.add('ready')

  // ---- photos
  const finder = el('div', { className: 'finder', hidden: true }); root.append(finder); let taking = false, focusAt: [number, number] | null = null
  const aspect = el('select', { 'aria-label': '写真の比率' }, ...[['1.5', '横 3:2'], ['1.7778', '横 16:9'], ['1', '正方形'], ['0.8', '縦 4:5'], ['0.5625', '縦 9:16']].map(([v, t]) => el('option', { value: v }, t))), blur = el('input', { type: 'range', min: '0', max: '1', step: '0.01' }), hole = el('div', { className: 'hole' }), mark = el('div', { className: 'focus', hidden: true }), press = el('button', { className: 'tool main', type: 'button' }, '撮る'), quit = el('button', { className: 'tool', type: 'button' }, 'やめる')
  if (phone) aspect.value = '0.8'; finder.append(hole, mark, el('div', { className: 'shutter' }, aspect, el('label', {}, 'ぼけ', blur), press, quit))
  const frame = () => { const W = root.clientWidth, H = root.clientHeight, a = Number(aspect.value), w = Math.min(W - 24, (H - 130) * a), h = w / a, x = (W - w) / 2, y = Math.max(12, (H - 104 - h) / 2); Object.assign(hole.style, { left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` }); return { x, y, w, h, W, H } }
  const photoMode = (on: boolean) => { finder.hidden = !on; root.classList.toggle('photo', on); if (on) { controls.autoRotate = false; const at = [...views.children].find(b => b.getAttribute('aria-current') === 'true') as HTMLElement | undefined; blur.value = String(bundle.room.cameras.find(c => c.id === at?.dataset.id)?.dof ?? bundle.room.render.dof); frame() } mark.hidden = true; focusAt = null }
  shoot.onclick = () => { panel.hidden = true; look.setAttribute('aria-expanded', 'false'); photoMode(true); say('構図を決めて「撮る」。タップでピントを選べます') }; quit.onclick = () => photoMode(false); aspect.onchange = frame
  let down: [number, number] | null = null; canvas.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY] }); canvas.addEventListener('pointerup', e => { if (!finder.hidden && down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 6) { focusAt = [e.clientX / root.clientWidth * 2 - 1, 1 - e.clientY / root.clientHeight * 2]; Object.assign(mark.style, { left: `${e.clientX}px`, top: `${e.clientY}px` }); mark.hidden = false; if (blur.value === '0') blur.value = '0.4' } })
  canvas.addEventListener('dblclick', e => { if (!finder.hidden || controls.inside) return; const x = e.clientX / root.clientWidth * 2 - 1, y = 1 - e.clientY / root.clientHeight * 2, d = engine.distanceAt(x, y); if (d) { const p = new T.Vector3(x, y, 0.5).unproject(engine.camera).sub(engine.camera.position).normalize().multiplyScalar(d).add(engine.camera.position); controls.focus(p); marked(null); dirty = 3 } })
  press.onclick = async () => {
    if (taking) return; taking = true; press.disabled = quit.disabled = true; const { w, h, x, y, W, H } = frame(), a = w / h, long = phone ? 1920 : 3000, width = Math.round(a >= 1 ? long : long * a), height = Math.round(a >= 1 ? long / a : long), cam = engine.camera, full = cam.fov, tan = Math.tan(full * Math.PI / 360)
    try {
      const f = focusAt ? engine.distanceAt(...focusAt) : engine.distanceAt((x + w / 2) / W * 2 - 1, 1 - (y + h / 2) / H * 2)
      // The finder shows a part of the screen: narrow the lens to it and shift to its centre.
      cam.fov = Math.atan(tan * h / H) * 360 / Math.PI; const tilt = Math.atan(tan * (1 - (y + h / 2) / H * 2)), q = cam.quaternion.clone(); cam.rotateX(tilt)
      const px = await engine.photo({ width, height, samples: phone ? 24 : 48, dof: Number(blur.value), focus: f ?? controls.target.distanceTo(cam.position), progress: p => { press.textContent = `${Math.round(p * 100)}%` } }); cam.quaternion.copy(q)
      const blob = await toBlob(px, width, height, 'image/png'), url = URL.createObjectURL(blob), name = `${bundle.room.name.replace(/[\\/:*?"<>|]/g, '_')}-by-${bundle.muse.name.replace(/[\\/:*?"<>|]/g, '_')}.png`, save = el('a', { className: 'tool main', href: url, download: name, style: 'text-decoration:none' }, 'PNGを保存'), close = el('button', { className: 'tool', type: 'button' }, 'もう一枚撮る'), done = el('button', { className: 'tool', type: 'button' }, '部屋に戻る'), actions = el('div', {}, save, close, done), result = el('div', { className: 'result', role: 'dialog', 'aria-label': '撮れた写真' }, el('img', { src: url, alt: '撮れた写真' }), actions), shared = new File([blob], name, { type: 'image/png' })
      if (navigator.canShare?.({ files: [shared] }) && phone) { const b = el('button', { className: 'tool', type: 'button' }, '共有'); b.onclick = () => { void navigator.share({ files: [shared], title: bundle.room.name, url: location.href }).catch(() => {}) }; actions.insertBefore(b, close) }
      const end = (stay: boolean) => { result.remove(); URL.revokeObjectURL(url); if (!stay) photoMode(false) }; close.onclick = () => end(true); done.onclick = () => end(false); root.append(result); save.focus()
    } catch (e) { console.error(e); say('撮影できませんでした。もう一度お試しください') } finally { cam.fov = full; cam.updateProjectionMatrix(); press.textContent = '撮る'; press.disabled = quit.disabled = false; taking = false; dirty = 3 }
  }
  addEventListener('keydown', e => { if (e.key !== 'Escape') return; const r = root.querySelector('.result'); if (r) (r.querySelector('button:last-child') as HTMLButtonElement).click(); else if (!finder.hidden && !taking) photoMode(false); else if (!panel.hidden) look.click() })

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
