import { describe, expect, it } from "vitest";
import { analyzeLine, analyzePattern, MAX_STITCHES_PER_ROUND, parseLine, type LineResult } from "./index";

function counts(line: string) {
  const r = analyzeLine(line);
  if (r.kind !== "round") throw new Error(`expected a round, got ${JSON.stringify(r)}`);
  return { consumed: r.consumed, produced: r.produced, ops: r.stitches.map((s) => s.id).join(" ") };
}

function error(line: string) {
  const r: LineResult = analyzeLine(line);
  if (r.kind !== "error") throw new Error(`expected an error, got ${r.kind}`);
  return { message: r.error.message, from: r.error.from, to: r.error.to };
}

describe("stitch counting", () => {
  it("counts single stitches", () => {
    expect(counts("6 ms")).toMatchObject({ consumed: 6, produced: 6 });
    expect(counts("6 aug")).toMatchObject({ consumed: 6, produced: 12 });
    expect(counts("6 dim")).toMatchObject({ consumed: 12, produced: 6 });
  });

  it("defaults the count to 1", () => {
    expect(counts("ms")).toMatchObject({ consumed: 1, produced: 1, ops: "ms" });
    expect(counts("aug, ms")).toMatchObject({ consumed: 2, produced: 3, ops: "aug ms" });
  });

  it("handles the example from the brief", () => {
    expect(counts("1 ms, (1 aug, 2 ms)*3")).toEqual({
      consumed: 10,
      produced: 13,
      ops: "ms aug ms ms aug ms ms aug ms ms",
    });
  });

  it("handles classic increase/decrease rounds", () => {
    expect(counts("(1 ms, 1 aug)*6")).toMatchObject({ consumed: 12, produced: 18 });
    expect(counts("(2 ms, 1 aug)*6")).toMatchObject({ consumed: 18, produced: 24 });
    expect(counts("(2 ms, 1 dim)*6")).toMatchObject({ consumed: 24, produced: 18 });
  });

  it("supports nested groups", () => {
    expect(counts("((1 ms, 1 aug)*2, 1 dim)*3")).toMatchObject({ consumed: 18, produced: 21 });
  });

  it("supports a count before a group and multiplies it with *N", () => {
    expect(counts("2 (ms, aug)")).toMatchObject({ consumed: 4, produced: 6 });
    expect(counts("2 (ms, aug)*3")).toMatchObject({ consumed: 12, produced: 18 });
  });

  it("supports *N and × after a single stitch", () => {
    expect(counts("ms*4")).toMatchObject({ produced: 4 });
    expect(counts("2 aug × 3")).toMatchObject({ consumed: 6, produced: 12 });
  });

  it("is whitespace and case insensitive", () => {
    expect(counts("  1MS ,(1 Aug,2ms) * 3  ")).toMatchObject({ consumed: 10, produced: 13 });
    expect(counts("\t6ms")).toMatchObject({ produced: 6 });
  });

  it("ignores comments", () => {
    expect(counts("6 ms # cercle magique")).toMatchObject({ produced: 6 });
    expect(analyzeLine("# juste un commentaire")).toEqual({ kind: "blank" });
    expect(analyzeLine("   ")).toEqual({ kind: "blank" });
    expect(analyzeLine("")).toEqual({ kind: "blank" });
  });
});

describe("parse errors", () => {
  it("rejects unknown stitches, with the position of the word", () => {
    expect(error("6 ms, 2 brides")).toMatchObject({ from: 8, to: 14 });
    expect(error("6 ms, 2 brides").message).toContain("Point inconnu « brides »");
  });

  it("rejects a count without a stitch", () => {
    expect(error("6").message).toBe("Point attendu après « 6 »");
    expect(error("6 ms, 3").message).toBe("Point attendu après « 3 »");
  });

  it("rejects zero counts and repeats", () => {
    expect(error("0 ms").message).toBe("Le nombre doit être supérieur à zéro");
    expect(error("(ms)*0").message).toBe("Le nombre doit être supérieur à zéro");
  });

  it("rejects unbalanced parentheses", () => {
    expect(error("(1 ms, 1 aug*6").message).toBe("Parenthèse fermante « ) » manquante");
    expect(error("1 ms, 1 aug)*6").message).toBe("Parenthèse fermante sans ouvrante");
    expect(error("()*2").message).toBe("Groupe vide");
  });

  it("rejects a missing repeat count", () => {
    expect(error("(ms, aug)*").message).toBe("Nombre de répétitions attendu après « * »");
    expect(error("(ms, aug)* x").message).toBe("Nombre de répétitions attendu après « * »");
  });

  it("rejects missing or dangling commas", () => {
    expect(error("6 ms 2 aug").message).toBe("Virgule attendue avant « 2 »");
    expect(error("6 ms,").message).toBe("Élément attendu après la virgule");
    expect(error("(ms, )").message).toBe("Élément attendu après la virgule");
    expect(error(", ms").message).toBe("Point attendu, trouvé « , »");
  });

  it("rejects unexpected characters", () => {
    expect(error("6 ms; 2 aug")).toEqual({ message: "Caractère inattendu « ; »", from: 4, to: 5 });
  });

  it("rejects a stray star", () => {
    expect(error("*3").message).toBe("« * » doit suivre un point ou un groupe");
  });

  it("guards against huge rounds", () => {
    expect(error(`${MAX_STITCHES_PER_ROUND + 1} ms`).message).toContain("Rang trop long");
    expect(error("9999 (9999 (9999 ms))").message).toContain("Rang trop long");
  });
});

describe("parseLine", () => {
  it("returns an AST with spans", () => {
    const [ms, group] = parseLine("1 ms, (1 aug, 2 ms)*3");
    expect(ms).toMatchObject({ kind: "stitch", count: 1, from: 0, to: 4 });
    expect(group).toMatchObject({ kind: "group", count: 3, from: 6, to: 21 });
  });
});

describe("analyzePattern", () => {
  const sphere = [
    "6 ms",
    "6 aug",
    "(1 ms, 1 aug)*6",
    "",
    "# corps",
    "18 ms",
    "(1 ms, 1 dim)*6",
    "6 dim",
  ].join("\n");

  it("numbers rounds, skipping blank and comment lines", () => {
    const { rounds, lines } = analyzePattern(sphere);
    expect(rounds.map((r) => [r.number, r.line, r.produced])).toEqual([
      [1, 0, 6],
      [2, 1, 12],
      [3, 2, 18],
      [4, 5, 18],
      [5, 6, 12],
      [6, 7, 6],
    ]);
    expect(lines.map((l) => l.kind)).toEqual(["round", "round", "round", "blank", "blank", "round", "round", "round"]);
    expect(lines.flatMap((l) => l.diagnostics)).toEqual([]);
  });

  it("does not check the first round (magic ring)", () => {
    const { lines } = analyzePattern("6 dim");
    expect(lines[0].expected).toBeUndefined();
    expect(lines[0].diagnostics).toEqual([]);
  });

  it("flags a round that does not match the previous count", () => {
    const { lines, rounds } = analyzePattern("6 ms\n6 aug\n(1 ms, 1 aug)*5");
    expect(lines[2].expected).toBe(12);
    expect(lines[2].diagnostics).toHaveLength(1);
    expect(lines[2].diagnostics[0]).toMatchObject({ severity: "warning", from: 0, to: 15 });
    expect(lines[2].diagnostics[0].message).toBe(
      "Ce rang utilise 10 mailles, mais le rang précédent en compte 12 (2 non travaillées)",
    );
    // Mismatched rounds are still rendered.
    expect(rounds).toHaveLength(3);
  });

  it("flags over-consumption", () => {
    const { lines } = analyzePattern("6 ms\n7 ms");
    expect(lines[1].diagnostics[0].message).toBe(
      "Ce rang utilise 7 mailles, mais le rang précédent n'en compte que 6 (1 en trop)",
    );
  });

  it("warning span excludes indentation and comments", () => {
    const { lines } = analyzePattern("6 ms\n  7 ms  # oups");
    expect(lines[1].diagnostics[0]).toMatchObject({ from: 2, to: 6 });
  });

  it("does not check the round after an invalid line", () => {
    const { lines, rounds } = analyzePattern("6 ms\n6 bidule\n42 ms\n42 ms");
    expect(lines[1].kind).toBe("error");
    expect(lines[1].diagnostics[0].severity).toBe("error");
    expect(lines[2].expected).toBeUndefined();
    expect(lines[2].diagnostics).toEqual([]);
    expect(lines[3].expected).toBe(42);
    // The invalid line keeps its round number; it is just not drawn.
    expect(lines[1].roundNumber).toBe(2);
    expect(rounds.map((r) => r.number)).toEqual([1, 3, 4]);
  });

  it("handles an empty pattern", () => {
    expect(analyzePattern("")).toEqual({ lines: [{ line: 0, kind: "blank", diagnostics: [] }], rounds: [] });
  });
});
