/**
 * Position-based dynamics relaxation of a stitch graph.
 *
 * Each step: Verlet integration (damped), external forces (stuffing pressure
 * along the surface normals, optional gravity), then several Gauss–Seidel
 * passes over the distance constraints. Pure TypeScript, no DOM: it runs in
 * the browser's animation loop and in unit tests alike.
 */
import type { StitchGraph } from "./graph";

export interface SimulationOptions {
  /** Stuffing on/off. */
  stuffing?: boolean;
  /** Stuffing pressure, 0–1 (1 ≈ firmly stuffed). */
  pressure?: number;
  /** Gravity on/off (off by default: the piece floats). */
  gravity?: boolean;
  /** Constraint passes per step. */
  iterations?: number;
}

const DAMPING = 0.9;
const PRESSURE_SCALE = 0.06;
const GRAVITY = 0.004;

export class Simulation {
  readonly positions: Float32Array;
  private previous: Float32Array;
  private forces: Float32Array;
  private normalSign = 1;
  /** How closed the piece is, 0 (open: disc, tube) to 1 (closed: ball). */
  readonly closure: number;
  options: Required<SimulationOptions>;

  constructor(
    readonly graph: StitchGraph,
    options: SimulationOptions = {},
  ) {
    this.positions = graph.positions.slice();
    this.previous = graph.positions.slice();
    this.forces = new Float32Array(graph.positions.length);
    this.options = { stuffing: true, pressure: 0.5, gravity: false, iterations: 12, ...options };
    // Orient the surface so that positive pressure pushes outward.
    this.normalSign = signedVolume(graph.triangles, this.positions) >= 0 ? 1 : -1;
    // An open piece can't hold stuffing: scale pressure by how much the last
    // round closes the piece compared to its widest round.
    const counts = graph.rounds.map((r) => r.end - r.start);
    const widest = Math.max(1, ...counts);
    const last = counts.at(-1) ?? widest;
    this.closure = Math.min(1, 2 * (1 - last / widest));
  }

  /** Advance `steps` steps. Returns the average particle displacement of the last step. */
  step(steps = 1): number {
    const { positions: x, previous: prev, forces: f, graph } = this;
    const n = graph.particleCount;
    let motion = 0;
    for (let s = 0; s < steps; s++) {
      f.fill(0);
      if (this.options.stuffing && this.options.pressure > 0) {
        this.addPressure(this.options.pressure * this.closure * PRESSURE_SCALE * this.normalSign);
      }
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

  /** Pressure: each triangle pushes its corners along its (area-weighted) normal. */
  private addPressure(p: number): void {
    const x = this.positions;
    const f = this.forces;
    const t = this.graph.triangles;
    for (let i = 0; i < t.length; i += 3) {
      const a = t[i] * 3;
      const b = t[i + 1] * 3;
      const c = t[i + 2] * 3;
      const ux = x[b] - x[a], uy = x[b + 1] - x[a + 1], uz = x[b + 2] - x[a + 2];
      const vx = x[c] - x[a], vy = x[c + 1] - x[a + 1], vz = x[c + 2] - x[a + 2];
      // Cross product = 2 × area × normal; share it between the 3 corners.
      const nx = ((uy * vz - uz * vy) * p) / 6;
      const ny = ((uz * vx - ux * vz) * p) / 6;
      const nz = ((ux * vy - uy * vx) * p) / 6;
      for (const v of [a, b, c]) {
        f[v] += nx;
        f[v + 1] += ny;
        f[v + 2] += nz;
      }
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
