/**
 * CodeMirror extensions for the crochet pattern language:
 * highlighting, stitch counts at the end of each line, inline diagnostics
 * and stitch autocompletion. Everything is derived from `analyzePattern`.
 */
import { autocompletion, type CompletionContext } from "@codemirror/autocomplete";
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from "@codemirror/language";
import { linter, type Diagnostic } from "@codemirror/lint";
import { StateField, type EditorState, type Extension } from "@codemirror/state";
import { Decoration, EditorView, gutter, GutterMarker, WidgetType, type DecorationSet } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { analyzePattern, findStitch, STITCHES, type LineAnalysis, type PatternAnalysis } from "../pattern";

// --- Analysis, recomputed once per document change --------------------------

export const analysisField = StateField.define<PatternAnalysis>({
  create: (state) => analyzePattern(state.doc.toString()),
  update: (value, tr) => (tr.docChanged ? analyzePattern(tr.newDoc.toString()) : value),
});

// --- Syntax highlighting ----------------------------------------------------

const patternLanguage = StreamLanguage.define<null>({
  name: "crochet",
  token(stream) {
    if (stream.eatSpace()) return null;
    if (stream.match("#")) {
      stream.skipToEnd();
      return "comment";
    }
    if (stream.match(/^[0-9]+/)) return "number";
    const word = stream.match(/^[\p{L}][\p{L}0-9_-]*/u) as RegExpMatchArray | null;
    if (word) return findStitch(word[0]) ? "keyword" : "invalid";
    if (stream.match(/^[()]/)) return "paren";
    if (stream.match(/^[*×]/)) return "operator";
    stream.next();
    return "punctuation";
  },
});

const highlightStyle = HighlightStyle.define([
  { tag: tags.keyword, color: "#8a3ffc", fontWeight: "600" },
  { tag: tags.number, color: "#0f7b6c" },
  { tag: tags.operator, color: "#b5560b", fontWeight: "600" },
  { tag: tags.paren, color: "#6b6b6b" },
  { tag: tags.comment, color: "#9a8f80", fontStyle: "italic" },
  { tag: tags.invalid, color: "#c0392b" },
]);

// --- Stitch count annotations ----------------------------------------------

class CountWidget extends WidgetType {
  constructor(
    private readonly text: string,
    private readonly tone: "ok" | "warning" | "error",
    private readonly title: string,
  ) {
    super();
  }
  eq(other: CountWidget) {
    return other.text === this.text && other.tone === this.tone && other.title === this.title;
  }
  toDOM() {
    const el = document.createElement("span");
    el.className = `cm-stitch-count cm-stitch-count-${this.tone}`;
    el.textContent = this.text;
    el.title = this.title;
    return el;
  }
  ignoreEvent() {
    return true;
  }
}

function widgetFor(info: LineAnalysis): CountWidget | null {
  if (info.kind === "error") {
    const message = info.diagnostics[0]?.message ?? "Ligne invalide";
    return new CountWidget(`✕ ${message}`, "error", message);
  }
  if (info.kind !== "round" || !info.round) return null;
  const { round, expected } = info;
  const mismatch = expected !== undefined && round.consumed !== expected;
  const detail =
    expected === undefined
      ? `Rang ${round.number} : ${round.produced} mailles`
      : `Rang ${round.number} : ${round.consumed} mailles utilisées sur ${expected}, ${round.produced} mailles obtenues`;
  return new CountWidget(
    mismatch ? `→ ${round.produced}  (${round.consumed}/${expected})` : `→ ${round.produced}`,
    mismatch ? "warning" : "ok",
    detail,
  );
}

function countDecorations(state: EditorState): DecorationSet {
  const { lines } = state.field(analysisField);
  const ranges = [];
  for (const info of lines) {
    const widget = widgetFor(info);
    if (!widget) continue;
    const line = state.doc.line(info.line + 1);
    ranges.push(Decoration.widget({ widget, side: 1 }).range(line.to));
  }
  return Decoration.set(ranges);
}

const countField = StateField.define<DecorationSet>({
  create: countDecorations,
  update: (value, tr) => (tr.docChanged ? countDecorations(tr.state) : value),
  provide: (f) => EditorView.decorations.from(f),
});

// --- Round numbers in the gutter (crocheters count rounds, not lines) -------

class RoundMarker extends GutterMarker {
  constructor(private readonly label: string) {
    super();
  }
  eq(other: RoundMarker) {
    return other.label === this.label;
  }
  toDOM() {
    return document.createTextNode(this.label);
  }
}

const roundGutter = gutter({
  class: "cm-round-gutter",
  lineMarker(view, line) {
    const info = view.state.field(analysisField).lines[view.state.doc.lineAt(line.from).number - 1];
    return info?.roundNumber ? new RoundMarker(`R${info.roundNumber}`) : null;
  },
  lineMarkerChange: (update) => update.docChanged,
  initialSpacer: () => new RoundMarker("R99"),
});

// --- Diagnostics ------------------------------------------------------------

const patternLinter = linter(
  (view) => {
    const { lines } = view.state.field(analysisField);
    const diagnostics: Diagnostic[] = [];
    for (const info of lines) {
      const line = view.state.doc.line(info.line + 1);
      for (const d of info.diagnostics) {
        diagnostics.push({
          from: line.from + Math.min(d.from, line.length),
          to: line.from + Math.min(d.to, line.length),
          severity: d.severity,
          message: d.message,
        });
      }
    }
    return diagnostics;
  },
  { delay: 150 },
);

// --- Autocompletion ----------------------------------------------------------

function stitchCompletions(context: CompletionContext) {
  const word = context.matchBefore(/[\p{L}]+/u);
  if (!word || (word.from === word.to && !context.explicit)) return null;
  const line = context.state.doc.lineAt(context.pos);
  if (line.text.slice(0, context.pos - line.from).includes("#")) return null;
  return {
    from: word.from,
    options: STITCHES.map((s) => ({
      label: s.id,
      detail: s.label,
      info: s.description,
      type: "keyword",
    })),
    validFor: /^[\p{L}]*$/u,
  };
}

// --- Theme ------------------------------------------------------------------

const theme = EditorView.theme({
  "&": { height: "100%", fontSize: "15px" },
  ".cm-scroller": { fontFamily: "'JetBrains Mono', 'Fira Code', ui-monospace, monospace", lineHeight: "1.7" },
  ".cm-content": { padding: "12px 0" },
  ".cm-gutters": { background: "transparent", border: "none", color: "#b3a796" },
  ".cm-activeLine": { background: "rgba(61, 90, 241, 0.06)" },
  ".cm-activeLineGutter": { background: "transparent", color: "#3d5af1" },
  ".cm-round-gutter .cm-gutterElement": { padding: "0 10px 0 6px", fontSize: "12px", color: "#9a8f80" },
  ".cm-stitch-count": {
    marginLeft: "1.5em",
    padding: "1px 8px",
    borderRadius: "10px",
    fontSize: "12px",
    fontWeight: "600",
    userSelect: "none",
  },
  ".cm-stitch-count-ok": { color: "#0f7b6c", background: "rgba(15, 123, 108, 0.1)" },
  ".cm-stitch-count-warning": { color: "#a15c00", background: "rgba(230, 150, 0, 0.16)" },
  ".cm-stitch-count-error": { color: "#c0392b", background: "rgba(192, 57, 43, 0.1)" },
});

export function crochetPattern(): Extension {
  return [
    analysisField,
    patternLanguage,
    syntaxHighlighting(highlightStyle),
    countField,
    roundGutter,
    patternLinter,
    autocompletion({ override: [stitchCompletions] }),
    theme,
  ];
}
