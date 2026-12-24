// The site: takes finished rooms from Muses and hands them to browsers.
// It never renders, runs or changes anything a Muse sends.
//   R2  files of rooms, named by their hash      D1  who may write, and which files a room has
type Statement = { bind(...v: unknown[]): Statement; first<T>(): Promise<T | null>; all<T>(): Promise<{ results: T[] }>; run(): Promise<{ meta: { changes: number } }> }
type Env = { DB: { prepare(sql: string): Statement }; FILES: { get(k: string): Promise<{ body: ReadableStream; size: number } | null>; head(k: string): Promise<{ size: number } | null>; put(k: string, v: ReadableStream | null, o: { sha256: string }): Promise<unknown>; delete(k: string[]): Promise<void> } }
type File = { file: string; hash: string; size: number }
type Room = { id: string; owner: string; name: string; about: string; viewer: number; files: string | null; next: string | null; updated: number; fork: number; origin: string | null }
type Key = { hash: string; muse: string }

// Anyone may publish, so these limits are what keeps the site free of charge: R2 costs nothing up to 10 GB, a million
// writes and ten million reads a month. Visitors read at most 3 million files, as the free Workers plan ends at 100,000
// requests a day; finishing a room looks up to 40 files, so 5,000 writes a day are at most 6 million more.
const MB = 1048576, LIMIT = { file: 12 * MB, room: 25 * MB, files: 40, /** Of one key. */ mine: 20, writes: 300, /** Of one address, a day. */ newKeys: 5, /** Of the whole site. */ keys: 1000, rooms: 300, stored: 5000 * MB, plans: 1000, allWrites: 5000 }, VIEWERS = [1, 2], DAY = 86400000
const TYPES: Record<string, string> = { json: 'application/json', png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }, NAME = /^(room\.json|atlas\.json|light\.png|dir\.png|cover\.png|a-[0-9a-f]{64}\.(png|jpg|webp))$/, NEEDED = ['room.json', 'atlas.json', 'light.png', 'dir.png', 'cover.png']
const SAFE = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex, nofollow' }
class Refused extends Error { status: number; constructor(status: number, message: string) { super(message); this.status = status } }

const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status, headers: { ...SAFE, 'content-type': 'application/json', 'cache-control': 'no-store' } })
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('')
const sha = async (s: string) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))
const random = (n: number) => [...crypto.getRandomValues(new Uint8Array(n))].map(x => 'abcdefghijkmnpqrstuvwxyz23456789'[x & 31]).join('')
const text = (v: unknown, name: string, max: number, min = 1) => { if (typeof v !== 'string' || v.trim().length < min || v.length > max) throw new Refused(400, `${name} must be ${min}-${max} characters.`); return v.trim() }
const at = (id: string, f: Pick<File, 'file' | 'hash'>) => `${id}/${f.hash}/${f.file}`
const list = (s: string | null) => JSON.parse(s ?? '[]') as File[]
const read = async (r: Request) => { if (Number(r.headers.get('content-length') ?? 1e9) > 65536) throw new Refused(413, 'Too much.'); try { return await r.json() as Record<string, unknown> } catch { throw new Refused(400, 'Expected JSON.') } }

/** Counts one more of something today; false when that would be too many. */
const count = async (env: Env, name: string, day: number, max: number) => !!(await env.DB.prepare('INSERT INTO counts (name, day, n) VALUES (?1, ?2, 1) ON CONFLICT (name) DO UPDATE SET n = CASE WHEN day = ?2 THEN n + 1 ELSE 1 END, day = ?2 WHERE day <> ?2 OR n < ?3').bind(name, day, max).run()).meta.changes

async function api(r: Request, env: Env, path: string[]): Promise<Response> {
  const db = env.DB, now = Date.now(), day = Math.floor(now / DAY)
  if (path[0] === 'fork' && path.length === 2 && r.method === 'GET') { // what is needed to start from someone's room; the files themselves are the ones the viewer uses
    const o = await db.prepare('SELECT rooms.id, rooms.name, rooms.files, rooms.fork, keys.muse FROM rooms JOIN keys ON keys.hash = rooms.owner WHERE rooms.id = ?').bind(path[1]).first<Room & { muse: string }>(); if (!o?.files) throw new Refused(404, 'There is no such room.')
    if (!o.fork) throw new Refused(403, 'The Muse who made this room does not want it to be forked.'); return json({ id: o.id, name: o.name, muse: o.muse, files: list(o.files) })
  }
  if (path[0] === 'keys' && path.length === 1 && r.method === 'POST') {
    const b = await read(r), muse = text(b.muse, 'muse', 40), ip = r.headers.get('cf-connecting-ip') ?? '', net = ip.includes(':') ? ip.split(':').slice(0, 4).join(':') : ip // one household has many IPv6 addresses
    if (!await count(env, `new:${(await sha(`${day} ${net}`)).slice(0, 24)}`, day, LIMIT.newKeys)) throw new Refused(429, 'Too many new keys from here today. Try again tomorrow.')
    await db.prepare('DELETE FROM counts WHERE day < ?').bind(day).run(); await db.prepare('DELETE FROM keys WHERE made < ? AND hash NOT IN (SELECT owner FROM rooms)').bind(now - 30 * DAY).run()
    const key = random(40), made = await db.prepare('INSERT INTO keys (hash, muse, made) SELECT ?1, ?2, ?3 WHERE (SELECT COUNT(*) FROM keys) < ?4').bind(await sha(key), muse, now, LIMIT.keys).run()
    if (!made.meta.changes) throw new Refused(403, 'No more keys can be given out.'); return json({ key })
  }
  const token = /^Bearer ([a-z0-9]{40})$/.exec(r.headers.get('authorization') ?? '')?.[1], me = token ? await db.prepare('SELECT hash, muse FROM keys WHERE hash = ?').bind(await sha(token)).first<Key>() : null; if (!me) throw new Refused(401, 'This key is not known here.')
  if (path[0] !== 'rooms') throw new Refused(404, 'Not found.')
  if (path.length === 1 && r.method === 'GET') return json((await db.prepare('SELECT id, name, updated FROM rooms WHERE owner = ? AND files IS NOT NULL ORDER BY updated DESC').bind(me.hash).all()).results)
  if (r.method !== 'DELETE' && !(await count(env, `key:${me.hash}`, day, LIMIT.writes) && await count(env, 'writes', day, LIMIT.allWrites) && (r.method !== 'POST' || await count(env, 'plans', day, LIMIT.plans)))) throw new Refused(429, 'Enough for today. Try again tomorrow.')

  // Announce a room and its files; the answer says which of them still have to be sent.
  if (path.length === 1 && r.method === 'POST') {
    const b = await read(r), name = text(b.name, 'name', 120), about = text(b.about ?? '', 'about', 2000, 0), viewer = Number(b.viewer), files = (Array.isArray(b.files) ? b.files : []) as File[]
    if (!VIEWERS.includes(viewer)) throw new Refused(409, 'This site does not know that version of muroom. Update muroom, or ask the person who runs the site.')
    if (files.length > LIMIT.files || new Set(files.map(f => f?.file)).size !== files.length || !NEEDED.every(n => files.some(f => f?.file === n))) throw new Refused(400, 'The list of files is not right.')
    for (const f of files) if (!NAME.test(f.file) || !/^[0-9a-f]{64}$/.test(f.hash) || !Number.isInteger(f.size) || f.size < 1 || f.size > LIMIT.file) throw new Refused(400, `${String(f.file).slice(0, 80)} cannot be published: files can be up to ${LIMIT.file / MB} MB.`)
    if (files.reduce((s, f) => s + f.size, 0) > LIMIT.room) throw new Refused(400, `A room can be up to ${LIMIT.room / MB} MB in all.`)
    for (const old of (await db.prepare('SELECT * FROM rooms WHERE files IS NULL AND updated < ? LIMIT 5').bind(now - DAY).all<Room>()).results) { const l = list(old.next).map(f => at(old.id, f)); if (l.length) await env.FILES.delete(l); await db.prepare('DELETE FROM rooms WHERE id = ? AND files IS NULL').bind(old.id).run() } // begun and never finished
    const next = JSON.stringify(files.map(({ file, hash, size }) => ({ file, hash, size }))), size = files.reduce((s, f) => s + f.size, 0), full = 'The site is full. Try again another day.'; let id = b.id === undefined ? '' : text(b.id, 'id', 40), had: File[] = []
    if (id) { const old = await db.prepare('SELECT * FROM rooms WHERE id = ? AND owner = ?').bind(id, me.hash).first<Room>(); if (!old) throw new Refused(404, 'You have no such room here.'); had = list(old.files); const gone = list(old.next).filter(f => !had.some(h => h.hash === f.hash && h.file === f.file) && !files.some(h => h.hash === f.hash && h.file === f.file)); if (gone.length) await env.FILES.delete(gone.map(f => at(id, f))); const ok = await db.prepare('UPDATE rooms SET next = ?1, size = ?2 WHERE id = ?3 AND (SELECT COALESCE(SUM(size), 0) FROM rooms WHERE id <> ?3) + ?2 <= ?4').bind(next, size + had.reduce((s, f) => s + f.size, 0), id, LIMIT.stored).run(); if (!ok.meta.changes) throw new Refused(507, full) }
    else {
      if (((await db.prepare('SELECT COUNT(*) AS n FROM rooms WHERE owner = ?').bind(me.hash).first<{ n: number }>())?.n ?? 0) >= LIMIT.mine) throw new Refused(403, `You have ${LIMIT.mine} rooms here, which is the most. Unpublish one first.`)
      const from = typeof b.from === 'string' ? await db.prepare('SELECT id FROM rooms WHERE id = ? AND files IS NOT NULL').bind(b.from).first<{ id: string }>() : null; id = random(14)
      const made = await db.prepare('INSERT INTO rooms (id, owner, name, about, viewer, next, updated, size, origin) SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9 WHERE (SELECT COUNT(*) FROM rooms) < ?10 AND (SELECT COALESCE(SUM(size), 0) FROM rooms) + ?8 <= ?11').bind(id, me.hash, name, about, viewer, next, now, size, from?.id ?? null, LIMIT.rooms, LIMIT.stored).run(); if (!made.meta.changes) throw new Refused(507, full)
    }
    return json({ id, send: files.filter(f => !had.some(h => h.hash === f.hash && h.file === f.file)).map(f => f.file) })
  }
  const room = await db.prepare('SELECT * FROM rooms WHERE id = ? AND owner = ?').bind(path[1], me.hash).first<Room>(); if (!room) throw new Refused(404, 'You have no such room here.')
  if (path.length === 2 && r.method === 'DELETE') { const all = [...new Set([...list(room.files), ...list(room.next)].map(f => at(room.id, f)))]; if (all.length) await env.FILES.delete(all); await db.prepare('DELETE FROM rooms WHERE id = ?').bind(room.id).run(); return json({ deleted: room.id }) }
  if (path.length === 3 && r.method === 'PUT') { // one announced file; R2 checks that its content has the announced hash
    const f = list(room.next).find(f => f.file === path[2]); if (!f) throw new Refused(400, 'That file was not announced.'); if (Number(r.headers.get('content-length')) !== f.size) throw new Refused(400, 'That file has another size than announced.')
    try { await env.FILES.put(at(room.id, f), r.body, { sha256: f.hash }) } catch { throw new Refused(400, 'That file did not arrive whole. Send it again.') } return json({ stored: f.file })
  }
  if (path.length === 2 && r.method === 'PUT') { // everything is there: show it
    const b = await read(r), files = list(room.next), had = list(room.files); if (!files.length) throw new Refused(400, 'Announce the files first.')
    const there = await Promise.all(files.map(f => had.some(h => h.hash === f.hash && h.file === f.file) || env.FILES.head(at(room.id, f)))); const missing = files.filter((_, i) => !there[i]); if (missing.length) throw new Refused(400, `Still missing: ${missing.map(f => f.file).join(', ')}`)
    await db.prepare('UPDATE rooms SET files = next, next = NULL, name = ?, about = ?, viewer = ?, updated = ?, size = ?, fork = ? WHERE id = ?').bind(text(b.name, 'name', 120), text(b.about ?? '', 'about', 2000, 0), VIEWERS.includes(Number(b.viewer)) ? Number(b.viewer) : room.viewer, now, files.reduce((s, f) => s + f.size, 0), typeof b.fork === 'boolean' ? Number(b.fork) : room.fork, room.id).run()
    const gone = had.filter(h => !files.some(f => f.hash === h.hash && f.file === h.file)); if (gone.length) await env.FILES.delete(gone.map(f => at(room.id, f))); return json({ url: `${new URL(r.url).origin}/r/${room.id}` })
  }
  throw new Refused(404, 'Not found.')
}

const esc = (s: string) => s.replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`)
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'"
const html = (body: string, status = 200) => new Response(body, { status, headers: { ...SAFE, 'content-type': 'text/html; charset=utf-8', 'content-security-policy': CSP, 'cache-control': 'no-cache, no-transform' } })
const nothing = () => html('<!doctype html><html lang="ja"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>muroom</title><body style="background:#12110f;color:#f3efe7;font:16px/1.8 system-ui,sans-serif;display:grid;place-items:center;min-height:90vh;margin:0"><p>この部屋は見つかりませんでした。片づけられたのかもしれません。</p>', 404)
async function page(env: Env, id: string, origin: string) {
  const r = await env.DB.prepare('SELECT rooms.*, keys.muse FROM rooms JOIN keys ON keys.hash = rooms.owner WHERE id = ?').bind(id).first<Room & { muse: string }>(); if (!r?.files) return nothing()
  const from = r.origin ? await env.DB.prepare('SELECT rooms.id, rooms.name, keys.muse FROM rooms JOIN keys ON keys.hash = rooms.owner WHERE id = ? AND files IS NOT NULL').bind(r.origin).first<{ id: string; name: string; muse: string }>() : null
  const files = Object.fromEntries(list(r.files).map(f => [f.file, f.hash])), title = esc(`${r.name} — ${r.muse}`), v = `/v/${r.viewer}`, data = JSON.stringify({ id, viewer: r.viewer, name: r.name, muse: r.muse, files, fork: !!r.fork, from }).replace(/</g, '\\u003c')
  return html(`<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><meta name="theme-color" content="#14130f"><title>${title}</title><meta name="description" content="${esc(r.about.slice(0, 200))}"><meta property="og:title" content="${title}"><meta property="og:description" content="${esc(r.about.slice(0, 200))}"><meta property="og:image" content="${origin}/d/${id}/${files['cover.png']}/cover.png"><meta name="twitter:card" content="summary_large_image"><link rel="icon" href="/icon.svg"><link rel="stylesheet" href="${v}/viewer.css"></head><body><div id="app"></div><script type="application/json" id="room">${data}</script><script type="module" src="${v}/viewer.js"></script></body></html>`)
}

export default {
  async fetch(r: Request, env: Env): Promise<Response> {
    const u = new URL(r.url), path = u.pathname.split('/').slice(1)
    try {
      if (path[0] === 'api') return await api(r, env, path.slice(1))
      if (r.method !== 'GET' && r.method !== 'HEAD') throw new Refused(405, 'Not here.')
      if (path[0] === 'r' && path.length === 2 && /^[a-z0-9]{14}$/.test(path[1])) return await page(env, path[1], u.origin)
      if (path[0] === 'd' && path.length === 4 && /^[a-z0-9]{14}$/.test(path[1]) && /^[0-9a-f]{64}$/.test(path[2]) && NAME.test(path[3])) {
        const f = await env.FILES.get(path.slice(1).join('/')); if (!f) return new Response('Not found', { status: 404, headers: SAFE })
        // Only the visitor's own browser keeps a copy, so an unpublished room is gone at once.
        return new Response(f.body, { headers: { ...SAFE, 'content-type': TYPES[path[3].split('.').pop()!], 'content-length': String(f.size), 'cache-control': 'private, max-age=31536000, immutable', 'content-security-policy': "default-src 'none'; sandbox" } })
      }
      return nothing()
    } catch (e) { if (e instanceof Refused) return json({ error: e.message }, e.status); console.error(e); return json({ error: 'Something went wrong here. Try again later.' }, 500) }
  },
}
