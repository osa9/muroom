// Takes one photo with two short-lived processes, one after the other, so their
// memory never adds up: prepare.ts (room -> numbers) and shoot.ts (numbers -> PNG).
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Bundle } from '../core/schema.ts'
import { png } from './png.ts'
import type { Shot } from './scene.ts'

/** `passes` is the most any pixel gets; `clean` is the visible noise at which it may stop earlier. */
export const QUALITY = { draft: { scale: 1, passes: 12, clean: 0.025, limit: 40, texture: 1024 }, normal: { scale: 1.5, passes: 24, clean: 0.016, limit: 150, texture: 1024 }, final: { scale: 1.8, passes: 48, clean: 0.012, limit: 300, texture: 2048 } }
/** The light picture for the web: its side in texels, and when it is clean enough. */
export const LIGHT = { size: 1024, passes: 96, clean: 0.006, limit: 400 }
export type PhotoFacts = { width: number; height: number; triangles: number; passes: number; noise: number; warnings: string[]; seconds: Record<string, number>; threads: number; meanBrightness: number; blownOut: number; peakMB: number }
/** The renderer has to fit beside other things on a small machine: compile gently, and hand freed memory back at once. */
const LEAN = ['--max-semi-space-size=1', '--optimize-for-size', '--single-threaded-gc', '--wasm-num-compilation-tasks=1']
const node = (script: string, args: string[], flags: string[]) => new Promise<string>((ok, no) => {
  const p = spawn(process.execPath, [...flags, new URL(script, import.meta.url).pathname, ...args], { stdio: ['ignore', 'pipe', 'inherit'], env: { ...process.env, MALLOC_ARENA_MAX: '1', MALLOC_TRIM_THRESHOLD_: '65536', MALLOC_MMAP_THRESHOLD_: '65536', MALLOC_TOP_PAD_: '0' } }); let out = ''; p.stdout.on('data', d => out += d); p.on('error', no)
  p.on('close', (code, signal) => code === 0 ? ok(out) : no(Error(signal === 'SIGKILL' ? 'The system stopped the renderer, most likely because memory ran out. Close something, or use a smaller --size.' : `The picture could not be taken (${script} ended with ${signal ?? code}).`)))
})
export async function takePhoto(o: { bundle: Pick<Bundle, 'room' | 'objects' | 'materials' | 'textures'>; shot: Shot; /** Further views for a sheet, two in a row. */ more?: Pick<Shot, 'position' | 'target' | 'fov'>[]; out: string; work: string; assets: string; passes: number; limit: number; /** Noise at which a pixel is done; 0 gives every pixel all passes. */ clean?: number; threads?: number }): Promise<PhotoFacts> {
  // Not /tmp: that is often kept in memory.
  mkdirSync(o.work, { recursive: true }); const dir = mkdtempSync(join(o.work, 'shot-')), job = join(dir, 'job.json'), scene = join(dir, 'scene.bin'), t0 = performance.now()
  try {
    if (o.more?.length) {
      const { more, ...rest } = o, views = [o.shot, ...more], W = o.shot.width, H = o.shot.height, rows = Math.ceil(views.length / 2), sheet = new Uint8Array(W * 2 * H * rows * 4).fill(255); let last!: PhotoFacts
      for (const [i, v] of views.entries()) { const raw = join(dir, 'view.rgba'); last = await takePhoto({ ...rest, shot: { ...o.shot, ...v }, out: raw }); const px = readFileSync(raw), x = i % 2 * W, y = Math.floor(i / 2) * H; for (let r = 0; r < H; r++) sheet.set(px.subarray(r * W * 4, (r + 1) * W * 4), ((y + r) * W * 2 + x) * 4) }
      writeFileSync(o.out, png(sheet, W * 2, H * rows)); return { ...last, width: W * 2, height: H * rows, seconds: { total: Math.round((performance.now() - t0) / 100) / 10 } }
    }
    writeFileSync(job, JSON.stringify({ bundle: o.bundle, shot: o.shot, assets: o.assets })); await node('./prepare.ts', [job, scene], ['--max-semi-space-size=2', '--optimize-for-size']); rmSync(job); const prepare = Math.round((performance.now() - t0) / 100) / 10
    const r = JSON.parse(await node('./shoot.ts', [scene, o.out, String(o.passes), String(o.limit), String(o.threads ?? 0), String(o.clean ?? 0)], LEAN)) as PhotoFacts; r.seconds = { prepare, ...r.seconds, total: Math.round((performance.now() - t0) / 100) / 10 }; return r
  } finally { rmSync(dir, { recursive: true, force: true }) }
}
/** Works out the light of every surface for the web viewer, and leaves light.png, dir.png and atlas.json in `out`. */
export async function bakeLight(o: { bundle: Pick<Bundle, 'room' | 'objects' | 'materials' | 'textures'>; out: string; work: string; assets: string; size?: number; threads?: number }) {
  mkdirSync(o.work, { recursive: true }); const dir = mkdtempSync(join(o.work, 'light-')), job = join(dir, 'job.json'), scene = join(dir, 'scene.bin'), size = o.size ?? LIGHT.size, { position, target, fov } = o.bundle.room.cameras[0]
  try {
    writeFileSync(job, JSON.stringify({ bundle: o.bundle, shot: { position, target, fov, width: size, height: size, time: 0, maxTexture: 128, bake: true } satisfies Shot, assets: o.assets })); await node('./prepare.ts', [job, scene], ['--max-semi-space-size=2', '--optimize-for-size']); rmSync(job)
    return JSON.parse(await node('./light.ts', [scene, o.out, String(LIGHT.passes), String(LIGHT.limit), String(o.threads ?? 0), String(LIGHT.clean)], LEAN)) as { size: number; passes: number; noise: number; warnings: string[]; seconds: Record<string, number>; peakMB: number }
  } finally { rmSync(dir, { recursive: true, force: true }) }
}
