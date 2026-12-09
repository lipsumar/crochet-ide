import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PatternEditor } from "./editor/PatternEditor";
import { EXAMPLES } from "./examples";
import { STITCHES, type PatternAnalysis } from "./pattern";
import { Preview } from "./preview/Preview";
import { SAMPLE_PATTERN } from "./samplePattern";
import { LocalProjectStore, type Project } from "./storage/projectStore";

const store = new LocalProjectStore();
// Phase 1: a single local project. Will come from the URL / server later.
const PROJECT_ID = "default";

export function App() {
  const [project, setProject] = useState<Project | null>(null);
  const [analysis, setAnalysis] = useState<PatternAnalysis>({ lines: [], rounds: [] });
  const [cursorLine, setCursorLine] = useState(0);
  const saveTimer = useRef<number | undefined>(undefined);
  const currentText = useRef("");
  // Bumped to remount the editor with a new document (examples menu).
  const [editorKey, setEditorKey] = useState(0);
  // Phones (portrait) show one pane at a time; ignored by the desktop layout.
  const [mobileTab, setMobileTab] = useState<"pattern" | "preview">("pattern");
  const [helpOpen, setHelpOpen] = useState(false);

  useEffect(() => {
    store.load(PROJECT_ID).then((loaded) =>
      setProject(
        loaded ?? { id: PROJECT_ID, title: "Mon patron", pattern: SAMPLE_PATTERN, updatedAt: new Date().toISOString() },
      ),
    );
  }, []);

  const handleChange = useCallback(
    (pattern: string, next: PatternAnalysis) => {
      setAnalysis(next);
      currentText.current = pattern;
      if (!project) return;
      window.clearTimeout(saveTimer.current);
      saveTimer.current = window.setTimeout(() => {
        void store.save({ ...project, pattern, updatedAt: new Date().toISOString() });
      }, 400);
    },
    [project],
  );

  const loadExample = (id: string) => {
    const example = EXAMPLES.find((e) => e.id === id);
    if (!example || !project) return;
    if (currentText.current.trim() && !window.confirm(`Remplacer le patron actuel par l'exemple « ${example.title} » ?`)) {
      return;
    }
    const next = { ...project, pattern: example.pattern, updatedAt: new Date().toISOString() };
    setProject(next);
    void store.save(next);
    setCursorLine(0);
    setEditorKey((k) => k + 1);
  };

  const highlightRounds = useMemo(
    () => (analysis.lines[cursorLine]?.rounds ?? []).map((r) => analysis.rounds.indexOf(r)),
    [analysis, cursorLine],
  );

  const stats = useMemo(() => {
    const diagnostics = analysis.lines.flatMap((l) => l.diagnostics);
    return {
      rounds: analysis.lines.reduce((max, l) => Math.max(max, l.label?.last ?? 0), 0),
      stitches: analysis.rounds.reduce((sum, r) => sum + r.produced, 0),
      errors: diagnostics.filter((d) => d.severity === "error").length,
      warnings: diagnostics.filter((d) => d.severity === "warning").length,
    };
  }, [analysis]);

  return (
    <div className="app">
      <header className="app-header">
        <h1>
          <span className="logo">🧶</span> Crochet IDE
        </h1>
        <select
          className="examples"
          aria-label="Exemples"
          value=""
          onChange={(e) => loadExample(e.target.value)}
        >
          <option value="" disabled>
            Exemples…
          </option>
          {EXAMPLES.map((e) => (
            <option key={e.id} value={e.id}>
              {e.title}
            </option>
          ))}
        </select>
        <div className="stats">
          <span>
            {stats.rounds} rang{stats.rounds > 1 ? "s" : ""}
          </span>
          <span className="stat-secondary">{stats.stitches} mailles au total</span>
          {stats.errors > 0 && (
            <span className="stat-error">
              {stats.errors} erreur{stats.errors > 1 ? "s" : ""}
            </span>
          )}
          {stats.warnings > 0 && (
            <span className="stat-warning">
              {stats.warnings} rang{stats.warnings > 1 ? "s" : ""} à vérifier
            </span>
          )}
          {stats.errors === 0 && stats.warnings === 0 && stats.rounds > 0 && <span className="stat-ok">Tout compte ✓</span>}
        </div>
      </header>
      <main className={`workspace show-${mobileTab}`}>
        <section className="panel panel-pattern" id="panel-pattern">
          <h2>Patron</h2>
          {project && (
            <PatternEditor
              key={editorKey}
              initialValue={project.pattern} onChange={handleChange} onCursorLine={setCursorLine} />
          )}
          <footer className={`syntax-help${helpOpen ? " open" : ""}`}>
            <button
              type="button"
              className="syntax-help-toggle"
              aria-expanded={helpOpen}
              onClick={() => setHelpOpen((o) => !o)}
            >
              Aide syntaxe {helpOpen ? "▾" : "▸"}
            </button>
            <div className="syntax-help-body">
            Un rang par ligne, numéroté : <code>3: 6 ms</code>, ou une plage <code>5-10: 30 ms</code>. Départ :{" "}
            <code>1: cm 6</code> (cercle magique). Points : {STITCHES.map((s) => `${s.id} (${s.label})`).join(", ")}.
            Répétitions : <code>(1 ms, 1 aug)*6</code>. Commentaires : <code># …</code>
            </div>
          </footer>
        </section>
        <section className="panel panel-preview" id="panel-preview">
          <h2>Aperçu 3D</h2>
          <Preview rounds={analysis.rounds} highlightRounds={highlightRounds} />
        </section>
      </main>
      <nav className="mobile-tabs" role="tablist" aria-label="Affichage">
        {(
          [
            ["pattern", "Patron", "panel-pattern"],
            ["preview", "Aperçu 3D", "panel-preview"],
          ] as const
        ).map(([id, label, panel]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={mobileTab === id}
            aria-controls={panel}
            className={mobileTab === id ? "active" : ""}
            onClick={() => setMobileTab(id)}
          >
            {label}
            {id === "pattern" && stats.errors + stats.warnings > 0 && (
              <span className={`tab-badge ${stats.errors ? "error" : "warning"}`}>{stats.errors + stats.warnings}</span>
            )}
          </button>
        ))}
      </nav>
    </div>
  );
}
