# crochet-ide

Crochet pattern notebook: text editor with stitch counting + live 3D preview.

- Code, comments, commits and docs in English; **UI and user-facing messages in French**.
- Stack: Vite + React + TypeScript, CodeMirror 6, three.js (used directly, no r3f), Vitest.
- `src/pattern/` is the source of truth for the language: pure TS, no DOM, keep it fully unit-tested.
  New stitches are added in `src/pattern/stitches.ts` only.
- Persistence goes through the async `ProjectStore` interface (`src/storage/`) so a server API
  (auth + DB, to be hosted on "lipsumario") can replace localStorage without UI changes.
- Run `npm test` and `npm run build` before committing.
- Git: work on branches and open PRs against `main`; never push to `main` directly.
