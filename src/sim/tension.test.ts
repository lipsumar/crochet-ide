import { describe, expect, it } from "vitest";
import { analyzePattern } from "../pattern";
import { buildShape } from "../preview/shape";
import { buildStitchGraph } from "./graph";
import { linkStrains, particleStrains, tensionLevel, TENSION_THRESHOLD, yarnLinks } from "./tension";

const graph = buildStitchGraph(buildShape(analyzePattern("1: cm 6\n2: 6 aug\n3: 12 ms").rounds));

describe("tension", () => {
  it("selects only yarn links", () => {
    const links = yarnLinks(graph);
    expect(links.length).toBe(graph.constraints.filter((c) => ["round", "parent", "start"].includes(c.kind)).length);
    expect(links.every((i) => !graph.constraints[i].kind.startsWith("bend"))).toBe(true);
  });

  it("measures strain against rest lengths", () => {
    const links = yarnLinks(graph);
    // Natural layout without noise: strain ≈ 0.
    const strains = new Float32Array(links.length);
    linkStrains(graph, graph.positions, links, strains);
    for (const s of strains) expect(Math.abs(s)).toBeLessThan(0.05);
    // Scale the piece by 1.3: every link is 30% too long.
    const stretched = graph.positions.map((v) => v * 1.3);
    linkStrains(graph, stretched, links, strains);
    for (const s of strains) expect(s).toBeCloseTo(0.3, 1);
    const perParticle = new Float32Array(graph.particleCount);
    particleStrains(graph, links, strains, perParticle);
    expect(perParticle[5]).toBeCloseTo(0.3, 1);
  });

  it("maps strain to tight / loose levels beyond the threshold", () => {
    expect(tensionLevel(0.1)).toEqual({ tight: 0, loose: 0 });
    expect(tensionLevel(TENSION_THRESHOLD * 2).tight).toBeCloseTo(1);
    expect(tensionLevel(-TENSION_THRESHOLD * 1.5).loose).toBeCloseTo(0.5);
  });
});
