/**
 * Builds the physical model of a piece from its stitch structure: particles,
 * distance constraints and a triangulated surface. Pure data, no rendering.
 *
 * Particle 0 is the centre of the start (magic ring); particle i + 1 is
 * stitch i of the structural shape (see preview/shape.ts).
 */
import { MAGIC_RING, type Shape } from "../preview/shape";

export type ConstraintKind =
  /** Neighbouring stitches of the same round. */
  | "round"
  /** A stitch and a stitch of the previous round it is worked into. */
  | "parent"
  /** Round 1 stitches and the centre of the magic ring. */
  | "start"
  /** Second neighbours: resist bending along a round. */
  | "bend-round"
  /** Stitch and grandparent: resist bending across rounds. */
  | "bend-parent";

export interface Constraint {
  a: number;
  b: number;
  rest: number;
  stiffness: number;
  kind: ConstraintKind;
}

export interface StitchGraphOptions {
  /** Height of a stitch (scene units). */
  stitchHeight?: number;
  /** Width / height ratio of a stitch; a single crochet is roughly square. */
  widthRatio?: number;
  /** Stiffness (0–1) of the bending constraints. */
  bendStiffness?: number;
  /** Stiffness (0–1) of the stitch links; below 1 the yarn stretches a little under stuffing. */
  linkStiffness?: number;
}

export interface StitchGraph {
  particleCount: number;
  /** Initial positions (x, y, z per particle), from the structural layout. */
  positions: Float32Array;
  /** Particles that never move (the magic ring centre). */
  pinned: Uint8Array;
  constraints: Constraint[];
  /** Surface triangles (particle indices), consistently wound. */
  triangles: Uint32Array;
  /** Particle range [start, end) of each round, in order. */
  rounds: { start: number; end: number }[];
}

export function buildStitchGraph(shape: Shape, options: StitchGraphOptions = {}): StitchGraph {
  const h = options.stitchHeight ?? 1;
  const w = h * (options.widthRatio ?? 1);
  const bend = options.bendStiffness ?? 0.05;
  const link = options.linkStiffness ?? 0.3;
  const n = shape.stitches.length + 1;
  const positions = new Float32Array(n * 3);
  const pinned = new Uint8Array(n);
  pinned[0] = 1;
  const constraints: Constraint[] = [];
  const triangles: number[] = [];
  const rounds: { start: number; end: number }[] = [];

  // Initial layout: the structural shape, rescaled to the chosen stitch size
  // (it uses height 1, width π/3) plus a little noise to break symmetry, so
  // over-increased pieces can ruffle.
  let seed = 12345;
  const noise = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return (seed / 0x7fffffff - 0.5) * 0.02 * h;
  };
  const radial = w / (Math.PI / 3);
  shape.stitches.forEach((st, i) => {
    positions[(i + 1) * 3] = st.x * radial + noise();
    positions[(i + 1) * 3 + 1] = st.y * h + noise();
    positions[(i + 1) * 3 + 2] = st.z * radial + noise();
  });

  for (let i = 0; i < shape.stitches.length; ) {
    const round = shape.stitches[i].round;
    let end = i;
    while (end < shape.stitches.length && shape.stitches[end].round === round) end++;
    rounds.push({ start: i + 1, end: end + 1 });
    i = end;
  }

  const diag = Math.hypot(h, w / 2);
  rounds.forEach(({ start, end }, r) => {
    const count = end - start;
    const ringRadius = (count * w) / (2 * Math.PI);
    // Same-round neighbours, closed loop.
    if (count > 1) {
      for (let p = start; p < end; p++) {
        const q = p + 1 < end ? p + 1 : start;
        if (count === 2 && p === end - 1) break;
        constraints.push({ a: p, b: q, rest: w, stiffness: link, kind: "round" });
      }
    }
    // Bending along the round: the second neighbour sits on the ring's arc.
    if (count > 3) {
      const chord = 2 * ringRadius * Math.sin((2 * Math.PI) / count);
      for (let p = start; p < end; p++) {
        const q = start + ((p - start + 2) % count);
        constraints.push({ a: p, b: q, rest: chord, stiffness: bend, kind: "bend-round" });
      }
    }
    // Links to the round below.
    for (let p = start; p < end; p++) {
      const parents = shape.stitches[p - 1].parents;
      if (parents[0] === MAGIC_RING) {
        constraints.push({ a: p, b: 0, rest: Math.max(ringRadius, 0.3 * w), stiffness: link, kind: "start" });
        continue;
      }
      // Increases (shared parent) and decreases (two parents) lean sideways.
      const shared =
        parents.length === 1 &&
        ((p > start && sameParents(shape, p - 1, p)) || (p + 1 < end && sameParents(shape, p + 1, p)));
      const rest = parents.length > 1 || shared ? diag : h;
      for (const parent of parents) {
        constraints.push({ a: p, b: parent + 1, rest, stiffness: link, kind: "parent" });
        // Bending across rounds: the grandparent is two stitches below.
        const grand = shape.stitches[parent].parents[0];
        if (grand !== MAGIC_RING && parents.length === 1) {
          constraints.push({ a: p, b: grand + 1, rest: 2 * h, stiffness: bend, kind: "bend-parent" });
        }
      }
    }
    // Surface between this round and the one below (or the centre).
    if (r === 0 || shape.stitches[start - 1].parents[0] === MAGIC_RING) {
      for (let p = start; p < end; p++) {
        const q = p + 1 < end ? p + 1 : start;
        triangles.push(0, q, p);
      }
    } else {
      loft(shape, rounds[r - 1], { start, end }, triangles);
    }
  });

  return { particleCount: n, positions, pinned, constraints, triangles: Uint32Array.from(triangles), rounds };
}

function sameParents(shape: Shape, a: number, b: number): boolean {
  const pa = shape.stitches[a - 1].parents;
  const pb = shape.stitches[b - 1].parents;
  return pa.length === 1 && pb.length === 1 && pa[0] === pb[0];
}

/**
 * Triangulates the band between two consecutive rounds (A below, B above),
 * walking both rings in order. Each B stitch is placed, along A, at the
 * average position of its parents, so triangles follow the real links.
 */
function loft(
  shape: Shape,
  A: { start: number; end: number },
  B: { start: number; end: number },
  out: number[],
): void {
  const m = A.end - A.start;
  const n = B.end - B.start;
  // Position of each B stitch along A, in "A stitch" units, made monotone.
  const tB: number[] = [];
  for (let j = 0; j < n; j++) {
    const parents = shape.stitches[B.start + j - 1].parents.map((p) => p + 1 - A.start);
    let t = parents.reduce((s, x) => s + x, 0) / parents.length;
    if (parents.length > 1 && Math.max(...parents) - Math.min(...parents) > 1) t = Math.max(...parents) + 0.5;
    while (j > 0 && t < tB[j - 1]) t += m;
    tB.push(t);
  }
  let i = 0;
  let j = 0;
  const a = (k: number) => A.start + (k % m);
  const b = (k: number) => B.start + (k % n);
  while (i < m || j < n) {
    const nextA = i + 1;
    const nextB = j + 1 < n ? tB[j + 1] : tB[0] + m;
    if (j >= n || (i < m && nextA <= nextB)) {
      out.push(a(i), a(i + 1), b(j));
      i++;
    } else {
      out.push(a(i), b(j + 1), b(j));
      j++;
    }
  }
}
