/**
 * Stitch tension: how much each yarn link is stretched or compressed
 * compared to its rest length. Used to highlight loose and tight stitches.
 */
import type { ConstraintKind, StitchGraph } from "./graph";

/** Links that are actual yarn: along a round, into the round below, into the ring. */
export const YARN_KINDS: readonly ConstraintKind[] = ["round", "parent", "start"];

/** Strain beyond which a link counts as too tight (+) or too loose (−). */
export const TENSION_THRESHOLD = 0.15;

/** Indices into graph.constraints of the yarn links. */
export function yarnLinks(graph: StitchGraph): number[] {
  const out: number[] = [];
  graph.constraints.forEach((c, i) => {
    if (YARN_KINDS.includes(c.kind)) out.push(i);
  });
  return out;
}

/** Relative strain (length / rest − 1) of the given links, in `out`. */
export function linkStrains(graph: StitchGraph, positions: Float32Array, links: number[], out: Float32Array): void {
  for (let k = 0; k < links.length; k++) {
    const c = graph.constraints[links[k]];
    const a = c.a * 3;
    const b = c.b * 3;
    const d = Math.hypot(positions[b] - positions[a], positions[b + 1] - positions[a + 1], positions[b + 2] - positions[a + 2]);
    out[k] = d / c.rest - 1;
  }
}

/**
 * Per-particle strain: the strain of its most strained incident link (signed),
 * for colouring a surface.
 */
export function particleStrains(graph: StitchGraph, links: number[], strains: Float32Array, out: Float32Array): void {
  out.fill(0);
  for (let k = 0; k < links.length; k++) {
    const c = graph.constraints[links[k]];
    const s = strains[k];
    if (Math.abs(s) > Math.abs(out[c.a])) out[c.a] = s;
    if (Math.abs(s) > Math.abs(out[c.b])) out[c.b] = s;
  }
}

/** Colour mix for a strain: 0 = neutral, then towards red (tight) or blue (loose). */
export function tensionLevel(strain: number): { tight: number; loose: number } {
  const over = (Math.abs(strain) - TENSION_THRESHOLD) / TENSION_THRESHOLD;
  const level = Math.min(1, Math.max(0, over));
  return strain > 0 ? { tight: level, loose: 0 } : { tight: 0, loose: level };
}
