// Bundles the viewer into site/public/v/<version>/.   node site/build.ts
import { build } from 'esbuild'
const r = await build({ entryPoints: { viewer: new URL('./viewer/viewer.ts', import.meta.url).pathname }, outdir: new URL('./public/v/1', import.meta.url).pathname, bundle: true, minify: true, format: 'esm', target: 'es2022', legalComments: 'eof', metafile: true })
for (const [f, o] of Object.entries(r.metafile.outputs)) console.log(f, Math.round(o.bytes / 1024), 'kB')
