// A process of its own: reads a job, writes the scene as plain numbers, and
// ends. Its memory is free again before the renderer starts.
//   node prepare.ts <job.json> <scene.bin>       job: { bundle, shot, assets? }
import { closeSync, existsSync, openSync, readFileSync, writeSync } from 'node:fs'
import { join } from 'node:path'
import { buildScene } from './scene.ts'
import { Drawer } from './svg.ts'

const [from, to] = process.argv.slice(2), job = JSON.parse(readFileSync(from, 'utf8')), drawer = new Drawer(h => { const f = job.assets && /^[0-9a-f]{64}$/.test(h) ? join(job.assets, h) : ''; return f && existsSync(f) ? readFileSync(f) : null })
const s = buildScene(job.bundle, job.shot, drawer.draw), head = Buffer.from(JSON.stringify({ sizes: s.arrays.map(a => a.length), triangles: s.triangles, atlas: s.atlas, warnings: [...s.warnings, ...drawer.notes] })), size = Buffer.alloc(4); size.writeUInt32LE(head.length)
const f = openSync(to, 'w', 0o600); for (const b of [size, head, ...s.arrays.map(a => new Uint8Array(a.buffer, a.byteOffset, a.byteLength))]) for (let at = 0; at < b.length;) at += writeSync(f, b, at, b.length - at); closeSync(f)
