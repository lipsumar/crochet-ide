/**
 * Parser for a single pattern line (one round).
 *
 * Grammar (whitespace is insignificant, `#` starts a comment):
 *
 *   line   := seq?
 *   seq    := item ( "," item )*
 *   item   := NUMBER? atom repeat?
 *   atom   := STITCH | "(" seq ")"
 *   repeat := ( "*" | "×" ) NUMBER
 *
 * A number before an atom repeats it (`3 ms`, `2 (ms, aug)`), as does a
 * `*N` suffix (`(1 ms, 1 aug)*6`). Both can be combined and multiply.
 *
 * All positions are column offsets (0-based) within the line.
 */
import { findStitch, STITCHES, type StitchDef } from "./stitches";

export interface Span {
  from: number;
  to: number;
}

export interface StitchNode extends Span {
  kind: "stitch";
  stitch: StitchDef;
  /** Total repetitions (leading count × `*N` suffix). */
  count: number;
}

export interface GroupNode extends Span {
  kind: "group";
  items: PatternNode[];
  count: number;
}

export type PatternNode = StitchNode | GroupNode;

export class PatternError extends Error {
  constructor(
    message: string,
    public readonly from: number,
    public readonly to: number,
  ) {
    super(message);
  }
}

type TokenType = "number" | "word" | "(" | ")" | "," | "*" | "eol";

interface Token extends Span {
  type: TokenType;
  text: string;
}

/** Index where a `#` comment starts, or the line length. */
export function commentStart(line: string): number {
  const i = line.indexOf("#");
  return i === -1 ? line.length : i;
}

function tokenize(line: string, end: number): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < end) {
    const c = line[i];
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    const start = i;
    if (/[0-9]/.test(c)) {
      while (i < end && /[0-9]/.test(line[i])) i++;
      tokens.push({ type: "number", text: line.slice(start, i), from: start, to: i });
    } else if (/\p{L}/u.test(c)) {
      while (i < end && /[\p{L}0-9_-]/u.test(line[i])) i++;
      tokens.push({ type: "word", text: line.slice(start, i), from: start, to: i });
    } else if (c === "(" || c === ")" || c === ",") {
      i++;
      tokens.push({ type: c, text: c, from: start, to: i });
    } else if (c === "*" || c === "×") {
      i++;
      tokens.push({ type: "*", text: c, from: start, to: i });
    } else {
      throw new PatternError(`Caractère inattendu « ${c} »`, start, start + 1);
    }
  }
  tokens.push({ type: "eol", text: "", from: end, to: end });
  return tokens;
}

const knownStitches = () => STITCHES.map((s) => s.id).join(", ");

/**
 * Parse one line. Returns the list of top-level nodes (empty for a blank or
 * comment-only line). Throws a {@link PatternError} on invalid input.
 */
export function parseLine(line: string): PatternNode[] {
  const end = commentStart(line);
  const tokens = tokenize(line, end);
  let pos = 0;

  const peek = () => tokens[pos];
  const next = () => tokens[pos++];

  function parsePositive(tok: Token): number {
    const n = Number(tok.text);
    if (n <= 0) {
      throw new PatternError("Le nombre doit être supérieur à zéro", tok.from, tok.to);
    }
    return n;
  }

  function parseSeq(closing: ")" | "eol"): PatternNode[] {
    const first = peek();
    if (first.type === closing || first.type === "eol") {
      if (first.type === ")") throw new PatternError("Groupe vide", first.from, first.to);
      return []; // blank line, or unclosed group (reported by the caller)
    }
    const items = [parseItem()];
    for (;;) {
      const tok = peek();
      if (tok.type === ",") {
        next();
        const after = peek();
        if (after.type === closing || after.type === "eol") {
          throw new PatternError("Élément attendu après la virgule", tok.from, tok.to);
        }
        items.push(parseItem());
        continue;
      }
      if (tok.type === closing || tok.type === "eol") return items;
      if (tok.type === ")") {
        throw new PatternError("Parenthèse fermante sans ouvrante", tok.from, tok.to);
      }
      throw new PatternError(`Virgule attendue avant « ${tok.text} »`, tok.from, tok.to);
    }
  }

  function parseItem(): PatternNode {
    const first = peek();
    let count = 1;
    if (first.type === "number") {
      next();
      count = parsePositive(first);
    }
    const tok = next();
    let node: PatternNode;
    if (tok.type === "word") {
      const stitch = findStitch(tok.text);
      if (!stitch) {
        throw new PatternError(
          `Point inconnu « ${tok.text} » (points connus : ${knownStitches()})`,
          tok.from,
          tok.to,
        );
      }
      node = { kind: "stitch", stitch, count, from: first.from, to: tok.to };
    } else if (tok.type === "(") {
      const items = parseSeq(")");
      const close = next();
      if (close.type !== ")") {
        throw new PatternError("Parenthèse fermante « ) » manquante", tok.from, tok.to);
      }
      node = { kind: "group", items, count, from: first.from, to: close.to };
    } else if (first.type === "number" && tok.type !== "number") {
      throw new PatternError(
        `Point attendu après « ${first.text} »`,
        first.from,
        tok.type === "eol" ? first.to : tok.to,
      );
    } else if (tok.type === ")") {
      throw new PatternError("Parenthèse fermante sans ouvrante", tok.from, tok.to);
    } else if (tok.type === "*") {
      throw new PatternError("« * » doit suivre un point ou un groupe", tok.from, tok.to);
    } else {
      throw new PatternError(
        tok.type === "eol" ? "Point attendu" : `Point attendu, trouvé « ${tok.text} »`,
        tok.from,
        Math.max(tok.to, tok.from + 1),
      );
    }

    if (peek().type === "*") {
      const star = next();
      const n = next();
      if (n.type !== "number") {
        throw new PatternError(
          `Nombre de répétitions attendu après « ${star.text} »`,
          star.from,
          star.to,
        );
      }
      node.count *= parsePositive(n);
      node.to = n.to;
    }
    return node;
  }

  return parseSeq("eol");
}
