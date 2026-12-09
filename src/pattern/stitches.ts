/**
 * Stitch registry.
 *
 * Every stitch the pattern language understands is described here. To add a
 * new stitch, add an entry: the parser, the stitch counter, the editor's
 * highlighting/autocompletion and the 3D preview all read from this table.
 *
 * - `consumes`: how many stitches of the previous round the stitch is worked into.
 * - `produces`: how many stitches it creates in the current round.
 */
export interface StitchDef {
  /** Canonical keyword used in patterns (lowercase). */
  id: string;
  /** Other accepted spellings (lowercase). */
  aliases?: string[];
  /** Short French name, shown in the UI. */
  label: string;
  /** French description, shown in autocompletion. */
  description: string;
  consumes: number;
  produces: number;
}

export const STITCHES: readonly StitchDef[] = [
  {
    id: "ms",
    label: "maille serrée",
    description: "1 maille serrée dans la maille suivante",
    consumes: 1,
    produces: 1,
  },
  {
    id: "aug",
    label: "augmentation",
    description: "2 mailles serrées dans la même maille",
    consumes: 1,
    produces: 2,
  },
  {
    id: "dim",
    label: "diminution",
    description: "2 mailles écoulées ensemble",
    consumes: 2,
    produces: 1,
  },
];

export type StitchId = string;

const byKeyword = new Map<string, StitchDef>();
for (const def of STITCHES) {
  byKeyword.set(def.id, def);
  for (const alias of def.aliases ?? []) byKeyword.set(alias, def);
}

/** Look up a stitch by keyword or alias (case-insensitive). */
export function findStitch(keyword: string): StitchDef | undefined {
  return byKeyword.get(keyword.toLowerCase());
}

export function stitchKeywords(): string[] {
  return [...byKeyword.keys()];
}
