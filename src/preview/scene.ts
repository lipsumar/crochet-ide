/**
 * three.js scene for the 3D preview. Framework-agnostic: the React component
 * only creates it, feeds it shapes and disposes it.
 */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { MAGIC_RING, type PlacedStitch, type Shape } from "./shape";

export const STITCH_COLORS: Record<string, string> = {
  ms: "#8c7a66",
  aug: "#2f9e5a",
  dim: "#d9534f",
};
const DEFAULT_STITCH_COLOR = "#8c7a66";
const MAGIC_RING_COLOR = "#3b332a";
const ROUND_LINE_COLOR = "#b9a993";
const LINK_COLOR = "#d8ccbb";
const HIGHLIGHT_COLOR = "#3d5af1";

export class PreviewScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(40, 1, 0.1, 1000);
  private controls: OrbitControls;
  private model = new THREE.Group();
  private highlight: THREE.LineLoop | null = null;
  private shape: Shape | null = null;
  private resizeObserver: ResizeObserver;
  private frame = 0;
  private hasFramed = false;

  constructor(private container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor("#f6f1ea");
    container.appendChild(this.renderer.domElement);

    this.scene.add(new THREE.HemisphereLight("#ffffff", "#b9a993", 1.6));
    const sun = new THREE.DirectionalLight("#ffffff", 1.6);
    sun.position.set(5, 10, 7);
    this.scene.add(sun);
    this.scene.add(this.model);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.addEventListener("change", () => this.requestRender());

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(container);
    this.resize();
  }

  setShape(shape: Shape, highlightRound: number | null): void {
    const firstContent = !this.hasFramed && shape.stitches.length > 0;
    this.shape = shape;
    this.clearModel();
    if (shape.stitches.length > 0) {
      this.model.add(buildRoundLines(shape));
      this.model.add(buildLinks(shape));
      this.model.add(buildStitches(shape));
    }
    // Centre the piece vertically around the origin.
    this.model.position.y = -shape.height / 2;
    this.setHighlight(highlightRound);
    if (firstContent) {
      this.frameModel();
      this.hasFramed = true;
    }
    this.requestRender();
  }

  setHighlight(round: number | null): void {
    if (this.highlight) {
      this.model.remove(this.highlight);
      this.highlight.geometry.dispose();
      (this.highlight.material as THREE.Material).dispose();
      this.highlight = null;
    }
    const stitches = round === null ? [] : (this.shape?.stitches.filter((st) => st.round === round) ?? []);
    if (stitches.length > 0) {
      this.highlight = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(stitches.map((st) => new THREE.Vector3(st.x, st.y, st.z))),
        new THREE.LineBasicMaterial({ color: HIGHLIGHT_COLOR, depthTest: false }),
      );
      this.highlight.renderOrder = 1;
      this.model.add(this.highlight);
    }
    this.requestRender();
  }

  /** Point the camera at the whole piece. */
  frameModel(): void {
    const size = Math.max(this.shape?.height ?? 0, (this.shape?.maxRadius ?? 0) * 2, 4);
    this.camera.position.set(size * 1.1, size * 0.9, size * 1.6);
    this.controls.target.set(0, 0, 0);
    this.controls.update();
    this.requestRender();
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.clearModel();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  private clearModel(): void {
    for (const child of [...this.model.children]) {
      this.model.remove(child);
      child.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        mesh.geometry?.dispose();
        const mat = mesh.material;
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
        else mat?.dispose();
      });
    }
    this.highlight = null;
  }

  private resize(): void {
    const { clientWidth: w, clientHeight: h } = this.container;
    if (w === 0 || h === 0) return;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.requestRender();
  }

  // Render on demand (plus while damping settles) instead of a permanent loop.
  private requestRender(): void {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      const moved = this.controls.update();
      this.renderer.render(this.scene, this.camera);
      if (moved) this.requestRender();
    });
  }
}

/** Each round as a closed line through its stitches. */
function buildRoundLines(shape: Shape): THREE.LineSegments {
  const positions: number[] = [];
  const byRound = new Map<number, PlacedStitch[]>();
  for (const st of shape.stitches) {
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
  return segments(positions, ROUND_LINE_COLOR);
}

/** Lines from each stitch to the stitch(es) it is worked into. */
function buildLinks(shape: Shape): THREE.LineSegments {
  const positions: number[] = [];
  for (const st of shape.stitches) {
    for (const parent of st.parents) {
      const p = parent === MAGIC_RING ? { x: 0, y: 0, z: 0 } : shape.stitches[parent];
      positions.push(st.x, st.y, st.z, p.x, p.y, p.z);
    }
  }
  return segments(positions, LINK_COLOR);
}

function segments(positions: number[], color: string): THREE.LineSegments {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  return new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color }));
}

/** One small sphere per stitch (plus the magic ring centre), instanced. */
function buildStitches(shape: Shape): THREE.InstancedMesh {
  const geometry = new THREE.SphereGeometry(0.14, 12, 8);
  const material = new THREE.MeshStandardMaterial({ roughness: 0.7 });
  const mesh = new THREE.InstancedMesh(geometry, material, shape.stitches.length + 1);
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();

  mesh.setMatrixAt(0, matrix.makeScale(1.6, 1.6, 1.6));
  mesh.setColorAt(0, color.set(MAGIC_RING_COLOR));
  shape.stitches.forEach((st, i) => {
    mesh.setMatrixAt(i + 1, matrix.makeTranslation(st.x, st.y, st.z));
    mesh.setColorAt(i + 1, color.set(STITCH_COLORS[st.type] ?? DEFAULT_STITCH_COLOR));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return mesh;
}
