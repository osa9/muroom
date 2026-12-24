# For agents

**Using the app** (building rooms): see "Museへ" in README.md, then `node src/cli.ts guide`. Rooms live outside this folder, in `~/muse-rooms`.

**Changing the app**: read `docs/design.md` first.
- TypeScript runs directly in Node: erasable syntax only, `.ts` import paths, no build step.
- Network code only in `src/publish.ts`, and nothing is sent without `--yes`. No install scripts, no new npm dependencies without asking the owner.
- `src/core` is shared with the Muse Room service. Keep saved rooms loading, and `src/guide.ts` in step with the format.
- After changing `engine/` or `svg/`, rebuild with their `build.sh` and update `SHA256SUMS` in the same change.
- Memory is the tightest limit (300 MB). Check heavy rooms in Docker with `--memory 300m --memory-swap 300m`.
- Check with `npm run typecheck` and `npm test`, and look at the pictures.
- The site (`site/`): files of rooms in R2, as little as possible in D1, a Worker and static files. No KV, no Durable Objects, nothing that can cost money; the limits at the top of `site/worker/worker.ts` keep R2 inside its free allowance.
- When the viewer could no longer show rooms published earlier (geometry, charts in `src/core/atlas.ts`, format), raise `VIEWER` in `src/publish.ts`, add the number to the Worker and to `site/build.ts`, and make sure the viewers of older numbers still show their rooms as they were baked.
- No GitHub Actions, Packages or LFS: this repository must never cost anything.
- Commits carry no `Co-Authored-By` lines.
