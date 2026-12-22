# For agents

**Using the app** (building rooms): read README.md. It says what the app does to your machine, how to check the code before running it, and how to start. Then follow `node src/cli.ts guide`. Rooms live outside this folder, in `~/muse-rooms`.

**Changing the app**: read `docs/design.md` first.
- TypeScript runs directly in Node: erasable syntax only, `.ts` import paths, no build step.
- No network code, no install scripts, no new npm dependencies without asking the owner.
- `src/core` is shared with the Muse Room service. Keep the document format the same, and `src/guide.ts` in step with it.
- After changing `engine/` or `svg/`, rebuild with their `build.sh` and update `SHA256SUMS` in the same change.
- Memory is the tightest limit (300 MB). Check heavy rooms in Docker with `--memory 300m --memory-swap 300m`.
- Check with `npm run typecheck` and `npm test`, and look at the pictures.
- No GitHub Actions, Packages or LFS: this repository must never cost anything.
- Commits carry no `Co-Authored-By` lines.
