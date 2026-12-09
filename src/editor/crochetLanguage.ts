/**
 * CodeMirror extensions for the crochet pattern language:
 * highlighting, stitch counts at the end of each line, inline diagnostics
 * and stitch autocompletion. Everything is derived from `analyzePattern`.
 */
import { autocompletion, type CompletionContext } from "@codemirror/autocomplete";
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from "@codemirror/language";
import { linter, type Diagnostic } from "@codemirror/lint";
import { Prec, StateField, type EditorState, type Extension } from "@codemirror/state";
import { Decoration, EditorView, keymap, WidgetType, type DecorationSet } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { analyzePattern, findStart, findStitch, STARTS, STITCHES, type LineAnalysis, type PatternAnalysis } from "../pattern";

// --- Analysis, recomputed once per document change --------------------------

export const analysisField = StateField.define<PatternAnalysis>({
  create: (state) => analyzePattern(state.doc.toString()),
  update: (value, tr) => (tr.docChanged ? analyzePattern(tr.newDoc.toString()) : value),
});

// --- Syntax highlighting ----------------------------------------------------

const patternLanguage = StreamLanguage.define<null>({
  name: "crochet",
  token(stream) {
    if (stream.sol() && stream.match(/^\s*[0-9]+\s*(?:[-–]\s*[0-9]+\s*)?:/)) return "labelName";
    if (stream.eatSpace()) return null;
    if (stream.match("#")) {
      stream.skipToEnd();
      return "comment";
    }
    if (stream.match(/^[0-9]+/)) return "number";
    const word = stream.match(/^[\p{L}][\p{L}0-9_-]*/u) as RegExpMatchArray | null;
    if (word) return findStitch(word[0]) ? "keyword" : findStart(word[0]) ? "atom" : "invalid";
    if (stream.match(/^[()]/)) return "paren";
    if (stream.match(/^[*×]/)) return "operator";
    stream.next();
    return "punctuation";
  },
});

const highlightStyle = HighlightStyle.define([
  { tag: tags.keyword, color: "#8a3ffc", fontWeight: "600" },
  { tag: tags.atom, color: "#c0398b", fontWeight: "600" },
  { tag: tags.labelName, color: "#9a8f80", fontWeight: "600" },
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
  const first = info.rounds[0];
  if (info.kind !== "round" || !first) return null;
  const { expected, rounds, diagnostics } = info;
  const mismatch = expected !== undefined && first.consumed !== expected;
  const times = rounds.length > 1 ? `  ×${rounds.length}` : "";
  const name =
    rounds.length > 1 ? `Rangs ${first.number} à ${rounds[rounds.length - 1].number}` : `Rang ${first.number}`;
  const detail = first.start
    ? `${name} : ${first.start.label}, ${first.produced} mailles`
    : expected === undefined
      ? `${name} : ${first.produced} mailles`
      : `${name} : ${first.consumed} mailles utilisées sur ${expected}, ${first.produced} mailles obtenues`;
  const hasError = diagnostics.some((d) => d.severity === "error");
  const tone = hasError ? "error" : mismatch || diagnostics.length > 0 ? "warning" : "ok";
  return new CountWidget(
    (mismatch ? `→ ${first.produced}  (${first.consumed}/${expected})` : `→ ${first.produced}`) + times,
    tone,
    [detail, ...diagnostics.map((d) => d.message)].join("\n"),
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

// --- Enter continues the numbering ------------------------------------------

/** Number to write on a new line inserted after `lineIndex` (0-based). */
export function nextRoundNumber(analysis: PatternAnalysis, lineIndex: number): number {
  for (let i = lineIndex; i >= 0; i--) {
    const label = analysis.lines[i]?.label;
    if (label) return label.last + 1;
  }
  return 1;
}

const continueNumbering = Prec.high(
  keymap.of([
    {
      key: "Enter",
      run(view) {
        const { state } = view;
        const sel = state.selection.main;
        if (!sel.empty) return false;
        const line = state.doc.lineAt(sel.head);
        // Only at the end of a line, so Enter still splits lines normally.
        if (sel.head !== line.to) return false;
        const analysis = state.field(analysisField);
        if (line.text.trim() === "" && !analysis.lines.slice(0, line.number).some((l) => l.label)) return false;
        const prefix = `${nextRoundNumber(analysis, line.number - 1)}: `;
        view.dispatch({
          changes: { from: sel.head, insert: "\n" + prefix },
          selection: { anchor: sel.head + 1 + prefix.length },
          scrollIntoView: true,
          userEvent: "input",
        });
        return true;
      },
    },
  ]),
);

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
    options: [
      ...STITCHES.map((s) => ({ label: s.id, detail: s.label, info: s.description, type: "keyword" })),
      ...STARTS.map((s) => ({ label: s.id, detail: s.label, info: s.description, type: "constant" })),
    ],
    validFor: /^[\p{L}]*$/u,
  };
}

// --- Theme ------------------------------------------------------------------

/** Monospace stack: system fonts on every platform, generic fallback last. */
const EDITOR_FONT = 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace';

const theme = EditorView.theme({
  "&": { height: "100%", fontSize: "15px" },
  ".cm-scroller": { fontFamily: EDITOR_FONT, lineHeight: "1.7" },
  ".cm-content": { padding: "12px 4px" },
  ".cm-gutters": { background: "transparent", border: "none", color: "#b3a796" },
  ".cm-activeLine": { background: "rgba(61, 90, 241, 0.06)" },
  ".cm-activeLineGutter": { background: "transparent", color: "#3d5af1" },
  ".cm-stitch-count": {
    marginLeft: "1.5em",
    // Never split the badge when a long line wraps (phones).
    display: "inline-block",
    whiteSpace: "pre",
    lineHeight: "normal",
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
    continueNumbering,
    patternLinter,
    autocompletion({ override: [stitchCompletions] }),
    theme,
  ];
}
