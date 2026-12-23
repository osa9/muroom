import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { inflateSync } from 'node:zlib'

const home = mkdtempSync(join(tmpdir(), 'muse-room-')); after(() => rmSync(home, { recursive: true, force: true }))
const run = (...args: string[]) => { const r = spawnSync(process.execPath, [new URL('../src/cli.ts', import.meta.url).pathname, ...args], { encoding: 'utf8', env: { ...process.env, MUSE_ROOM_HOME: home } }); return { code: r.status, out: r.stdout.trim(), err: r.stderr.trim() } }
const ok = (...args: string[]) => { const r = run(...args); assert.equal(r.code, 0, r.err); return JSON.parse(r.out) }
const no = (pattern: RegExp, ...args: string[]) => { const r = run(...args); assert.equal(r.code, 1); assert.match(r.err, pattern); assert.doesNotMatch(r.err, /\n\s+at /, 'no stack traces for mistakes') }
/** Average colour of an area (0..1) of an unfiltered-again PNG. */
function look(file: string) {
  const b = readFileSync(file), w = b.readUInt32BE(16), h = b.readUInt32BE(20); let at = 8; const parts: Buffer[] = []; while (at < b.length) { const n = b.readUInt32BE(at); if (b.toString('latin1', at + 4, at + 8) === 'IDAT') parts.push(b.subarray(at + 8, at + 8 + n)); at += n + 12 }
  const raw = inflateSync(Buffer.concat(parts)), px = new Uint8Array(w * h * 3), s = w * 3; for (let y = 0; y < h; y++) for (let i = 0; i < s; i++) { assert.equal(raw[y * (s + 1)], 4); const a = i > 2 ? px[y * s + i - 3] : 0, u = y ? px[(y - 1) * s + i] : 0, c = i > 2 && y ? px[(y - 1) * s + i - 3] : 0, p = a + u - c, A = Math.abs(p - a), U = Math.abs(p - u), C = Math.abs(p - c); px[y * s + i] = raw[y * (s + 1) + 1 + i] + (A <= U && A <= C ? a : U <= C ? u : c) }
  return { w, h, at: (x0: number, y0: number, x1: number, y1: number) => { const c = [0, 0, 0]; let n = 0; for (let y = Math.floor(y0 * h); y < y1 * h; y++) for (let x = Math.floor(x0 * w); x < x1 * w; x++) { for (let k = 0; k < 3; k++) c[k] += px[(y * w + x) * 3 + k]; n++ } return c.map(v => v / n) } }
}

test('the renderer can reach nothing but its own memory, and only publishing uses a network', () => {
  const uses = (f: string) => WebAssembly.Module.imports(new WebAssembly.Module(readFileSync(new URL(`../src/render/${f}`, import.meta.url)))).map(i => `${i.module}.${i.name}:${i.kind}`)
  assert.deepEqual(uses('engine.wasm'), ['env.memory:memory']); assert.deepEqual(uses('svg.wasm'), [])
  const code = Object.fromEntries(readdirSync(new URL('../src', import.meta.url), { recursive: true, encoding: 'utf8' }).filter(f => f.endsWith('.ts')).map(f => [f, readFileSync(new URL('../src/' + f, import.meta.url), 'utf8')])), online = /['"](node:)?(net|http|https|http2|tls|dgram|dns)(\/promises)?['"]|\bfetch\b|WebSocket|EventSource/
  assert.deepEqual(Object.keys(code).filter(f => online.test(code[f])), ['publish.ts'], 'only publishing uses a network'); assert.deepEqual(Object.keys(code).filter(f => /['"][^'"]*publish\.ts['"]/.test(code[f])), ['cli.ts']); assert.doesNotMatch(code['cli.ts'], /from '\.\/publish\.ts'/, 'and it is loaded only by its own commands')
})
test('rooms: create, edit by id, copy, delete', () => {
  ok('new', 'den', '{"name":"Den","layout":{"width":4}}'); no(/already is a room/, 'new', 'den'); no(/3-48 characters/, 'new', '../x'); no(/not valid JSON/, 'edit', 'den', '{oops')
  assert.equal(ok('edit', 'den', '{"layout":{"walls":{"north":{"material":"builtin:brick"}}}}').revision, 2); const walls = ok('show', 'den', 'layout').layout.walls; assert.deepEqual(walls.map((w: { id: string }) => w.id), ['north', 'west']); assert.equal(walls[0].material, 'builtin:brick')
  no(/does not exist/, 'edit', 'den', '{"layout":{"floor":{"material":"nope"}}}'); assert.equal(ok('show', 'den').revision, 2, 'a refused edit changes nothing')
  ok('copy', 'den', 'den-2'); no(/--yes/, 'delete', 'den-2'); ok('delete', 'den-2', '--yes'); assert.deepEqual(ok('rooms').map((r: { id: string }) => r.id), ['den'])
})
test('ideas: every throw of the dice can be built, and they differ', () => {
  const list = run('ideas', '10').out.split('\n').map(l => JSON.parse(l)); assert.equal(list.length, 10); assert.ok(new Set(list.map(i => i.place + i.shape + i.light)).size > 5); for (const [i, l] of list.slice(0, 5).entries()) ok('new', `idea-${i}`, JSON.stringify(l.start)); for (let i = 0; i < 5; i++) ok('delete', `idea-${i}`, '--yes')
})
test('catalogue: find, copy, save, patch and remove', () => {
  assert.ok(ok('catalog', 'objects').objects.length > 40); assert.ok(ok('catalog', '--find', 'lamp').objects.length >= 3); assert.ok(ok('catalog', '--find', 'muse').objects.some((o: { id: string }) => o.id === 'builtin:muse_plush')); assert.equal(ok('catalog', '--find', 'octopus').objects.length, 0); assert.ok(ok('catalog', 'show', 'object', 'builtin:octopus').layers.length, 'rooms that already use it still open'); const desk = ok('catalog', 'show', 'object', 'builtin:desk'); assert.ok(desk.layers.length)
  ok('save', JSON.stringify({ materials: { rust: { color: '#a04020' } }, objects: { crate: { layers: [{ id: 'box', type: 'mesh', geometry: { type: 'box', size: [0.4, 0.4, 0.4] }, position: [0, 0.2, 0], material: 'rust' }] } } }))
  assert.deepEqual(ok('catalog', 'objects', '--mine').objects.map((o: { id: string }) => o.id), ['crate']); no(/Nothing was saved/, 'save', '{"objects":{"bad":{"layers":[]}}}'); no(/Still in use/, 'remove', 'material', 'rust'); no(/expected textures/, 'save', '{"rooms":{}}')
  assert.equal(ok('save', '--patch', '{"objects":{"crate":{"name":"Crate"}}}').saved[0].size[1], 0.4); no(/Only PNG/, 'image', new URL('../package.json', import.meta.url).pathname)
})
test('placing: things land on what is below, mistakes are reported', () => {
  const r = ok('place', 'den', '[{"id":"desk","object":"builtin:desk","position":[0,0,-1]},{"id":"mug","object":"builtin:mug","position":[0.2,2,-1],"drop":true}]'); assert.deepEqual(r.problems, []); assert.ok(Math.abs(r.placed[1].min[1] - 0.74) < 0.03, 'the mug stands on the desk')
  assert.match(ok('place', 'den', '[{"id":"ghost","object":"crate","position":[0,1.5,1]}]').problems.join(), /floats/); assert.equal(ok('place', 'den', '--remove', 'ghost').count, 2); assert.deepEqual(ok('check', 'den').problems, []); no(/needs an object/, 'place', 'den', '[{"id":"new"}]')
})
test('photos show the room: colours, a drawing, and light from a lamp', () => {
  ok('save', JSON.stringify({ textures: { flag: { layers: [{ type: 'svg', svg: "<svg viewBox='0 0 2 1'><rect width='1' height='1' fill='#ff0000'/><rect x='1' width='1' height='1' fill='#0000ff'/></svg>" }] } }, objects: { board: { layers: [{ id: 'b', type: 'mesh', geometry: { type: 'box', size: [2, 1, 0.02], bevel: 0 }, material: { texture: 'flag', mapping: 'fit', roughness: 1 } }] } } }))
  ok('new', 'lab', JSON.stringify({ environment: { preset: 'void' }, render: { grain: 0, vignette: 0, bloom: 0 }, lights: [{ id: 'l', kind: 'area', position: [0, 1, 3], target: [0, 1, 0], intensity: 6, size: [1, 1] }], cameras: [{ id: 'front', position: [0, 1, 2.6], target: [0, 1, 0], fov: 22 }], placements: [{ id: 'b', object: 'board', position: [0, 1, 0] }] }))
  const p = ok('photo', 'lab', '--size', '160x80'), i = look(p.photo), left = i.at(0.1, 0.3, 0.4, 0.7), right = i.at(0.6, 0.3, 0.9, 0.7); assert.deepEqual([i.w, i.h], [160, 80]); assert.ok(left[0] > left[2] * 2, `red on the left: ${left}`); assert.ok(right[2] > right[0] * 2, `blue on the right: ${right}`)
  ok('edit', 'lab', '{"lights":{"l":null},"render":{"ambient":0}}'); const dark = ok('photo', 'lab', '--size', '160x80', '--out', join(home, 'dark.png')); assert.ok(dark.meanBrightness < p.meanBrightness * 0.2, 'without the lamp it is dark')
  const corner = [0, 0, 0.04, 0.08] as const; ok('edit', 'lab', '{"render":{"whiteEdges":0.4}}')
  const faded = look(ok('photo', 'lab', '--size', '160x80', '--soft', '0.5', '--out', join(home, 'faded.png')).photo).at(...corner), off = look(ok('photo', 'lab', '--size', '160x80', '--white-edges', '0', '--out', join(home, 'off.png')).photo).at(...corner)
  assert.ok(Math.min(...faded) > 200, `white corner: ${faded}`); assert.ok(Math.max(...off) < 60, `the option wins over the room: ${off}`); no(/--soft/, 'photo', 'lab', '--soft', '2'); no(/draft, normal, final/, 'photo', 'lab', '--quality', 'best')
  no(/--size/, 'photo', 'lab', '--size', '9x9'); no(/This room has: front/, 'photo', 'lab', '--camera', 'x'); assert.deepEqual(readdirSync(join(home, '.work')), [], 'no leftovers')
})
test('previews and the guide', () => { const p = ok('preview', 'object', 'builtin:mug'); assert.equal(look(p.preview).w, 960); const g = run('guide', 'photos'); assert.equal(g.code, 0); assert.match(g.out, /node src\/cli\.ts photo/); for (const word of ['apiKey', 'capture_room', 'save_assets', 'update_room']) for (const t of ['start', 'room', 'camera', 'lighting', 'textures', 'layers', 'animation', 'library']) assert.ok(!run('guide', t).out.includes(word), `${t} mentions ${word}`) })
