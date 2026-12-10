# crochet-ide

A notebook for crochet patterns (amigurumi, worked in the round): a text editor
for the pattern with IDE-like stitch counting, and a live 3D preview of the
resulting piece. The user interface is in French.

| Structure | Réaliste |
| --- | --- |
| ![Structure view](docs/screenshots/01-ball.png) | ![Realistic view, yarn](docs/screenshots/04-ball-realistic.png) |

Try it online: https://lipsumar.github.io/crochet-ide/ (works on phones too:
in portrait, "Patron" / "Aperçu 3D" tabs at the bottom; one finger rotates the
preview, pinch zooms).

## Running it

Requires Node.js 20+.

```sh
npm install
npm run dev        # http://localhost:5173
npm test           # unit tests (Vitest)
npm run build      # type-check + production build in dist/
npm run preview    # serve the build at http://localhost:4173/crochet-ide/
```

### Deployment

The site is published on GitHub Pages by `.github/workflows/pages.yml`. It
runs on every push to `main`, and it can also be run by hand from the Actions
tab ("Run workflow"). Production builds use the base path `/crochet-ide/`; set
`BASE_PATH=/` to build for a domain root (e.g. a future self-hosted server).

The pattern is saved automatically in the browser (localStorage). The
**Exemples** menu loads ready-made patterns (ball, egg, cone, cup, bowl,
mushroom cap, flat and ruffled discs), defined in `src/examples.ts`.

## Pattern syntax

One line = one round (or a range of identical rounds). Every round line starts
with its number. Blank lines and comments are ignored.

```
# Boule
1: cm 6
2: 6 aug
3: (1 ms, 1 aug)*6
4: (2 ms, 1 aug)*6
5: (3 ms, 1 aug)*6
6-10: 30 ms          # 5 identical rounds
11: (3 ms, 1 dim)*6
12: (2 ms, 1 dim)*6
13: (1 ms, 1 dim)*6
14: 6 dim
```

### Round numbers

- `3:` describes round 3; `5-15:` describes rounds 5 to 15 with the same
  instructions (they must keep the stitch count unchanged).
- Numbers start at 1 and follow on with no gaps or overlaps. A missing or
  repeated round is reported, and the following lines are checked against the
  numbers as written, so one mistake is reported once and not on every line after it.
- Pressing Enter at the end of a line starts the next line with the next number.

### Start (round 1)

Round 1 is a start instruction, alone on its line:

| Start  | Meaning                                         |
| ------ | ----------------------------------------------- |
| `cm N` | cercle magique (magic ring) with N single crochets |

Starts are defined in `STARTS` (`src/pattern/stitches.ts`), so others (e.g. a
chain start) can be added later. A start is only allowed in round 1, and
round 1 must be a start.

### Stitches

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

### What the editor checks

- Each line shows the stitch count it ends with (`→ 18`), and `×5` for a range.
- Every round after the start must use exactly as many stitches as the
  previous round has: `(1 ms, 1 aug)*5` after a round of 12 is flagged as
  `→ 15 (10/12)` with an explanation.
- Syntax and numbering errors are shown inline, in French, at the faulty position.

## Project layout

```
src/pattern/   Parser, stitch counting and round checks. Pure TypeScript, no
               DOM/editor dependency, fully unit-tested. Start here.
  stitches.ts  Stitch registry — add a stitch here and the parser, counts,
               highlighting, completion and preview all pick it up.
src/editor/    CodeMirror 6 integration (highlighting, count annotations,
               diagnostics, autocompletion).
src/preview/   3D preview: shape.ts builds the structural layout (pure,
               tested), scene.ts renders it with three.js, realistic.ts
               renders the simulated surface.
src/sim/       Physical model: graph.ts (particles, constraints, surface) and
               simulation.ts (position-based dynamics). Pure, tested.
src/storage/   ProjectStore interface; localStorage implementation for now.
```

## 3D preview

Two views, switched with the **Structure / Réaliste** toggle in the preview.

### Structure

The stitch graph, not a realistic rendering:

- each stitch is a dot, coloured by type (aug in green, dim in red), and the
  start (magic ring) is the dark dot at the centre;
- **blue** lines link neighbouring stitches of the same round;
- **orange** lines link each stitch to the stitch(es) of the previous round it
  is worked into, so an `aug` shows as a fork and a `dim` as a join;
- the round(s) of the line under the editor cursor are drawn in **pink** on top
  of everything.

Geometry: a stitch is 1 unit tall and π/3 wide, so a round of *n* stitches has
a radius of *n*/6. Each round is lifted by at least 0.45, so parts that would
be flat (a 6-per-round increase disc) become shallow cones: no two rounds overlap
and no link is hidden. A constant count makes a tube; decreases close it up.

### Réaliste

A physics simulation of the same graph (`src/sim/`). It is drawn as **Fil**
(yarn: a tube along every yarn link, along the round and down into the round
below, over a darker underlay; the default) or as **Surface** (a smooth
surface with the rounds as faint ridges). Options: one colour per round
("Couleur par rang"), and loose/tight highlighting ("Tension des mailles":
links more than 15% longer than their rest length in red, more than 15%
shorter in blue). The simulation uses position-based dynamics:

- **Particles**: one per stitch, plus the centre of the magic ring, which is pinned.
- **Distance constraints**, whose rest lengths come from the *natural layout*
  of the rounds (each round a ring as long as its stitch count, rounds one
  stitch height apart). A piece that can take that shape, like a flat disc,
  is at rest from the start:
  - neighbours in a round: the chord between neighbours on the ring;
  - a stitch and the stitch(es) it is worked into: their distance in the
    natural layout, so increases and decreases lean sideways;
  - round 1 and the centre: the radius of round 1.
  Links are slightly elastic (stiffness 0.3), so stuffing can stretch them a little.
- **Smoothed round lengths**: each round's rest circumference uses an
  *effective* stitch count, ¼ of the previous round + ½ of its own + ¼ of the
  next one, rather than its exact count. With exact counts, a plain round is as
  long as the round below, so it has to go straight up, while an increase round
  slants outwards. A cone with increases every other round then comes out as a
  staircase. Real yarn stretches enough to share each increase with the
  neighbouring rounds, and real cones are smooth. The filter leaves any steady
  rate of increase unchanged: flat discs, the increase part of a ball, tubes.
  It turns alternating rounds (9, 9, 12, 12, …) into an even progression
  (8.25, 9.75, 11.25, 12.75, …), keeps the average size, and only slightly
  rounds real corners, where increases stop. The stitches stretch or shrink by
  less than 10% compared with their nominal size. There is no setting for it.
- **Bending resistance**: weak constraints between second neighbours (along a
  round) and between a stitch and its grandparent (across rounds).
- **Stuffing**: long-range distances through the fabric. For pairs of
  stitches that are not directly linked (up to a hop radius that grows with
  the piece), the shortest distance along the surface is computed once. It
  uses Dijkstra over the surface edges, plus shortcuts to second neighbours
  that straighten zigzag paths, so flat pieces stay flat. Each pair also gets
  a *reach*: how far apart it can get in space, i.e. the chord of a sphere as
  wide as the widest round between the two stitches. Then stitches closer
  than a fraction of their reach are pushed apart. Far-apart stitches of a
  ball end up about a diameter apart, which rounds it out, while a tube or a
  disc is not inflated (going around a round, stitches can't be further
  apart than a diameter).
  - The push is a damped force that fades in, holds, then fades down to 35%.
  - Any rigid spin is removed each step, so pieces settle instead of creeping.
  - For large pieces, only every k-th stitch is a source of pairs (budget of
    60,000 pairs).
  - The stuffing amount sets the push ratio (0.92–1.18 of the reach). It can
    be switched off.
  - This replaces an earlier pressure model. The idea of using graph distances
    comes from CrochetPARADE's documentation (implemented independently; no
    code used).
- **Gravity**: off by default; can be switched on.
- **Stitch proportions**: width/height defaults to π/3 ≈ 1.05, the ratio at
  which 6 increases per round lie flat, as they do in real amigurumi; a single
  crochet is roughly square. Adjustable with a slider: narrower stitches make
  the same disc cup into a cone, wider ones make it ruffle.

The surface is triangulated from the graph itself, round by round. Each band
between two rounds follows the real parent links.

The simulation starts from the natural layout and runs in the animation loop
within an 8 ms budget per frame, so you see it settle (usually in well under a
second) and it never blocks typing. It restarts when the pattern or a setting
changes. Sanity checks in `src/sim/*.test.ts`: a ball pattern comes out round,
stuffing inflates and rounds it, a flat circle stays flat even when stuffed,
a circle with too many increases ruffles (as in real crochet), a cylinder
stays a tube, a cone with increases every other round has an even profile,
nothing spins, and tension is measured against rest lengths.

![A circle with too many increases ruffles](docs/screenshots/05-ruffle.png)

Smoothed round lengths, before and after (cone with increases every other
round; Emmanuel's cone; the ball is unaffected):

![Cone, Fil, before/after](docs/screenshots/10-cone-fil-avant-apres.png)
![Emmanuel's cone, Surface, before/after](docs/screenshots/15-emmanuel-surface-avant-apres.png)
![Ball, before/after: unchanged](docs/screenshots/12-ball-unchanged.png)

## Technical choices

- **Vite + React + TypeScript**: fast dev loop, a plain static build today, and
  an easy path to a server-backed app (auth, database) later.
- **CodeMirror 6**: small, extensible editor with first-class support for
  inline widgets, linting and autocompletion.
- **three.js**: the standard WebGL library; used directly (no React wrapper) to
  keep the render loop simple and on-demand.
- **Vitest** for unit tests.
