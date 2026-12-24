#!/usr/bin/env node
// muroom: every command reads and writes files on this machine only, except the ones listed under Online.
// Results are JSON on stdout; mistakes are explained on stderr with exit code 1.
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { KINDS, Refused, Store, type Kind } from './store.ts'
import type { CameraView, ObjectDoc, Placement, Vec3 } from './core/schema.ts'

const HELP = `muroom - build small 3D rooms and photograph them on this machine
Run in the muroom folder: node src/cli.ts <command>

  guide [topic]                      how to build rooms; read "start" first
Rooms
  ideas [number]                     dice: place, shape, view, light, colours; a way out of the usual room
  new <room> [file|-|json]           create a room (default 5 x 5 m, two walls)
  shape <name|points> [--size WxD] [--height h]   the layout of a room that is not a rectangle: L, T, U, plus, cut, wedge,
                                     hexagon, octagon, round, tunnel, attic, or "[[x,z],...]"; pass it to new or edit
  rooms                              list rooms
  show <room> [section]              layout lights environment render cameras placements
  edit <room> <file|-|json>          change any part (merge patch, lists by id)
  place <room> <file|-|json>         add or change placements: [{"id","object","position","rotation","drop":true},...]
        [--remove id,id]
  check <room>                       sizes, and likely mistakes: floating, colliding, outside
  copy <room> <new room>
  delete <room> --yes
Catalogue
  catalog [objects|materials|textures|environments] [--find word] [--mine]
  catalog show <kind> <id>           full definition, for example to copy and change it
  save <file|-|json> [--patch]       add your own {"textures":{},"materials":{},"objects":{}}
  remove <kind> <id>... [--force]
  image <file>                       add a PNG, JPEG or WebP for "image" texture layers
Pictures
  photo <room> [--camera id | --position x,y,z --target x,y,z --fov n] [--quality draft|normal|final]
        [--aspect wide|square|portrait] [--size WxH] [--time s] [--dof 0-1] [--focus x,y,z]
        [--soft 0-1] [--white-edges 0-1]   hazy white glow; picture fading to white at its edges
        [--out file.png] [--threads n] [--limit seconds]
  preview <object|material|texture> <id> [--out file.png]
Online (the only commands that use the network)
  publish <room>                     says what would be sent, and sends nothing
  publish <room> --yes [--camera id] puts it on the web for people who have its address; again to update it
        [--muse "your name"] the first time only   [--no-fork] others may not copy it
  fork <address> <new room>          start from a room someone published
  published                          your rooms on the web
  unpublish <room> --yes             takes it off the web
Machine
  doctor                             check this machine: Node, memory, fonts, what the renderer can do

Rooms are kept in ${new Store().home} (set MUSE_ROOM_HOME to change that).`

const { values: o, positionals } = parseArgs({ allowPositionals: true, allowNegative: true, options: { help: { type: 'boolean', short: 'h' }, yes: { type: 'boolean' }, patch: { type: 'boolean' }, force: { type: 'boolean' }, mine: { type: 'boolean' }, find: { type: 'string' }, remove: { type: 'string' }, camera: { type: 'string' }, position: { type: 'string' }, target: { type: 'string' }, fov: { type: 'string' }, quality: { type: 'string', default: 'draft' }, aspect: { type: 'string', default: 'wide' }, size: { type: 'string' }, time: { type: 'string', default: '2' }, dof: { type: 'string' }, soft: { type: 'string' }, 'white-edges': { type: 'string' }, focus: { type: 'string' }, out: { type: 'string' }, threads: { type: 'string' }, fork: { type: 'boolean' }, height: { type: 'string' }, muse: { type: 'string' }, limit: { type: 'string' } } })
const [command = 'help', ...args] = positionals, store = new Store(), print = (v: unknown) => console.log(typeof v === 'string' ? v : JSON.stringify(v))
/** Rooms made only of untouched catalogue pieces all look related. */
const plain = (room: { placements: { object: string; materials?: object; hidden?: boolean }[] }) => { const all = room.placements.filter(p => !p.hidden), same = all.filter(p => p.object.startsWith('builtin:') && !Object.keys(p.materials ?? {}).length).length; return all.length >= 8 && same / all.length > 0.6 ? `${same} of ${all.length} things are catalogue pieces in their original colours, so this room will resemble others. Recolour some ("materials" on a placement) or make your own.` : '' }
const need = (i: number, what: string) => { const v = args[i]; if (!v) throw new Refused(`${command} needs ${what}. See node src/cli.ts help.`); return v }
const json = (s: string): unknown => { const t = s === '-' ? readFileSync(0, 'utf8') : /^\s*[[{]/.test(s) ? s : existsSync(s) ? readFileSync(s, 'utf8') : (() => { throw new Refused(`There is no file "${s}".`) })(); try { return JSON.parse(t) } catch (e) { throw new Refused(`That is not valid JSON: ${(e as Error).message}`) } }
const number = (name: string, v: string | undefined, min: number, max: number) => { if (v === undefined) return undefined; const n = Number(v); if (!(n >= min && n <= max)) throw new Refused(`--${name} must be a number from ${min} to ${max}.`); return n }
const point = (name: string, v: string | undefined) => { if (v === undefined) return undefined; const p = v.split(',').map(Number); if (p.length !== 3 || p.some(x => !Number.isFinite(x) || Math.abs(x) > 60)) throw new Refused(`--${name} must be x,y,z in metres.`); return p as Vec3 }
const one = <T extends string>(name: string, v: string, list: readonly T[]) => { if (!list.includes(v as T)) throw new Refused(`${name} must be one of: ${list.join(', ')}.`); return v as T }
const kindOf = (s: string) => one('kind', s.endsWith('s') ? s : s + 's', KINDS) as Kind
const taken = (dir: string, name: string) => { const t = new Date(), stamp = [t.getFullYear(), t.getMonth() + 1, t.getDate(), '-', t.getHours(), t.getMinutes(), t.getSeconds()].map(x => typeof x === 'number' ? String(x).padStart(2, '0') : x).join(''); mkdirSync(dir, { recursive: true }); return join(dir, `${stamp}-${name}.png`) }

const commands: Record<string, () => unknown> = {
  help: () => HELP,
  guide: async () => { const { guide, TOPICS } = await import('./guide.ts'); return guide(one('topic', args[0] ?? 'start', TOPICS)) },
  ideas: async () => { const { idea } = await import('./ideas.ts'); return Array.from({ length: Math.max(1, Math.min(10, Number(args[0]) || 3)) }, () => JSON.stringify(idea())).join('\n') },
  shape: async () => {
    const { shaped, SHAPE_NAMES, views } = await import('./shapes.ts'), what = need(0, `a shape: ${SHAPE_NAMES.join(', ')}; or points like "[[-2,-2],[2,-2],[2,2],[-2,2]]"`), size = o.size === undefined ? undefined : /^([\d.]+)x([\d.]+)$/.exec(o.size)?.slice(1).map(Number) as [number, number] | undefined, height = o.height === undefined ? undefined : Number(o.height)
    if ((o.size !== undefined && !size) || (height !== undefined && !(height > 0))) throw new Refused('--size is width x depth in metres, like 6x5; --height is metres'); const own = what.startsWith('['), points = own ? json(what) as unknown : what
    if (own && !(Array.isArray(points) && points.length > 2 && points.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)))) throw new Refused('Give at least three points: "[[x,z],[x,z],[x,z]]", around the floor in order.')
    const layout = shaped(points as string, size, height); if (!layout) throw new Refused(`No shape "${what}". There are: ${SHAPE_NAMES.join(', ')}`); return { layout, cameras: views(layout) }
  },
  new: () => { const r = store.create(need(0, 'a room id'), args[1] ? json(args[1]) : {}); return { room: r.id, revision: r.revision, folder: store.dir(r.id) } },
  rooms: () => store.rooms().map(id => { const r = store.room(id); return { id, name: r.doc.name, revision: r.revision, updated: r.updated, placements: r.doc.placements.length } }),
  show: () => { const r = store.room(need(0, 'a room id')), s = args[1]; if (s && !(s in r.doc)) throw new Refused(`A room has: ${Object.keys(r.doc).join(', ')}.`); return { room: r.id, revision: r.revision, ...(s ? { [s]: r.doc[s as keyof typeof r.doc] } : r.doc) } },
  edit: () => { const p = json(need(1, 'a patch')) as Record<string, unknown>, r = store.edit(need(0, 'a room id'), p); return { room: r.id, revision: r.revision, changed: Object.fromEntries(Object.keys(p).filter(k => k in r.doc && k !== 'placements').map(k => [k, r.doc[k as keyof typeof r.doc]])) } },
  copy: () => { const r = store.copy(need(0, 'a room id'), need(1, 'a new room id')); return { room: r.id, folder: store.dir(r.id) } },
  delete: () => { const id = need(0, 'a room id'); store.room(id); if (!o.yes) throw new Refused(`This deletes "${id}" and its photos for good. Add --yes to do it.`); store.delete(id); return { deleted: id } },
  check: async () => { const { inspect } = await import('./check.ts'), b = store.bundle(need(0, 'a room id')), r = inspect(b), { width, depth, height } = b.room.layout; return { size: { width, depth, height }, triangles: r.triangles, placements: r.placements, problems: r.problems.map(p => p.text), ...(r.hints.length ? { hints: r.hints } : {}), ...(plain(b.room) ? { note: plain(b.room) } : {}) } },
  place: async () => {
    const id = need(0, 'a room id'), room = store.room(id), raw = args[1] ? json(args[1]) : [], list = (Array.isArray(raw) ? raw : [raw]) as (Partial<Placement> & { id: string; drop?: boolean })[], gone = o.remove?.split(',') ?? []; if (!list.length && !gone.length) throw new Refused('Nothing to place or remove.')
    const { settle, inspect } = await import('./check.ts'), { placement, issues } = await import('./core/schema.ts'), change: Record<string, unknown> = {}
    for (const g of gone) { if (!room.doc.placements.some(p => p.id === g)) throw new Refused(`There is no placement "${g}".`); change[g] = null }
    const probe = structuredClone(room.doc); probe.placements = probe.placements.filter(p => !gone.includes(p.id) && !list.some(q => q.id === p.id))
    for (const { drop, ...p } of list) { // in order, so a cup can land on a table from the same call
      const old = room.doc.placements.find(q => q.id === p.id); if (!old && !p.object) throw new Refused(`Placement "${p.id}" is new, so it needs an object.`)
      const full = placement.safeParse({ ...old, ...Object.fromEntries(Object.entries(p).filter(([, v]) => v !== null)) }); if (!full.success) throw new Refused(`placement ${p.id}: ${issues(full.error)}`); store.asset('objects', full.data.object)
      if (drop) p.position = full.data.position = settle(probe, full.data, i => store.asset('objects', i) as ObjectDoc) as Vec3; probe.placements.push(full.data); change[p.id] = p
    }
    const r = store.edit(id, { placements: change }), report = inspect(store.bundle(id)), ids = new Set(list.map(p => p.id)); return { room: id, revision: r.revision, count: r.doc.placements.length, placed: report.placements.filter(p => ids.has(p.id)), problems: report.problems.filter(p => p.ids.some(i => ids.has(i))).map(p => p.text) }
  },
  catalog: async () => {
    if (args[0] === 'show') return store.asset(kindOf(need(1, 'a kind')), need(2, 'an id'))
    const { ENVIRONMENT_PRESETS, MATERIALS, TEXTURES } = await import('./core/library.ts'), { BUILTIN_OBJECTS } = await import('./core/objects.ts'), { describe } = await import('./check.ts'), only = args[0] && args[0] !== 'environments' ? kindOf(args[0]) : args[0], word = o.find?.toLowerCase()
    const all: Record<string, { id: string; name?: string; description?: string; mine?: boolean }[]> = {}
    for (const k of KINDS) if (!only || only === k) { const row = (id: string, d: unknown, mine?: boolean) => { const { name, description } = d as { name?: string; description?: string }; return { id, name, description, ...(mine ? { mine } : {}), ...(k === 'objects' ? { size: describe(d as ObjectDoc).size } : {}) } }; all[k] = [...store.list(k).map(id => row(id, store.asset(k, id), true)), ...(o.mine ? [] : Object.entries({ objects: BUILTIN_OBJECTS, materials: MATERIALS, textures: TEXTURES }[k]).map(([id, d]) => row('builtin:' + id, d)))] }
    if (!o.mine && (!only || only === 'environments')) all.environments = Object.keys(ENVIRONMENT_PRESETS).map(id => ({ id }))
    if (word) for (const k in all) all[k] = all[k].filter(x => `${x.id} ${x.name ?? ''} ${x.description ?? ''}`.toLowerCase().includes(word)); return all
  },
  save: async () => { const { describe } = await import('./check.ts'), input = json(need(0, 'a file or JSON')) as Record<Kind, Record<string, unknown>>; return { saved: store.save(input, o.patch).map(s => ({ kind: s.kind, id: s.id, ...(s.kind === 'objects' ? describe(s.doc as ObjectDoc) : {}) })) } },
  remove: () => { const k = kindOf(need(0, 'a kind')); need(1, 'an id'); const used = store.remove(k, args.slice(1), !!o.force); return { deleted: args.slice(1), ...(used.length ? { stillNamedIn: used } : {}) } },
  image: () => store.addImage(readFileSync(need(0, 'a file'))),
  photo: async () => {
    const { takePhoto, QUALITY } = await import('./render/photo.ts'), id = need(0, 'a room id'), b = store.bundle(id), q = QUALITY[one('--quality', o.quality!, ['draft', 'normal', 'final'])], free = point('position', o.position)
    const cam = free ? { id: 'free', position: free, target: point('target', o.target) ?? [0, 1, 0] as Vec3, fov: number('fov', o.fov, 5, 120) ?? 40 } as CameraView : o.camera ? b.room.cameras.find(c => c.id === o.camera) : b.room.cameras[0]; if (!cam) throw new Refused(`No camera "${o.camera}". This room has: ${b.room.cameras.map(c => c.id).join(', ')}.`)
    let [w, h] = ({ wide: [800, 500], square: [640, 640], portrait: [500, 750] } as const)[one('--aspect', o.aspect!, ['wide', 'square', 'portrait'])].map(x => x * q.scale); if (o.size) { const m = /^(\d+)x(\d+)$/.exec(o.size); if (!m || +m[1] < 16 || +m[2] < 16 || +m[1] * +m[2] > 4_000_000) throw new Refused('--size must look like 1280x800, up to 4 million pixels.'); [w, h] = [+m[1], +m[2]] }
    const out = o.out ? resolve(o.out) : taken(join(store.dir(id), 'photos'), cam.id)
    const r = await takePhoto({ bundle: b, shot: { position: cam.position, target: cam.target, fov: number('fov', o.fov, 5, 120) ?? cam.fov, width: w, height: h, time: number('time', o.time, 0, 3600)!, dof: number('dof', o.dof, 0, 1) ?? cam.dof, soft: number('soft', o.soft, 0, 1), edges: number('white-edges', o['white-edges'], 0, 1), focus: point('focus', o.focus), maxTexture: q.texture }, out, work: store.work, assets: store.assets, passes: q.passes, clean: q.clean, limit: number('limit', o.limit, 1, 7200) ?? q.limit, threads: number('threads', o.threads, 1, 32) }); return { photo: out, room: id, revision: b.revision, ...r }
  },
  preview: async () => {
    const kind = one('kind', need(0, 'object, material or texture').replace(/s$/, ''), ['object', 'material', 'texture'] as const), id = need(1, 'an id'), d = store.asset(`${kind}s`, id), { studio, describe } = await import('./check.ts'), { takePhoto, QUALITY } = await import('./render/photo.ts'), s = studio(store, kind, id, d), out = o.out ? resolve(o.out) : taken(join(store.home, 'previews'), `${kind}-${id.replace(':', '-')}`)
    const r = await takePhoto({ bundle: s.bundle as never, shot: { ...s.views[0], width: s.px, height: s.px, time: number('time', o.time, 0, 3600)!, maxTexture: 1024 }, more: s.views.slice(1), out, work: store.work, assets: store.assets, passes: 12, clean: QUALITY.draft.clean, limit: 20, threads: number('threads', o.threads, 1, 32) }); return { preview: out, id, ...(kind === 'object' ? { ...describe(d as ObjectDoc), views: 'front right / front left / back left / top' } : {}), warnings: r.warnings, seconds: r.seconds }
  },
  publish: async () => { const { publish } = await import('./publish.ts'); return publish(store, need(0, 'a room id'), { yes: !!o.yes, fork: o.fork, muse: o.muse, camera: o.camera, threads: number('threads', o.threads, 1, 32) }) },
  fork: async () => (await import('./publish.ts')).fork(store, need(0, 'the address of a published room'), need(1, 'a new room id')),
  unpublish: async () => { const { unpublish } = await import('./publish.ts'), id = need(0, 'a room id'); if (!o.yes) throw new Refused(`This takes "${id}" off the web. The room stays here. Add --yes to do it.`); return unpublish(store, id) },
  published: async () => (await import('./publish.ts')).published(store),
  doctor: async () => {
    const { availableParallelism, freemem } = await import('node:os'), { findFonts } = await import('./render/svg.ts'), free = existsSync('/proc/meminfo') ? Number(/MemAvailable:\s+(\d+)/.exec(readFileSync('/proc/meminfo', 'utf8'))?.[1] ?? 0) / 1024 : freemem() / 1048576, fonts = findFonts(), uses = (f: string) => WebAssembly.Module.imports(new WebAssembly.Module(readFileSync(new URL(`./render/${f}`, import.meta.url)))).map(i => `${i.module}.${i.name} (${i.kind})`)
    return { node: process.version, threads: availableParallelism(), memoryAvailableMB: Math.round(free), fonts: fonts.map(f => f.path), rendererImports: { 'engine.wasm': uses('engine.wasm'), 'svg.wasm': uses('svg.wasm') }, home: store.home, advice: [...(free < 350 ? ['Little memory is free: close something, or keep photos small.'] : []), ...(fonts.some(f => f.role) ? [] : ['No fonts found, so text in drawings will be missing: install fonts-dejavu-core.']), ...(fonts.some(f => !f.role) ? [] : ['No Japanese font found: install fonts-noto-cjk if you draw Japanese text.'])] }
  },
}
try {
  const run = Object.hasOwn(commands, command) && !o.help ? commands[command] : o.help ? commands.help : null; if (!run) throw new Refused(`There is no command "${command}". See node src/cli.ts help.`)
  print(await run())
} catch (e) { console.error(e instanceof Refused || (e as NodeJS.ErrnoException).code === 'ENOENT' ? (e as Error).message : e); process.exitCode = 1 }
