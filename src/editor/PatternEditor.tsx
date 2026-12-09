import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { EditorState } from "@codemirror/state";
import { drawSelection, EditorView, highlightActiveLine, highlightActiveLineGutter, keymap } from "@codemirror/view";
import { useEffect, useRef } from "react";
import type { PatternAnalysis } from "../pattern";
import { analysisField, crochetPattern } from "./crochetLanguage";

interface Props {
  initialValue: string;
  onChange: (text: string, analysis: PatternAnalysis) => void;
  /** 0-based line of the main cursor. */
  onCursorLine: (line: number) => void;
}

export function PatternEditor({ initialValue, onChange, onCursorLine }: Props) {
  const host = useRef<HTMLDivElement>(null);
  // Keep the latest callbacks without recreating the editor.
  const callbacks = useRef({ onChange, onCursorLine });
  callbacks.current = { onChange, onCursorLine };

  useEffect(() => {
    const view = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: initialValue,
        extensions: [
          history(),
          drawSelection(),
          highlightActiveLine(),
          highlightActiveLineGutter(),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          EditorView.lineWrapping,
          crochetPattern(),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) {
              callbacks.current.onChange(update.state.doc.toString(), update.state.field(analysisField));
            }
            if (update.docChanged || update.selectionSet) {
              const head = update.state.selection.main.head;
              callbacks.current.onCursorLine(update.state.doc.lineAt(head).number - 1);
            }
          }),
        ],
      }),
    });
    callbacks.current.onChange(view.state.doc.toString(), view.state.field(analysisField));
    view.focus();
    return () => view.destroy();
    // The editor owns its document after mount; initialValue is only the seed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <div className="pattern-editor" ref={host} />;
}
