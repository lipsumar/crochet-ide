import { describe, expect, it } from "vitest";
import { analyzePattern } from "../pattern";
import { buildShape, MAGIC_RING, ringRadius } from "./shape";

const shapeOf = (text: string) => buildShape(analyzePattern(text).rounds);

describe("buildShape", () => {
  it("returns only the centre for an empty pattern", () => {
    const shape = shapeOf("");
    expect(shape.rings).toEqual([{ round: -1, radius: 0, y: 0 }]);
    expect(shape.stitches).toEqual([]);
  });

  it("keeps 6-per-round increases flat (disc)", () => {
    const shape = shapeOf("6 ms\n6 aug\n(1 ms, 1 aug)*6");
    expect(shape.rings.map((r) => r.y)).toEqual([0, 0, 0, 0]);
    expect(shape.rings[3].radius).toBeCloseTo(ringRadius(18));
  });

  it("goes straight up when the count is constant (tube)", () => {
    const shape = shapeOf("6 ms\n6 aug\n12 ms\n12 ms");
    const [, , r2, r3, r4] = shape.rings;
    expect(r3.radius).toBeCloseTo(r2.radius);
    expect(r3.y - r2.y).toBeCloseTo(1);
    expect(r4.y - r3.y).toBeCloseTo(1);
    expect(shape.height).toBeCloseTo(2);
  });

  it("closes up with decreases", () => {
    const shape = shapeOf("6 ms\n6 aug\n12 ms\n6 dim");
    const last = shape.rings[shape.rings.length - 1];
    expect(last.radius).toBeCloseTo(ringRadius(6));
    // 6 decreases per round mirror the base: a flat top.
    expect(last.y).toBeCloseTo(1);
  });

  it("places one stitch per produced stitch, typed by origin", () => {
    const shape = shapeOf("6 ms\n1 ms, (1 aug, 2 ms)*2, 1 dim");
    const second = shape.stitches.filter((s) => s.round === 1);
    // 1 ms + 2×(aug→2, 2 ms) + dim→1 = 1 + 8 + 1
    expect(second).toHaveLength(10);
    expect(second.map((s) => s.type).join(" ")).toBe("ms aug aug ms ms aug aug ms ms dim");
  });

  it("clamps rounds that grow faster than a flat disc", () => {
    const shape = shapeOf("6 ms\n6 aug\n12 aug");
    expect(shape.rings[3].y).toBe(0);
    expect(shape.rings[3].radius - shape.rings[2].radius).toBeCloseTo(1);
  });

  it("links round 1 to the magic ring", () => {
    const shape = shapeOf("6 ms");
    expect(shape.stitches.map((s) => s.parents)).toEqual(Array(6).fill([MAGIC_RING]));
  });

  it("links each stitch to the stitches it is worked into", () => {
    // Round 1: stitches 0..5. Round 2: ms, aug, dim, ms → 1 + 2 + 1 + 1 = 5.
    const shape = shapeOf("6 ms\n1 ms, 1 aug, 1 dim, 2 ms");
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
    const shape = shapeOf("6 ms\n7 ms");
    expect(shape.stitches.at(-1)!.parents).toEqual([0]);
  });

  it("places stitches on their ring", () => {
    const shape = shapeOf("6 ms\n6 aug\n12 ms");
    for (const s of shape.stitches) {
      const ring = shape.rings[s.round + 1];
      expect(Math.hypot(s.x, s.z)).toBeCloseTo(ring.radius);
      expect(s.y).toBeCloseTo(ring.y);
    }
  });
});
