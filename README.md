# crochet-ide

A notebook for crochet patterns (amigurumi, worked in the round): a text editor
for the pattern with IDE-like stitch counting, and a live 3D preview of the
resulting piece. The user interface is in French.

![Editor and 3D preview](docs/screenshots/01-sphere.png)

## Running it

Requires Node.js 20+.

```sh
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests (Vitest)
npm run build      # type-check + production build in dist/
```

The pattern is saved automatically in the browser (localStorage).

## Pattern syntax

One line = one round. Blank lines and comments are ignored.

| Stitch | Meaning                                   | Uses | Makes |
| ------ | ----------------------------------------- | ---- | ----- |
| `ms`   | maille serrée (single crochet)            | 1    | 1     |
| `aug`  | augmentation (2 stitches in one)          | 1    | 2     |
| `dim`  | diminution (2 stitches worked together)   | 2    | 1     |

- **Counts** go before a stitch: `6 ms`. Without a count, it is 1: `ms, aug`.
- **Items** are separated by commas: `1 ms, 1 aug`.
- **Groups** in parentheses are repeated with `*N` (or `×N`): `(1 ms, 1 aug)*6`.
  A count before a group also repeats it (`2 (ms, aug)`); groups can be nested.
- **Comments** start with `#` and run to the end of the line.
- Keywords are case-insensitive; whitespace doesn't matter.

Example (a ball):

```
# Boule — dans un cercle magique
6 ms
6 aug
(1 ms, 1 aug)*6
(2 ms, 1 aug)*6
30 ms            # repeat as needed
(2 ms, 1 dim)*6
(1 ms, 1 dim)*6
6 dim
```

### What the editor checks

- Each line shows the stitch count it ends with (`→ 18`), and the round number
  in the gutter (`R3`).
- The first round is worked into a magic ring. Every following round must use
  exactly as many stitches as the previous round has: `(1 ms, 1 aug)*5` after a
  round of 12 is flagged as `→ 15 (10/12)` with an explanation.
- Syntax errors are shown inline, in French, at the faulty position.

## Project layout

```
src/pattern/   Parser, stitch counting and round checks. Pure TypeScript, no
               DOM/editor dependency, fully unit-tested. Start here.
  stitches.ts  Stitch registry — add a stitch here and the parser, counts,
               highlighting, completion and preview all pick it up.
src/editor/    CodeMirror 6 integration (highlighting, count annotations,
               diagnostics, autocompletion).
src/preview/   3D preview: shape.ts builds the geometry (pure, tested),
               scene.ts renders it with three.js.
src/storage/   ProjectStore interface; localStorage implementation for now.
```

## How the 3D preview is built

Each round is a ring of stitches. A stitch is 1 unit tall and π/3 wide, so a
round of *n* stitches has a natural radius of *n*/6 and adding 6 stitches per
round makes a flat disc, as in real amigurumi. A short relaxation then
simulates stuffing: rounds keep their height, rings are pushed outward and
pulled back towards their natural size, so a "disc + tube + disc" ball pattern
comes out as a ball. Stitches are coloured by type (aug in green, dim in red);
the round under the editor cursor is outlined.

## Technical choices

- **Vite + React + TypeScript**: fast dev loop, a plain static build today, and
  an easy path to a server-backed app (auth, database) later.
- **CodeMirror 6**: small, extensible editor with first-class support for
  inline widgets, linting and autocompletion.
- **three.js**: the standard WebGL library; used directly (no React wrapper) to
  keep the render loop simple and on-demand.
- **Vitest** for unit tests.
