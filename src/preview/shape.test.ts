import { describe, expect, it } from "vitest";
import { analyzePattern } from "../pattern";
import { buildShape, ringRadius } from "./shape";

const shapeOf = (text: string, stuffing = 0) => buildShape(analyzePattern(text).rounds, { stuffing });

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

  it("stuffing turns a ball pattern into a ball", () => {
    const ball = [
      "6 ms", "6 aug", "(1 ms, 1 aug)*6", "(2 ms, 1 aug)*6", "(3 ms, 1 aug)*6",
      "30 ms", "30 ms", "30 ms", "30 ms", "30 ms",
      "(3 ms, 1 dim)*6", "(2 ms, 1 dim)*6", "(1 ms, 1 dim)*6", "6 dim",
    ].join("\n");
    const raw = shapeOf(ball);
    const stuffed = shapeOf(ball, 1);
    // Raw model: a puck, twice as wide as tall.
    expect(raw.height / (2 * raw.maxRadius)).toBeLessThan(0.6);
    // Stuffed: about as tall as wide, same girth.
    expect(stuffed.height / (2 * stuffed.maxRadius)).toBeGreaterThan(0.85);
    expect(stuffed.height / (2 * stuffed.maxRadius)).toBeLessThan(1.15);
    expect(stuffed.maxRadius).toBeCloseTo(raw.maxRadius, 0);
    expect(stuffed.rings[0]).toEqual({ round: -1, radius: 0, y: 0 });
  });

  it("stuffing keeps a long tube straight", () => {
    const tube = ["6 ms", "6 aug", ...Array(10).fill("12 ms")].join("\n");
    const stuffed = shapeOf(tube, 1);
    for (const ring of stuffed.rings.slice(4)) {
      expect(ring.radius).toBeCloseTo(ringRadius(12), 1);
    }
  });
});
