/**
 * "Réaliste" view: a smooth surface over the simulated stitch graph.
 * Owns the simulation and steps it from the scene's animation loop.
 */
import * as THREE from "three";
import { buildStitchGraph, type StitchGraph } from "../sim/graph";
import { Simulation, type SimulationOptions } from "../sim/simulation";
import type { Shape } from "./shape";

export interface RealisticOptions extends SimulationOptions {
  /** Width / height ratio of a stitch. */
  widthRatio?: number;
}

const YARN_COLOR = "#e3a98c";
const RIDGE_COLOR = "#7a4a36";
/** Time budget per animation frame for the simulation. */
const FRAME_BUDGET_MS = 8;
/** Stop when particles move less than this per step… */
const SETTLED_MOTION = 5e-4;
/** …or after this many steps (the shape is formed after ~600). */
const MAX_STEPS = 1500;

export class RealisticView {
  readonly group = new THREE.Group();
  private sim: Simulation | null = null;
  private graph: StitchGraph | null = null;
  private position: THREE.BufferAttribute | null = null;
  private surface: THREE.Mesh | null = null;
  private highlight: THREE.LineSegments | null = null;
  private highlightRounds: number[] = [];
  private steps = 0;
  private settled = true;

  constructor(private options: RealisticOptions) {}

  /** Rebuild the simulation for a new pattern. */
  setShape(shape: Shape): void {
    this.clear();
    if (shape.stitches.length === 0) return;
    this.graph = buildStitchGraph(shape, { widthRatio: this.options.widthRatio });
    this.sim = new Simulation(this.graph, this.options);
    // All objects share one position buffer: the simulation's own array.
    this.position = new THREE.BufferAttribute(this.sim.positions, 3);
    this.position.setUsage(THREE.DynamicDrawUsage);

    const surfaceGeometry = new THREE.BufferGeometry();
    surfaceGeometry.setAttribute("position", this.position);
    surfaceGeometry.setIndex(new THREE.BufferAttribute(this.graph.triangles, 1));
    surfaceGeometry.computeVertexNormals();
    this.surface = new THREE.Mesh(
      surfaceGeometry,
      new THREE.MeshStandardMaterial({ color: YARN_COLOR, roughness: 0.9, side: THREE.DoubleSide }),
    );
    this.group.add(this.surface);

    // Rounds drawn as faint ridges, like the rows of real crochet.
    const ridges = this.graph.constraints.filter((c) => c.kind === "round").flatMap((c) => [c.a, c.b]);
    this.group.add(this.lines(ridges, RIDGE_COLOR, 0.35, false));
    this.restart();
    this.setHighlight(this.highlightRounds);
  }

  /** Change simulation options; a new stitch ratio needs a rebuild (returns true). */
  setOptions(options: RealisticOptions): boolean {
    const rebuild = options.widthRatio !== this.options.widthRatio;
    this.options = options;
    if (this.sim && !rebuild) {
      Object.assign(this.sim.options, options);
      this.sim.restart();
      this.restart();
    }
    return rebuild;
  }

  setHighlight(rounds: number[]): void {
    this.highlightRounds = rounds;
    if (this.highlight) {
      this.group.remove(this.highlight);
      this.highlight.geometry.dispose();
      (this.highlight.material as THREE.Material).dispose();
      this.highlight = null;
    }
    if (!this.graph || rounds.length === 0) return;
    const ranges = rounds.map((r) => this.graph!.rounds[r]).filter(Boolean);
    const inRounds = (p: number) => ranges.some((r) => p >= r.start && p < r.end);
    const pairs = this.graph.constraints
      .filter((c) => c.kind === "round" && inRounds(c.a))
      .flatMap((c) => [c.a, c.b]);
    this.highlight = this.lines(pairs, "#e0218a", 1, true);
    this.group.add(this.highlight);
  }

  /** Step the simulation within the frame budget. Returns true while it is still moving. */
  tick(): boolean {
    if (!this.sim || this.settled) return false;
    const start = performance.now();
    let motion = Infinity;
    do {
      motion = this.sim.step();
      this.steps++;
    } while (performance.now() - start < FRAME_BUDGET_MS && motion > SETTLED_MOTION && this.steps < MAX_STEPS);
    this.settled = motion <= SETTLED_MOTION || this.steps >= MAX_STEPS;
    this.position!.needsUpdate = true;
    this.surface!.geometry.computeVertexNormals();
    this.surface!.geometry.computeBoundingSphere();
    return !this.settled;
  }

  /** Centre of the piece's bounds, to keep it centred on screen. */
  center(): THREE.Vector3 {
    if (!this.sim) return new THREE.Vector3();
    const { min, max } = this.sim.bounds();
    return new THREE.Vector3((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
  }

  size(): number {
    if (!this.sim) return 0;
    const { min, max } = this.sim.bounds();
    return Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
  }

  dispose(): void {
    this.clear();
  }

  private restart(): void {
    this.steps = 0;
    this.settled = false;
  }

  private lines(pairs: number[], color: string, opacity: number, onTop: boolean): THREE.LineSegments {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", this.position!);
    geometry.setIndex(pairs);
    const material = new THREE.LineBasicMaterial({
      color,
      transparent: opacity < 1,
      opacity,
      depthTest: !onTop,
      depthWrite: false,
    });
    const lines = new THREE.LineSegments(geometry, material);
    lines.frustumCulled = false;
    if (onTop) lines.renderOrder = 2;
    return lines;
  }

  private clear(): void {
    for (const child of [...this.group.children]) {
      this.group.remove(child);
      const obj = child as THREE.Mesh;
      obj.geometry.dispose();
      (obj.material as THREE.Material).dispose();
    }
    this.highlight = null;
    this.surface = null;
    this.sim = null;
    this.graph = null;
    this.settled = true;
  }
}
