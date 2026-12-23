// A process of its own: scene file in, the baked light of every surface out. Facts go to stdout.
//   node light.ts <scene.bin> <folder> <passes> <limit seconds> <threads or 0> <clean>
import { rmSync, writeFileSync } from 'node:fs'
import { setPriority } from 'node:os'
import { join } from 'node:path'
import { png } from './png.ts'
import { bake } from './renderer.ts'

try { setPriority(10) } catch { /* not allowed here */ } try { writeFileSync('/proc/self/oom_score_adj', '800') } catch { /* not Linux */ }
const [scene, out, passes, limit, threads, clean] = process.argv.slice(2)
const { light, dir, atlas, ...r } = await bake(scene, { passes: Number(passes), limit: Number(limit), clean: Number(clean), threads: Number(threads) || undefined, onStart: () => rmSync(scene, { force: true }), onProgress: p => { if (p.passes % 16 === 0) process.stderr.write(`light for the web ${p.passes}/${p.total}, ${Math.round(p.seconds)} s\n`) } })
writeFileSync(join(out, 'light.png'), png(light, r.size, r.size * 2)); writeFileSync(join(out, 'dir.png'), png(dir, r.size, r.size)); writeFileSync(join(out, 'atlas.json'), JSON.stringify(atlas))
console.log(JSON.stringify({ ...r, peakMB: Math.round(process.resourceUsage().maxRSS / 1024) }))
