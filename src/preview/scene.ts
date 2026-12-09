/**
 * three.js scene for the 3D preview. Framework-agnostic: the React component
 * only creates it, feeds it shapes and disposes it.
 */
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import type { Shape } from "./shape";

export const STITCH_COLORS: Record<string, string> = {
  ms: "#e8d9c4",
  aug: "#7fb77e",
  dim: "#e07a5f",
};
const DEFAULT_STITCH_COLOR = "#c9b8a6";
const BODY_COLOR = "#cdb9a0";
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
      this.model.add(buildBody(shape));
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
    const ring = round === null ? undefined : this.shape?.rings.find((r) => r.round === round);
    if (ring) {
      const points: THREE.Vector3[] = [];
      const radius = ring.radius + 0.12;
      for (let i = 0; i < 96; i++) {
        const a = (i / 96) * Math.PI * 2;
        points.push(new THREE.Vector3(Math.cos(a) * radius, ring.y, Math.sin(a) * radius));
      }
      this.highlight = new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(points),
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

/** Smooth surface of revolution under the stitches, slightly inset. */
function buildBody(shape: Shape): THREE.Mesh {
  const inset = 0.18;
  const points = shape.rings.map((ring, i) => {
    // Inset along the profile normal so the body sits under the stitch bumps.
    const prev = shape.rings[Math.max(0, i - 1)];
    const next = shape.rings[Math.min(shape.rings.length - 1, i + 1)];
    const dr = next.radius - prev.radius;
    const dy = next.y - prev.y;
    const len = Math.hypot(dr, dy) || 1;
    const nr = dy / len;
    const ny = -dr / len;
    return new THREE.Vector2(Math.max(0, ring.radius - nr * inset), ring.y - ny * inset);
  });
  const geometry = new THREE.LatheGeometry(points, 64);
  const material = new THREE.MeshStandardMaterial({
    color: BODY_COLOR,
    roughness: 0.95,
    side: THREE.DoubleSide,
  });
  return new THREE.Mesh(geometry, material);
}

/** One flattened ellipsoid per stitch, instanced for speed. */
function buildStitches(shape: Shape): THREE.InstancedMesh {
  const geometry = new THREE.SphereGeometry(0.5, 12, 8);
  const material = new THREE.MeshStandardMaterial({ roughness: 0.9 });
  const mesh = new THREE.InstancedMesh(geometry, material, shape.stitches.length);

  const matrix = new THREE.Matrix4();
  const tangent = new THREE.Vector3();
  const around = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const position = new THREE.Vector3();
  const color = new THREE.Color();

  shape.stitches.forEach((s, i) => {
    const cos = Math.cos(s.angle);
    const sin = Math.sin(s.angle);
    // Local frame (right-handed): X around the ring, Y up the fabric, Z out of it.
    around.set(sin, 0, -cos);
    tangent.set(s.tr * cos, s.ty, s.tr * sin);
    normal.crossVectors(around, tangent).normalize();
    position.set(s.r * cos, s.y, s.r * sin);

    const width = Math.min(s.width, 1.2) * 0.9;
    matrix.makeBasis(
      around.clone().multiplyScalar(width),
      tangent.clone().multiplyScalar(0.95),
      normal.clone().multiplyScalar(0.4),
    );
    matrix.setPosition(position);
    mesh.setMatrixAt(i, matrix);
    mesh.setColorAt(i, color.set(STITCH_COLORS[s.type] ?? DEFAULT_STITCH_COLOR));
  });
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return mesh;
}
