// Bundles the viewer into site/public/v/<version>/.   node site/build.ts
// Version 2 has rooms with inner corners right; the same code still shows rooms of version 1 the way they were baked.
import { build } from 'esbuild'
for (const v of [1, 2]) {
  const r = await build({ entryPoints: { viewer: new URL('./viewer/viewer.ts', import.meta.url).pathname }, outdir: new URL(`./public/v/${v}`, import.meta.url).pathname, bundle: true, minify: true, format: 'esm', target: 'es2022', legalComments: 'eof', metafile: true })
  for (const [f, o] of Object.entries(r.metafile.outputs)) console.log(f, Math.round(o.bytes / 1024), 'kB')
}
