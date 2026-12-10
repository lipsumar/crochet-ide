/**
 * "Réaliste" view: the simulated stitch graph drawn either as a smooth
 * surface or as yarn (tubes along the yarn links). Owns the simulation and
 * steps it from the scene's animation loop.
 */
import * as THREE from "three";
import { buildStitchGraph, type StitchGraph } from "../sim/graph";
import { Simulation, type SimulationOptions } from "../sim/simulation";
import { linkStrains, particleStrains, tensionLevel, yarnLinks } from "../sim/tension";
import type { Shape } from "./shape";

export type RenderMode = "surface" | "yarn";

export interface RealisticOptions extends SimulationOptions {
  /** Width / height ratio of a stitch. */
  widthRatio?: number;
  /** Smooth surface or yarn tubes. */
  render?: RenderMode;
  /** One colour per round instead of a single yarn colour. */
  roundColors?: boolean;
  /** Highlight links stretched or compressed beyond the threshold. */
  tension?: boolean;
}

export const YARN_COLOR = "#e3a98c";
/** Cycled per round when "roundColors" is on. */
export const ROUND_PALETTE = ["#e3a98c", "#8fb9a8", "#f2d0a4", "#b8a1d9", "#9cc3e4", "#e8a0b4"];
export const TIGHT_COLOR = "#d62828";
export const LOOSE_COLOR = "#1d6fd6";
const RIDGE_COLOR = "#7a4a36";
const HIGHLIGHT_COLOR = "#e0218a";
/** Yarn thickness (radius), in stitch heights: tubes almost touch. */
const YARN_RADIUS = 0.3;
/** In yarn mode the surface stays underneath, darker, to fill the gaps. */
const UNDERLAY_SHADE = 0.55;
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
  // Surface mode.
  private surfaceGroup = new THREE.Group();
  private surface: THREE.Mesh | null = null;
  private ridges: THREE.LineSegments | null = null;
  private surfaceColors: THREE.BufferAttribute | null = null;
  // Yarn mode.
  private yarnGroup = new THREE.Group();
  private tubes: THREE.InstancedMesh | null = null;
  private knots: THREE.InstancedMesh | null = null;
  // Shared.
  private links: number[] = [];
  private strains = new Float32Array(0);
  private particleStrain = new Float32Array(0);
  private roundOf = new Int32Array(0);
  private highlight: THREE.LineSegments | null = null;
  private highlightRounds: number[] = [];
  private steps = 0;
  private settled = true;

  constructor(private options: RealisticOptions) {
    this.group.add(this.surfaceGroup, this.yarnGroup);
    this.applyRenderMode();
  }

  /** Rebuild the simulation for a new pattern. */
  setShape(shape: Shape): void {
    this.clear();
    if (shape.stitches.length === 0) return;
    const graph = buildStitchGraph(shape, { widthRatio: this.options.widthRatio });
    this.graph = graph;
    this.sim = new Simulation(graph, this.options);
    // All objects share one position buffer: the simulation's own array.
    this.position = new THREE.BufferAttribute(this.sim.positions, 3);
    this.position.setUsage(THREE.DynamicDrawUsage);

    this.links = yarnLinks(graph);
    this.strains = new Float32Array(this.links.length);
    this.particleStrain = new Float32Array(graph.particleCount);
    this.roundOf = new Int32Array(graph.particleCount);
    graph.rounds.forEach(({ start, end }, r) => this.roundOf.fill(r, start, end));

    this.buildSurface(graph);
    this.buildYarn(graph);
    this.updateColors();
    this.updateYarnMatrices();
    this.restart();
    this.setHighlight(this.highlightRounds);
  }

  /** Change options; a new stitch ratio needs a rebuild (returns true). */
  setOptions(options: RealisticOptions): boolean {
    const rebuild = options.widthRatio !== this.options.widthRatio;
    const simChanged =
      options.stuffing !== this.options.stuffing ||
      options.pressure !== this.options.pressure ||
      options.gravity !== this.options.gravity;
    this.options = options;
    this.applyRenderMode();
    if (this.sim && !rebuild) {
      Object.assign(this.sim.options, options);
      if (simChanged) {
        this.sim.restart();
        this.restart();
      }
      this.updateColors();
      this.updateYarnMatrices();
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
    this.highlight = this.lines(pairs, HIGHLIGHT_COLOR, 1, true);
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
    if (this.options.render === "yarn") this.updateYarnMatrices();
    this.surface!.geometry.computeVertexNormals();
    this.surface!.geometry.computeBoundingSphere();
    if (this.options.tension) this.updateColors();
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

  // --- Building -------------------------------------------------------------

  private buildSurface(graph: StitchGraph): void {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", this.position!);
    geometry.setIndex(new THREE.BufferAttribute(graph.triangles, 1));
    this.surfaceColors = new THREE.BufferAttribute(new Float32Array(graph.particleCount * 3), 3);
    geometry.setAttribute("color", this.surfaceColors);
    geometry.computeVertexNormals();
    this.surface = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }),
    );
    this.surfaceGroup.add(this.surface);
    // Rounds drawn as faint ridges, like the rows of real crochet.
    const ridges = graph.constraints.filter((c) => c.kind === "round").flatMap((c) => [c.a, c.b]);
    this.ridges = this.lines(ridges, RIDGE_COLOR, 0.35, false);
    this.surfaceGroup.add(this.ridges);
    this.applyRenderMode();
  }

  private buildYarn(graph: StitchGraph): void {
    // Unit cylinder along +Y, from y = 0 to 1, scaled per link.
    const tube = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true);
    tube.translate(0, 0.5, 0);
    const material = new THREE.MeshStandardMaterial({ roughness: 0.8 });
    this.tubes = new THREE.InstancedMesh(tube, material, this.links.length);
    this.tubes.frustumCulled = false;
    // A small ball at each stitch smooths the joints between tubes.
    this.knots = new THREE.InstancedMesh(
      new THREE.SphereGeometry(1, 10, 8),
      new THREE.MeshStandardMaterial({ roughness: 0.8 }),
      graph.particleCount,
    );
    this.knots.frustumCulled = false;
    this.yarnGroup.add(this.tubes, this.knots);
  }

  // --- Updating -------------------------------------------------------------

  private applyRenderMode(): void {
    const yarn = this.options.render === "yarn";
    this.yarnGroup.visible = yarn;
    // The surface stays as a darker underlay in yarn mode, without ridges.
    if (this.ridges) this.ridges.visible = !yarn;
  }

  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly dir = new THREE.Vector3();
  private readonly quat = new THREE.Quaternion();
  private readonly scale = new THREE.Vector3();
  private readonly origin = new THREE.Vector3();
  private readonly matrix = new THREE.Matrix4();

  private updateYarnMatrices(): void {
    if (!this.graph || !this.tubes || !this.knots || this.options.render !== "yarn") return;
    const x = this.sim!.positions;
    const { dir, quat, scale, origin, matrix, up } = this;
    this.links.forEach((index, k) => {
      const c = this.graph!.constraints[index];
      origin.set(x[c.a * 3], x[c.a * 3 + 1], x[c.a * 3 + 2]);
      dir.set(x[c.b * 3] - origin.x, x[c.b * 3 + 1] - origin.y, x[c.b * 3 + 2] - origin.z);
      const length = dir.length() || 1e-6;
      quat.setFromUnitVectors(up, dir.divideScalar(length));
      scale.set(YARN_RADIUS, length, YARN_RADIUS);
      this.tubes!.setMatrixAt(k, matrix.compose(origin, quat, scale));
    });
    quat.identity();
    scale.setScalar(YARN_RADIUS * 1.1);
    for (let p = 0; p < this.graph.particleCount; p++) {
      origin.set(x[p * 3], x[p * 3 + 1], x[p * 3 + 2]);
      this.knots.setMatrixAt(p, matrix.compose(origin, quat, scale));
    }
    this.tubes.instanceMatrix.needsUpdate = true;
    this.knots.instanceMatrix.needsUpdate = true;
  }

  private readonly color = new THREE.Color();
  private readonly tight = new THREE.Color(TIGHT_COLOR);
  private readonly loose = new THREE.Color(LOOSE_COLOR);
  private readonly palette = ROUND_PALETTE.map((c) => new THREE.Color(c));
  private readonly base = new THREE.Color(YARN_COLOR);

  /** Colour of particle p (or link k, via its stitch) given round colours and tension. */
  private colorFor(particle: number, strain: number): THREE.Color {
    const round = this.roundOf[particle];
    this.color.copy(this.options.roundColors ? this.palette[round % this.palette.length] : this.base);
    if (this.options.tension) {
      const { tight, loose } = tensionLevel(strain);
      if (tight > 0) this.color.lerp(this.tight, 0.35 + 0.65 * tight);
      if (loose > 0) this.color.lerp(this.loose, 0.35 + 0.65 * loose);
    }
    return this.color;
  }

  private updateColors(): void {
    if (!this.graph || !this.sim) return;
    if (this.options.tension) {
      linkStrains(this.graph, this.sim.positions, this.links, this.strains);
      particleStrains(this.graph, this.links, this.strains, this.particleStrain);
    } else {
      this.strains.fill(0);
      this.particleStrain.fill(0);
    }
    // Surface: per-vertex colours.
    const colors = this.surfaceColors!;
    const shade = this.options.render === "yarn" ? UNDERLAY_SHADE : 1;
    for (let p = 0; p < this.graph.particleCount; p++) {
      const c = this.colorFor(p, this.particleStrain[p]);
      colors.setXYZ(p, c.r * shade, c.g * shade, c.b * shade);
    }
    colors.needsUpdate = true;
    // Yarn: per-link and per-knot colours (a link takes its stitch's round).
    this.links.forEach((index, k) => {
      const c = this.graph!.constraints[index];
      this.tubes!.setColorAt(k, this.colorFor(c.a, this.strains[k]));
    });
    for (let p = 0; p < this.graph.particleCount; p++) {
      this.knots!.setColorAt(p, this.colorFor(p, this.particleStrain[p]));
    }
    if (this.tubes!.instanceColor) this.tubes!.instanceColor.needsUpdate = true;
    if (this.knots!.instanceColor) this.knots!.instanceColor.needsUpdate = true;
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
    for (const parent of [this.surfaceGroup, this.yarnGroup, this.group]) {
      for (const child of [...parent.children]) {
        if (child === this.surfaceGroup || child === this.yarnGroup) continue;
        parent.remove(child);
        const obj = child as THREE.Mesh;
        obj.geometry.dispose();
        (obj.material as THREE.Material).dispose();
      }
    }
    this.highlight = null;
    this.surface = null;
    this.ridges = null;
    this.tubes = null;
    this.knots = null;
    this.sim = null;
    this.graph = null;
    this.settled = true;
  }
}
