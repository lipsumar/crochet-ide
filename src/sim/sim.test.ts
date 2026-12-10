import { describe, expect, it } from "vitest";
import { analyzePattern } from "../pattern";
import { buildShape } from "../preview/shape";
import { buildStitchGraph, DEFAULT_WIDTH_RATIO, effectiveCounts, type StitchGraph } from "./graph";
import { Simulation, type SimulationOptions } from "./simulation";

const PATTERNS = {
  // 6, 12, 18, 24, 24…, 18, 12, 6
  ball: "1: cm 6\n2: 6 aug\n3: (1 ms, 1 aug)*6\n4: (2 ms, 1 aug)*6\n5-9: 24 ms\n10: (2 ms, 1 dim)*6\n11: (1 ms, 1 dim)*6\n12: 6 dim",
  disc: "1: cm 6\n2: 6 aug\n3: (1 ms, 1 aug)*6\n4: (2 ms, 1 aug)*6\n5: (3 ms, 1 aug)*6",
  ruffle: "1: cm 6\n2: 6 aug\n3: 12 aug\n4: 24 aug",
  tube: "1: cm 6\n2: 6 aug\n3: (1 ms, 1 aug)*6\n4-15: 18 ms",
  // Increases every other round (as in the "Cône" example).
  cone: "1: cm 6\n2: (1 ms, 1 aug)*3\n3: 9 ms\n4: (2 ms, 1 aug)*3\n5: 12 ms\n6: (3 ms, 1 aug)*3\n7: 15 ms\n8: (4 ms, 1 aug)*3\n9: 18 ms\n10: (5 ms, 1 aug)*3\n11: 21 ms\n12: (6 ms, 1 aug)*3",
};

/** Mean radius of each round around its own centre. */
function roundRadii(sim: Simulation): number[] {
  const x = sim.positions;
  return sim.graph.rounds.map(({ start, end }) => {
    const n = end - start;
    const c = [0, 0, 0];
    for (let p = start; p < end; p++) for (let k = 0; k < 3; k++) c[k] += x[p * 3 + k] / n;
    let r = 0;
    for (let p = start; p < end; p++) r += Math.hypot(x[p * 3] - c[0], x[p * 3 + 1] - c[1], x[p * 3 + 2] - c[2]) / n;
    return r;
  });
}

const graphOf = (text: string) => buildStitchGraph(buildShape(analyzePattern(text).rounds));

function settle(text: string, options: SimulationOptions = {}) {
  const sim = new Simulation(graphOf(text), options);
  let steps = 0;
  while (steps < 3000 && sim.step() > 5e-4) steps++;
  const { min, max } = sim.bounds();
  const size = max.map((v, k) => v - min[k]);
  return { sim, steps, width: Math.max(size[0], size[2]), height: size[1] };
}

/** Coefficient of variation of the distance of stitches to their centroid. */
function roundness(sim: Simulation): number {
  const x = sim.positions;
  const n = x.length / 3 - 1;
  const c = [0, 0, 0];
  for (let i = 1; i <= n; i++) for (let k = 0; k < 3; k++) c[k] += x[i * 3 + k] / n;
  const d = Array.from({ length: n }, (_, i) =>
    Math.hypot(x[(i + 1) * 3] - c[0], x[(i + 1) * 3 + 1] - c[1], x[(i + 1) * 3 + 2] - c[2]),
  );
  const mean = d.reduce((a, b) => a + b) / n;
  return Math.sqrt(d.reduce((a, b) => a + (b - mean) ** 2, 0) / n) / mean;
}

const count = (g: StitchGraph, kind: string) => g.constraints.filter((c) => c.kind === kind).length;

describe("buildStitchGraph", () => {
  it("has one particle per stitch plus the pinned magic ring centre", () => {
    const g = graphOf("1: cm 6\n2: 6 aug");
    expect(g.particleCount).toBe(1 + 6 + 12);
    expect(g.pinned[0]).toBe(1);
    expect([...g.pinned].slice(1).every((p) => p === 0)).toBe(true);
    expect(g.rounds).toEqual([
      { start: 1, end: 7 },
      { start: 7, end: 19 },
    ]);
  });

  it("links neighbours, parents and the start", () => {
    const g = graphOf("1: cm 6\n2: 6 aug\n3: 6 dim");
    expect(count(g, "round")).toBe(6 + 12 + 6);
    expect(count(g, "start")).toBe(6);
    expect(count(g, "parent")).toBe(12 + 6 * 2);
    // Every link joins existing, distinct particles.
    for (const c of g.constraints) {
      expect(c.a).not.toBe(c.b);
      expect(Math.max(c.a, c.b)).toBeLessThan(g.particleCount);
    }
  });

  it("gives leaning links (aug/dim) a longer rest length than straight ones", () => {
    // Rounds 2–4: 6 ms straight up. Round 5: 6 aug. Rounds 6–8: 12 ms. Round 9: 6 dim.
    // (Rounds next to a count change have smoothed rest lengths, see effectiveCounts.)
    const g = graphOf("1: cm 6\n2-4: 6 ms\n5: 6 aug\n6-8: 12 ms\n9: 6 dim\n10-12: 6 ms");
    const rests = (round: number) => {
      const { start, end } = g.rounds[round - 1];
      return g.constraints.filter((c) => c.kind === "parent" && c.a >= start && c.a < end).map((c) => c.rest);
    };
    for (const r of rests(3)) expect(r).toBeCloseTo(1);
    for (const r of rests(7)) expect(r).toBeCloseTo(1);
    expect(rests(5)).toHaveLength(12);
    for (const r of rests(5)) expect(r).toBeGreaterThan(1.05);
    expect(rests(9)).toHaveLength(12); // two parents per dim
    for (const r of rests(9)) expect(r).toBeGreaterThan(1.05);
  });

  it("smooths the effective stitch counts without changing steady progressions", () => {
    expect(effectiveCounts([6, 9, 9, 12, 12, 15])).toEqual([6, 8.25, 9.75, 11.25, 12.75, 15]);
    expect(effectiveCounts([6, 12, 18, 24, 30])).toEqual([6, 12, 18, 24, 30]);
    expect(effectiveCounts([18, 18, 18])).toEqual([18, 18, 18]);
  });

  it("takes rest lengths from the natural geometry and the stitch ratio", () => {
    const g = buildStitchGraph(buildShape(analyzePattern("1: cm 6\n2: 6 ms").rounds), { widthRatio: 1.3 });
    // Neighbours: chord between neighbours on a ring of 6 stitches of width 1.3.
    const radius = (6 * 1.3) / (2 * Math.PI);
    expect(g.constraints.find((c) => c.kind === "round")!.rest).toBeCloseTo(2 * radius * Math.sin(Math.PI / 6));
    // A stitch straight above another: one stitch height.
    expect(g.constraints.find((c) => c.kind === "parent")!.rest).toBeCloseTo(1);
  });

  it("starts at rest for a pattern that can lie flat", () => {
    const sim = new Simulation(graphOf(PATTERNS.disc), { stuffing: false });
    let steps = 0;
    while (steps < 3000 && sim.step() > 5e-4) steps++;
    expect(steps).toBeLessThan(50);
  });

  it("builds a consistently wound surface (each edge shared in opposite directions)", () => {
    for (const text of Object.values(PATTERNS)) {
      const g = graphOf(text);
      const directed = new Set<string>();
      const t = g.triangles;
      for (let i = 0; i < t.length; i += 3) {
        for (const [a, b] of [
          [t[i], t[i + 1]],
          [t[i + 1], t[i + 2]],
          [t[i + 2], t[i]],
        ]) {
          const key = `${a}>${b}`;
          expect(directed.has(key), `edge ${key} used twice in the same direction`).toBe(false);
          directed.add(key);
        }
      }
    }
  });

  it("triangulates each band with one triangle per stitch on both rounds", () => {
    const g = graphOf("1: cm 6\n2: 6 aug\n3: (1 ms, 1 aug)*6");
    expect(g.triangles.length / 3).toBe(6 + (6 + 12) + (12 + 18));
  });
});

describe("Simulation", () => {
  it("keeps the magic ring centre pinned", () => {
    const { sim } = settle(PATTERNS.ball);
    expect([...sim.positions.slice(0, 3)]).toEqual([0, 0, 0]);
  });

  it("keeps a flat circle flat even when stuffed", () => {
    const { width, height } = settle(PATTERNS.disc, { stuffing: true, pressure: 1 });
    expect(height / width).toBeLessThan(0.05);
  });

  it("does not spin", () => {
    const sim = new Simulation(graphOf(PATTERNS.ball));
    for (let i = 0; i < 800; i++) sim.step();
    const before = sim.positions.slice();
    for (let i = 0; i < 50; i++) sim.step();
    let moved = 0;
    for (let i = 0; i < before.length; i++) moved += Math.abs(sim.positions[i] - before[i]);
    expect(moved / (before.length / 3)).toBeLessThan(0.05);
  });

  it("settles quickly", () => {
    for (const text of [PATTERNS.ball, PATTERNS.disc, PATTERNS.tube]) {
      expect(settle(text, { stuffing: false }).steps).toBeLessThan(2000);
    }
    // Stuffed pieces keep a tiny creep (stuffing and stitch lengths can't
    // all be met); the view stops after 1500 steps, by which time it is small.
    for (const text of Object.values(PATTERNS)) {
      const sim = new Simulation(graphOf(text));
      let motion = Infinity;
      for (let i = 0; i < 1500; i++) motion = sim.step();
      expect(motion).toBeLessThan(0.005);
    }
  });

  it("turns a ball pattern into a ball", () => {
    const { sim, width, height } = settle(PATTERNS.ball);
    // Slightly squat, like a real 24-stitch ball with 5 plain rounds.
    expect(height / width).toBeGreaterThan(0.8);
    expect(height / width).toBeLessThan(1.15);
    // Widest round: 24 stitches → diameter ≈ 24 w / π.
    const diameter = (24 * DEFAULT_WIDTH_RATIO) / Math.PI;
    expect(width).toBeGreaterThan(0.85 * diameter);
    expect(width).toBeLessThan(1.25 * diameter);
    expect(roundness(sim)).toBeLessThan(0.06);
  });

  it("stuffing inflates and rounds the ball", () => {
    const empty = settle(PATTERNS.ball, { stuffing: false }).sim;
    const stuffed = settle(PATTERNS.ball, { stuffing: true, pressure: 1 }).sim;
    expect(stuffed.volume()).toBeGreaterThan(empty.volume() * 1.05);
    expect(roundness(stuffed)).toBeLessThan(roundness(empty));
  });

  it("keeps a flat circle flat", () => {
    const { width, height } = settle(PATTERNS.disc);
    expect(height / width).toBeLessThan(0.02);
  });

  it("ruffles a circle with too many increases", () => {
    const { width, height } = settle(PATTERNS.ruffle);
    expect(height / width).toBeGreaterThan(0.3);
  });

  it("keeps a cylinder a tube", () => {
    const { width, height } = settle(PATTERNS.tube);
    expect(width).toBeCloseTo((18 * DEFAULT_WIDTH_RATIO) / Math.PI, 0);
    // 12 straight rounds on top of a small base.
    expect(height).toBeGreaterThan(12);
    expect(height / width).toBeGreaterThan(1.8);
  });

  it("gives a cone with increases every other round a smooth profile, not a staircase", () => {
    for (const stuffing of [false, true]) {
      const { sim } = settle(PATTERNS.cone, { stuffing });
      const r = roundRadii(sim);
      // Skip the start and the last round (an open edge keeps its own count).
      const steps = r.slice(2, -1).map((v, i) => v - r[i + 1]);
      const mean = steps.reduce((a, b) => a + b) / steps.length;
      // Exact counts make steps alternate ≈ 0 / 0.5; smoothed, they are even.
      expect(mean).toBeGreaterThan(0.2);
      for (const d of steps) expect(Math.abs(d - mean)).toBeLessThan(0.35 * mean);
    }
  });
});
