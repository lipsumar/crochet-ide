# crochet-ide

Crochet pattern notebook: text editor with stitch counting + live 3D preview.

- Code, comments, commits and docs in English; **UI and user-facing messages in French**.
- Stack: Vite + React + TypeScript, CodeMirror 6, three.js (used directly, no r3f), Vitest.
- `src/pattern/` is the source of truth for the language: pure TS, no DOM, keep it fully unit-tested.
  New stitches (and start methods like `cm`) are added in `src/pattern/stitches.ts` only.
- Pattern syntax: every round line starts with its number (`3:` or a range `5-15:`); round 1 is an
  explicit start instruction (`1: cm 6`), never implicit.
- The 3D preview has two views: "Structure" (stitch graph, deliberately not realistic) and "Réaliste"
  (position-based dynamics in `src/sim/`, main thread with a per-frame budget; no web worker needed so far).
  Keep `src/sim/` free of DOM/three.js so it stays unit-testable. Rest lengths come from the natural
  ring layout (not fixed stitch sizes), otherwise flat pieces buckle; default stitch ratio is π/3.
  The natural layout uses *effective* round counts (¼ prev + ½ own + ¼ next, `effectiveCounts`) so
  alternating increase/plain rounds give a smooth profile, not a staircase; no smoothing slider.
  Stuffing = long-range graph-distance pairs (`src/sim/metric.ts`) capped by each pair's reach, applied
  as a damped force; no pressure model. Ideas from CrochetPARADE (GPL-3.0): never copy its code.
- Réaliste rendering: "Fil" (instanced yarn tubes over a darker surface, default) or "Surface";
  optional per-round colours and tension highlighting (`src/sim/tension.ts`).
- Persistence goes through the async `ProjectStore` interface (`src/storage/`) so a server API
  (auth + DB, to be hosted on "lipsumario") can replace localStorage without UI changes.
- Run `npm test` and `npm run build` before committing.
- Git: work on branches and open PRs against `main`; never push to `main` directly.
- Deployment: GitHub Pages via `.github/workflows/pages.yml` (push to `main` or manual run). The Vite `base`
  is `/crochet-ide/` for build/preview, `/` for dev; `BASE_PATH` overrides it.
