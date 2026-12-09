import { describe, expect, it } from "vitest";
import { EXAMPLES } from "./examples";
import { analyzePattern } from "./pattern";

describe("built-in examples", () => {
  it.each(EXAMPLES.map((e) => [e.title, e.pattern]))("%s has no errors or warnings", (_, pattern) => {
    const { lines, rounds } = analyzePattern(pattern);
    expect(lines.flatMap((l) => l.diagnostics)).toEqual([]);
    expect(rounds.length).toBeGreaterThan(0);
  });
});

it("counts a real-world pattern as written by hand", () => {
  // Bracketed counts from the original (R1: 5 ms in a magic ring (5), …).
  const pattern = `1: cm 5
2-3: 5 ms
4: 1ms, (1aug, 1ms)*2
5: 1ms, (1aug, 1ms)*3
6: 10 ms
7: 1ms, (1aug, 2ms)*3
8: 13 ms
9: 2ms, (1aug, 3ms)*2, 1aug, 2ms
10: 16 ms
11: 1ms, (1aug, 4ms)*3
12: 3ms, (1aug, 5ms)*2, 1aug, 3ms
13: 3ms, (1aug, 4ms)*3, 1aug, 3ms`;
  const { lines, rounds } = analyzePattern(pattern);
  expect(lines.flatMap((l) => l.diagnostics)).toEqual([]);
  expect(rounds.map((r) => r.produced)).toEqual([5, 5, 5, 7, 10, 10, 13, 13, 16, 16, 19, 22, 26]);
});
