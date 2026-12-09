import { describe, expect, it } from "vitest";
import {
  analyzePattern,
  countBody,
  MAX_ROUNDS,
  MAX_STITCHES_PER_ROUND,
  parseLine,
  PatternError,
  type LineAnalysis,
} from "./index";

/** Count the instructions of a single (non-first) round. */
function counts(body: string) {
  const { body: parsed } = parseLine(`2: ${body}`);
  const r = countBody(parsed!, body.length + 3);
  return { consumed: r.consumed, produced: r.produced, ops: r.stitches.map((s) => s.id).join(" ") };
}

/** Parse error of a full line. */
function error(line: string) {
  try {
    const parsed = parseLine(line);
    if (parsed.body) countBody(parsed.body, line.length);
  } catch (e) {
    if (e instanceof PatternError) return { message: e.message, from: e.from, to: e.to };
    throw e;
  }
  throw new Error(`expected an error for ${line}`);
}

const messages = (l: LineAnalysis) => l.diagnostics.map((d) => d.message);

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
  });

  it("counts a start instruction", () => {
    const { body } = parseLine("1: cm 6");
    expect(body).toMatchObject({ kind: "start", count: 6, from: 3, to: 7 });
    expect(countBody(body!, 7)).toMatchObject({ consumed: 0, produced: 6 });
    expect(countBody(body!, 7).stitches.map((s) => s.id)).toEqual(Array(6).fill("ms"));
  });
});

describe("round labels", () => {
  it("parses a single round and a range", () => {
    expect(parseLine("3: 6 ms").label).toEqual({ first: 3, last: 3, from: 0, to: 2 });
    expect(parseLine("5-15: 30 ms").label).toEqual({ first: 5, last: 15, from: 0, to: 5 });
    expect(parseLine(" 5 – 15 : 30 ms").label).toMatchObject({ first: 5, last: 15 });
  });

  it("treats blank and comment lines as blank", () => {
    expect(parseLine("")).toEqual({ label: null, body: null });
    expect(parseLine("   # juste un commentaire")).toEqual({ label: null, body: null });
    expect(parseLine("2: 6 ms # avec commentaire").body).toMatchObject({ kind: "stitches" });
  });

  it("requires a round number", () => {
    expect(error("6 ms").message).toBe("Numéro de rang attendu en début de ligne, ex. « 3: 6 ms » ou « 5-10: 30 ms »");
    expect(error("ms").from).toBe(0);
  });

  it("rejects malformed labels", () => {
    expect(error("5-: 30 ms").message).toBe("Numéro de fin de plage attendu après « 5- »");
    expect(error("5-15 30 ms").message).toBe("« : » attendu après « 5-15 »");
    expect(error("15-5: 30 ms").message).toBe("Plage de rangs invalide : 5 est avant 15");
    expect(error("0: cm 6").message).toBe("Les rangs sont numérotés à partir de 1");
  });

  it("requires instructions after the label", () => {
    expect(error("3:")).toEqual({ message: "Instructions attendues après le numéro de rang", from: 0, to: 2 });
  });

  it("keeps the label on body errors", () => {
    try {
      parseLine("4: 6 brides");
    } catch (e) {
      expect((e as PatternError).label).toMatchObject({ first: 4, last: 4 });
    }
  });
});

describe("parse errors", () => {
  it("rejects unknown stitches, with the position of the word", () => {
    expect(error("2: 6 ms, 2 brides")).toMatchObject({ from: 11, to: 17 });
    expect(error("2: 6 ms, 2 brides").message).toContain("Point inconnu « brides »");
  });

  it("rejects a count without a stitch", () => {
    expect(error("2: 6").message).toBe("Point attendu après « 6 »");
    expect(error("2: 6 ms, 3").message).toBe("Point attendu après « 3 »");
  });

  it("rejects zero counts and repeats", () => {
    expect(error("2: 0 ms").message).toBe("Le nombre doit être supérieur à zéro");
    expect(error("2: (ms)*0").message).toBe("Le nombre doit être supérieur à zéro");
    expect(error("1: cm 0").message).toBe("Le nombre doit être supérieur à zéro");
  });

  it("rejects unbalanced parentheses", () => {
    expect(error("2: (1 ms, 1 aug*6").message).toBe("Parenthèse fermante « ) » manquante");
    expect(error("2: 1 ms, 1 aug)*6").message).toBe("Parenthèse fermante sans ouvrante");
    expect(error("2: ()*2").message).toBe("Groupe vide");
  });

  it("rejects a missing repeat count", () => {
    expect(error("2: (ms, aug)*").message).toBe("Nombre de répétitions attendu après « * »");
    expect(error("2: (ms, aug)* x").message).toBe("Nombre de répétitions attendu après « * »");
  });

  it("rejects missing or dangling commas", () => {
    expect(error("2: 6 ms 2 aug").message).toBe("Virgule attendue avant « 2 »");
    expect(error("2: 6 ms,").message).toBe("Élément attendu après la virgule");
    expect(error("2: (ms, )").message).toBe("Élément attendu après la virgule");
    expect(error("2: , ms").message).toBe("Point attendu, trouvé « , »");
  });

  it("rejects unexpected characters", () => {
    expect(error("2: 6 ms; 2 aug")).toEqual({ message: "Caractère inattendu « ; »", from: 7, to: 8 });
  });

  it("rejects a stray star", () => {
    expect(error("2: *3").message).toBe("« * » doit suivre un point ou un groupe");
  });

  it("validates start instructions", () => {
    expect(error("1: cm").message).toBe("Nombre de mailles attendu après « cm », ex. « cm 6 »");
    expect(error("1: cm 6, 2 ms").message).toBe("« cm » doit être seul sur sa ligne");
    expect(error("2: 3 ms, cm").message).toBe("« cm » est un départ : il s'écrit seul au rang 1, ex. « 1: cm 6 »");
  });

  it("guards against huge rounds", () => {
    expect(error(`2: ${MAX_STITCHES_PER_ROUND + 1} ms`).message).toContain("Rang trop long");
    expect(error("2: 9999 (9999 (9999 ms))").message).toContain("Rang trop long");
    expect(error(`1: cm ${MAX_STITCHES_PER_ROUND + 1}`).message).toContain("Rang trop long");
  });
});

describe("analyzePattern", () => {
  const ball = [
    "# Boule",
    "1: cm 6",
    "2: 6 aug",
    "3: (1 ms, 1 aug)*6",
    "",
    "4-6: 18 ms",
    "7: (1 ms, 1 dim)*6",
    "8: 6 dim",
  ].join("\n");

  it("expands ranges into rounds", () => {
    const { rounds, lines } = analyzePattern(ball);
    expect(rounds.map((r) => [r.number, r.line, r.produced])).toEqual([
      [1, 1, 6],
      [2, 2, 12],
      [3, 3, 18],
      [4, 5, 18],
      [5, 5, 18],
      [6, 5, 18],
      [7, 6, 12],
      [8, 7, 6],
    ]);
    expect(lines.map((l) => l.kind)).toEqual(["blank", "round", "round", "round", "blank", "round", "round", "round"]);
    expect(lines[5].rounds).toHaveLength(3);
    expect(lines.flatMap(messages)).toEqual([]);
  });

  it("validates round 1 from its start instruction", () => {
    const { lines, rounds } = analyzePattern("1: cm 6\n2: 6 aug");
    expect(rounds[0]).toMatchObject({ number: 1, consumed: 0, produced: 6, start: { id: "cm" } });
    expect(lines[0].expected).toBeUndefined();
    expect(lines[1].expected).toBe(6);
    expect(lines.flatMap(messages)).toEqual([]);
  });

  it("requires round 1 to be a start, and only round 1", () => {
    expect(messages(analyzePattern("1: 6 ms").lines[0])).toEqual([
      "Le rang 1 doit être un départ, ex. « 1: cm 6 » (cercle magique de 6 mailles)",
    ]);
    expect(messages(analyzePattern("1: cm 6\n2: cm 6").lines[1])).toEqual([
      "Un départ (« cm ») n'est possible qu'au rang 1",
    ]);
    expect(messages(analyzePattern("1-2: cm 6").lines[0])).toContain("Un départ ne se répète pas : un seul rang");
  });

  it("flags a round that does not match the previous count", () => {
    const { lines, rounds } = analyzePattern("1: cm 6\n2: 6 aug\n3: (1 ms, 1 aug)*5");
    expect(lines[2].expected).toBe(12);
    expect(lines[2].diagnostics).toEqual([
      {
        severity: "warning",
        from: 3,
        to: 18,
        message: "Ce rang utilise 10 mailles, mais le rang précédent en compte 12 (2 non travaillées)",
      },
    ]);
    // Mismatched rounds are still rendered.
    expect(rounds).toHaveLength(3);
  });

  it("flags over-consumption", () => {
    const { lines } = analyzePattern("1: cm 6\n2: 7 ms");
    expect(messages(lines[1])).toEqual([
      "Ce rang utilise 7 mailles, mais le rang précédent n'en compte que 6 (1 en trop)",
    ]);
  });

  it("warning span excludes the label, indentation and comments", () => {
    const { lines } = analyzePattern("1: cm 6\n  2:   7 ms  # oups");
    expect(lines[1].diagnostics[0]).toMatchObject({ from: 7, to: 11 });
  });

  it("checks that a range keeps the stitch count", () => {
    const { lines, rounds } = analyzePattern("1: cm 6\n2-3: 6 aug");
    expect(messages(lines[1])).toEqual([
      "Une plage de rangs répète les mêmes instructions : elles doivent garder le même nombre de mailles (ici 6 → 12)",
    ]);
    expect(rounds).toHaveLength(3);
  });

  it("checks the round after a range against the range's count", () => {
    const { lines } = analyzePattern("1: cm 6\n2-5: 6 ms\n6: 6 aug");
    expect(lines[2].expected).toBe(6);
    expect(lines.flatMap(messages)).toEqual([]);
  });

  describe("numbering", () => {
    it("reports missing rounds", () => {
      const { lines } = analyzePattern("1: cm 6\n3: 6 ms\n4: 6 ms\n8-9: 6 ms");
      expect(messages(lines[1])).toEqual(["Rang 2 manquant"]);
      expect(lines[1].diagnostics[0]).toMatchObject({ severity: "error", from: 0, to: 2 });
      expect(messages(lines[2])).toEqual([]);
      expect(messages(lines[3])).toEqual(["Rangs 5 à 7 manquants"]);
    });

    it("reports repeated and overlapping rounds", () => {
      const { lines } = analyzePattern("1: cm 6\n2-5: 6 ms\n5: 6 ms\n3-8: 6 ms\n9: 6 ms");
      expect(messages(lines[2])).toEqual(["Le rang 5 est déjà décrit plus haut (rang 6 attendu)"]);
      expect(messages(lines[3])).toEqual(["Les rangs 3 à 5 sont déjà décrits plus haut (rang 6 attendu)"]);
      // Numbering follows what was written: no cascade.
      expect(messages(lines[4])).toEqual([]);
    });

    it("reports when the first round is not 1", () => {
      expect(messages(analyzePattern("2: 6 ms").lines[0])).toContain("Rang 1 manquant");
    });

    it("keeps numbering across a line with a body error", () => {
      const { lines, rounds } = analyzePattern("1: cm 6\n2: 6 bidule\n3: 42 ms\n4: 42 ms");
      expect(lines[1]).toMatchObject({ kind: "error", label: { first: 2, last: 2 } });
      expect(lines[1].diagnostics[0].severity).toBe("error");
      // The round after an invalid line is not checked…
      expect(lines[2].expected).toBeUndefined();
      expect(messages(lines[2])).toEqual([]);
      // …but the next one is.
      expect(lines[3].expected).toBe(42);
      expect(rounds.map((r) => r.number)).toEqual([1, 3, 4]);
    });

    it("guards against huge ranges", () => {
      const { lines, rounds } = analyzePattern(`1: cm 6\n2-${MAX_ROUNDS + 2}: 6 ms`);
      expect(messages(lines[1])[0]).toContain("Plage trop longue");
      expect(rounds).toHaveLength(1);
    });
  });

  it("handles an empty pattern", () => {
    expect(analyzePattern("")).toEqual({ lines: [{ line: 0, kind: "blank", rounds: [], diagnostics: [] }], rounds: [] });
  });
});
