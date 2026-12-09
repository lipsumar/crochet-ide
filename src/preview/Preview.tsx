import { useEffect, useMemo, useRef } from "react";
import type { Round } from "../pattern";
import { HIGHLIGHT_COLOR, PARENT_LINK_COLOR, PreviewScene, ROUND_LINK_COLOR, STITCH_COLORS } from "./scene";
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

export function Preview({ rounds, highlightRounds }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<PreviewScene | null>(null);
  const shape = useMemo(() => buildShape(rounds), [rounds]);

  useEffect(() => {
    scene.current = new PreviewScene(host.current!);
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

  return (
    <div className="preview">
      <div className="preview-canvas" ref={host} />
      {rounds.length === 0 && <div className="preview-empty">Écrivez un premier rang, par exemple « 1: cm 6 ».</div>}
      <div className="preview-legend">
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
      </div>
      <button className="preview-reset" type="button" onClick={() => scene.current?.frameModel()}>
        Recentrer
      </button>
    </div>
  );
}
