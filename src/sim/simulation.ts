/**
 * Position-based dynamics relaxation of a stitch graph.
 *
 * Each step: forces (stuffing: far-apart stitches are pushed apart when they
 * get closer than a fraction of their distance through the fabric; optional
 * gravity), damped Verlet integration, several Gauss–Seidel passes over the
 * local distance constraints, then removal of any rigid spin. Pure
 * TypeScript, no DOM: it runs in the browser's animation loop and in unit
 * tests alike.
 */
import type { StitchGraph } from "./graph";
import { buildMetricPairs, type MetricOptions, type MetricPairs } from "./metric";

export interface SimulationOptions {
  /** Stuffing on/off. */
  stuffing?: boolean;
  /** Stuffing amount, 0–1 (1 ≈ firmly stuffed). */
  pressure?: number;
  /** Gravity on/off (off by default: the piece floats). */
  gravity?: boolean;
  /** Constraint passes per step. */
  iterations?: number;
  /** Cost limits of the long-range pairs. */
  metric?: MetricOptions;
}

const DAMPING = 0.9;
const GRAVITY = 0.004;
/** Metric schedule (in steps): fade in, hold, fade down to a floor. */
const FADE_IN = 30;
const HOLD = 250;
const FADE_OUT = 250;
const FLOOR = 0.35;
/** Strength of the stuffing force at full weight. */
const STUFFING_GAIN = 0.15;

/**
 * Stuffing amount (0–1) → fraction of a far pair's reach (see MetricPairs)
 * below which it is pushed apart. Slightly above 1, the yarn stretches a
 * little, like a firmly stuffed piece.
 */
export function stuffingRatio(amount: number): number {
  return 0.92 + 0.26 * Math.min(1, Math.max(0, amount));
}

export class Simulation {
  readonly positions: Float32Array;
  private previous: Float32Array;
  private forces: Float32Array;
  /** Long-range pairs, built lazily the first time stuffing is used. */
  private metric: MetricPairs | null = null;
  /** Steps since the last (re)start, for the metric schedule. */
  private time = 0;
  options: Required<SimulationOptions>;

  constructor(
    readonly graph: StitchGraph,
    options: SimulationOptions = {},
  ) {
    this.positions = graph.positions.slice();
    this.previous = graph.positions.slice();
    this.forces = new Float32Array(graph.positions.length);
    this.options = { stuffing: true, pressure: 0.5, gravity: false, iterations: 12, metric: {}, ...options };
  }

  /** Long-range pairs (built on first use). */
  metricPairs(): MetricPairs {
    this.metric ??= buildMetricPairs(this.graph, this.options.metric);
    return this.metric;
  }

  /** Restart the metric schedule (after an option change). */
  restart(): void {
    this.time = 0;
  }

  /** Current weight of the metric pairs: fade in, hold, fade down to a floor. */
  metricWeight(): number {
    const t = this.time;
    if (t < FADE_IN) return t / FADE_IN;
    if (t < FADE_IN + HOLD) return 1;
    const p = Math.min(1, (t - FADE_IN - HOLD) / FADE_OUT);
    return 1 - (1 - FLOOR) * p;
  }

  /** Advance `steps` steps. Returns the average particle displacement of the last step. */
  step(steps = 1): number {
    const { positions: x, previous: prev, forces: f, graph } = this;
    const n = graph.particleCount;
    let motion = 0;
    for (let s = 0; s < steps; s++) {
      f.fill(0);
      if (this.options.stuffing) this.addStuffingForces(this.metricWeight() * STUFFING_GAIN);
      const g = this.options.gravity ? GRAVITY : 0;
      motion = 0;
      for (let i = 0; i < n; i++) {
        if (graph.pinned[i]) continue;
        for (let k = 0; k < 3; k++) {
          const idx = i * 3 + k;
          const v = (x[idx] - prev[idx]) * DAMPING;
          prev[idx] = x[idx];
          x[idx] += v + f[idx] - (k === 1 ? g : 0);
        }
      }
      for (let it = 0; it < this.options.iterations; it++) this.solveConstraints();
      this.time++;
      this.removeSpin();
      for (let i = 0; i < n * 3; i++) motion += Math.abs(x[i] - prev[i]);
      motion /= Math.max(1, n);
    }
    return motion;
  }

  private solveConstraints(): void {
    const x = this.positions;
    const pinned = this.graph.pinned;
    for (const c of this.graph.constraints) {
      const a = c.a * 3;
      const b = c.b * 3;
      const dx = x[b] - x[a];
      const dy = x[b + 1] - x[a + 1];
      const dz = x[b + 2] - x[a + 2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-9;
      const wa = pinned[c.a] ? 0 : 1;
      const wb = pinned[c.b] ? 0 : 1;
      if (wa + wb === 0) continue;
      const k = (c.stiffness * (d - c.rest)) / d / (wa + wb);
      x[a] += dx * k * wa;
      x[a + 1] += dy * k * wa;
      x[a + 2] += dz * k * wa;
      x[b] -= dx * k * wb;
      x[b + 1] -= dy * k * wb;
      x[b + 2] -= dz * k * wb;
    }
  }

  /**
   * Remove the rigid rotation about the pinned centre from this step's motion.
   * Conflicting constraints (stuffing against stitch lengths) leave a tiny
   * net twist each step that would otherwise add up to a slow spin.
   */
  private removeSpin(): void {
    const x = this.positions;
    const prev = this.previous;
    const n = this.graph.particleCount;
    // Least-squares angular velocity ω from displacements d ≈ ω × r.
    let wx = 0, wy = 0, wz = 0, norm = 0;
    for (let i = 1; i < n; i++) {
      const rx = prev[i * 3], ry = prev[i * 3 + 1], rz = prev[i * 3 + 2];
      const dx = x[i * 3] - rx, dy = x[i * 3 + 1] - ry, dz = x[i * 3 + 2] - rz;
      wx += ry * dz - rz * dy;
      wy += rz * dx - rx * dz;
      wz += rx * dy - ry * dx;
      norm += rx * rx + ry * ry + rz * rz;
    }
    if (norm === 0) return;
    wx /= norm;
    wy /= norm;
    wz /= norm;
    for (let i = 1; i < n; i++) {
      if (this.graph.pinned[i]) continue;
      const rx = prev[i * 3], ry = prev[i * 3 + 1], rz = prev[i * 3 + 2];
      x[i * 3] -= wy * rz - wz * ry;
      x[i * 3 + 1] -= wz * rx - wx * rz;
      x[i * 3 + 2] -= wx * ry - wy * rx;
    }
  }

  /**
   * Stuffing: far pairs closer than a fraction of their fabric distance are
   * pushed apart. Applied as a force (integrated and damped with the
   * velocities) rather than a hard correction, which would fight the stitch
   * constraints and never settle.
   */
  private addStuffingForces(weight: number): void {
    if (weight <= 0) return;
    const { a: A, b: B, reach } = this.metricPairs();
    const ratio = stuffingRatio(this.options.pressure);
    const x = this.positions;
    const f = this.forces;
    for (let i = 0; i < A.length; i++) {
      const a = A[i] * 3;
      const b = B[i] * 3;
      const target = reach[i] * ratio;
      const dx = x[b] - x[a];
      const dy = x[b + 1] - x[a + 1];
      const dz = x[b + 2] - x[a + 2];
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= target * target) continue;
      const d = Math.sqrt(d2) || 1e-9;
      const k = (weight * (d - target)) / d / 2;
      f[a] += dx * k;
      f[a + 1] += dy * k;
      f[a + 2] += dz * k;
      f[b] -= dx * k;
      f[b + 1] -= dy * k;
      f[b + 2] -= dz * k;
    }
  }

  /** Enclosed volume (open pieces: volume of the cone from the origin). */
  volume(): number {
    return Math.abs(signedVolume(this.graph.triangles, this.positions));
  }

  /** Axis-aligned bounds of all particles. */
  bounds(): { min: [number, number, number]; max: [number, number, number] } {
    const x = this.positions;
    const min: [number, number, number] = [Infinity, Infinity, Infinity];
    const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < x.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k], x[i + k]);
        max[k] = Math.max(max[k], x[i + k]);
      }
    }
    return { min, max };
  }
}

function signedVolume(t: Uint32Array, x: Float32Array): number {
  let v = 0;
  for (let i = 0; i < t.length; i += 3) {
    const a = t[i] * 3, b = t[i + 1] * 3, c = t[i + 2] * 3;
    v +=
      x[a] * (x[b + 1] * x[c + 2] - x[b + 2] * x[c + 1]) -
      x[a + 1] * (x[b] * x[c + 2] - x[b + 2] * x[c]) +
      x[a + 2] * (x[b] * x[c + 1] - x[b + 1] * x[c]);
  }
  return v / 6;
}
