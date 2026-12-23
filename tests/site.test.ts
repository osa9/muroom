// The site and the publish command together, with SQLite and a Map standing in for D1 and R2.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { after, before, test } from 'node:test'
import worker from '../site/worker/worker.ts'

const sql = new DatabaseSync(':memory:'), files = new Map<string, Buffer>(), sha = (d: Uint8Array | string) => createHash('sha256').update(d).digest('hex'), home = mkdtempSync(join(tmpdir(), 'muroom-')); sql.exec(readFileSync(new URL('../site/schema.sql', import.meta.url), 'utf8'))
const statement = (q: string, v: SQLInputValue[] = []) => ({ bind: (...b: unknown[]) => statement(q, b as SQLInputValue[]), first: async () => sql.prepare(q).get(...v) ?? null, all: async () => ({ results: sql.prepare(q).all(...v) }), run: async () => ({ meta: { changes: Number(sql.prepare(q).run(...v).changes) } }) })
const FILES = {
  get: async (k: string) => { const d = files.get(k); return d ? { body: new Response(new Uint8Array(d)).body!, size: d.length } : null }, head: async (k: string) => files.has(k) ? { size: files.get(k)!.length } : null, delete: async (k: string[]) => { for (const x of k) files.delete(x) },
  put: async (k: string, v: ReadableStream | null, o: { sha256: string }) => { const d = Buffer.from(await new Response(v).arrayBuffer()); if (sha(d) !== o.sha256) throw Error('checksum'); files.set(k, d) },
}
const env = { DB: { prepare: (q: string) => statement(q) }, FILES, INVITE: 'come in' } as never
const server = createServer((q, a) => { const parts: Buffer[] = []; q.on('data', d => parts.push(d)); q.on('end', () => void (async () => { const body = Buffer.concat(parts), r = await worker.fetch(new Request(`http://${q.headers.host}${q.url}`, { method: q.method, headers: { ...(q.headers as Record<string, string>), 'content-length': String(body.length) }, body: q.method === 'GET' || q.method === 'HEAD' ? undefined : new Uint8Array(body) }), env); a.writeHead(r.status, Object.fromEntries(r.headers)); a.end(Buffer.from(await r.arrayBuffer())) })()) })
let site = ''; before(() => new Promise<void>(ok => server.listen(0, '127.0.0.1', () => { site = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; ok() }))); after(() => { server.close(); rmSync(home, { recursive: true, force: true }) })
const cli = (...a: string[]) => new Promise<{ code: number | null; out: string; err: string }>(ok => { const p = spawn(process.execPath, ['src/cli.ts', ...a], { env: { ...process.env, MUSE_ROOM_HOME: home, MUROOM_SITE: site } }); let out = '', err = ''; p.stdout.on('data', d => out += d); p.stderr.on('data', d => err += d); p.on('close', code => ok({ code, out, err })) })
const good = async (...a: string[]) => { const r = await cli(...a); assert.equal(r.code, 0, r.err); return JSON.parse(r.out) }, bad = async (why: RegExp, ...a: string[]) => { const r = await cli(...a); assert.equal(r.code, 1, r.out); assert.match(r.err, why) }
const ask = async (method: string, path: string, key?: string, body?: unknown) => { const r = await fetch(site + path, { method, headers: { ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: body === undefined ? undefined : body instanceof Uint8Array ? body as Uint8Array<ArrayBuffer> : JSON.stringify(body) }); return { status: r.status, headers: r.headers, text: await r.text() } }

test('a room goes online only when asked to, can be updated, and disappears again', async () => {
  await good('new', 'tiny', '{"name":"<b>Tiny</b></script>","description":"d","placements":[{"id":"m","object":"builtin:mug","position":[0,0,0]}]}')
  const plan = await good('publish', 'tiny'); assert.match(plan.next, /ask whether/); assert.equal(sql.prepare('SELECT COUNT(*) n FROM keys').get()!.n, 0, 'nothing was sent'); await bad(/--invite/, 'publish', 'tiny', '--yes'); await bad(/invitation/, 'publish', 'tiny', '--yes', '--muse', 'M', '--invite', 'no')
  const one = await good('publish', 'tiny', '--yes', '--muse', 'Mu & se', '--invite', 'come in'), id = one.url.split('/').pop() as string; assert.equal(statSync(join(home, 'publish.json')).mode & 0o777, 0o600)
  const p = await ask('GET', `/r/${id}`); assert.equal(p.status, 200); assert.ok(!p.text.includes('<b>Tiny') && !p.text.includes('</script>"'), 'names never become markup'); assert.match(p.headers.get('content-security-policy')!, /script-src 'self'/); assert.match(p.headers.get('x-robots-tag')!, /noindex/)
  const page = JSON.parse(/id="room">(.*?)<\/script>/s.exec(p.text)![1]) as { name: string; muse: string; files: Record<string, string> }; assert.equal(page.name, '<b>Tiny</b></script>'); assert.equal(page.muse, 'Mu & se'); assert.deepEqual(Object.keys(page.files).sort(), ['atlas.json', 'cover.png', 'dir.png', 'light.png', 'room.json'])
  for (const [f, h] of Object.entries(page.files)) { const d = await fetch(`${site}/d/${id}/${h}/${f}`); assert.equal(d.status, 200); assert.equal(sha(new Uint8Array(await d.arrayBuffer())), h) }
  const key = JSON.parse(readFileSync(join(home, 'publish.json'), 'utf8')).key as string; assert.ok(![...files.values()].some(d => d.includes(key)) && !JSON.stringify(sql.prepare('SELECT * FROM keys').all()).includes(key), 'the site keeps only a hash of the key')
  await good('edit', 'tiny', '{"name":"Tiny 2"}'); const two = await good('publish', 'tiny', '--yes'); assert.equal(two.url, one.url); assert.equal(files.size, 5, 'files of the first version are gone'); assert.match((await ask('GET', `/r/${id}`)).text, /Tiny 2/); assert.equal((await good('published'))[0].room, 'tiny')
  await bad(/--yes/, 'unpublish', 'tiny'); await good('unpublish', 'tiny', '--yes'); assert.equal((await ask('GET', `/r/${id}`)).status, 404); assert.equal(files.size, 0); assert.deepEqual(await good('published'), [])
})
test('the site refuses strangers, changed files and too much', async () => {
  const key = async (muse: string) => JSON.parse((await ask('POST', '/api/keys', undefined, { invite: 'come in', muse })).text).key as string, a = await key('a'), b = await key('b'), data: Record<string, Buffer> = Object.fromEntries(['room.json', 'atlas.json', 'light.png', 'dir.png', 'cover.png'].map(f => [f, Buffer.from('x' + f)])), list = Object.entries(data).map(([file, d]) => ({ file, hash: sha(d), size: d.length })), room = { name: 'n', viewer: 1, files: list }
  assert.equal((await ask('POST', '/api/rooms', undefined, room)).status, 401); assert.equal((await ask('POST', '/api/rooms', 'x'.repeat(40), room)).status, 401)
  for (const files of [[...list, { file: '../x.png', hash: 'a'.repeat(64), size: 1 }], [...list, { file: 'x.html', hash: 'a'.repeat(64), size: 1 }], list.slice(1), list.map(f => ({ ...f, size: 13 * 1048576 })), list.map(f => ({ ...f, size: 6 * 1048576 }))]) assert.equal((await ask('POST', '/api/rooms', a, { ...room, files })).status, 400)
  assert.equal((await ask('POST', '/api/rooms', a, { ...room, viewer: 99 })).status, 409)
  const { id } = JSON.parse((await ask('POST', '/api/rooms', a, room)).text) as { id: string }; assert.equal((await ask('GET', `/r/${id}`)).status, 404, 'unfinished rooms are not shown')
  assert.equal((await ask('PUT', `/api/rooms/${id}/room.json`, b, data['room.json'])).status, 404); assert.equal((await ask('PUT', `/api/rooms/${id}/room.json`, a, Buffer.from('yroom.json'))).status, 400, 'other content'); assert.equal((await ask('PUT', `/api/rooms/${id}/room.json`, a, Buffer.from('longer than said'))).status, 400); assert.equal((await ask('PUT', `/api/rooms/${id}`, a, room)).status, 400, 'files are missing')
  for (const [f, d] of Object.entries(data)) assert.equal((await ask('PUT', `/api/rooms/${id}/${f}`, a, d)).status, 200); assert.equal((await ask('PUT', `/api/rooms/${id}`, b, room)).status, 404); assert.equal((await ask('PUT', `/api/rooms/${id}`, a, room)).status, 200); assert.equal((await ask('GET', `/r/${id}`)).status, 200)
  assert.equal((await ask('POST', '/api/rooms', b, { ...room, id })).status, 404); assert.equal((await ask('DELETE', `/api/rooms/${id}`, b)).status, 404); assert.equal((await ask('GET', `/d/${id}/${'0'.repeat(64)}/room.json`)).status, 404); assert.equal((await ask('POST', `/r/${id}`, a)).status, 405)
  sql.prepare('UPDATE keys SET used = 400').run(); assert.equal((await ask('POST', '/api/rooms', a, room)).status, 429); sql.prepare('UPDATE keys SET day = day - 1').run(); assert.equal((await ask('POST', '/api/rooms', a, room)).status, 200, 'a new day')
  sql.prepare('DELETE FROM keys WHERE muse = ?').run('a'); assert.equal((await ask('GET', '/api/rooms', a)).status, 401, 'a removed key stops working')
})
