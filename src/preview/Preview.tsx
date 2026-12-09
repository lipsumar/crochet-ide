import { useEffect, useMemo, useRef } from "react";
import type { Round } from "../pattern";
import { PreviewScene, STITCH_COLORS } from "./scene";
import { buildShape } from "./shape";

interface Props {
  rounds: Round[];
  /** Index into `rounds` of the round to highlight, if any. */
  highlightRound: number | null;
}

const LEGEND: [string, string][] = [
  ["ms", "maille serrée"],
  ["aug", "augmentation"],
  ["dim", "diminution"],
];

export function Preview({ rounds, highlightRound }: Props) {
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
    scene.current?.setShape(shape, highlightRound);
    // highlightRound is applied separately below to avoid rebuilding meshes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shape]);

  useEffect(() => {
    scene.current?.setHighlight(highlightRound);
  }, [highlightRound]);

  return (
    <div className="preview">
      <div className="preview-canvas" ref={host} />
      {rounds.length === 0 && <div className="preview-empty">Écrivez un premier rang, par exemple « 6 ms ».</div>}
      <div className="preview-legend">
        {LEGEND.map(([id, label]) => (
          <span key={id}>
            <i style={{ background: STITCH_COLORS[id] }} /> {label}
          </span>
        ))}
      </div>
      <button className="preview-reset" type="button" onClick={() => scene.current?.frameModel()}>
        Recentrer
      </button>
    </div>
  );
}
