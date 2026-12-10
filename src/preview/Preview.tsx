import { useEffect, useMemo, useRef, useState } from "react";
import type { Round } from "../pattern";
import { DEFAULT_WIDTH_RATIO } from "../sim/graph";
import { LOOSE_COLOR, TIGHT_COLOR, type RealisticOptions } from "./realistic";
import {
  HIGHLIGHT_COLOR,
  PARENT_LINK_COLOR,
  PreviewScene,
  ROUND_LINK_COLOR,
  STITCH_COLORS,
  type PreviewMode,
} from "./scene";
import { buildShape } from "./shape";

interface Props {
  rounds: Round[];
  /** Indices into `rounds` of the rounds to highlight (the cursor's line). */
  highlightRounds: number[];
}

const LEGEND: [string, string][] = [
  ["ms", "maille serrée"],
  ["aug", "augmentation"],
  ["dim", "diminution"],
];
const LINE_LEGEND: [string, string][] = [
  [ROUND_LINK_COLOR, "voisines dans le rang"],
  [PARENT_LINK_COLOR, "maille du rang précédent"],
  [HIGHLIGHT_COLOR, "rang du curseur"],
];

const DEFAULT_REALISTIC: Required<
  Pick<RealisticOptions, "stuffing" | "pressure" | "gravity" | "widthRatio" | "render" | "roundColors" | "tension">
> = {
  stuffing: true,
  pressure: 0.5,
  gravity: false,
  widthRatio: DEFAULT_WIDTH_RATIO,
  render: "yarn",
  roundColors: false,
  tension: false,
};

export function Preview({ rounds, highlightRounds }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<PreviewScene | null>(null);
  const shape = useMemo(() => buildShape(rounds), [rounds]);
  const [mode, setMode] = useState<PreviewMode>("structure");
  const [realistic, setRealistic] = useState(DEFAULT_REALISTIC);
  // Settings panel: always open on desktop (CSS), collapsible on phones.
  const [optionsOpen, setOptionsOpen] = useState(false);

  useEffect(() => {
    scene.current = new PreviewScene(host.current!, realistic);
    return () => {
      scene.current?.dispose();
      scene.current = null;
    };
  }, []);

  useEffect(() => {
    scene.current?.setShape(shape, highlightRounds);
    // highlightRounds is applied separately below to avoid rebuilding meshes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shape]);

  useEffect(() => {
    scene.current?.setHighlight(highlightRounds);
  }, [highlightRounds]);

  useEffect(() => scene.current?.setMode(mode), [mode]);
  useEffect(() => scene.current?.setRealisticOptions(realistic), [realistic]);

  const update = (patch: Partial<typeof realistic>) => setRealistic((r) => ({ ...r, ...patch }));

  return (
    <div className="preview">
      <div className="preview-canvas" ref={host} />
      {rounds.length === 0 && <div className="preview-empty">Écrivez un premier rang, par exemple « 1: cm 6 ».</div>}
      <div className="preview-modes" role="tablist" aria-label="Vue">
        {(
          [
            ["structure", "Structure"],
            ["realistic", "Réaliste"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={mode === id}
            className={mode === id ? "active" : ""}
            onClick={() => setMode(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {mode === "realistic" && (
        <div className={`preview-options${optionsOpen ? " open" : ""}`}>
          <button
            type="button"
            className="preview-options-toggle"
            aria-expanded={optionsOpen}
            onClick={() => setOptionsOpen((o) => !o)}
          >
            Réglages {optionsOpen ? "▾" : "▸"}
          </button>
          <div className="preview-options-body">
          <div className="render-switch" role="radiogroup" aria-label="Rendu">
            <span>Rendu</span>
            {(
              [
                ["yarn", "Fil"],
                ["surface", "Surface"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={realistic.render === id}
                className={realistic.render === id ? "active" : ""}
                onClick={() => update({ render: id })}
              >
                {label}
              </button>
            ))}
          </div>
          <label>
            <input
              type="checkbox"
              checked={realistic.roundColors}
              onChange={(e) => update({ roundColors: e.target.checked })}
            />
            Couleur par rang
          </label>
          <label title="Rouge : maille trop tendue, bleu : trop lâche (écart de plus de 15 %)">
            <input type="checkbox" checked={realistic.tension} onChange={(e) => update({ tension: e.target.checked })} />
            Tension des mailles
          </label>
          <label>
            <input type="checkbox" checked={realistic.stuffing} onChange={(e) => update({ stuffing: e.target.checked })} />
            Rembourrage
          </label>
          <label className={realistic.stuffing ? "" : "disabled"}>
            Quantité
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={realistic.pressure}
              disabled={!realistic.stuffing}
              onChange={(e) => update({ pressure: Number(e.target.value) })}
            />
          </label>
          <label title="Largeur d'une maille par rapport à sa hauteur">
            Proportions maille
            <input
              type="range"
              min={0.7}
              max={1.4}
              step={0.05}
              value={realistic.widthRatio}
              onChange={(e) => update({ widthRatio: Number(e.target.value) })}
            />
          </label>
          <label>
            <input type="checkbox" checked={realistic.gravity} onChange={(e) => update({ gravity: e.target.checked })} />
            Gravité
          </label>
          </div>
        </div>
      )}
      <div className="preview-legend">
        {mode === "structure" ? (
          <>
            {LEGEND.map(([id, label]) => (
              <span key={id}>
                <i style={{ background: STITCH_COLORS[id] }} /> {label}
              </span>
            ))}
            {LINE_LEGEND.map(([color, label]) => (
              <span key={label}>
                <b style={{ background: color }} /> {label}
              </span>
            ))}
          </>
        ) : (
          <>
            <span>
              Simulation physique des mailles · <b style={{ background: HIGHLIGHT_COLOR }} /> rang du curseur
            </span>
            {realistic.tension && (
              <>
                <span>
                  <i style={{ background: TIGHT_COLOR }} /> trop tendue
                </span>
                <span>
                  <i style={{ background: LOOSE_COLOR }} /> trop lâche
                </span>
              </>
            )}
          </>
        )}
      </div>
      <button className="preview-reset" type="button" onClick={() => scene.current?.frameModel()}>
        Recentrer
      </button>
    </div>
  );
}
