/**
 * three.js scene for the 3D preview. Framework-agnostic: the React component
 * only creates it, feeds it shapes and disposes it.
 */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { RealisticView, type RealisticOptions } from "./realistic";
import { MAGIC_RING, type PlacedStitch, type Shape } from "./shape";

export type PreviewMode = "structure" | "realistic";

export const STITCH_COLORS: Record<string, string> = {
  ms: "#7a6a58",
  aug: "#2f9e5a",
  dim: "#d9534f",
};
/** Links between neighbours in the same round. */
export const ROUND_LINK_COLOR = "#2b7a99";
/** Links from a stitch to the stitch(es) it is worked into. */
export const PARENT_LINK_COLOR = "#d08a2e";
export const HIGHLIGHT_COLOR = "#e0218a";
const DEFAULT_STITCH_COLOR = "#7a6a58";
const MAGIC_RING_COLOR = "#3b332a";

export class PreviewScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(40, 1, 0.1, 1000);
  private controls: OrbitControls;
  private model = new THREE.Group();
  private highlight: THREE.Group | null = null;
  private shape: Shape | null = null;
  private resizeObserver: ResizeObserver;
  private frame = 0;
  private hasFramed = false;
  /** True while the camera is where frameModel() put it. */
  private autoFramed = false;
  private mode: PreviewMode = "structure";
  private realistic: RealisticView;
  private realisticRoot = new THREE.Group();
  /** The realistic view is rebuilt lazily, only while it is shown. */
  private realisticStale = true;

  constructor(
    private container: HTMLElement,
    realisticOptions: RealisticOptions = {},
  ) {
    this.realistic = new RealisticView(realisticOptions);
    this.realisticRoot.add(this.realistic.group);
    this.realisticRoot.visible = false;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor("#f6f1ea");
    container.appendChild(this.renderer.domElement);

    this.scene.add(new THREE.HemisphereLight("#ffffff", "#b9a993", 1.6));
    const sun = new THREE.DirectionalLight("#ffffff", 1.6);
    sun.position.set(5, 10, 7);
    this.scene.add(sun);
    this.scene.add(this.model);
    this.scene.add(this.realisticRoot);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.addEventListener("change", () => this.requestRender());
    // Once the user moves the camera, resizes no longer reframe the piece.
    this.controls.addEventListener("start", () => (this.autoFramed = false));

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
  }

  setShape(shape: Shape, highlightRounds: number[]): void {
    const firstContent = !this.hasFramed && shape.stitches.length > 0;
    this.shape = shape;
    this.clearModel();
    if (shape.stitches.length > 0) {
      this.model.add(segments(roundLinks(shape), ROUND_LINK_COLOR, 0.95));
      this.model.add(segments(parentLinks(shape), PARENT_LINK_COLOR, 0.75));
      this.model.add(buildStitches(shape));
    }
    // Centre the piece vertically around the origin.
    this.model.position.y = -shape.height / 2;
    this.setHighlight(highlightRounds);
    this.realisticStale = true;
    this.syncRealistic();
    if (firstContent) {
      this.frameModel();
      this.hasFramed = true;
    }
    this.requestRender();
  }

  setMode(mode: PreviewMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    this.model.visible = mode === "structure";
    this.realisticRoot.visible = mode === "realistic";
    this.syncRealistic();
    this.frameModel();
  }

  setRealisticOptions(options: RealisticOptions): void {
    if (this.realistic.setOptions(options)) this.realisticStale = true;
    this.syncRealistic();
    this.requestRender();
  }

  private syncRealistic(): void {
    if (this.mode !== "realistic" || !this.realisticStale || !this.shape) return;
    this.realisticStale = false;
    this.realistic.setShape(this.shape);
    this.realistic.setHighlight(this.highlightRounds);
    this.requestRender();
  }

  private highlightRounds: number[] = [];

  /** Outline the given rounds (indices into the shape's rounds) and their links. */
  setHighlight(rounds: number[]): void {
    this.highlightRounds = rounds;
    this.realistic.setHighlight(rounds);
    if (this.highlight) {
      this.model.remove(this.highlight);
      disposeTree(this.highlight);
      this.highlight = null;
    }
    if (this.shape && rounds.length > 0) {
      const wanted = new Set(rounds);
      const stitches = this.shape.stitches.filter((st) => wanted.has(st.round));
      if (stitches.length > 0) {
        this.highlight = new THREE.Group();
        const lines = segments(
          [...roundLinks(this.shape, wanted), ...parentLinks(this.shape, wanted)],
          HIGHLIGHT_COLOR,
          1,
        );
        const dots = buildDots(stitches, 0.13, () => HIGHLIGHT_COLOR);
        // Drawn on top of everything so the current round is never hidden.
        for (const obj of [lines, dots]) {
          (obj.material as THREE.Material).depthTest = false;
          obj.renderOrder = 2;
          this.highlight.add(obj);
        }
        this.model.add(this.highlight);
      }
    }
    this.requestRender();
  }

  /** Point the camera at the whole piece. */
  frameModel(): void {
    const size =
      this.mode === "realistic"
        ? Math.max(this.realistic.size(), 4)
        : Math.max(this.shape?.height ?? 0, (this.shape?.maxRadius ?? 0) * 2, 4);
    // Back off on narrow (portrait) viewports so the piece fits horizontally.
    const k = 1 / Math.min(1, Math.max(this.camera.aspect, 0.3));
    this.camera.position.set(size * 1.1 * k, size * 0.9 * k, size * 1.6 * k);
    this.controls.target.set(0, 0, 0);
    this.autoFramed = true;
    this.controls.update();
    this.requestRender();
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.clearModel();
    this.realistic.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private clearModel(): void {
    for (const child of [...this.model.children]) {
      this.model.remove(child);
      disposeTree(child);
    }
    this.highlight = null;
  }

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.container;
    if (w === 0 || h === 0) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    // E.g. the preview tab is shown for the first time on a phone, or rotated.
    if (this.autoFramed) this.frameModel();
    this.requestRender();
  }

  // Render on demand (plus while damping settles) instead of a permanent loop.
  private requestRender(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      let moving = this.controls.update();
      if (this.mode === "realistic") {
        moving = this.realistic.tick() || moving;
        this.realisticRoot.position.copy(this.realistic.center()).negate();
      }
      this.renderer.render(this.scene, this.camera);
      if (moving) this.requestRender();
    });
  }
}

/** Segments between neighbouring stitches of the same round (closed loop). */
function roundLinks(shape: Shape, only?: Set<number>): number[] {
  const positions: number[] = [];
  const byRound = new Map<number, PlacedStitch[]>();
  for (const st of shape.stitches) {
    if (only && !only.has(st.round)) continue;
    const list = byRound.get(st.round) ?? [];
    list.push(st);
    byRound.set(st.round, list);
  }
  for (const list of byRound.values()) {
    if (list.length < 2) continue;
    list.forEach((a, i) => {
      const b = list[(i + 1) % list.length];
      positions.push(a.x, a.y, a.z, b.x, b.y, b.z);
    });
  }
  return positions;
}

/** Segments from each stitch to the stitch(es) it is worked into. */
function parentLinks(shape: Shape, only?: Set<number>): number[] {
  const positions: number[] = [];
  for (const st of shape.stitches) {
    if (only && !only.has(st.round)) continue;
    for (const parent of st.parents) {
      const p = parent === MAGIC_RING ? { x: 0, y: 0, z: 0 } : shape.stitches[parent];
      positions.push(st.x, st.y, st.z, p.x, p.y, p.z);
    }
  }
  return positions;
}

function segments(positions: number[], color: string, opacity: number): THREE.LineSegments {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  const material = new THREE.LineBasicMaterial({
    color,
    transparent: opacity < 1,
    opacity,
    // Lines never hide each other: the whole graph stays readable.
    depthWrite: false,
  });
  return new THREE.LineSegments(geometry, material);
}

/** One small sphere per stitch (plus the magic ring centre), instanced. */
function buildStitches(shape: Shape): THREE.Group {
  const group = new THREE.Group();
  group.add(buildDots(shape.stitches, 0.1, (st) => STITCH_COLORS[st.type] ?? DEFAULT_STITCH_COLOR));
  group.add(buildDots([{ x: 0, y: 0, z: 0 }], 0.16, () => MAGIC_RING_COLOR));
  return group;
}

function buildDots<T extends { x: number; y: number; z: number }>(
  points: T[],
  radius: number,
  colorOf: (p: T) => string,
): THREE.InstancedMesh {
  const geometry = new THREE.SphereGeometry(radius, 12, 8);
  const material = new THREE.MeshStandardMaterial({ roughness: 0.7 });
  const mesh = new THREE.InstancedMesh(geometry, material, points.length);
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  points.forEach((p, i) => {
    mesh.setMatrixAt(i, matrix.makeTranslation(p.x, p.y, p.z));
    mesh.setColorAt(i, color.set(colorOf(p)));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return mesh;
}

function disposeTree(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    mesh.geometry?.dispose();
    const mat = mesh.material;
    if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
    else mat?.dispose();
  });
}
