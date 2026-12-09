/**
 * Turns analyzed rounds into a simple structural 3D model, independent of the
 * renderer. It is not meant to be realistic: it shows each round as a ring of
 * stitches and which stitch of the previous round each stitch is worked into.
 *
 * Geometry: a stitch is 1 unit tall and STITCH_WIDTH wide, so a ring of n
 * stitches has radius n·w / 2π. Consecutive rings are 1 unit apart along the
 * fabric: Δr comes from the stitch counts and Δy = √(1 − Δr²). With w = π/3,
 * adding 6 stitches per round would give a flat disc; every round is lifted
 * by at least MIN_ROUND_STEP instead so that no two rounds overlap and every
 * link stays visible (flat parts become shallow cones). A constant count gives
 * a tube, and decreases close the piece back up.
 */
import type { Round } from "../pattern";

export const STITCH_HEIGHT = 1;
export const STITCH_WIDTH = Math.PI / 3;
/** Minimum height between two rounds, for readability. */
export const MIN_ROUND_STEP = 0.45;

/** Index used in `parents` for the centre of the magic ring. */
export const MAGIC_RING = -1;

export interface Ring {
  /** Index into the rounds array, or -1 for the magic ring centre. */
  round: number;
  radius: number;
  y: number;
}

export interface PlacedStitch {
  round: number;
  /** Stitch type id (`ms`, `aug`, `dim`, …) that produced this stitch. */
  type: string;
  x: number;
  y: number;
  z: number;
  /**
   * Indices (into `Shape.stitches`) of the previous-round stitches this one
   * is worked into, or [MAGIC_RING] for round 1.
   */
  parents: number[];
}

export interface Shape {
  /** Profile from the centre of the magic ring to the last round. */
  rings: Ring[];
  stitches: PlacedStitch[];
  height: number;
  maxRadius: number;
}

export function ringRadius(stitchCount: number): number {
  return (stitchCount * STITCH_WIDTH) / (2 * Math.PI);
}

export function buildShape(rounds: Round[]): Shape {
  const rings = profile(rounds);
  const stitches: PlacedStitch[] = [];
  // Global indices of the stitches of the previous round.
  let previous: number[] = [];

  rounds.forEach((round, index) => {
    const { radius, y } = rings[index + 1];
    const n = round.produced;
    const current: number[] = [];
    let used = 0; // stitches of the previous round consumed so far

    for (const stitch of round.stitches) {
      const parents =
        round.start || previous.length === 0
          ? [MAGIC_RING]
          : // On a count mismatch, wrap around rather than dropping links.
            Array.from({ length: stitch.consumes }, (_, i) => previous[(used + i) % previous.length]);
      used += stitch.consumes;
      for (let p = 0; p < stitch.produces; p++) {
        const angle = (2 * Math.PI * (current.length + 0.5)) / n;
        current.push(stitches.length);
        stitches.push({
          round: index,
          type: stitch.id,
          x: radius * Math.cos(angle),
          y,
          z: radius * Math.sin(angle),
          parents,
        });
      }
    }
    previous = current;
  });

  return {
    rings,
    stitches,
    height: rings[rings.length - 1].y,
    maxRadius: Math.max(...rings.map((r) => r.radius)),
  };
}

/** One ring per round, from the stitch counts alone. */
function profile(rounds: Round[]): Ring[] {
  return ringProfile(rounds.map((r) => r.produced));
}

export interface ProfileOptions {
  width?: number;
  height?: number;
  /** Minimum height between rounds (0 for the natural, possibly flat, layout). */
  minStep?: number;
}

/**
 * Rings for the given stitch counts: radius from the count, and rounds one
 * stitch height apart along the fabric (Δy = √(h² − Δr²), at least `minStep`).
 */
export function ringProfile(
  counts: number[],
  { width = STITCH_WIDTH, height = STITCH_HEIGHT, minStep = MIN_ROUND_STEP }: ProfileOptions = {},
): Ring[] {
  const rings: Ring[] = [{ round: MAGIC_RING, radius: 0, y: 0 }];
  counts.forEach((count, index) => {
    const prev = rings[rings.length - 1];
    const radius = (count * width) / (2 * Math.PI);
    let dr = radius - prev.radius;
    let dy = minStep;
    if (index > 0) {
      // More increases than a flat disc can hold would ruffle; keep it flat.
      dr = Math.max(-height, Math.min(height, dr));
      dy = Math.max(minStep, Math.sqrt(Math.max(0, height ** 2 - dr ** 2)));
    }
    rings.push({ round: index, radius: prev.radius + dr, y: prev.y + dy });
  });
  return rings;
}
