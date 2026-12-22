// Runs engine.wasm on several threads. The engine can only use the memory it is
// given here; reading files and writing the picture happen on this side.
import { closeSync, openSync, readFileSync, readSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { Worker } from 'node:worker_threads'

type Api = { __stack_pointer: WebAssembly.Global; __wasm_init_tls(p: number): void; __tls_size: WebAssembly.Global; __tls_align: WebAssembly.Global; reserve(n: number): number; input(slot: number, words: number): number; plan(): number; build(): number; start(job: number, arg: number): number; output(): number; noise(): number; busy(): number }
/** Passes every pixel gets before any may rest. */
const FIRST = 8, STACK = 262144, JOB = { paint: 0, trace: 1, prepare: 2, clean: 3, combine: 4, develop: 5, settle: 6 }
export type Progress = { passes: number; total: number; seconds: number; noise: number }
export type Photo = { width: number; height: number; pixels: Uint8Array; triangles: number; passes: number; noise: number; warnings: string[]; seconds: { textures: number; build: number; light: number; finish: number }; threads: number; memoryMB: number }

/** Draws the scene file with up to `passes` rays per pixel. Pixels rest once their visible noise (0-1, as in the picture) is below `clean`; everything stops after `limit` seconds. */
export async function render(file: string, o: { passes: number; limit: number; clean?: number; threads?: number; /** The scene has been read and its file is no longer needed. */ onStart?: () => void; onProgress?: (p: Progress) => void }): Promise<Photo> {
  const module = new WebAssembly.Module(readFileSync(new URL('./engine.wasm', import.meta.url))), memory = new WebAssembly.Memory({ initial: 128, maximum: 16384, shared: true }), x = new WebAssembly.Instance(module, { env: { memory } }).exports as unknown as Api
  const thread = () => { const tls = x.__tls_size.value as number, a = Math.max(16, x.__tls_align.value as number); return { stack: x.reserve(STACK) + STACK, tls: Math.ceil(x.reserve(tls + a) / a) * a } }
  x.__wasm_init_tls(thread().tls); const n = Math.max(1, Math.min(32, o.threads ?? availableParallelism())), workers: Worker[] = [], waits: ((e: string | null) => void)[] = []
  const answer = (i: number) => new Promise<void>((ok, no) => { waits[i] = e => e ? no(Error('renderer: ' + e)) : ok() })
  const ready = Array.from({ length: n }, (_, i) => { const w = new Worker(new URL('./thread.ts', import.meta.url), { workerData: { module, memory, ...thread() }, resourceLimits: { maxOldGenerationSizeMb: 24, maxYoungGenerationSizeMb: 4 } }); workers.push(w); const a = answer(i); w.on('message', m => waits[i](m)); w.on('error', e => waits[i](String(e))); return a })
  const run = async (job: number, arg = 0) => { x.start(job, arg); await Promise.all(workers.map((w, i) => { const a = answer(i); w.postMessage(null); return a })) }
  const clock = (t: number) => Math.round((performance.now() - t) / 100) / 10
  try {
    await Promise.all(ready); let t = performance.now(); const f = openSync(file, 'r'), read = (into: Uint8Array) => { for (let at = 0; at < into.length;) { const k = readSync(f, into, at, Math.min(into.length - at, 1 << 22), null); if (!k) throw Error('scene file ended early'); at += k } }
    const size = Buffer.alloc(4); read(size); const head = Buffer.alloc(size.readUInt32LE()); read(head); const info = JSON.parse(head.toString('utf8')) as { sizes: number[]; triangles: number; warnings: string[] }
    for (const [i, words] of info.sizes.entries()) { const p = x.input(i, words); if (words) read(new Uint8Array(memory.buffer, p, words * 4)) } closeSync(f); const [w, h] = size0(file); o.onStart?.()
    x.plan(); await run(JOB.paint); const textures = clock(t); t = performance.now(); x.build(); const build = clock(t); t = performance.now(); let k = 0, noise = 1
    const clean = o.clean ?? 0; let busy = 1
    while (k < o.passes) {
      const from = performance.now(); await run(JOB.trace); k++; const s = (performance.now() - t) / 1000, last = (performance.now() - from) / 1000
      if (k % 8 === 0) o.onProgress?.({ passes: k, total: o.passes, seconds: s, noise: x.noise() })
      if (k >= 4 && s + last > o.limit) break
      if (clean && k >= FIRST && k % 4 === 0 && k < o.passes) { await run(JOB.settle, clean); busy = x.busy(); if (busy < 0.02) break }
    }
    const light = clock(t); t = performance.now(); noise = x.noise(); await run(JOB.prepare); for (const step of [1, 2, 4, 8]) await run(JOB.clean, step); await run(JOB.combine); await run(JOB.develop)
    const pixels = new Uint8Array(memory.buffer, x.output(), w * h * 4).slice()
    return { width: w, height: h, pixels, triangles: info.triangles, passes: k, noise: Math.round(noise * 1000) / 1000, warnings: info.warnings, seconds: { textures, build, light, finish: clock(t) }, threads: n, memoryMB: Math.round(memory.buffer.byteLength / 1048576) }
  } finally { await Promise.all(workers.map(w => w.terminate())) }
}
/** Width and height are the first two numbers of the scene. */
function size0(file: string): [number, number] { const f = openSync(file, 'r'), a = Buffer.alloc(4); readSync(f, a, 0, 4, 0); const b = Buffer.alloc(8); readSync(f, b, 0, 8, 4 + a.readUInt32LE()); closeSync(f); return [b.readFloatLE(0), b.readFloatLE(4)] }
