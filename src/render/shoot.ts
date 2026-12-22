// A process of its own: scene file in, PNG out. Progress goes to stderr, facts to stdout.
//   node shoot.ts <scene.bin> <out.png> <passes> <limit seconds> <threads or 0>
import { renameSync, rmSync, writeFileSync } from 'node:fs'
import { setPriority } from 'node:os'
import { png } from './png.ts'
import { render } from './renderer.ts'

// The machine's other work goes first, and if memory runs out this process is the one to stop.
try { setPriority(10) } catch { /* not allowed here */ } try { writeFileSync('/proc/self/oom_score_adj', '800') } catch { /* not Linux */ }
const [scene, out, passes, limit, threads] = process.argv.slice(2), show = process.stderr.isTTY
const { pixels, ...r } = await render(scene, { passes: Number(passes), limit: Number(limit), threads: Number(threads) || undefined, onStart: () => rmSync(scene, { force: true }), onProgress: p => { if (show) process.stderr.write(`\rlight ${p.passes}/${p.total}, ${Math.round(p.seconds)} s `); else if (p.passes % 32 === 0) process.stderr.write(`light ${p.passes}/${p.total}, ${Math.round(p.seconds)} s\n`) } })
if (show) process.stderr.write('\r\x1b[K'); let sum = 0, hot = 0, n = 0; for (let i = 0; i < pixels.length; i += 64) { const l = (pixels[i] * 0.2126 + pixels[i + 1] * 0.7152 + pixels[i + 2] * 0.0722) / 255; sum += l; n++; if (l > 0.97) hot++ }
writeFileSync(out + '.part', out.endsWith('.rgba') ? pixels : png(pixels, r.width, r.height)); renameSync(out + '.part', out)
console.log(JSON.stringify({ ...r, meanBrightness: Math.round(sum / n * 1000) / 1000, blownOut: Math.round(hot / n * 1000) / 1000, peakMB: Math.round(process.resourceUsage().maxRSS / (process.platform === 'darwin' ? 1048576 : 1024)) }))
