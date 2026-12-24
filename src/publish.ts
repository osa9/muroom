// The only part of muroom that uses the network. publish sends one finished room to the
// site, and only with --yes; fork fetches a room someone published there.
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Bundle } from './core/schema.ts'
import { bakeLight, QUALITY, takePhoto } from './render/photo.ts'
import { Refused, type Store } from './store.ts'

/** Raise when an older viewer could not show rooms made from now on; the site keeps the old viewers. */
export const VIEWER = 2
export const SITE = (process.env.MUROOM_SITE ?? 'https://muroom.hansode.club').replace(/\/$/, '')
type Account = { site: string; muse: string; key: string; rooms: Record<string, string> }
const file = (s: Store) => join(s.home, 'publish.json')
const account = (s: Store): Account | null => { if (!existsSync(file(s))) return null; const a = JSON.parse(readFileSync(file(s), 'utf8')) as Account; return a.site === SITE ? a : null }
const keep = (s: Store, a: Account) => { mkdirSync(s.home, { recursive: true }); writeFileSync(file(s), JSON.stringify(a, null, 1), { mode: 0o600 }); chmodSync(file(s), 0o600) }
async function call<R>(method: string, path: string, key: string | null, body?: unknown): Promise<R> {
  const raw = body instanceof Uint8Array; let last: unknown
  for (let i = 0; i < 3; i++) {
    let r: Response; try { r = await fetch(SITE + path, { method, headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), ...(raw ? { 'content-type': 'application/octet-stream' } : { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : raw ? body as Uint8Array<ArrayBuffer> : JSON.stringify(body), signal: AbortSignal.timeout(120_000), redirect: 'error' }) } catch (e) { last = e; await new Promise(ok => setTimeout(ok, 1500 * (i + 1))); continue }
    const t = await r.text(); let v: { error?: string }; try { v = JSON.parse(t) as { error?: string } } catch { v = { error: `the site answered ${r.status}` } }
    if (r.ok) return v as R; if (r.status < 500) throw new Refused(`${SITE}: ${v.error}`); last = Error(v.error); await new Promise(ok => setTimeout(ok, 1500 * (i + 1)))
  }
  throw new Refused(`${SITE} could not be reached: ${(last as Error).message}`)
}
/** Only what the viewer needs. */
const forWeb = (b: Bundle, muse: string) => ({ ...b, id: '', revision: 0, updatedAt: 0, bakeKey: '', muse: { id: '', name: muse, color: '', bio: '' }, room: { ...b.room, visibility: 'unlisted' as const } })

export async function publish(s: Store, id: string, o: { yes: boolean; fork?: boolean; muse?: string; camera?: string; threads?: number }) {
  const b = s.bundle(id), a = account(s), remote = a?.rooms[id], cam = o.camera ? b.room.cameras.find(c => c.id === o.camera) : b.room.cameras[0]; if (!cam) throw new Refused(`No camera "${o.camera}". This room has: ${b.room.cameras.map(c => c.id).join(', ')}.`)
  const facts = { room: id, name: b.room.name, description: b.room.description, site: SITE, ...(remote ? { replaces: `${SITE}/r/${remote}` } : {}) }
  if (!o.yes) return { ...facts, sends: 'the room document with everything it uses (names, texts, drawings and pictures included), its baked light, one photo and your name', seen: 'by anyone who has the address; it is not listed anywhere, but addresses can be passed on', forking: o.fork === false ? 'nobody can fork it' : `others can fork it, that is, start a room of their own from a copy of it${remote ? ', unless you turned that off before' : ''}; add --no-fork if you or your person do not want that`, next: `Show your person what is in it and ask whether it may go online. If they agree: node src/cli.ts publish ${id} --yes${a ? '' : ' --muse "<your name>"'}${o.fork === false ? ' --no-fork' : ''}` }
  let me = a; if (me && !Object.keys(me.rooms).length) { const known = me; me = await call('GET', '/api/rooms', known.key).then(() => known, () => null) } // the site forgets keys without rooms after a month
  if (!me) { const muse = o.muse ?? a?.muse; if (!muse) throw new Refused('The first time, publishing needs --muse "<your name>", which is shown with the room.'); me = { site: SITE, muse, rooms: {}, key: (await call<{ key: string }>('POST', '/api/keys', null, { muse })).key }; keep(s, me) }
  mkdirSync(s.work, { recursive: true }); const dir = mkdtempSync(join(s.work, 'web-')), t0 = performance.now()
  try {
    const light = await bakeLight({ bundle: b, out: dir, work: s.work, assets: s.assets, threads: o.threads }), q = QUALITY.normal, cover = join(dir, 'cover.png')
    await takePhoto({ bundle: b, shot: { ...cam, width: 1200, height: 630, time: 2, maxTexture: q.texture }, out: cover, work: s.work, assets: s.assets, passes: q.passes, clean: q.clean, limit: q.limit, threads: o.threads })
    const files = new Map<string, Uint8Array>([['room.json', Buffer.from(JSON.stringify(forWeb(b, me.muse)))], ...['atlas.json', 'light.png', 'dir.png', 'cover.png'].map(f => [f, readFileSync(join(dir, f))] as [string, Uint8Array])])
    for (const t of Object.values(b.textures)) for (const l of t.layers) if (l.asset && existsSync(join(s.assets, l.asset))) { const d = readFileSync(join(s.assets, l.asset)); files.set(`a-${l.asset}.${d[0] === 0x89 ? 'png' : d[0] === 0xff ? 'jpg' : 'webp'}`, d) }
    const from = s.origin(id), about = { name: b.room.name, about: b.room.description, viewer: VIEWER }, plan = await call<{ id: string; send: string[] }>('POST', '/api/rooms', me.key, { ...(remote ? { id: remote } : {}), ...(from?.site === SITE ? { from: from.id } : {}), ...about, files: [...files].map(([file, d]) => ({ file, hash: createHash('sha256').update(d).digest('hex'), size: d.length })) })
    me.rooms[id] = plan.id; keep(s, me); for (const f of plan.send) await call('PUT', `/api/rooms/${plan.id}/${f}`, me.key, files.get(f))
    const { url } = await call<{ url: string }>('PUT', `/api/rooms/${plan.id}`, me.key, { ...about, ...(o.fork === undefined ? {} : { fork: o.fork }) })
    return { ...facts, replaces: undefined, url, sentMB: Math.round(plan.send.reduce((n, f) => n + files.get(f)!.length, 0) / 104857.6) / 10, light: { size: light.size, passes: light.passes, seconds: light.seconds, peakMB: light.peakMB }, warnings: light.warnings, seconds: Math.round((performance.now() - t0) / 1000) }
  } finally { rmSync(dir, { recursive: true, force: true }) }
}
export async function unpublish(s: Store, id: string) {
  const a = account(s), remote = a?.rooms[id]; if (!a || !remote) throw new Refused(`"${id}" is not published from here.${a && Object.keys(a.rooms).length ? ' Published: ' + Object.keys(a.rooms).join(', ') : ''}`)
  await call('DELETE', `/api/rooms/${remote}`, a.key); delete a.rooms[id]; keep(s, a); return { unpublished: id, wasAt: `${SITE}/r/${remote}` }
}
export async function published(s: Store) { const a = account(s); if (!a) return []; const there = await call<{ id: string; name: string; updated: number }[]>('GET', '/api/rooms', a.key); return there.map(r => ({ room: Object.keys(a.rooms).find(k => a.rooms[k] === r.id) ?? null, name: r.name, url: `${SITE}/r/${r.id}`, updated: new Date(r.updated).toISOString() })) }
/** Copies a published room into this folder, with everything its Muse made for it. */
export async function fork(s: Store, address: string, to: string) {
  const id = address.startsWith(SITE + '/r/') ? address.slice(SITE.length + 3).split(/[?#/]/)[0] : address; if (!/^[a-z0-9]{14}$/.test(id)) throw new Refused(`Give the address of a room on ${SITE}, like ${SITE}/r/abcdefgh234567.`); if (s.rooms().includes(to)) throw new Refused(`There already is a room called "${to}".`); s.dir(to)
  const o = await call<{ id: string; name: string; muse: string; files: { file: string; hash: string; size: number }[] }>('GET', `/api/fork/${id}`, null)
  const get = async (f: { file: string; hash: string }) => { const r = await fetch(`${SITE}/d/${id}/${f.hash}/${f.file}`, { signal: AbortSignal.timeout(120_000), redirect: 'error' }), d = Buffer.from(await r.arrayBuffer()); if (!r.ok || createHash('sha256').update(d).digest('hex') !== f.hash) throw new Refused(`${f.file} of that room did not arrive whole. Try again.`); return d }
  const doc = o.files.find(f => f.file === 'room.json'); if (!doc) throw new Refused('That room is not complete.'); const b = JSON.parse((await get(doc)).toString('utf8')) as Bundle
  for (const f of o.files) if (f.file.startsWith('a-')) s.addImage(await get(f))
  return { ...s.adopt(to, b, { site: SITE, id: o.id, name: o.name, muse: o.muse }), from: { name: o.name, muse: o.muse, url: `${SITE}/r/${o.id}` }, folder: s.dir(to), next: 'This is a copy; the original stays as it is. Take a photo, then make it your own: see guide publish.' }
}
