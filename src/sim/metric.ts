/**
 * Long-range "metric" pairs: for stitches that are not directly linked, the
 * shortest distance between them *through the fabric* (along the surface's
 * edges). In 3D the straight-line distance can never exceed that, and a
 * stuffed piece keeps far-apart stitches far apart; the simulation pushes
 * pairs apart when they get closer than a fraction of their fabric distance.
 * This gives closed pieces their round, stuffed shape without a pressure
 * model or explicit volume.
 *
 * Implemented from the general idea of graph-distance (geodesic) embedding;
 * pure data, no rendering.
 */
import type { StitchGraph } from "./graph";

export interface MetricOptions {
  /**
   * Only pairs at most this many (shortcut) edges apart. Defaults to a value
   * that grows with the widest round, so large pieces still get pairs across.
   */
  maxHops?: number;
  /** Pairs closer than this many edges are left to the local constraints. */
  minHops?: number;
  /** Upper bound on the number of pairs, for large pieces / phones. */
  maxPairs?: number;
}

export interface MetricPairs {
  a: Uint32Array;
  b: Uint32Array;
  /** Shortest distance through the fabric (natural layout lengths). */
  distance: Float32Array;
  /**
   * Largest straight distance the pair can reach: the chord of a sphere whose
   * radius is the widest round between the two stitches. Going around a
   * round, stitches half a circumference apart through the fabric are still
   * only a diameter apart in space; without this cap, stuffing would keep
   * widening every round (a tube would balloon).
   */
  reach: Float32Array;
  /** Hop radius used. */
  hops: number;
  /** Every `stride`-th stitch is a source of pairs (1 = all; more for large pieces). */
  stride: number;
}

/** Undirected edges of the surface with their natural lengths. */
function surfaceEdges(graph: StitchGraph): { neighbours: number[][]; lengths: number[][] } {
  const n = graph.particleCount;
  const neighbours: number[][] = Array.from({ length: n }, () => []);
  const lengths: number[][] = Array.from({ length: n }, () => []);
  const seen = new Set<number>();
  const x = graph.positions;
  const add = (a: number, b: number) => {
    const key = a < b ? a * n + b : b * n + a;
    if (seen.has(key)) return;
    seen.add(key);
    const d = Math.hypot(x[a * 3] - x[b * 3], x[a * 3 + 1] - x[b * 3 + 1], x[a * 3 + 2] - x[b * 3 + 2]);
    neighbours[a].push(b);
    lengths[a].push(d);
    neighbours[b].push(a);
    lengths[b].push(d);
  };
  const t = graph.triangles;
  for (let i = 0; i < t.length; i += 3) {
    add(t[i], t[i + 1]);
    add(t[i + 1], t[i + 2]);
    add(t[i + 2], t[i]);
  }
  // Shortcuts to second neighbours, with their straight natural length: paths
  // along mesh edges zigzag and overestimate the distance through the fabric
  // (by up to ~40% on a flat disc); shortcuts straighten them.
  const direct = neighbours.map((nb) => nb.slice());
  for (let a = 0; a < n; a++) {
    for (const m of direct[a]) for (const b of direct[m]) if (b !== a) add(a, b);
  }
  return { neighbours, lengths };
}

/**
 * Hop-limited shortest paths from every particle (Dijkstra, stopping at
 * `hops` edges). Returns each pair once (a < b), skipping near pairs.
 */
function collect(
  pinned: Uint8Array,
  neighbours: number[][],
  lengths: number[][],
  hops: number,
  minHops: number,
  limit: number,
  stride: number,
  sourceLimit = Infinity,
): { a: number[]; b: number[]; d: number[] } | null {
  const n = neighbours.length;
  const dist = new Float64Array(n).fill(Infinity);
  const hop = new Int32Array(n);
  const touched: number[] = [];
  const a: number[] = [];
  const b: number[] = [];
  const d: number[] = [];
  // Small binary heap of [distance, node].
  const heapD: number[] = [];
  const heapN: number[] = [];
  const push = (dd: number, node: number) => {
    heapD.push(dd);
    heapN.push(node);
    let i = heapD.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heapD[p] <= heapD[i]) break;
      [heapD[p], heapD[i]] = [heapD[i], heapD[p]];
      [heapN[p], heapN[i]] = [heapN[i], heapN[p]];
      i = p;
    }
  };
  const pop = (): [number, number] => {
    const top: [number, number] = [heapD[0], heapN[0]];
    const lastD = heapD.pop()!;
    const lastN = heapN.pop()!;
    if (heapD.length > 0) {
      heapD[0] = lastD;
      heapN[0] = lastN;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < heapD.length && heapD[l] < heapD[m]) m = l;
        if (r < heapD.length && heapD[r] < heapD[m]) m = r;
        if (m === i) break;
        [heapD[m], heapD[i]] = [heapD[i], heapD[m]];
        [heapN[m], heapN[i]] = [heapN[i], heapN[m]];
        i = m;
      }
    }
    return top;
  };

  const isSource = (i: number) => i % stride === 0;
  let sources = 0;
  for (let s = 0; s < n && sources < sourceLimit; s += stride, sources++) {
    dist[s] = 0;
    hop[s] = 0;
    touched.push(s);
    push(0, s);
    while (heapD.length > 0) {
      const [du, u] = pop();
      if (du > dist[u]) continue;
      // Pairs with a pinned particle (the magic ring centre) would push only
      // one side: a net force that keeps the piece swinging. Skip them.
      // Each pair once: between two sources only from the smaller one.
      if (u !== s && (u > s || !isSource(u)) && hop[u] >= minHops && !pinned[s] && !pinned[u]) {
        a.push(Math.min(s, u));
        b.push(Math.max(s, u));
        d.push(du);
        if (a.length > limit) return null;
      }
      if (hop[u] >= hops) continue;
      const nb = neighbours[u];
      const ln = lengths[u];
      for (let k = 0; k < nb.length; k++) {
        const v = nb[k];
        const dv = du + ln[k];
        if (dv < dist[v]) {
          if (dist[v] === Infinity) touched.push(v);
          dist[v] = dv;
          hop[v] = hop[u] + 1;
          push(dv, v);
        }
      }
    }
    for (const v of touched) dist[v] = Infinity;
    touched.length = 0;
  }
  return { a, b, d };
}

export function buildMetricPairs(graph: StitchGraph, options: MetricOptions = {}): MetricPairs {
  const minHops = options.minHops ?? 2;
  const maxPairs = options.maxPairs ?? 60000;
  const widest = Math.max(1, ...graph.rounds.map((r) => r.end - r.start));
  const hops = options.maxHops ?? Math.max(6, Math.ceil(widest / 6));
  const { neighbours, lengths } = surfaceEdges(graph);
  // Estimate pairs per source on a sample, then use every stride-th stitch as
  // a source so the total fits the budget (the hop radius is kept: long-range
  // pairs are what shape the piece).
  const n = graph.particleCount;
  const sampleStride = Math.max(1, Math.floor(n / 24));
  const sample = collect(graph.pinned, neighbours, lengths, hops, minHops, Infinity, sampleStride, 24)!;
  const sampled = Math.min(24, Math.ceil(n / sampleStride));
  const perSource = sample.a.length / Math.max(1, sampled);
  let stride = Math.max(1, Math.ceil((perSource * n) / maxPairs));
  for (;;) {
    const found = collect(graph.pinned, neighbours, lengths, hops, minHops, maxPairs, stride);
    if (found) return finish(graph, found, hops, stride);
    stride *= 2;
  }
}

function finish(
  graph: StitchGraph,
  found: { a: number[]; b: number[]; d: number[] },
  hops: number,
  stride: number,
): MetricPairs {
  const reach = new Float32Array(found.a.length);
  const { roundOf, radius } = ringRadii(graph);
  for (let i = 0; i < reach.length; i++) {
    const ra = roundOf[found.a[i]];
    const rb = roundOf[found.b[i]];
    let r = 0;
    for (let k = Math.min(ra, rb); k <= Math.max(ra, rb); k++) r = Math.max(r, radius[k]);
    const half = found.d[i] / (2 * Math.max(r, 1e-6));
    reach[i] = Math.min(found.d[i], 2 * r * Math.sin(Math.min(half, Math.PI / 2)));
  }
  return {
    a: Uint32Array.from(found.a),
    b: Uint32Array.from(found.b),
    distance: Float32Array.from(found.d),
    reach,
    hops,
    stride,
  };
}

/** Round index of each particle and natural radius of each round. */
function ringRadii(graph: StitchGraph): { roundOf: Int32Array; radius: number[] } {
  const roundOf = new Int32Array(graph.particleCount);
  const x = graph.positions;
  const radius = graph.rounds.map(({ start, end }, r) => {
    let sum = 0;
    for (let p = start; p < end; p++) {
      roundOf[p] = r;
      sum += Math.hypot(x[p * 3], x[p * 3 + 2]);
    }
    return sum / Math.max(1, end - start);
  });
  return { roundOf, radius };
}
