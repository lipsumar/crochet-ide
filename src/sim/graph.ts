/**
 * Builds the physical model of a piece from its stitch structure: particles,
 * distance constraints and a triangulated surface. Pure data, no rendering.
 *
 * Particle 0 is the centre of the start (magic ring); particle i + 1 is
 * stitch i of the structural shape (see preview/shape.ts).
 */
import { MAGIC_RING, ringProfile, type Shape } from "../preview/shape";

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

export const DEFAULT_WIDTH_RATIO = Math.PI / 3;

export interface StitchGraphOptions {
  /** Height of a stitch (scene units). */
  stitchHeight?: number;
  /**
   * Width / height ratio of a stitch. A single crochet is roughly square;
   * the default π/3 ≈ 1.05 is the ratio at which 6 increases per round lie
   * flat, as they do in real amigurumi.
   */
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

/**
 * Effective stitch count of each round, for rest lengths: ¼ previous + ½ own
 * + ¼ next (the first and last rounds keep their own count).
 *
 * With exact counts, a plain round has the same circumference as the round
 * below and must go straight up, while an increase round slants outwards: a
 * cone with increases every other round comes out as a staircase. Real yarn
 * stretches enough to share each increase with the neighbouring rounds, so a
 * real cone is smooth. This filter models that: it leaves any steady rate of
 * increase unchanged (flat discs, the increase part of a ball), turns
 * alternating rounds (9, 9, 12, 12…) into an even progression (8.25, 9.75,
 * 11.25, 12.75…), keeps the average count, and only slightly rounds real
 * corners (where increases stop).
 */
export function effectiveCounts(counts: number[]): number[] {
  return counts.map((c, i) =>
    i === 0 || i === counts.length - 1 ? c : 0.25 * counts[i - 1] + 0.5 * c + 0.25 * counts[i + 1],
  );
}

export function buildStitchGraph(shape: Shape, options: StitchGraphOptions = {}): StitchGraph {
  const h = options.stitchHeight ?? 1;
  const w = h * (options.widthRatio ?? DEFAULT_WIDTH_RATIO);
  const bend = options.bendStiffness ?? 0.15;
  const link = options.linkStiffness ?? 0.3;
  const n = shape.stitches.length + 1;
  const positions = new Float32Array(n * 3);
  const pinned = new Uint8Array(n);
  pinned[0] = 1;
  const constraints: Constraint[] = [];
  const triangles: number[] = [];
  const rounds: { start: number; end: number }[] = [];

  for (let i = 0; i < shape.stitches.length; ) {
    const round = shape.stitches[i].round;
    let end = i;
    while (end < shape.stitches.length && shape.stitches[end].round === round) end++;
    rounds.push({ start: i + 1, end: end + 1 });
    i = end;
  }

  // Initial layout: the natural geometry of the rounds, from their effective
  // counts (flat where 6-per-round
  // increases make a flat disc, unlike the lifted structure view), at the
  // structure view's angles, plus a little noise to break symmetry so
  // over-increased pieces can ruffle.
  let seed = 12345;
  const noise = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return (seed / 0x7fffffff - 0.5) * 0.02 * h;
  };
  const effective = effectiveCounts(rounds.map((r) => r.end - r.start));
  const rings = ringProfile(
    effective,
    { width: w, height: h, minStep: 0 },
  );
  const natural = new Float32Array(n * 3);
  shape.stitches.forEach((st, i) => {
    const ring = rings[st.round + 1];
    const angle = Math.atan2(st.z, st.x);
    natural[(i + 1) * 3] = ring.radius * Math.cos(angle);
    natural[(i + 1) * 3 + 1] = ring.y;
    natural[(i + 1) * 3 + 2] = ring.radius * Math.sin(angle);
  });
  for (let i = 3; i < n * 3; i++) positions[i] = natural[i] + noise();
  // Rest length of links across rounds: their length in the natural layout,
  // so a piece that can take its natural shape is at rest there.
  const restOf = (a: number, b: number) =>
    Math.hypot(natural[a * 3] - natural[b * 3], natural[a * 3 + 1] - natural[b * 3 + 1], natural[a * 3 + 2] - natural[b * 3 + 2]);
  // Bending rest between a stitch and its grandparent: the natural distance,
  // with the profile part (across rounds) straightened. Kinks between flat
  // increase rounds and vertical plain rounds get smoothed, while a flat disc,
  // whose profile is already straight, stays at rest.
  const ringOf = (p: number) => rings[shape.stitches[p - 1].round + 1];
  const straightRest = (child: number, grand: number) => {
    const c = ringOf(child);
    const g = ringOf(grand);
    const mid = rings[shape.stitches[child - 1].round];
    const chord = Math.hypot(c.radius - g.radius, c.y - g.y);
    const straight = Math.hypot(c.radius - mid.radius, c.y - mid.y) + Math.hypot(mid.radius - g.radius, mid.y - g.y);
    return Math.sqrt(Math.max(0, restOf(child, grand) ** 2 - chord ** 2 + straight ** 2));
  };

  rounds.forEach(({ start, end }, r) => {
    const count = end - start;
    // Natural radius from the effective (smoothed) count; see effectiveCounts.
    const ringRadius = (effective[r] * w) / (2 * Math.PI);
    // Same-round neighbours, closed loop. The rest length is the chord between
    // neighbours on the natural ring (slightly less than a stitch width for
    // small rounds); using the full width would make every round too long
    // and buckle flat pieces.
    const neighbour = count > 1 ? 2 * ringRadius * Math.sin(Math.PI / count) : w;
    if (count > 1) {
      for (let p = start; p < end; p++) {
        const q = p + 1 < end ? p + 1 : start;
        if (count === 2 && p === end - 1) break;
        constraints.push({ a: p, b: q, rest: neighbour, stiffness: link, kind: "round" });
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
        constraints.push({ a: p, b: 0, rest: Math.max(restOf(p, 0), 0.3 * w), stiffness: link, kind: "start" });
        continue;
      }
      // Increases and decreases lean sideways: their natural length is longer.
      for (const parent of parents) {
        constraints.push({ a: p, b: parent + 1, rest: restOf(p, parent + 1), stiffness: link, kind: "parent" });
        // Bending across rounds: the grandparent is two stitches below.
        const grand = shape.stitches[parent].parents[0];
        if (grand !== MAGIC_RING && parents.length === 1) {
          constraints.push({
            a: p,
            b: grand + 1,
            rest: straightRest(p, grand + 1),
            stiffness: bend,
            kind: "bend-parent",
          });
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
