/**
 * Whole-pattern analysis: parses every line, checks round numbering, expands
 * repeats and ranges, counts stitches and checks each round against the
 * previous one.
 *
 * Pure and synchronous, with no DOM or editor dependency, so it can be reused
 * server-side later (validation, thumbnails, …).
 */
import { parseLine, PatternError, type LineBody, type PatternNode, type RoundLabel, type Span } from "./parser";
import { findStitch, type StartDef, type StitchDef } from "./stitches";

/** Safety limit so a typo like `9999 (9999 ms)` cannot freeze the page. */
export const MAX_STITCHES_PER_ROUND = 5000;
/** Same idea for round ranges such as `1-99999:`. */
export const MAX_ROUNDS = 1000;

export type Severity = "error" | "warning";

export interface LineDiagnostic {
  /** Column offsets within the line. */
  from: number;
  to: number;
  severity: Severity;
  message: string;
}

export interface Round {
  /** 1-based round number, as written in the pattern. */
  number: number;
  /** 0-based index of the source line (shared by all rounds of a range). */
  line: number;
  /** Set when the round is made by a start instruction (`cm 6`). */
  start?: StartDef;
  /** Stitches in working order, repeats expanded. */
  stitches: StitchDef[];
  /** Stitches of the previous round worked into (0 for a start). */
  consumed: number;
  /** Stitches this round ends with. */
  produced: number;
}

export interface LineAnalysis {
  /** 0-based line index. */
  line: number;
  kind: "blank" | "round" | "error";
  /** Round number(s) written at the start of the line, when readable. */
  label?: RoundLabel;
  /** Rounds described by this line (several for a range); empty on error. */
  rounds: Round[];
  /** Stitch count of the round before this line, when known. */
  expected?: number;
  diagnostics: LineDiagnostic[];
}

export interface PatternAnalysis {
  lines: LineAnalysis[];
  /** Successfully parsed rounds, in order, ranges expanded. */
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

export interface RoundContent {
  start?: StartDef;
  stitches: StitchDef[];
  consumed: number;
  produced: number;
  /** Span of the instructions, after the label. */
  span: Span;
}

/** Expand and count the body of a line. Throws PatternError. */
export function countBody(body: LineBody, lineLength: number): RoundContent {
  if (body.kind === "start") {
    if (body.count > MAX_STITCHES_PER_ROUND) {
      throw new PatternError(`Rang trop long (plus de ${MAX_STITCHES_PER_ROUND} points)`, body.from, body.to);
    }
    const stitch = findStitch(body.start.stitch)!;
    return {
      start: body.start,
      stitches: Array(body.count).fill(stitch),
      consumed: 0,
      produced: body.count,
      span: body,
    };
  }
  const stitches: StitchDef[] = [];
  expand(body.items, stitches);
  let consumed = 0;
  let produced = 0;
  for (const s of stitches) {
    consumed += s.consumes;
    produced += s.produces;
  }
  const from = body.items[0]?.from ?? 0;
  const to = body.items.at(-1)?.to ?? lineLength;
  return { stitches, consumed, produced, span: { from, to } };
}

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;
const roundList = (a: number, b: number) => (a === b ? `Rang ${a} manquant` : `Rangs ${a} à ${b} manquants`);

/**
 * Analyze a full pattern.
 *
 * - Every round line starts with its number (`3:`) or a range (`5-10:`);
 *   numbers must follow on from 1 without gaps or overlaps.
 * - Round 1 is made by a start instruction (`cm 6`), and only round 1.
 * - Every other round must use exactly the stitch count of the round before.
 * - A range repeats the same instructions, so they must keep the count unchanged.
 */
export function analyzePattern(text: string): PatternAnalysis {
  const lines: LineAnalysis[] = [];
  const rounds: Round[] = [];
  // Stitch count of the previous round; undefined when it could not be parsed.
  let previous: number | undefined;
  let nextNumber = 1;

  text.split("\n").forEach((source, line) => {
    let label: RoundLabel | null;
    let content: RoundContent | null = null;
    const diagnostics: LineDiagnostic[] = [];
    try {
      const parsed = parseLine(source);
      label = parsed.label;
      if (parsed.body && label) content = countBody(parsed.body, source.length);
      if (label && label.last - label.first + 1 > MAX_ROUNDS) {
        throw Object.assign(
          new PatternError(`Plage trop longue (plus de ${MAX_ROUNDS} rangs)`, label.from, label.to),
          { label },
        );
      }
    } catch (e) {
      if (!(e instanceof PatternError)) throw e;
      label = e.label ?? null;
      content = null;
      diagnostics.push({ from: e.from, to: e.to, severity: "error", message: e.message });
    }

    if (!label && diagnostics.length === 0) {
      lines.push({ line, kind: "blank", rounds: [], diagnostics });
      return;
    }

    // Numbering.
    if (label) {
      if (label.first > nextNumber) {
        diagnostics.push({ from: label.from, to: label.to, severity: "error", message: roundList(nextNumber, label.first - 1) });
      } else if (label.first < nextNumber) {
        const overlapEnd = Math.min(label.last, nextNumber - 1);
        diagnostics.push({
          from: label.from,
          to: label.to,
          severity: "error",
          message:
            label.first === overlapEnd
              ? `Le rang ${label.first} est déjà décrit plus haut (rang ${nextNumber} attendu)`
              : `Les rangs ${label.first} à ${overlapEnd} sont déjà décrits plus haut (rang ${nextNumber} attendu)`,
        });
      }
      // Follow the written numbering so one mistake doesn't cascade.
      nextNumber = label.last + 1;
    }

    if (!label || !content) {
      lines.push({ line, kind: "error", label: label ?? undefined, rounds: [], diagnostics });
      previous = undefined;
      return;
    }

    const isFirst = label.first === 1;
    const { span } = content;
    if (content.start && !isFirst) {
      diagnostics.push({
        ...span,
        severity: "error",
        message: `Un départ (« ${content.start.id} ») n'est possible qu'au rang 1`,
      });
    } else if (isFirst && !content.start) {
      diagnostics.push({
        ...span,
        severity: "error",
        message: "Le rang 1 doit être un départ, ex. « 1: cm 6 » (cercle magique de 6 mailles)",
      });
    }
    if (content.start && label.last > label.first) {
      diagnostics.push({ from: label.from, to: label.to, severity: "error", message: "Un départ ne se répète pas : un seul rang" });
    }

    const expected = content.start ? undefined : previous;
    if (expected !== undefined && content.consumed !== expected) {
      diagnostics.push({
        ...span,
        severity: "warning",
        message:
          content.consumed < expected
            ? `Ce rang utilise ${plural(content.consumed, "maille")}, mais le rang précédent en compte ${expected} (${expected - content.consumed} non travaillée${expected - content.consumed > 1 ? "s" : ""})`
            : `Ce rang utilise ${plural(content.consumed, "maille")}, mais le rang précédent n'en compte que ${expected} (${content.consumed - expected} en trop)`,
      });
    }
    if (label.last > label.first && !content.start && content.consumed !== content.produced) {
      diagnostics.push({
        ...span,
        severity: "warning",
        message: `Une plage de rangs répète les mêmes instructions : elles doivent garder le même nombre de mailles (ici ${content.consumed} → ${content.produced})`,
      });
    }

    const lineRounds: Round[] = [];
    const count = content.start ? 1 : label.last - label.first + 1;
    for (let n = 0; n < count; n++) {
      lineRounds.push({
        number: label.first + n,
        line,
        start: content.start,
        stitches: content.stitches,
        consumed: content.consumed,
        produced: content.produced,
      });
    }
    rounds.push(...lineRounds);
    lines.push({ line, kind: "round", label, rounds: lineRounds, expected, diagnostics });
    previous = content.produced;
  });

  return { lines, rounds };
}
