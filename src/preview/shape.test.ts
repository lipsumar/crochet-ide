import { describe, expect, it } from "vitest";
import { analyzePattern } from "../pattern";
import { buildShape, MAGIC_RING, MIN_ROUND_STEP, ringRadius } from "./shape";

const shapeOf = (text: string) => buildShape(analyzePattern(text).rounds);

describe("buildShape", () => {
  it("returns only the centre for an empty pattern", () => {
    const shape = shapeOf("");
    expect(shape.rings).toEqual([{ round: -1, radius: 0, y: 0 }]);
    expect(shape.stitches).toEqual([]);
  });

  it("lifts flat (6-per-round) parts by the minimum step so rounds never overlap", () => {
    const shape = shapeOf("1: cm 6\n2: 6 aug\n3: (1 ms, 1 aug)*6");
    const ys = shape.rings.map((r) => r.y);
    expect(ys[1]).toBeCloseTo(MIN_ROUND_STEP);
    for (let i = 1; i < ys.length; i++) expect(ys[i] - ys[i - 1]).toBeCloseTo(MIN_ROUND_STEP);
    expect(shape.rings[3].radius).toBeCloseTo(ringRadius(18));
  });

  it("goes straight up when the count is constant (tube)", () => {
    const shape = shapeOf("1: cm 6\n2: 6 aug\n3-4: 12 ms");
    const [, , r2, r3, r4] = shape.rings;
    expect(r3.radius).toBeCloseTo(r2.radius);
    expect(r3.y - r2.y).toBeCloseTo(1);
    expect(r4.y - r3.y).toBeCloseTo(1);
  });

  it("closes up with decreases", () => {
    const shape = shapeOf("1: cm 6\n2: 6 aug\n3: 12 ms\n4: 6 dim");
    const last = shape.rings[shape.rings.length - 1];
    expect(last.radius).toBeCloseTo(ringRadius(6));
    expect(last.y).toBeGreaterThan(shape.rings[3].y);
  });

  it("expands ranges into one ring per round", () => {
    const shape = shapeOf("1: cm 6\n2-11: 6 ms");
    expect(shape.rings).toHaveLength(12);
    expect(shape.stitches).toHaveLength(66);
  });

  it("places one stitch per produced stitch, typed by origin", () => {
    const shape = shapeOf("1: cm 6\n2: 1 ms, (1 aug, 2 ms)*2, 1 dim");
    const second = shape.stitches.filter((s) => s.round === 1);
    // 1 ms + 2×(aug→2, 2 ms) + dim→1 = 1 + 8 + 1
    expect(second).toHaveLength(10);
    expect(second.map((s) => s.type).join(" ")).toBe("ms aug aug ms ms aug aug ms ms dim");
  });

  it("links the start round to the magic ring", () => {
    const shape = shapeOf("1: cm 6");
    expect(shape.stitches.map((s) => s.parents)).toEqual(Array(6).fill([MAGIC_RING]));
  });

  it("links each stitch to the stitches it is worked into", () => {
    // Round 1: stitches 0..5. Round 2: ms, aug, dim, ms → 1 + 2 + 1 + 1 = 5.
    const shape = shapeOf("1: cm 6\n2: 1 ms, 1 aug, 1 dim, 2 ms");
    const second = shape.stitches.filter((s) => s.round === 1);
    expect(second.map((s) => [s.type, s.parents])).toEqual([
      ["ms", [0]],
      ["aug", [1]],
      ["aug", [1]],
      ["dim", [2, 3]],
      ["ms", [4]],
      ["ms", [5]],
    ]);
  });

  it("wraps around when a round uses more stitches than available", () => {
    const shape = shapeOf("1: cm 6\n2: 7 ms");
    expect(shape.stitches.at(-1)!.parents).toEqual([0]);
  });

  it("places stitches on their ring", () => {
    const shape = shapeOf("1: cm 6\n2: 6 aug\n3: 12 ms");
    for (const s of shape.stitches) {
      const ring = shape.rings[s.round + 1];
      expect(Math.hypot(s.x, s.z)).toBeCloseTo(ring.radius);
      expect(s.y).toBeCloseTo(ring.y);
    }
  });
});
