// Runs engine.wasm on several threads. The engine can only use the memory it is
// given here; reading files and writing the picture happen on this side.
import { closeSync, openSync, readFileSync, readSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { Worker } from 'node:worker_threads'
import type { AtlasInfo } from './scene.ts'

type Api = { __stack_pointer: WebAssembly.Global; __wasm_init_tls(p: number): void; __tls_size: WebAssembly.Global; __tls_align: WebAssembly.Global; reserve(n: number): number; input(slot: number, words: number): number; plan(): number; build(): number; start(job: number, arg: number): number; output(): number; noise(): number; busy(): number }
/** Passes every pixel gets before any may rest. */
const FIRST = 8, STACK = 262144, JOB = { paint: 0, trace: 1, prepare: 2, clean: 3, combine: 4, develop: 5, settle: 6, bakeRay: 7, bakeAverage: 8, bakeClean: 9, bakePack: 10 }
export type Progress = { passes: number; total: number; seconds: number; noise: number }
export type Photo = { width: number; height: number; pixels: Uint8Array; triangles: number; passes: number; noise: number; warnings: string[]; seconds: { textures: number; build: number; light: number; finish: number }; threads: number; memoryMB: number }

type Options = { passes: number; limit: number; clean?: number; threads?: number; /** The scene has been read and its file is no longer needed. */ onStart?: () => void; onProgress?: (p: Progress) => void }
type Info = { sizes: number[]; triangles: number; warnings: string[]; atlas?: AtlasInfo }
type Desk = { x: Api; memory: WebAssembly.Memory; info: Info; w: number; h: number; threads: number; seconds: { textures: number; build: number }; run(job: number, arg?: number): Promise<void>; clock(t: number): number }

/** Reads a scene file into the engine, starts its threads, and hands both over until `use` is done. */
async function open<R>(file: string, o: Options, use: (d: Desk) => Promise<R>): Promise<R> {
  const module = new WebAssembly.Module(readFileSync(new URL('./engine.wasm', import.meta.url))), memory = new WebAssembly.Memory({ initial: 128, maximum: 16384, shared: true }), x = new WebAssembly.Instance(module, { env: { memory } }).exports as unknown as Api
  const thread = () => { const tls = x.__tls_size.value as number, a = Math.max(16, x.__tls_align.value as number); return { stack: x.reserve(STACK) + STACK, tls: Math.ceil(x.reserve(tls + a) / a) * a } }
  x.__wasm_init_tls(thread().tls); const n = Math.max(1, Math.min(32, o.threads ?? availableParallelism())), workers: Worker[] = [], waits: ((e: string | null) => void)[] = []
  const answer = (i: number) => new Promise<void>((ok, no) => { waits[i] = e => e ? no(Error('renderer: ' + e)) : ok() })
  const ready = Array.from({ length: n }, (_, i) => { const w = new Worker(new URL('./thread.ts', import.meta.url), { workerData: { module, memory, ...thread() }, resourceLimits: { maxOldGenerationSizeMb: 24, maxYoungGenerationSizeMb: 4 } }); workers.push(w); const a = answer(i); w.on('message', m => waits[i](m)); w.on('error', e => waits[i](String(e))); return a })
  const run = async (job: number, arg = 0) => { x.start(job, arg); await Promise.all(workers.map((w, i) => { const a = answer(i); w.postMessage(null); return a })) }
  const clock = (t: number) => Math.round((performance.now() - t) / 100) / 10
  try {
    await Promise.all(ready); let t = performance.now(); const f = openSync(file, 'r'), read = (into: Uint8Array) => { for (let at = 0; at < into.length;) { const k = readSync(f, into, at, Math.min(into.length - at, 1 << 22), null); if (!k) throw Error('scene file ended early'); at += k } }
    const size = Buffer.alloc(4); read(size); const head = Buffer.alloc(size.readUInt32LE()); read(head); const info = JSON.parse(head.toString('utf8')) as Info
    for (const [i, words] of info.sizes.entries()) { const p = x.input(i, words); if (words) read(new Uint8Array(memory.buffer, p, words * 4)) } closeSync(f); const [w, h] = size0(file); o.onStart?.()
    x.plan(); await run(JOB.paint); const textures = clock(t); t = performance.now(); x.build(); return await use({ x, memory, info, w, h, threads: n, seconds: { textures, build: clock(t) }, run, clock })
  } finally { await Promise.all(workers.map(w => w.terminate())) }
}
/** Sends out rays until the visible noise is below `clean` nearly everywhere, or the passes or the time run out. */
async function gather(d: Desk, o: Options, job: number, first: number, every: number) {
  const { x, run } = d, t = performance.now(), clean = o.clean ?? 0; let k = 0
  while (k < o.passes) {
    const from = performance.now(); await run(job); k++; const s = (performance.now() - t) / 1000, last = (performance.now() - from) / 1000
    if (k % 8 === 0) o.onProgress?.({ passes: k, total: o.passes, seconds: s, noise: x.noise() })
    if (k >= 4 && s + last > o.limit) break
    if (clean && k >= first && k % every === 0 && k < o.passes) { await run(JOB.settle, clean); if (x.busy() < 0.02) break }
  }
  return { passes: k, noise: Math.round(x.noise() * 1000) / 1000, light: d.clock(t) }
}

/** Draws the scene file with up to `passes` rays per pixel. Pixels rest once their visible noise (0-1, as in the picture) is below `clean`; everything stops after `limit` seconds. */
export const render = (file: string, o: Options): Promise<Photo> => open(file, o, async d => {
  const { passes, noise, light } = await gather(d, o, JOB.trace, FIRST, 4), t = performance.now(), { x, run, memory, w, h, info } = d
  await run(JOB.prepare); for (const step of [1, 2, 4, 8]) await run(JOB.clean, step); await run(JOB.combine); await run(JOB.develop)
  const pixels = new Uint8Array(memory.buffer, x.output(), w * h * 4).slice()
  return { width: w, height: h, pixels, triangles: info.triangles, passes, noise, warnings: info.warnings, seconds: { ...d.seconds, light, finish: d.clock(t) }, threads: d.threads, memoryMB: Math.round(memory.buffer.byteLength / 1048576) }
})

/** The light of every surface. `light` holds colours above and their multiplier below, `dir` where most of the light comes from. */
export type Baked = { size: number; light: Uint8Array; dir: Uint8Array; atlas: AtlasInfo; passes: number; noise: number; triangles: number; warnings: string[]; seconds: { textures: number; build: number; light: number; finish: number }; threads: number; memoryMB: number }
export const bake = (file: string, o: Options): Promise<Baked> => open(file, o, async d => {
  const { passes, noise, light } = await gather(d, o, JOB.bakeRay, 16, 8), t = performance.now(), { x, run, memory, w, info } = d
  await run(JOB.bakeAverage); for (const step of [0, -1, ...(passes < 64 ? [1, 2, 4, 8] : [1, 2, 4]), 0, 0, 0]) await run(JOB.bakeClean, step); await run(JOB.bakePack)
  const n = w * w * 4, from = new Uint8Array(memory.buffer, x.output(), n * 2), colour = new Uint8Array(n * 2); colour.set(from.subarray(0, n)); for (let i = 0; i < n; i += 4) colour.fill(from[i + 3], n + i, n + i + 3)
  return { size: w, light: colour, dir: from.slice(n), atlas: info.atlas!, passes, noise, triangles: info.triangles, warnings: info.warnings, seconds: { ...d.seconds, light, finish: d.clock(t) }, threads: d.threads, memoryMB: Math.round(memory.buffer.byteLength / 1048576) }
})
/** Width and height are the first two numbers of the scene. */
function size0(file: string): [number, number] { const f = openSync(file, 'r'), a = Buffer.alloc(4); readSync(f, a, 0, 4, 0); const b = Buffer.alloc(8); readSync(f, b, 0, 8, 4 + a.readUInt32LE()); closeSync(f); return [b.readFloatLE(0), b.readFloatLE(4)] }
