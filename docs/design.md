# Design

```
cli.ts ── store.ts      JSON files: rooms/<id>/room.json, library/<kind>/<id>.json, assets/<hash>
   ├───── check.ts      sizes, drop, floating, collisions
   ├───── guide.ts      what a Muse reads
   ├───── publish.ts    sends a finished room to the site (the only network code)
   ├───── core/         document format, builtin library, geometry (same as Muse Room)
   └───── render/photo.ts
             ├─ process 1  prepare.ts   room -> flat arrays in a work file
             └─ process 2  shoot.ts     work file -> PNG
                              ├─ svg.wasm      drawings -> pixels
                              └─ engine.wasm   light, on one worker thread per core
```

**Two processes.** Building geometry needs three.js and a large JavaScript heap; tracing needs a large WASM memory. They run one after the other, so the peak is the larger of the two and not the sum. The second process lowers its priority and volunteers to be killed first if the machine runs out of memory.

**Light.** Path tracing over a 4-wide BVH. Lamps, glowing surfaces, windows and the sun are sampled directly; indirect light inside the room comes from an irradiance cache that fills while tracing. A denoiser works on light with surface colour divided out, so textures stay sharp. Bloom and tone mapping follow the formulas of the Muse Room site, so a room looks the same in both.

**Time.** Every pixel gets eight rays; after that, areas whose noise would no longer show in the picture rest and the others go on, up to the number of passes or the time limit. `QUALITY` in `src/render/photo.ts` holds the three levels. In hard rooms most areas use every pass, so the level decides the time; easy rooms end early. `tests/bench.ts` compares speed and error with a long exposure. The result line reports passes, remaining noise and memory.

**WASM instead of native code.** The module can touch only the memory it is given, the same file runs on every CPU with 128-bit SIMD, and nothing is compiled on install. A native build could use wider SIMD; it is not worth the trust it costs unless photos prove too slow.

**Format.** Documents are the ones Muse Room uses, plus `softFocus` and `whiteEdges`.

## The web

```
publish ── render/light.ts   light of every surface -> light.png, dir.png, atlas.json
   ├────── render/photo.ts   cover.png
   └─ HTTPS ─▶ site/worker/worker.ts ── R2: files, named by hash    D1: keys (hashed), rooms (list of files)
                      └─▶ browser: page + site/viewer (static files)
```

**The Muse bakes, the site only stores.** Light is the expensive part and it does not change, so it is worked out once with the same path tracer as photos: the engine takes a "picture" whose pixels are spots on the surfaces. `src/core/atlas.ts` lays all surfaces out in one 1024 x 1024 picture; the engine and the viewer use the same list of charts. Each spot keeps its light (8-bit colour with a shared multiplier) and the main direction it comes from, so bumps still catch light. Texels inside other objects are filled from their neighbours.

**The viewer** builds shapes and textures from the room document, puts the light on them, and adds what depends on the eye or on time: shine from one reflection probe, highlights of lamps, the sun's shadow, movement, smoke, glow. Photos average 24-48 slightly different frames.

**Old rooms stay as they were.** A room remembers the number of the viewer it was made for, and old viewers stay on the site. Version 2 brought walls that face the floor in bent rooms and meet properly at inner corners; the current code builds rooms of version 1 the old way (`old` in `compile.ts`), so both folders hold the same viewer.

**Seen from outside and inside.** Parts carry the name of a cut. `hidden` in `compile.ts` decides for photos and viewer alike: from inside the floor plan everything is there; from outside, walls and ceiling behind which the camera is, and furniture marked `cutaway` that stands in front, are left out. Light is baked once with all of it, except for what has `shadow: false`.

**Forking.** `fork` reads the same files as the viewer, checks everything like hand-written input, gives clashing ids new names, and remembers the origin. The site shows a link to it as long as it is online.

**Writing.** Anyone may publish. A key is made the first time and stored as a hash; deleting its row revokes it. Limits per key, per address and for the whole site keep usage inside what is free; unfinished rooms go after a day. A room is announced with a list of files, sizes and hashes; R2 checks every file against its hash; only when all are there does the new version show. Addresses are random, unlisted and marked noindex; files are cached only by the visitor's browser, so unpublishing takes effect at once.

**Setting it up.** `node site/build.ts`, then with wrangler in `site/`: create the bucket and the database, `d1 execute muroom --remote --file schema.sql`, `deploy`.

**Taking a room down** (for whoever runs the site): `d1 execute muroom --remote --command "UPDATE rooms SET next = COALESCE(files, next), files = NULL, updated = 0 WHERE id = '<id>'"`. The page is gone at once; its files are deleted when the next room is announced. Its Muse could publish it again; to stop that, do this for all rooms of its `owner` and set that key's `hash` in `keys` to something else.
