import { describe, expect, it } from "vitest";
import { analyzePattern } from "../pattern";
import { buildShape } from "../preview/shape";
import { buildStitchGraph, type StitchGraph } from "./graph";
import { Simulation, type SimulationOptions } from "./simulation";

const PATTERNS = {
  // 6, 12, 18, 24, 24…, 18, 12, 6
  ball: "1: cm 6\n2: 6 aug\n3: (1 ms, 1 aug)*6\n4: (2 ms, 1 aug)*6\n5-9: 24 ms\n10: (2 ms, 1 dim)*6\n11: (1 ms, 1 dim)*6\n12: 6 dim",
  disc: "1: cm 6\n2: 6 aug\n3: (1 ms, 1 aug)*6\n4: (2 ms, 1 aug)*6\n5: (3 ms, 1 aug)*6",
  ruffle: "1: cm 6\n2: 6 aug\n3: 12 aug\n4: 24 aug",
  tube: "1: cm 6\n2: 6 aug\n3: (1 ms, 1 aug)*6\n4-15: 18 ms",
};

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
    const g = graphOf("1: cm 6\n2: 1 aug, 5 ms\n3: 1 dim, 5 ms");
    const parents = g.constraints.filter((c) => c.kind === "parent");
    const rests = new Set(parents.map((c) => c.rest.toFixed(3)));
    expect(rests).toEqual(new Set(["1.000", Math.hypot(1, 0.5).toFixed(3)]));
    const augChildren = parents.filter((c) => c.a === 7 || c.a === 8);
    expect(augChildren.every((c) => c.rest > 1)).toBe(true);
  });

  it("scales rest lengths with the stitch ratio", () => {
    const g = buildStitchGraph(buildShape(analyzePattern("1: cm 6\n2: 6 ms").rounds), { widthRatio: 1.3 });
    expect(g.constraints.find((c) => c.kind === "round")!.rest).toBeCloseTo(1.3);
    expect(g.constraints.find((c) => c.kind === "parent")!.rest).toBeCloseTo(1);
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

  it("only stuffs closed pieces", () => {
    expect(new Simulation(graphOf(PATTERNS.ball)).closure).toBe(1);
    expect(new Simulation(graphOf(PATTERNS.disc)).closure).toBe(0);
    expect(new Simulation(graphOf(PATTERNS.tube)).closure).toBe(0);
  });

  it("settles quickly", () => {
    for (const text of Object.values(PATTERNS)) expect(settle(text).steps).toBeLessThan(2000);
  });

  it("turns a ball pattern into a ball", () => {
    const { sim, width, height } = settle(PATTERNS.ball);
    expect(height / width).toBeGreaterThan(0.85);
    expect(height / width).toBeLessThan(1.15);
    // Widest round: 24 stitches of width 1 → diameter ≈ 24/π.
    expect(width).toBeGreaterThan(0.85 * (24 / Math.PI));
    expect(width).toBeLessThan(1.25 * (24 / Math.PI));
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
    expect(height / width).toBeLessThan(0.2);
  });

  it("ruffles a circle with too many increases", () => {
    const { width, height } = settle(PATTERNS.ruffle);
    expect(height / width).toBeGreaterThan(0.3);
  });

  it("keeps a cylinder a tube", () => {
    const { width, height } = settle(PATTERNS.tube);
    expect(width).toBeCloseTo(18 / Math.PI, 0);
    expect(height).toBeGreaterThan(2 * width);
  });
});
