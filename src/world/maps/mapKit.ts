// Building blocks for the hand-made procedural maps (circuit, highway, city): smooth paths with arc length and
// curvature, a spatial index for "nearest path point" queries, a circle obstacle hash for VehicleSim, a ground
// that answers height / loose / grip from one surface function, chunked geometry batches (vertex colours + metre
// UVs, drawn with objMaterial) and small Node-safe procedural textures. three.js maths only: no DOM, no WebGL, so
// the Vitest suite can build every map in Node.
import * as THREE from 'three';
import type { Obstacle, ObstacleSource } from '../../vehicle/vehicleSim';
import type { Hardness } from '../../vehicle/damage';
import type { Breakables } from './breakables';
import type { Ground } from '../terrainData';
import { hash2, smoothstep } from '../../core/rng';
import mapsCfg from '../../config/maps.json';

export type Pt = [number, number];
export type SurfaceKind = keyof typeof mapsCfg.surfaces;
export const SURF = mapsCfg.surfaces as Record<SurfaceKind, { grip: number; loose: number; color: string }>;

// ---------------------------------------------------------------- noise / helpers
/** smooth value noise in [0,1] */
export function vnoise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

/** fractal value noise in [-1,1] (3 octaves) */
export function fbm(x: number, z: number, seed: number): number {
  return (vnoise(x, z, seed) - 0.5) * 1.15 + (vnoise(x * 2.03, z * 2.03, seed + 1) - 0.5) * 0.55 + (vnoise(x * 4.1, z * 4.1, seed + 2) - 0.5) * 0.3;
}

/** heading in degrees (0 = north = -z, 90 = east) of a plan direction */
export const headingOf = (dx: number, dz: number): number => ((Math.atan2(dx, -dz) * 180) / Math.PI + 360) % 360;

export { smoothstep };

// ---------------------------------------------------------------- paths
/** centripetal Catmull-Rom point (no cusps or loops on uneven control spacing) */
function crPoint(p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number): Pt {
  const d = (p: Pt, q: Pt) => Math.max(Math.sqrt(Math.hypot(q[0] - p[0], q[1] - p[1])), 1e-3);
  const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
  const tt = t1 + (t2 - t1) * t;
  const L = (a: Pt, b: Pt, ta: number, tb: number): Pt => {
    const w = (tt - ta) / (tb - ta);
    return [a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w];
  };
  const A1 = L(p0, p1, t0, t1), A2 = L(p1, p2, t1, t2), A3 = L(p2, p3, t2, t3);
  return L(L(A1, A2, t0, t2), L(A2, A3, t1, t3), t1, t2);
}

/** smooth curve through the control points, resampled every `step` metres of arc length */
export function smoothPath(ctrl: Pt[], closed: boolean, step: number): Pt[] {
  const n = ctrl.length;
  const get = (i: number): Pt => (closed ? ctrl[((i % n) + n) % n] : ctrl[Math.max(0, Math.min(n - 1, i))]);
  const dense: Pt[] = [];
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p1 = get(i), p2 = get(i + 1);
    const k = Math.max(8, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / (step * 0.25)));
    for (let j = 0; j < k; j++) dense.push(crPoint(get(i - 1), p1, p2, get(i + 2), j / k));
  }
  if (closed) dense.push(dense[0]);
  else dense.push(ctrl[n - 1]);
  // arc-length resample
  const cum = [0];
  for (let i = 1; i < dense.length; i++) cum.push(cum[i - 1] + Math.hypot(dense[i][0] - dense[i - 1][0], dense[i][1] - dense[i - 1][1]));
  const total = cum[cum.length - 1];
  const m = Math.max(2, Math.round(total / step));
  const out: Pt[] = [];
  let j = 0;
  for (let i = 0; i < (closed ? m : m + 1); i++) {
    const s = (i / m) * total;
    while (j < cum.length - 2 && cum[j + 1] < s) j++;
    const w = (s - cum[j]) / Math.max(cum[j + 1] - cum[j], 1e-9);
    out.push([dense[j][0] + (dense[j + 1][0] - dense[j][0]) * w, dense[j][1] + (dense[j + 1][1] - dense[j][1]) * w]);
  }
  return out;
}

export interface PathPoint { x: number; z: number; tx: number; tz: number; k: number }

/** Polyline with arc length, unit tangents and signed curvature (+ = turning right, i.e. towards +off). */
export class Path {
  readonly n: number;
  readonly x: Float64Array;
  readonly z: Float64Array;
  readonly s: Float64Array;
  readonly tx: Float64Array;
  readonly tz: Float64Array;
  readonly k: Float64Array;
  readonly length: number;

  constructor(pts: Pt[], readonly closed: boolean, curvSmooth = 20) {
    const n = (this.n = pts.length);
    this.x = new Float64Array(n);
    this.z = new Float64Array(n);
    this.s = new Float64Array(n);
    this.tx = new Float64Array(n);
    this.tz = new Float64Array(n);
    this.k = new Float64Array(n);
    pts.forEach((p, i) => {
      this.x[i] = p[0];
      this.z[i] = p[1];
    });
    for (let i = 1; i < n; i++) this.s[i] = this.s[i - 1] + Math.hypot(this.x[i] - this.x[i - 1], this.z[i] - this.z[i - 1]);
    this.length = this.s[n - 1] + (closed ? Math.hypot(this.x[0] - this.x[n - 1], this.z[0] - this.z[n - 1]) : 0);
    const idx = (i: number) => (closed ? ((i % n) + n) % n : Math.max(0, Math.min(n - 1, i)));
    for (let i = 0; i < n; i++) {
      const a = idx(i - 1), b = idx(i + 1);
      const dx = this.x[b] - this.x[a], dz = this.z[b] - this.z[a];
      const l = Math.hypot(dx, dz) || 1;
      this.tx[i] = dx / l;
      this.tz[i] = dz / l;
    }
    const raw = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = idx(i - 1), b = idx(i + 1);
      if (a === i || b === i) continue;
      const ax = this.x[i] - this.x[a], az = this.z[i] - this.z[a];
      const bx = this.x[b] - this.x[i], bz = this.z[b] - this.z[i];
      const ang = Math.atan2(ax * bz - az * bx, ax * bx + az * bz);
      raw[i] = ang / Math.max((Math.hypot(ax, az) + Math.hypot(bx, bz)) / 2, 1e-6);
    }
    // box-filter the curvature over ±curvSmooth/2 metres (kerbs / gravel follow whole corners, not single samples)
    const step = this.length / (closed ? n : n - 1);
    const h = Math.max(1, Math.round(curvSmooth / 2 / step));
    for (let i = 0; i < n; i++) {
      let sum = 0, c = 0;
      for (let j = -h; j <= h; j++) {
        const q = i + j;
        if (!closed && (q < 0 || q >= n)) continue;
        sum += raw[idx(q)];
        c++;
      }
      this.k[i] = sum / c;
    }
  }

  wrap(s: number): number {
    if (!this.closed) return Math.max(0, Math.min(this.length, s));
    return ((s % this.length) + this.length) % this.length;
  }

  /** sample index at or before arc length s */
  index(s: number): number {
    s = this.wrap(s);
    let lo = 0, hi = this.n - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.s[mid] <= s) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  at(s: number, out: PathPoint = { x: 0, z: 0, tx: 0, tz: 1, k: 0 }): PathPoint {
    s = this.wrap(s);
    const i = this.index(s);
    const j = this.closed ? (i + 1) % this.n : Math.min(i + 1, this.n - 1);
    const s1 = j === 0 ? this.length : this.s[j];
    const w = j === i ? 0 : (s - this.s[i]) / Math.max(s1 - this.s[i], 1e-9);
    out.x = this.x[i] + (this.x[j] - this.x[i]) * w;
    out.z = this.z[i] + (this.z[j] - this.z[i]) * w;
    const tx = this.tx[i] + (this.tx[j] - this.tx[i]) * w, tz = this.tz[i] + (this.tz[j] - this.tz[i]) * w;
    const l = Math.hypot(tx, tz) || 1;
    out.tx = tx / l;
    out.tz = tz / l;
    out.k = this.k[i] + (this.k[j] - this.k[i]) * w;
    return out;
  }

  /** world point at arc length s and lateral offset off (+ = right of the travel direction) */
  point(s: number, off: number): Pt {
    const p = this.at(s);
    return [p.x - p.tz * off, p.z + p.tx * off];
  }

  /** total signed turning (2π for a closed loop driven clockwise on the map, i.e. turning right) */
  turning(): number {
    let t = 0;
    for (let i = 0; i < this.n; i++) t += this.k[i] * (this.length / this.n);
    return t;
  }
}

export interface PathHit { path: number; seg: number; s: number; off: number; d: number }

/** Spatial index of path segments: each cell lists the segments within `reach` of it, so a query is one lookup. */
export class SegIndex {
  private cells = new Map<number, Int32Array>();

  constructor(readonly paths: Path[], readonly cell = 16, readonly reach = 60) {
    const tmp = new Map<number, number[]>();
    paths.forEach((p, pi) => {
      const segs = p.closed ? p.n : p.n - 1;
      for (let i = 0; i < segs; i++) {
        const j = (i + 1) % p.n;
        const x0 = Math.min(p.x[i], p.x[j]) - reach, x1 = Math.max(p.x[i], p.x[j]) + reach;
        const z0 = Math.min(p.z[i], p.z[j]) - reach, z1 = Math.max(p.z[i], p.z[j]) + reach;
        for (let cz = Math.floor(z0 / cell); cz <= Math.floor(z1 / cell); cz++)
          for (let cx = Math.floor(x0 / cell); cx <= Math.floor(x1 / cell); cx++) {
            const k = cz * 65536 + cx;
            let l = tmp.get(k);
            if (!l) tmp.set(k, (l = []));
            l.push(pi * 1048576 + i);
          }
      }
    });
    for (const [k, l] of tmp) this.cells.set(k, Int32Array.from(l));
  }

  /** nearest segment within `reach`; false when nothing is that close */
  nearest(x: number, z: number, out: PathHit, only = -1): boolean {
    const l = this.cells.get(Math.floor(z / this.cell) * 65536 + Math.floor(x / this.cell));
    if (!l) return false;
    let best = Infinity;
    for (let q = 0; q < l.length; q++) {
      const pi = (l[q] / 1048576) | 0, i = l[q] - pi * 1048576;
      if (only >= 0 && pi !== only) continue;
      const p = this.paths[pi];
      const j = (i + 1) % p.n;
      const ax = p.x[i], az = p.z[i];
      const ux = p.x[j] - ax, uz = p.z[j] - az;
      const len2 = ux * ux + uz * uz;
      const dx = x - ax, dz = z - az;
      const t = Math.max(0, Math.min(1, (dx * ux + dz * uz) / Math.max(len2, 1e-9)));
      const ex = dx - ux * t, ez = dz - uz * t;
      const d = Math.hypot(ex, ez);
      if (d < best) {
        best = d;
        const len = Math.sqrt(len2) || 1;
        out.path = pi;
        out.seg = i;
        out.s = p.s[i] + t * len;
        out.off = (dx * -uz + dz * ux) / len;
        out.d = d;
      }
    }
    return best < this.reach;
  }
}

// ---------------------------------------------------------------- ground
export interface Surf { h: number; kind: SurfaceKind }

/** Ground (+ SimGround.gripAt) from one surface function; repeated queries at the same point hit a 1-entry memo. */
export class FnGround implements Ground {
  private mx = NaN;
  private mz = NaN;
  private m: Surf = { h: 0, kind: 'asphalt' };

  constructor(readonly fn: (x: number, z: number, out: Surf) => Surf) {}

  sample(x: number, z: number): Surf {
    if (x !== this.mx || z !== this.mz) {
      this.mx = x;
      this.mz = z;
      this.fn(x, z, this.m);
    }
    return this.m;
  }
  heightAt(x: number, z: number): number {
    return this.sample(x, z).h;
  }
  looseAt(x: number, z: number): number {
    return SURF[this.sample(x, z).kind].loose;
  }
  gripAt(x: number, z: number): number {
    return SURF[this.sample(x, z).kind].grip;
  }
  kindAt(x: number, z: number): SurfaceKind {
    return this.sample(x, z).kind;
  }
  normalAt(x: number, z: number, out: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
    const e = 0.5;
    const dx = (this.heightAt(x + e, z) - this.heightAt(x - e, z)) / (2 * e);
    const dz = (this.heightAt(x, z + e) - this.heightAt(x, z - e)) / (2 * e);
    const inv = 1 / Math.sqrt(dx * dx + dz * dz + 1);
    out.x = -dx * inv;
    out.y = inv;
    out.z = -dz * inv;
    return out;
  }
}

// ---------------------------------------------------------------- obstacles
type HashedObstacle = Obstacle & { q?: number };

/** static circle obstacles in a hashed grid (VehicleSim.obstacles) */
export class CircleHash implements ObstacleSource {
  readonly list: HashedObstacle[] = [];
  private grid = new Map<number, HashedObstacle[]>();
  private query = 0;

  constructor(readonly cell = 12) {}

  add(x: number, z: number, r: number, hard?: Hardness, top?: number): Obstacle {
    const o: HashedObstacle = { x, z, r };
    if (hard) o.hard = hard;
    if (top !== undefined) o.top = top;
    this.list.push(o);
    const c = this.cell;
    for (let cz = Math.floor((z - r) / c); cz <= Math.floor((z + r) / c); cz++)
      for (let cx = Math.floor((x - r) / c); cx <= Math.floor((x + r) / c); cx++) {
        const k = cz * 65536 + cx;
        let l = this.grid.get(k);
        if (!l) this.grid.set(k, (l = []));
        l.push(o);
      }
    return o;
  }

  /** a wall (or kerbstone, barrier) from a to b as a chain of circles of radius r */
  wall(ax: number, az: number, bx: number, bz: number, r: number, hard?: Hardness, top?: number): void {
    const L = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(L / (r * 1.25)));
    for (let i = 0; i <= n; i++) this.add(ax + ((bx - ax) * i) / n, az + ((bz - az) * i) / n, r, hard, top);
  }

  /** rectangle footprint (centre, half sizes, rotation about y) as circles along its outline, flush with the faces */
  box(cx: number, cz: number, hx: number, hz: number, rot: number, hard?: Hardness, top?: number): void {
    const r = Math.min(1.2, hx, hz);
    const c = Math.cos(rot), s = Math.sin(rot);
    const P = (lx: number, lz: number): Pt => [cx + lx * c + lz * s, cz - lx * s + lz * c];
    const ix = hx - r, iz = hz - r;
    const corners = [P(-ix, -iz), P(ix, -iz), P(ix, iz), P(-ix, iz)];
    for (let i = 0; i < 4; i++) {
      const a = corners[i], b = corners[(i + 1) % 4];
      this.wall(a[0], a[1], b[0], b[1], r, hard, top);
    }
    // big footprints: also a coarse fill so a fast car can never end up inside
    if (ix > 2 * r && iz > 2 * r) this.add(cx, cz, Math.min(ix, iz), hard, top);
  }

  near(x: number, z: number, r: number, out: Obstacle[]): void {
    this.query++;
    const c = this.cell;
    for (let cz = Math.floor((z - r) / c); cz <= Math.floor((z + r) / c); cz++)
      for (let cx = Math.floor((x - r) / c); cx <= Math.floor((x + r) / c); cx++) {
        const l = this.grid.get(cz * 65536 + cx);
        if (!l) continue;
        for (const o of l) {
          if (o.q === this.query) continue;
          o.q = this.query;
          if (Math.abs(o.x - x) < r + o.r && Math.abs(o.z - z) < r + o.r) out.push(o);
        }
      }
  }

  /** nearest obstacle edge distance from a point (tests, spawn checks) */
  clearance(x: number, z: number, r = 30): number {
    const buf: Obstacle[] = [];
    this.near(x, z, r, buf);
    let d = Infinity;
    for (const o of buf) d = Math.min(d, Math.hypot(o.x - x, o.z - z) - o.r);
    return d;
  }
}

// ---------------------------------------------------------------- geometry batches
const _c = new THREE.Color();
const _m = new THREE.Matrix4();
const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
type V3 = [number, number, number];

/** Triangle soup with flat normals, vertex colours and UVs (metres / uvScale). */
export class Batch {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  uv: number[] = [];

  get empty(): boolean {
    return this.pos.length === 0;
  }

  tri(a: V3, b: V3, c: V3, color: THREE.ColorRepresentation, ua: Pt = [0, 0], ub: Pt = [0, 0], uc: Pt = [0, 0]): void {
    _c.set(color);
    const e1x = b[0] - a[0], e1y = b[1] - a[1], e1z = b[2] - a[2];
    const e2x = c[0] - a[0], e2y = c[1] - a[1], e2z = c[2] - a[2];
    let nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l;
    ny /= l;
    nz /= l;
    for (const [p, u] of [[a, ua], [b, ub], [c, uc]] as [V3, Pt][]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(nx, ny, nz);
      this.col.push(_c.r, _c.g, _c.b);
      this.uv.push(u[0], u[1]);
    }
  }

  /** quad a-b-c-d (counter-clockwise seen from the front face) */
  quad(a: V3, b: V3, c: V3, d: V3, color: THREE.ColorRepresentation, ua?: Pt, ub?: Pt, uc?: Pt, ud?: Pt): void {
    this.tri(a, b, c, color, ua, ub, uc);
    this.tri(a, c, d, color, ua, uc, ud);
  }

  /** box standing on y0, centred on (cx, cz), rotated rot about y; UVs in metres / uv (facade windows) */
  box(cx: number, y0: number, cz: number, sx: number, sy: number, sz: number, rot: number, color: THREE.ColorRepresentation, o: { uv?: Pt; top?: THREE.ColorRepresentation; bottom?: boolean } = {}): void {
    const c = Math.cos(rot), s = Math.sin(rot);
    const hx = sx / 2, hz = sz / 2;
    const P = (lx: number, y: number, lz: number): V3 => [cx + lx * c + lz * s, y, cz - lx * s + lz * c];
    const y1 = y0 + sy;
    const [us, vs] = o.uv ?? [1, 1];
    const face = (a: V3, b: V3, cc: V3, d: V3, w: number, h: number) => this.quad(a, b, cc, d, color, [0, 0], [w / us, 0], [w / us, h / vs], [0, h / vs]);
    face(P(-hx, y0, hz), P(hx, y0, hz), P(hx, y1, hz), P(-hx, y1, hz), sx, sy); // +z
    face(P(hx, y0, -hz), P(-hx, y0, -hz), P(-hx, y1, -hz), P(hx, y1, -hz), sx, sy); // -z
    face(P(hx, y0, hz), P(hx, y0, -hz), P(hx, y1, -hz), P(hx, y1, hz), sz, sy); // +x
    face(P(-hx, y0, -hz), P(-hx, y0, hz), P(-hx, y1, hz), P(-hx, y1, -hz), sz, sy); // -x
    this.quad(P(-hx, y1, hz), P(hx, y1, hz), P(hx, y1, -hz), P(-hx, y1, -hz), o.top ?? color, [0, 0], [0, 0], [0, 0], [0, 0]);
    if (o.bottom) this.quad(P(-hx, y0, -hz), P(hx, y0, -hz), P(hx, y0, hz), P(-hx, y0, hz), color);
  }

  /** vertical prism (cylinder / cone when r1 differs) */
  prism(cx: number, y0: number, cz: number, r0: number, r1: number, h: number, sides: number, color: THREE.ColorRepresentation, cap = true): void {
    const y1 = y0 + h;
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * Math.PI * 2, a1 = ((i + 1) / sides) * Math.PI * 2;
      const p = (r: number, a: number, y: number): V3 => [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r];
      this.quad(p(r0, a1, y0), p(r0, a0, y0), p(r1, a0, y1), p(r1, a1, y1), color);
      if (cap && r1 > 0.01) this.tri(p(r1, a1, y1), p(r1, a0, y1), [cx, y1, cz], color);
    }
  }

  /** any three.js geometry, transformed and flat-coloured (domes, spheres) */
  geo(g: THREE.BufferGeometry, matrix: THREE.Matrix4, color: THREE.ColorRepresentation): void {
    const src = g.index ? g.toNonIndexed() : g;
    const p = src.getAttribute('position');
    const a: V3 = [0, 0, 0], b: V3 = [0, 0, 0], c: V3 = [0, 0, 0];
    const tv = (i: number, out: V3) => {
      _v.fromBufferAttribute(p, i).applyMatrix4(matrix);
      out[0] = _v.x;
      out[1] = _v.y;
      out[2] = _v.z;
    };
    for (let i = 0; i < p.count; i += 3) {
      tv(i, a);
      tv(i + 1, b);
      tv(i + 2, c);
      this.tri([...a], [...b], [...c], color);
    }
    if (src !== g) src.dispose();
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeBoundingSphere();
    return g;
  }
}

/** batches split into square cells so the renderer can frustum-cull them */
export class Chunked {
  private cells = new Map<number, Batch>();
  constructor(readonly cell = 160) {}
  at(x: number, z: number): Batch {
    const k = Math.floor(z / this.cell) * 65536 + Math.floor(x / this.cell);
    let b = this.cells.get(k);
    if (!b) this.cells.set(k, (b = new Batch()));
    return b;
  }
  meshes(mat: THREE.Material, castShadow = true): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    for (const b of this.cells.values()) {
      if (b.empty) continue;
      const m = new THREE.Mesh(b.build(), mat);
      if (!castShadow) m.userData.noShadow = true;
      out.push(m);
    }
    return out;
  }
  get triangles(): number {
    let n = 0;
    for (const b of this.cells.values()) n += b.pos.length / 9;
    return n;
  }
}

export const rotY = (a: number, x = 0, y = 0, z = 0, s = 1): THREE.Matrix4 => _m.makeRotationY(a).scale(_n.set(s, s, s)).setPosition(x, y, z);

// ---------------------------------------------------------------- ground grid + ribbons
/** kinds that a ribbon overlay draws (the ground grid sinks under them so the two never z-fight) */
export const OVERLAID: Record<SurfaceKind, boolean> = { asphalt: true, shoulder: true, kerb: true, paint: true, concrete: true, pavers: true, gravel: true, grass: false, dirt: false, sand: false };

/**
 * Whole-map ground mesh, tiled for frustum culling (indexed, smooth normals). Heights come from the ground; vertices on
 * surfaces drawn by an overlay ribbon sink by `sink` so the ribbon owns them. Spacing `step` metres over |x|,|z| <= half.
 */
export interface GridTile { hi: THREE.BufferGeometry; lo: THREE.BufferGeometry; cx: number; cz: number }

export function groundGrid(ground: FnGround, half: number, step: number, sink: number, color: (x: number, z: number, kind: SurfaceKind, h: number) => THREE.ColorRepresentation, tileCells = 32, loFactor = 4): GridTile[] {
  const n = Math.round((2 * half) / step);
  const out: GridTile[] = [];
  const tile = (t0: number, s0: number, k: number): THREE.BufferGeometry => {
    const nr = Math.ceil(Math.min(tileCells, n - t0) / k) + 1, nc = Math.ceil(Math.min(tileCells, n - s0) / k) + 1;
    const pos = new Float32Array(nr * nc * 3), col = new Float32Array(nr * nc * 3), uv = new Float32Array(nr * nc * 2);
    for (let r = 0; r < nr; r++)
      for (let c = 0; c < nc; c++) {
        const x = -half + (s0 + Math.min(c * k, n - s0)) * step, z = -half + (t0 + Math.min(r * k, n - t0)) * step;
        const i = r * nc + c;
        const sm = ground.sample(x, z);
        const h = sm.h, kind = sm.kind;
        pos[i * 3] = x;
        pos[i * 3 + 1] = h - (OVERLAID[kind] ? sink * k : 0);
        pos[i * 3 + 2] = z;
        _c.set(color(x, z, kind, h));
        col[i * 3] = _c.r;
        col[i * 3 + 1] = _c.g;
        col[i * 3 + 2] = _c.b;
        uv[i * 2] = x / 6;
        uv[i * 2 + 1] = z / 6;
      }
    const idx: number[] = [];
    for (let r = 0; r < nr - 1; r++)
      for (let c = 0; c < nc - 1; c++) {
        const a = r * nc + c, b = a + 1, d = a + nc, e = d + 1;
        idx.push(a, d, b, b, d, e);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  };
  for (let t0 = 0; t0 < n; t0 += tileCells)
    for (let s0 = 0; s0 < n; s0 += tileCells) {
      const cx = -half + (s0 + Math.min(tileCells, n - s0) / 2) * step, cz = -half + (t0 + Math.min(tileCells, n - t0) / 2) * step;
      out.push({ hi: tile(t0, s0, 1), lo: tile(t0, s0, loFactor), cx, cz });
    }
  return out;
}

/** tile meshes with a distance LOD: call the returned function every frame with the camera position */
export function gridMeshes(tiles: GridTile[], mat: THREE.Material, group: THREE.Group, loDist: number): (x: number, z: number) => void {
  const pairs = tiles.map((t) => {
    const hi = new THREE.Mesh(t.hi, mat), lo = new THREE.Mesh(t.lo, mat);
    hi.userData.noShadow = lo.userData.noShadow = true;
    lo.visible = false;
    group.add(hi, lo);
    return { hi, lo, cx: t.cx, cz: t.cz };
  });
  return (x, z) => {
    for (const p of pairs) {
      const far = Math.hypot(p.cx - x, p.cz - z) > loDist;
      p.hi.visible = !far;
      p.lo.visible = far;
    }
  };
}

/**
 * Lateral bands swept along a path: column edges `edges` (offsets, + = right of travel), heights from the ground + lift.
 * `color(s, off, x, z)` is evaluated at each quad centre: return null to skip the quad (grass, or a spot that belongs
 * to a neighbouring part of the road at hairpins and ramps).
 */
export function ribbon(out: Chunked, path: Path, ground: FnGround, edges: number[], lift: number, color: (s: number, off: number, x: number, z: number) => THREE.ColorRepresentation | null, o: { s0?: number; s1?: number; step?: number; uv?: number } = {}): void {
  const s0 = o.s0 ?? 0, s1 = o.s1 ?? path.length;
  const step = o.step ?? 3;
  const uvs = o.uv ?? 4;
  const nS = Math.max(1, Math.round((s1 - s0) / step));
  const P = (s: number, off: number): V3 => {
    const [x, z] = path.point(s, off);
    return [x, ground.heightAt(x, z) + lift, z];
  };
  for (let i = 0; i < nS; i++) {
    const sa = s0 + ((s1 - s0) * i) / nS, sb = s0 + ((s1 - s0) * (i + 1)) / nS;
    for (let c = 0; c < edges.length - 1; c++) {
      const oa = edges[c], ob = edges[c + 1];
      const sm = (sa + sb) / 2, om = (oa + ob) / 2;
      const [mx, mz] = path.point(sm, om);
      const col = color(sm, om, mx, mz);
      if (col === null) continue;
      const a = P(sa, oa), b = P(sa, ob), cc = P(sb, ob), d = P(sb, oa);
      // winding: s forward, off to the right -> counter-clockwise seen from above is a, b, c, d
      out.at(a[0], a[2]).quad(a, b, cc, d, col, [oa / uvs, sa / uvs], [ob / uvs, sa / uvs], [ob / uvs, sb / uvs], [oa / uvs, sb / uvs]);
    }
  }
}

/** evenly spaced column edges from a to b, at most `w` metres wide, always including both ends */
export function cols(a: number, b: number, w: number): number[] {
  const n = Math.max(1, Math.ceil(Math.abs(b - a) / w));
  return Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
}

/** vertical strip along a path (barriers, walls): from y0 to y1 above the ground at offset off, both faces */
export function fence(out: Chunked, path: Path, ground: FnGround, off: number, y0: number, y1: number, color: THREE.ColorRepresentation, keep: (s: number) => boolean, o: { s0?: number; s1?: number; step?: number; thick?: number } = {}): void {
  const s0 = o.s0 ?? 0, s1 = o.s1 ?? path.length, step = o.step ?? 3, th = (o.thick ?? 0) / 2;
  const nS = Math.max(1, Math.round((s1 - s0) / step));
  for (let i = 0; i < nS; i++) {
    const sa = s0 + ((s1 - s0) * i) / nS, sb = s0 + ((s1 - s0) * (i + 1)) / nS;
    if (!keep((sa + sb) / 2)) continue;
    for (const side of th > 0 ? [-th, th] : [0]) {
      const [ax, az] = path.point(sa, off + side), [bx, bz] = path.point(sb, off + side);
      const ha = ground.heightAt(ax, az), hb = ground.heightAt(bx, bz);
      const A: V3 = [ax, ha + y0, az], B: V3 = [bx, hb + y0, bz], C: V3 = [bx, hb + y1, bz], D: V3 = [ax, ha + y1, az];
      const bt = out.at(ax, az);
      // face towards -off for the left skin, +off for the right one (single strips get both)
      if (side <= 0) bt.quad(A, D, C, B, color);
      if (side >= 0) bt.quad(A, B, C, D, color);
      if (th > 0 && side > 0) {
        const [lx, lz] = path.point(sa, off - th), [mx, mz] = path.point(sb, off - th);
        bt.quad([lx, ha + y1, lz], [ax, ha + y1, az], [bx, hb + y1, bz], [mx, hb + y1, mz], color); // top
      }
    }
  }
}

// ---------------------------------------------------------------- shared map interface
export interface MapSpawn { id: string; name: string; name_ar: string; x: number; z: number; heading: number }

/** a hand-made map: physics data (Node-safe) + a lazy render build */
export interface GameMapData {
  id: string;
  half: number;
  bounds: number;
  ground: FnGround;
  obstacles: CircleHash;
  spawns: MapSpawn[];
  paths: Path[];
  /** knock-down lamp posts / traffic lights (their obstacles are in `obstacles`) */
  breakables: Breakables;
  /** render meshes (browser); the returned update runs every frame with the camera position (ground LOD) */
  build(): { group: THREE.Group; update(x: number, z: number): void };
}

// ---------------------------------------------------------------- textures (DataTexture: works in Node too)
function tex(data: Uint8Array<ArrayBuffer>, size: number): THREE.DataTexture {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** tileable grey grain (asphalt, concrete, grass): multiplies the vertex colour, 1 = unchanged */
export function grainTexture(seed: number, lo = 0.72, size = 128): THREE.DataTexture {
  const d = new Uint8Array(size * size * 4);
  const per = (x: number, y: number, p: number, s: number) => {
    // periodic value noise (wraps every p cells)
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const h = (a: number, b: number) => hash2(((a % p) + p) % p, ((b % p) + p) % p, s);
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const a = h(ix, iy), b = h(ix + 1, iy), c = h(ix, iy + 1), e = h(ix + 1, iy + 1);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + e) * ux * uy;
  };
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const v = 0.45 * per((x / size) * 8, (y / size) * 8, 8, seed) + 0.3 * per((x / size) * 32, (y / size) * 32, 32, seed + 1) + 0.25 * hash2(x, y, seed + 2);
      const g = Math.round(255 * (lo + (1 - lo) * v));
      const i = (y * size + x) * 4;
      d[i] = d[i + 1] = d[i + 2] = g;
      d[i + 3] = 255;
    }
  return tex(d, size);
}

/** one facade bay (u = 1 per 4 m, v = 1 per 3.5 m floor): wall with a recessed window */
export function facadeTexture(size = 64): THREE.DataTexture {
  const d = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const win = u > 0.18 && u < 0.82 && v > 0.28 && v < 0.82;
      const frame = !win && u > 0.14 && u < 0.86 && v > 0.24 && v < 0.86;
      let r = 240, g = 240, b = 240;
      if (frame) r = g = b = 200;
      if (win) {
        const refl = 0.6 + 0.4 * (1 - v);
        r = 60 * refl;
        g = 78 * refl;
        b = 96 * refl;
        if (Math.abs(u - 0.5) < 0.012) r = g = b = 150; // mullion
      }
      if (v < 0.06) r = g = b = 215; // floor slab line
      const n = 0.94 + 0.06 * hash2(x, y, 5);
      const i = (y * size + x) * 4;
      d[i] = r * n;
      d[i + 1] = g * n;
      d[i + 2] = b * n;
      d[i + 3] = 255;
    }
  return tex(d, size);
}

/** a ring of low hills from the fence out to the horizon, so the map has no flat edge (visual only) */
export function horizonRing(half: number, baseH: (x: number, z: number) => number, color: THREE.ColorRepresentation, seed: number, height = 60): THREE.Mesh {
  const b = new Batch();
  const rings = [half - 20, half + 200, half + 700, half + 1800, half + 4500];
  const seg = 96;
  const P = (ri: number, i: number): V3 => {
    const a = (i / seg) * Math.PI * 2;
    const r = rings[ri];
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const sq = Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))); // the fence is a square: pull the first ring in
    const xr = ri === 0 ? x / sq : x, zr = ri === 0 ? z / sq : z;
    const k = ri / (rings.length - 1);
    const hills = ri === 0 ? 0 : height * (0.25 + 0.75 * vnoise(Math.cos(a) * 3 + 10, Math.sin(a) * 3 + ri, seed)) * Math.sin(Math.min(1, k * 1.6) * Math.PI * 0.5);
    return [xr, baseH(Math.max(-half, Math.min(half, xr)), Math.max(-half, Math.min(half, zr))) - 0.5 + hills, zr];
  };
  for (let ri = 0; ri < rings.length - 1; ri++)
    for (let i = 0; i < seg; i++) {
      const a = P(ri, i), bb = P(ri, i + 1), c = P(ri + 1, i + 1), d = P(ri + 1, i);
      b.quad(a, bb, c, d, color);
    }
  const m = new THREE.Mesh(b.build());
  m.userData.noShadow = true;
  return m;
}
