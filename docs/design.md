# Design

```
cli.ts ── store.ts      JSON files: rooms/<id>/room.json, library/<kind>/<id>.json, assets/<hash>
   ├───── check.ts      sizes, drop, floating, collisions
   ├───── guide.ts      what a Muse reads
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

**Format.** Documents are the ones Muse Room uses, so a room could later be published there. Publishing is not implemented.
