/**
 * Whole-pattern analysis: parses every line, expands repeats, counts
 * stitches and checks each round against the previous one.
 *
 * Pure and synchronous, with no DOM or editor dependency, so it can be reused
 * server-side later (validation, thumbnails, …).
 */
import { commentStart, parseLine, PatternError, type PatternNode } from "./parser";
import type { StitchDef } from "./stitches";

/** Safety limit so a typo like `9999 (9999 ms)` cannot freeze the page. */
export const MAX_STITCHES_PER_ROUND = 5000;

export type Severity = "error" | "warning";

export interface LineDiagnostic {
  /** Column offsets within the line. */
  from: number;
  to: number;
  severity: Severity;
  message: string;
}

export interface Round {
  /**
   * 1-based round number. Blank/comment lines are not rounds; invalid lines
   * are (they keep their number so later rounds don't shift while typing).
   */
  number: number;
  /** 0-based index of the source line. */
  line: number;
  /** Stitches in working order, repeats expanded. */
  stitches: StitchDef[];
  /** Stitches of the previous round worked into. */
  consumed: number;
  /** Stitches this round ends with. */
  produced: number;
}

export interface LineAnalysis {
  /** 0-based line index. */
  line: number;
  kind: "blank" | "round" | "error";
  /** Round number, for "round" and "error" lines. */
  roundNumber?: number;
  /** Present when kind === "round". */
  round?: Round;
  /** Stitch count of the previous round, when known. */
  expected?: number;
  diagnostics: LineDiagnostic[];
}

export interface PatternAnalysis {
  lines: LineAnalysis[];
  /** Successfully parsed rounds, in order (mismatched rounds included). */
  rounds: Round[];
}

function expand(nodes: PatternNode[], out: StitchDef[]): void {
  for (const node of nodes) {
    for (let i = 0; i < node.count; i++) {
      if (node.kind === "stitch") out.push(node.stitch);
      else expand(node.items, out);
      if (out.length > MAX_STITCHES_PER_ROUND) {
        throw new PatternError(
          `Rang trop long (plus de ${MAX_STITCHES_PER_ROUND} points)`,
          node.from,
          node.to,
        );
      }
    }
  }
}

export type LineResult =
  | { kind: "blank" }
  | { kind: "round"; stitches: StitchDef[]; consumed: number; produced: number }
  | { kind: "error"; error: PatternError };

/** Parse and count a single line, without cross-round checks. */
export function analyzeLine(text: string): LineResult {
  try {
    const nodes = parseLine(text);
    if (nodes.length === 0) return { kind: "blank" };
    const stitches: StitchDef[] = [];
    expand(nodes, stitches);
    let consumed = 0;
    let produced = 0;
    for (const s of stitches) {
      consumed += s.consumes;
      produced += s.produces;
    }
    return { kind: "round", stitches, consumed, produced };
  } catch (e) {
    if (e instanceof PatternError) return { kind: "error", error: e };
    throw e;
  }
}

/**
 * Analyze a full pattern. The first round is worked into a magic ring, so its
 * consumption is not checked; every following round must consume exactly
 * the stitch count of the round before it.
 */
export function analyzePattern(text: string): PatternAnalysis {
  const sourceLines = text.split("\n");
  const lines: LineAnalysis[] = [];
  const rounds: Round[] = [];
  // Stitch count of the previous round; undefined when it could not be parsed.
  let previous: number | undefined;
  let isFirstRound = true;
  let roundNumber = 0;

  sourceLines.forEach((source, line) => {
    const result = analyzeLine(source);
    if (result.kind === "blank") {
      lines.push({ line, kind: "blank", diagnostics: [] });
      return;
    }
    roundNumber++;
    if (result.kind === "error") {
      const { error } = result;
      lines.push({
        line,
        kind: "error",
        roundNumber,
        diagnostics: [{ from: error.from, to: error.to, severity: "error", message: error.message }],
      });
      previous = undefined;
      isFirstRound = false;
      return;
    }

    const round: Round = {
      number: roundNumber,
      line,
      stitches: result.stitches,
      consumed: result.consumed,
      produced: result.produced,
    };
    const diagnostics: LineDiagnostic[] = [];
    const expected = isFirstRound ? undefined : previous;
    if (expected !== undefined && round.consumed !== expected) {
      const end = commentStart(source);
      const from = source.length - source.trimStart().length;
      diagnostics.push({
        from,
        to: Math.max(from + 1, source.slice(0, end).trimEnd().length),
        severity: "warning",
        message:
          round.consumed < expected
            ? `Ce rang utilise ${round.consumed} mailles, mais le rang précédent en compte ${expected} (${expected - round.consumed} non travaillées)`
            : `Ce rang utilise ${round.consumed} mailles, mais le rang précédent n'en compte que ${expected} (${round.consumed - expected} en trop)`,
      });
    }
    rounds.push(round);
    lines.push({ line, kind: "round", roundNumber, round, expected, diagnostics });
    previous = round.produced;
    isFirstRound = false;
  });

  return { lines, rounds };
}
