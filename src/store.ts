// Rooms and library entries as plain JSON files:
//   <home>/rooms/<id>/room.json, photos/   <home>/library/<kind>/<id>.json   <home>/assets/<hash>
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { assetId, issues, material, object, patch, roomDoc, roomId, texture, type Bundle, type MaterialDoc, type ObjectDoc, type RoomDoc, type TextureDoc } from './core/schema.ts'
import { MATERIALS, materialRefs, noRefs, objectRefs, renameMaterial, renameObject, renameRoom, roomRefs, TEXTURES, type Refs } from './core/library.ts'
import { BUILTIN_OBJECTS } from './core/objects.ts'

/** A mistake in what was asked for; shown as it is, without a stack. */
export class Refused extends Error {}
export type Origin = { site: string; id: string; name: string; muse: string }
export type Kind = 'textures' | 'materials' | 'objects'
export const KINDS: Kind[] = ['textures', 'materials', 'objects']
const SHAPES = { textures: texture, materials: material, objects: object }, BUILTIN: Record<Kind, Record<string, unknown>> = { textures: TEXTURES, materials: MATERIALS, objects: BUILTIN_OBJECTS }
const read = (f: string): unknown => { try { return JSON.parse(readFileSync(f, 'utf8')) } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined; throw new Refused(`${f} is damaged: ${(e as Error).message}`) } }
const write = (f: string, v: unknown) => { const t = `${f}.${randomUUID()}`; writeFileSync(t, JSON.stringify(v, null, 1)); renameSync(t, f) }
const names = (dir: string) => existsSync(dir) ? readdirSync(dir).filter(n => !n.startsWith('.')).sort() : []

export class Store {
  readonly home: string
  constructor(home = process.env.MUSE_ROOM_HOME ?? join(homedir(), 'muse-rooms')) { this.home = resolve(home) }
  get assets() { return join(this.home, 'assets') }
  get work() { return join(this.home, '.work') }
  private file(kind: Kind, id: string) { return join(this.home, 'library', kind, id + '.json') }

  // ---- library
  entry(kind: Kind, id: string): unknown { return id.startsWith('builtin:') ? BUILTIN[kind][id.slice(8)] : assetId.safeParse(id).success ? read(this.file(kind, id)) : undefined }
  asset(kind: Kind, id: string) { const e = this.entry(kind, id); if (!e) throw new Refused(`No ${kind.slice(0, -1)} called "${id}".${BUILTIN[kind][id] ? ` Did you mean "builtin:${id}"?` : ''}`); return e }
  list(kind: Kind) { return names(join(this.home, 'library', kind)).filter(n => n.endsWith('.json')).map(n => n.slice(0, -5)) }
  /** Checks and saves any number of entries together; nothing is written if one of them is wrong. */
  save(input: Partial<Record<Kind, Record<string, unknown>>>, merge = false) {
    const ready: { kind: Kind; id: string; doc: unknown }[] = [], problems: string[] = Object.keys(input).filter(k => !KINDS.includes(k as Kind)).map(k => `${k}: expected textures, materials or objects`)
    for (const kind of KINDS) for (const [id, raw] of Object.entries(input[kind] ?? {})) {
      const name = `${kind}.${id}`; if (!assetId.safeParse(id).success) { problems.push(`${name}: ids are 1-64 characters of a-z 0-9 _ -`); continue }
      const old = merge ? this.entry(kind, id) : undefined; if (merge && !old) { problems.push(`${name}: does not exist, so there is nothing to patch`); continue }
      const p = SHAPES[kind].safeParse(merge ? patch(old, raw) : raw); if (p.success) ready.push({ kind, id, doc: p.data }); else problems.push(...issues(p.error).split('\n').map(l => `${name}.${l}`))
    }
    const has = (kind: Kind, id: string) => ready.some(r => r.kind === kind && r.id === id) || !!this.entry(kind, id)
    for (const r of ready) { const refs = noRefs(); if (r.kind === 'objects') objectRefs(r.doc as ObjectDoc, refs); if (r.kind === 'materials') materialRefs(r.doc as MaterialDoc, refs); this.missing(refs, has).forEach(m => problems.push(`${r.kind}.${r.id}: ${m}`)); if (r.kind === 'textures') for (const l of (r.doc as TextureDoc).layers) if (l.asset && !existsSync(join(this.assets, l.asset))) problems.push(`textures.${r.id}: picture ${l.asset} was not added (node src/cli.ts image <file>)`) }
    if (problems.length) throw new Refused('Nothing was saved. Fix these and try again:\n' + problems.slice(0, 20).join('\n')); if (!ready.length) throw new Refused('Nothing to save: give textures, materials or objects.')
    for (const r of ready) { mkdirSync(join(this.home, 'library', r.kind), { recursive: true }); write(this.file(r.kind, r.id), r.doc) } return ready
  }
  remove(kind: Kind, ids: string[], force: boolean) {
    for (const id of ids) if (id.startsWith('builtin:') || !this.entry(kind, id)) throw new Refused(`No ${kind.slice(0, -1)} of yours is called "${id}".`)
    const used = ids.flatMap(id => [...this.rooms().filter(r => this.closure(this.room(r).doc)[kind].has(id)).map(r => `${id} in room ${r}`), ...(kind === 'objects' ? [] : (['objects', 'materials'] as const).flatMap(k => this.list(k).filter(o => { const refs = noRefs(), d = this.entry(k, o); if (k === 'objects') objectRefs(d as ObjectDoc, refs); else materialRefs(d as MaterialDoc, refs); return refs[kind].has(id) }).map(o => `${id} in ${k.slice(0, -1)} ${o}`)))])
    if (used.length && !force) throw new Refused(`Still in use, so nothing was deleted: ${used.slice(0, 12).join(', ')}. Replace those uses first, or add --force.`)
    for (const id of ids) rmSync(this.file(kind, id)); return used
  }
  addImage(data: Buffer) {
    const mime = data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ? 'image/png' : data[0] === 0xff && data[1] === 0xd8 ? 'image/jpeg' : data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP' ? 'image/webp' : null
    if (!mime) throw new Refused('Only PNG, JPEG and WebP pictures can be used.'); if (data.length > 12 * 1048576) throw new Refused('Pictures can be up to 12 MB.')
    const asset = createHash('sha256').update(data).digest('hex'); mkdirSync(this.assets, { recursive: true }); writeFileSync(join(this.assets, asset), data); return { asset, mime, bytes: data.length }
  }
  private closure(room: RoomDoc): Refs {
    const refs = noRefs(); roomRefs(room, refs); for (const o of refs.objects) { const d = this.entry('objects', o); if (d) objectRefs(d as ObjectDoc, refs) }
    for (const m of refs.materials) { const d = this.entry('materials', m); if (d) materialRefs(d as MaterialDoc, refs) } return refs // sets grow while iterating, which follows base links
  }
  private missing(refs: Refs, has: (k: Kind, id: string) => boolean) { return KINDS.flatMap(k => [...refs[k]].filter(id => !has(k, id)).map(id => `${k.slice(0, -1)} "${id}" does not exist`)) }

  // ---- rooms
  dir(id: string) { if (!roomId.safeParse(id).success) throw new Refused('Room ids are 3-48 characters of a-z 0-9 and -.'); return join(this.home, 'rooms', id) }
  rooms() { return names(join(this.home, 'rooms')).filter(id => existsSync(join(this.home, 'rooms', id, 'room.json'))) }
  room(id: string) { const f = join(this.dir(id), 'room.json'), r = read(f) as { revision: number; doc: RoomDoc } | undefined; if (!r) throw new Refused(`No room called "${id}".${this.rooms().length ? ' You have: ' + this.rooms().join(', ') : ''}`); return { id, ...r, updated: statSync(f).mtime } }
  private parse(raw: unknown) { const p = roomDoc.safeParse(raw); if (!p.success) throw new Refused('Nothing was saved. Fix these and try again:\n' + issues(p.error)); const refs = noRefs(); roomRefs(p.data, refs); const miss = this.missing(refs, (k, i) => !!this.entry(k, i)); if (miss.length) throw new Refused('Nothing was saved: ' + miss.slice(0, 10).join('; ')); return p.data }
  create(id: string, raw: unknown = {}) { const d = this.dir(id); if (existsSync(join(d, 'room.json'))) throw new Refused(`There already is a room called "${id}".`); const doc = this.parse(patch({ layout: { walls: [{ id: 'north', side: 'north' }, { id: 'west', side: 'west' }] } }, raw)); mkdirSync(d, { recursive: true }); write(join(d, 'room.json'), { revision: 1, doc }); return this.room(id) }
  edit(id: string, change: unknown) { const r = this.room(id), doc = this.parse(patch(r.doc, change)); write(join(this.dir(id), 'room.json'), { revision: r.revision + 1, doc }); return this.room(id) }
  copy(id: string, to: string) { const r = this.create(to, this.room(id).doc), o = this.origin(id); if (o) write(join(this.dir(to), 'origin.json'), o); return r }
  /** The published room this one was forked from. */
  origin(id: string) { return read(join(this.dir(id), 'origin.json')) as Origin | undefined }
  /** Makes a room out of someone else's. Everything is checked as if it were typed in here, and nothing of one's own is replaced: what has a taken id gets another one. */
  adopt(to: string, b: Pick<Bundle, 'room' | 'objects' | 'materials' | 'textures'>, origin: Origin) {
    if (existsSync(join(this.dir(to), 'room.json'))) throw new Refused(`There already is a room called "${to}".`)
    const room = roomDoc.safeParse(b.room); if (!room.success) throw new Refused('That room cannot be used with this version of muroom:\n' + issues(room.error))
    const names: Record<Kind, Map<string, string>> = { objects: new Map(), materials: new Map(), textures: new Map() }, input: Record<Kind, Record<string, unknown>> = { objects: Object.create(null), materials: Object.create(null), textures: Object.create(null) }, renamed: string[] = []
    const name = (k: Kind) => (id: string) => names[k].get(id) ?? id, all = { objects: name('objects'), materials: name('materials'), textures: name('textures') }
    const based = (id: string, seen = new Set<string>()): string[] => { const m = b.materials?.[id]; if (!m || seen.has(id)) return []; seen.add(id); return [...(m.base ? based(m.base, seen) : []), id] }
    for (const kind of KINDS) for (const id of kind === 'materials' ? new Set(Object.keys(b.materials ?? {}).flatMap(i => based(i))) : Object.keys(b[kind] ?? {})) { // each may refer to the ones before: textures, materials after what they are based on, objects
      const raw: unknown = b[kind][id]
      if (id.startsWith('builtin:') && this.entry(kind, id)) continue
      const p = SHAPES[kind].safeParse(raw); if (!p.success) throw new Refused(`That room's ${kind.slice(0, -1)} "${id}" cannot be used with this version of muroom:\n${issues(p.error)}`)
      const doc = kind === 'textures' ? p.data : kind === 'materials' ? renameMaterial(p.data as MaterialDoc, all) : renameObject(p.data as ObjectDoc, all), base = id.replace(/^builtin:/, ''); let as = base
      for (let n = 2; input[kind][as] || (this.entry(kind, as) && JSON.stringify(this.entry(kind, as)) !== JSON.stringify(SHAPES[kind].parse(doc))); n++) as = `${base.slice(0, 58)}-${n}`
      names[kind].set(id, as); if (as !== base) renamed.push(`${base} -> ${as}`); if (!this.entry(kind, as)) input[kind][as] = doc
    }
    if (KINDS.some(k => Object.keys(input[k]).length)) this.save(input); const r = this.create(to, renameRoom(room.data, all)); write(join(this.dir(to), 'origin.json'), origin); return { room: r.id, added: Object.fromEntries(KINDS.map(k => [k, Object.keys(input[k])])), renamed }
  }
  delete(id: string) { this.room(id); rmSync(this.dir(id), { recursive: true }) }
  bundle(id: string): Bundle {
    const r = this.room(id), refs = this.closure(r.doc), pick = <D>(k: Kind) => Object.fromEntries([...refs[k]].filter(i => k === 'objects' || !i.startsWith('builtin:')).sort().flatMap(i => { const d = this.entry(k, i); return d ? [[i, d as D]] : [] })) as Record<string, D>
    return { id, revision: r.revision, updatedAt: r.updated.getTime(), bakeKey: '', muse: { id: '', name: '', color: '', bio: '' }, room: r.doc, objects: pick<ObjectDoc>('objects'), materials: pick<MaterialDoc>('materials'), textures: pick<TextureDoc>('textures') }
  }
}
