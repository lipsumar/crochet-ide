import { describe, expect, it } from "vitest";
import { analyzePattern } from "../pattern";
import { buildShape } from "../preview/shape";
import { buildStitchGraph } from "./graph";
import { buildMetricPairs } from "./metric";

const graphOf = (text: string) => buildStitchGraph(buildShape(analyzePattern(text).rounds));
const DISC = "1: cm 6\n2: 6 aug\n3: (1 ms, 1 aug)*6\n4: (2 ms, 1 aug)*6\n5: (3 ms, 1 aug)*6\n6: (4 ms, 1 aug)*6";

describe("buildMetricPairs", () => {
  it("lists each far pair once, never with the pinned centre", () => {
    const g = graphOf(DISC);
    const m = buildMetricPairs(g);
    expect(m.a.length).toBeGreaterThan(0);
    const keys = new Set<string>();
    for (let i = 0; i < m.a.length; i++) {
      expect(m.a[i]).toBeLessThan(m.b[i]);
      expect(g.pinned[m.a[i]] + g.pinned[m.b[i]]).toBe(0);
      keys.add(`${m.a[i]}-${m.b[i]}`);
    }
    expect(keys.size).toBe(m.a.length);
  });

  it("estimates the distance through a flat piece closely (shortcuts straighten zigzags)", () => {
    // In the natural layout the disc is flat, so the straight distance is the
    // true distance through the fabric: the estimate can only be longer.
    const g = graphOf(DISC);
    const m = buildMetricPairs(g);
    const x = g.positions;
    const ratios: number[] = [];
    for (let i = 0; i < m.a.length; i++) {
      const a = m.a[i] * 3;
      const b = m.b[i] * 3;
      const straight = Math.hypot(x[a] - x[b], x[a + 1] - x[b + 1], x[a + 2] - x[b + 2]);
      expect(m.distance[i]).toBeGreaterThanOrEqual(straight * 0.99);
      ratios.push(straight / m.distance[i]);
    }
    ratios.sort((p, q) => p - q);
    expect(ratios[Math.floor(ratios.length * 0.05)]).toBeGreaterThan(0.9);
  });

  it("samples sources to respect the pair budget, keeping the hop radius", () => {
    const g = graphOf(DISC);
    const full = buildMetricPairs(g);
    expect(full.stride).toBe(1);
    const budget = Math.floor(full.a.length / 4);
    const small = buildMetricPairs(g, { maxPairs: budget });
    expect(small.hops).toBe(full.hops);
    expect(small.stride).toBeGreaterThan(1);
    expect(small.a.length).toBeLessThanOrEqual(budget);
    expect(small.a.length).toBeGreaterThan(budget / 8);
  });

  it("widens the hop radius for large pieces", () => {
    const big = graphOf(["1: cm 6", ...Array.from({ length: 9 }, (_, i) => `${i + 2}: ${i ? `(${i} ms, 1 aug)*6` : "6 aug"}`)].join("\n"));
    expect(buildMetricPairs(big).hops).toBeGreaterThan(buildMetricPairs(graphOf(DISC)).hops);
  });
});
