// Developer tool: time and picture error against a long exposure.
//   node tests/bench.ts <folder with room files> <folder for references> [threads] [draft|final] [room ...]
import { existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { takePhoto } from '../src/render/photo.ts'
const [from, refs, threads = '4', quality = 'draft', ...only] = process.argv.slice(2), final = quality === 'final'; mkdirSync(refs, { recursive: true })
for (const f of readdirSync(from).filter(f => f.endsWith('.json') && (!only.length || only.includes(f.slice(0, -5))))) {
  const bundle = JSON.parse(readFileSync(join(from, f), 'utf8')), cams = only.length ? bundle.room.cameras.slice(0, 2) : bundle.room.cameras.slice(0, 1)
  for (const [i, cam] of cams.entries()) {
    const shot = { ...cam, width: final ? 1440 : 800, height: final ? 900 : 500, time: 2, maxTexture: final ? 2048 : 1024 }, go = (out: string, passes: number, limit: number, t: number) => takePhoto({ bundle, shot, out, work: 'out/.work', assets: '', passes, limit, threads: t, clean: passes > 100 ? 0 : final ? 0.06 : 0.15 }), ref = join(refs, `${f}-${i}-${quality}.rgba`), out = join(refs, `${f}-${i}-${quality}-now.rgba`)
    if (!existsSync(ref)) await go(ref, 600, final ? 60 : 25, 18)
    const r = await go(out, final ? 48 : 12, final ? 300 : 40, Number(threads)), a = readFileSync(ref), b = readFileSync(out); let e = 0, big = 0; for (let k = 0; k < a.length; k += 4) { const d = (Math.abs(a[k] - b[k]) + Math.abs(a[k + 1] - b[k + 1]) + Math.abs(a[k + 2] - b[k + 2])) / 3; e += d; if (d > 12) big++ }
    const { prepare, textures, build, light, finish, total } = r.seconds; console.log(f.slice(0, 14).padEnd(15), i, `total ${total} = prep ${prepare} tex ${textures} build ${build} light ${light} finish ${finish}`, `passes ${r.passes} noise ${r.noise} error ${(e / a.length * 4).toFixed(2)} off ${(big / a.length * 400).toFixed(2)}% peak ${r.peakMB}`)
  }
}
