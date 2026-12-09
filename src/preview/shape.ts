/**
 * Turns analyzed rounds into a simple 3D model, independent of the renderer.
 *
 * Model: each round is a horizontal ring. A stitch is 1 unit tall and
 * STITCH_WIDTH wide, so a ring of n stitches has radius n·w / 2π. Consecutive
 * rings are 1 unit apart along the fabric: the radius change Δr is taken from
 * the stitch counts, and the height change is whatever is left,
 * Δy = √(1 − Δr²). With w = π/3, adding 6 stitches per round gives Δr = 1 and
 * a flat disc (the classic amigurumi base), a constant count gives a tube, and
 * decreases close the piece back up.
 */
import type { Round } from "../pattern";

export const STITCH_HEIGHT = 1;
export const STITCH_WIDTH = Math.PI / 3;

export interface Ring {
  /** Index into the rounds array, or -1 for the magic ring centre. */
  round: number;
  radius: number;
  y: number;
}

export interface PlacedStitch {
  round: number;
  /** Stitch type id (`ms`, `aug`, `dim`, …) that produced this stitch. */
  type: string;
  /** Angle around the Y axis, radians. */
  angle: number;
  /** Profile position (distance from axis, height) of the stitch centre. */
  r: number;
  y: number;
  /** Unit tangent of the profile (up the fabric) in the (r, y) plane. */
  tr: number;
  ty: number;
  /** Arc length available to the stitch along its ring. */
  width: number;
}

export interface Shape {
  /** Profile from the centre of the magic ring to the last round. */
  rings: Ring[];
  stitches: PlacedStitch[];
  height: number;
  maxRadius: number;
}

export function ringRadius(stitchCount: number): number {
  return (stitchCount * STITCH_WIDTH) / (2 * Math.PI);
}

export interface ShapeOptions {
  /**
   * Stuffing strength (0 = raw geometric model, 1 = default). A pure
   * stitch-count model turns a ball pattern into a flat-topped puck, while the
   * real stuffed piece bulges.
   */
  stuffing?: number;
}

export function buildShape(rounds: Round[], { stuffing = 1 }: ShapeOptions = {}): Shape {
  const rings = profile(rounds);
  if (stuffing > 0) inflate(rings, stuffing);
  const stitches: PlacedStitch[] = [];
  let maxRadius = 0;

  rounds.forEach((round, index) => {
    const prev = rings[index];
    const ring = rings[index + 1];
    maxRadius = Math.max(maxRadius, ring.radius);

    const dr = ring.radius - prev.radius;
    const dy = ring.y - prev.y;
    const len = Math.hypot(dr, dy) || 1;
    const r = (prev.radius + ring.radius) / 2;
    const y = (prev.y + ring.y) / 2;
    const n = round.produced;
    // Stagger alternate rounds by half a stitch, like real spiralled work.
    const offset = index % 2 === 0 ? 0 : 0.5;
    const width = (2 * Math.PI * r) / Math.max(n, 1);

    let k = 0;
    for (const stitch of round.stitches) {
      for (let p = 0; p < stitch.produces; p++, k++) {
        stitches.push({
          round: index,
          type: stitch.id,
          angle: (2 * Math.PI * (k + offset)) / n,
          r,
          y,
          tr: dr / len,
          ty: dy / len,
          width,
        });
      }
    }
  });

  return { rings, stitches, height: Math.max(...rings.map((r) => r.y)), maxRadius };
}

/** Raw profile: one ring per round, from the stitch counts alone. */
function profile(rounds: Round[]): Ring[] {
  const rings: Ring[] = [{ round: -1, radius: 0, y: 0 }];
  rounds.forEach((round, index) => {
    const prev = rings[rings.length - 1];
    const radius = ringRadius(round.produced);
    let dr = radius - prev.radius;
    let dy: number;
    if (index === 0) {
      // Round 1 is worked flat into the magic ring.
      dy = 0;
    } else {
      // More increases than a flat disc can hold would ruffle; keep it flat.
      dr = Math.max(-STITCH_HEIGHT, Math.min(STITCH_HEIGHT, dr));
      dy = Math.sqrt(Math.max(0, STITCH_HEIGHT ** 2 - dr ** 2));
    }
    rings.push({ round: index, radius: prev.radius + dr, y: prev.y + dy });
  });
  return rings;
}

/**
 * Cheap stuffing simulation on the 2D profile (position-based relaxation):
 * - each round stays 1 stitch tall (segment lengths are kept),
 * - pressure pushes every ring outward along the surface normal,
 * - each ring's radius is pulled back towards its natural size (stitch count),
 *   firmly against stretching and loosely against bunching.
 * This turns the flat disc + tube + flat disc of a ball pattern into a ball,
 * while a long tube stays a tube.
 */
function inflate(rings: Ring[], strength: number): void {
  if (rings.length < 3) return;
  const natural = rings.map((r) => r.radius);
  const pressure = 0.04 * strength;
  const iterations = 120;
  const last = rings.length - 1;
  for (let it = 0; it < iterations; it++) {
    // Pressure, along the outward normal of the profile (r, y) → (dy, -dr).
    const before = rings.map((r) => ({ r: r.radius, y: r.y }));
    // The magic ring centre sits on the axis and can only move along it.
    rings[0].y -= pressure;
    for (let i = 1; i <= last; i++) {
      const a = before[i - 1];
      const b = before[Math.min(i + 1, last)];
      const dr = b.r - a.r;
      const dy = b.y - a.y;
      const len = Math.hypot(dr, dy) || 1;
      rings[i].radius += (pressure * dy) / len;
      rings[i].y -= (pressure * dr) / len;
    }
    // Fabric resists stretching much more than bunching.
    for (let i = 1; i <= last; i++) {
      const diff = natural[i] - rings[i].radius;
      rings[i].radius += diff * (diff < 0 ? 0.5 : 0.08);
    }
    // Keep every round one stitch tall.
    for (let pass = 0; pass < 4; pass++) {
      for (let i = 1; i <= last; i++) {
        const a = rings[i - 1];
        const b = rings[i];
        const dr = b.radius - a.radius;
        const dy = b.y - a.y;
        const len = Math.hypot(dr, dy) || 1e-6;
        const k = (len - STITCH_HEIGHT) / len;
        a.radius += i - 1 === 0 ? 0 : dr * k * 0.5;
        a.y += dy * k * 0.5;
        b.radius -= dr * k * 0.5;
        b.y -= dy * k * 0.5;
      }
    }
    for (const ring of rings) ring.radius = Math.max(0, ring.radius);
  }
  // Rest the piece on y = 0.
  const minY = Math.min(...rings.map((r) => r.y));
  for (const ring of rings) ring.y -= minY;
}
