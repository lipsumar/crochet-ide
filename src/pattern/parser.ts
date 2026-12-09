/**
 * Parser for a single pattern line (one round, or a range of identical rounds).
 *
 * Grammar (whitespace is insignificant, `#` starts a comment):
 *
 *   line   := ( label body )?
 *   label  := NUMBER ( "-" NUMBER )? ":"        e.g. `3:` or `5-15:`
 *   body   := START NUMBER                       e.g. `cm 6` (first round only)
 *           | seq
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
import { findStart, findStitch, STITCHES, type StartDef, type StitchDef } from "./stitches";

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

/** `3:` → first = last = 3; `5-15:` → first = 5, last = 15. */
export interface RoundLabel extends Span {
  first: number;
  last: number;
}

export interface StartNode extends Span {
  kind: "start";
  start: StartDef;
  count: number;
}

export type LineBody = StartNode | { kind: "stitches"; items: PatternNode[] };

export interface ParsedLine {
  /** Null for a blank or comment-only line. */
  label: RoundLabel | null;
  body: LineBody | null;
}

export class PatternError extends Error {
  /** The round label, when the error happened after it was parsed. */
  label?: RoundLabel;
  constructor(
    message: string,
    public readonly from: number,
    public readonly to: number,
  ) {
    super(message);
  }
}

type TokenType = "number" | "word" | "(" | ")" | "," | "*" | "-" | ":" | "eol";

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
      while (i < end && /[\p{L}0-9_]/u.test(line[i])) i++;
      tokens.push({ type: "word", text: line.slice(start, i), from: start, to: i });
    } else if (c === "(" || c === ")" || c === ",") {
      i++;
      tokens.push({ type: c, text: c, from: start, to: i });
    } else if (c === "*" || c === "×") {
      i++;
      tokens.push({ type: "*", text: c, from: start, to: i });
    } else if (c === "-" || c === "–") {
      i++;
      tokens.push({ type: "-", text: c, from: start, to: i });
    } else if (c === ":") {
      i++;
      tokens.push({ type: ":", text: c, from: start, to: i });
    } else {
      throw new PatternError(`Caractère inattendu « ${c} »`, start, start + 1);
    }
  }
  tokens.push({ type: "eol", text: "", from: end, to: end });
  return tokens;
}

const knownStitches = () => STITCHES.map((s) => s.id).join(", ");

/**
 * Parse one line. Throws a {@link PatternError} on invalid input; the error
 * carries the round label when it was valid.
 */
export function parseLine(line: string): ParsedLine {
  const end = commentStart(line);
  const tokens = tokenize(line, end);
  if (tokens[0].type === "eol") return { label: null, body: null };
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
      if (!stitch && findStart(tok.text)) {
        throw new PatternError(
          `« ${tok.text} » est un départ : il s'écrit seul au rang 1, ex. « 1: ${tok.text.toLowerCase()} 6 »`,
          tok.from,
          tok.to,
        );
      }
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

  function parseLabel(): RoundLabel {
    const first = next();
    const example = "Numéro de rang attendu en début de ligne, ex. « 3: 6 ms » ou « 5-10: 30 ms »";
    if (first.type !== "number") throw new PatternError(example, first.from, Math.max(first.to, first.from + 1));
    let lastTok = first;
    if (peek().type === "-") {
      next();
      lastTok = next();
      if (lastTok.type !== "number") {
        throw new PatternError(`Numéro de fin de plage attendu après « ${first.text}- »`, first.from, lastTok.to);
      }
    }
    const colon = next();
    if (colon.type !== ":") {
      throw new PatternError(
        lastTok === first ? example : `« : » attendu après « ${first.text}-${lastTok.text} »`,
        first.from,
        lastTok.to,
      );
    }
    const label = { first: Number(first.text), last: Number(lastTok.text), from: first.from, to: colon.to };
    if (label.first < 1) throw new PatternError("Les rangs sont numérotés à partir de 1", first.from, lastTok.to);
    if (label.last < label.first) {
      throw new PatternError(
        `Plage de rangs invalide : ${label.last} est avant ${label.first}`,
        first.from,
        lastTok.to,
      );
    }
    return label;
  }

  function parseBody(label: RoundLabel): LineBody {
    const first = peek();
    if (first.type === "eol") {
      throw new PatternError("Instructions attendues après le numéro de rang", label.from, label.to);
    }
    const start = first.type === "word" ? findStart(first.text) : undefined;
    if (start) {
      next();
      const countTok = next();
      if (countTok.type !== "number") {
        throw new PatternError(
          `Nombre de mailles attendu après « ${first.text} », ex. « ${start.id} 6 »`,
          first.from,
          first.to,
        );
      }
      const count = parsePositive(countTok);
      const rest = peek();
      if (rest.type !== "eol") {
        throw new PatternError(`« ${start.id} » doit être seul sur sa ligne`, rest.from, rest.to);
      }
      return { kind: "start", start, count, from: first.from, to: countTok.to };
    }
    return { kind: "stitches", items: parseSeq("eol") };
  }

  const label = parseLabel();
  try {
    return { label, body: parseBody(label) };
  } catch (e) {
    if (e instanceof PatternError) e.label = label;
    throw e;
  }
}
