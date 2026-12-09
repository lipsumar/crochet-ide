import { describe, expect, it } from "vitest";
import { analyzePattern } from "../pattern";
import { nextRoundNumber } from "./crochetLanguage";

describe("nextRoundNumber", () => {
  const analysis = analyzePattern("# Boule\n1: cm 6\n2: 6 aug\n\n3-8: 12 ms\n# fin");
  it("starts at 1", () => expect(nextRoundNumber(analysis, 0)).toBe(1));
  it("follows the current line", () => expect(nextRoundNumber(analysis, 2)).toBe(3));
  it("follows a range", () => expect(nextRoundNumber(analysis, 4)).toBe(9));
  it("looks above blank and comment lines", () => {
    expect(nextRoundNumber(analysis, 3)).toBe(3);
    expect(nextRoundNumber(analysis, 5)).toBe(9);
  });
});
