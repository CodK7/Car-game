// Map edge (U9): a wire fence at |x|,|z| = bounds that the vehicle cannot pass (VehicleSim.bounds walls), and a ring
// of synthetic linear dunes from the edge of the terrain quadtree out to the horizon, so driving to the end of the
// map no longer shows a flat strip and a grey void. Data: world.json "fence".
import * as THREE from 'three';
import world from '../config/world.json';
import { TerrainData } from './terrainData';
import { objMaterial } from '../gfx/objMaterial';
import { hash2, smoothstep } from '../core/rng';

const F = world.fence;

/** smooth value noise in [0,1] */
function vnoise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

/** Wahiba-style linear dunes: long N-S ridges (along z), asymmetric, with crest wobble and height variation. */
export function syntheticDune(x: number, z: number): number {
  const L = F.duneWavelength_m;
  const wob = (vnoise(x / 3000, z / 2500, 11) - 0.5) * L * 0.8 + (vnoise(x / 700, z / 600, 12) - 0.5) * L * 0.15;
  const p = (x + wob) / L;
  const f = p - Math.floor(p);
  // steeper lee face (west wind), gentle stoss
  const ridge = f < 0.62 ? smoothstep(0, 0.62, f) : 1 - smoothstep(0.62, 1, f);
  const amp = 0.55 + 0.45 * vnoise(x / 4000, z / 5000, 13);
  const small = (vnoise(x / 180, z / 220, 14) - 0.5) * 0.12;
  return F.duneHeight_m * (ridge * ridge * amp + small);
}

export class MapEdge {
  readonly group = new THREE.Group();
  /** fence line: the vehicle is held inside |x|,|z| <= bounds */
  readonly bounds: number;
  private chunks: { mesh: THREE.Mesh; x: number; z: number }[] = [];

  constructor(private data: TerrainData) {
    this.bounds = data.half - F.inset_m;
    this.group.name = 'mapEdge';
    this.buildRing();
    this.buildFence();
  }

  /** height of the outer ring: real terrain at the edge blending into synthetic dunes */
  ringHeight(x: number, z: number): number {
    const P = TerrainData.PYR_HALF;
    const d = Math.max(Math.abs(x), Math.abs(z)) - P;
    const cx = Math.max(-this.data.half, Math.min(this.data.half, x));
    const cz = Math.max(-this.data.half, Math.min(this.data.half, z));
    const edge = this.data.heightAt(cx, cz);
    if (d <= 0) return edge;
    // base level: the edge height smoothed along the edge, so the far dunes do not copy every bump radially
    const base = 0.5 * edge + 0.25 * (this.data.heightAt(cx + 600, cz + 600) + this.data.heightAt(cx - 600, cz - 600));
    const t = smoothstep(0, F.blend_m, d);
    return edge + (base + syntheticDune(x, z) - edge) * t;
  }

  private buildRing(): void {
    const P = TerrainData.PYR_HALF, R = F.outerRadius_m;
    // ticks: geometric spacing outside the quadtree, 160 m along the inner edge (matches the coarse terrain LOD)
    const out: number[] = [];
    let s = 120, x = P;
    while (x < R) { out.push(x); x += s; s *= 1.12; }
    out.push(R);
    const inner: number[] = [];
    for (let v = -P + 160; v < P - 1; v += 160) inner.push(v);
    const ticks = [...out.slice().reverse().map((v) => -v), ...inner, ...out];
    const n = ticks.length;
    const pos = new Float32Array(n * n * 3);
    const col = new Float32Array(n * n * 3);
    const sc = world.sandColor;
    const loose = new THREE.Color().setRGB(sc.loose[0], sc.loose[1], sc.loose[2], THREE.SRGBColorSpace);
    const crest = new THREE.Color().setRGB(sc.crestTint[0], sc.crestTint[1], sc.crestTint[2], THREE.SRGBColorSpace);
    const c = new THREE.Color();
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const k = j * n + i;
        const px = ticks[i], pz = ticks[j];
        const inside = Math.max(Math.abs(px), Math.abs(pz)) < P - 1;
        // inner-edge vertices tuck 4 m under the terrain (skirt) to hide LOD cracks at the seam
        const h = this.ringHeight(px, pz) - (inside ? 4 : 0);
        pos[k * 3] = px; pos[k * 3 + 1] = h; pos[k * 3 + 2] = pz;
        const t = Math.min(1, Math.max(0, syntheticDune(px, pz) / F.duneHeight_m));
        c.copy(loose).lerp(crest, t * 0.6).multiplyScalar(0.92 + 0.12 * hash2(i, j, 5));
        col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
      }
    }
    const idx: number[] = [];
    for (let j = 0; j < n - 1; j++) {
      for (let i = 0; i < n - 1; i++) {
        // skip cells inside the quadtree square
        const cxm = (ticks[i] + ticks[i + 1]) / 2, czm = (ticks[j] + ticks[j + 1]) / 2;
        // (one 160 m row stays inside, lowered as a skirt under the terrain edge)
        if (Math.abs(cxm) < P - 160 && Math.abs(czm) < P - 160) continue;
        const a = j * n + i, b = a + 1, cc = a + n, d = cc + 1;
        idx.push(a, cc, b, b, cc, d);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    g.computeBoundingSphere();
    const m = new THREE.Mesh(g, objMaterial({ vertexColors: true, receiveShadow: false }));
    m.name = 'outerDunes';
    m.userData.noShadow = true;
    m.userData.noDent = true;
    this.group.add(m);
  }

  private buildFence(): void {
    const B = this.bounds, S = F.postSpacing_m, H = F.postHeight_m, CH = 420;
    const post = new THREE.Color(0x6b5a48), wire = new THREE.Color(0x4a4a44);
    // each side split into CH-metre chunks so far chunks can be hidden
    const sides: [number, number, number, number][] = [
      [-B, -B, 1, 0], [B, -B, 0, 1], [B, B, -1, 0], [-B, B, 0, -1],
    ];
    for (const [sx, sz, dx, dz] of sides) {
      const len = 2 * B;
      for (let c0 = 0; c0 < len; c0 += CH) {
        const c1 = Math.min(len, c0 + CH);
        const pos: number[] = [], col: number[] = [], idx: number[] = [];
        const quad = (p: number[][], cl: THREE.Color) => {
          const b = pos.length / 3;
          for (const v of p) { pos.push(v[0], v[1], v[2]); col.push(cl.r, cl.g, cl.b); }
          idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
        };
        const nx = -dz, nz = dx; // side normal (horizontal)
        const pts: number[][] = [];
        for (let s = c0; s <= c1 + 0.01; s += S) {
          const x = sx + dx * Math.min(s, c1), z = sz + dz * Math.min(s, c1);
          pts.push([x, this.data.heightAt(x, z), z]);
        }
        const w = 0.07;
        for (const [x, y, z] of pts) {
          // post: two crossed vertical quads (cheap, reads as a round post from any side)
          quad([[x - w, y - 0.3, z], [x + w, y - 0.3, z], [x + w, y + H, z], [x - w, y + H, z]], post);
          quad([[x, y - 0.3, z - w], [x, y - 0.3, z + w], [x, y + H, z + w], [x, y + H, z - w]], post);
        }
        for (let k = 0; k < F.wires; k++) {
          const hy = 0.3 + ((H - 0.4) * k) / Math.max(1, F.wires - 1);
          for (let i = 0; i + 1 < pts.length; i++) {
            const a = pts[i], b = pts[i + 1];
            const sag = 0.03;
            quad([[a[0], a[1] + hy, a[2]], [b[0], b[1] + hy - sag, b[2]], [b[0], b[1] + hy + 0.025 - sag, b[2]], [a[0], a[1] + hy + 0.025, a[2]]], wire);
          }
        }
        // a red/white marker every chunk so the line reads from a distance
        const m0 = pts[0];
        quad([[m0[0] - nx * 0.01 - dx * 0.3, m0[1] + H - 0.1, m0[2] - nz * 0.01 - dz * 0.3], [m0[0] + dx * 0.3, m0[1] + H - 0.1, m0[2] + dz * 0.3], [m0[0] + dx * 0.3, m0[1] + H + 0.3, m0[2] + dz * 0.3], [m0[0] - dx * 0.3, m0[1] + H + 0.3, m0[2] - dz * 0.3]], new THREE.Color(0xc23a2a));
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        g.setIndex(idx);
        g.computeVertexNormals();
        g.computeBoundingSphere();
        const mesh = new THREE.Mesh(g, this.fenceMat);
        mesh.userData.noShadow = true;
        mesh.visible = false;
        const mid = pts[Math.floor(pts.length / 2)];
        this.chunks.push({ mesh, x: mid[0], z: mid[2] });
        this.group.add(mesh);
      }
    }
  }
  private fenceMat = objMaterial({ vertexColors: true, side: THREE.DoubleSide });

  /** show only fence chunks near the camera */
  update(cam: THREE.Vector3): void {
    const r = 1600;
    for (const c of this.chunks) c.mesh.visible = Math.abs(c.x - cam.x) < r && Math.abs(c.z - cam.z) < r;
  }

  /** count of fence chunks (tests/debug) */
  get fenceChunks(): number {
    return this.chunks.length;
  }
}
