// 'drift' map: a third-party drift-track scene (local only, maps.json maps.drift) rendered as-is, with the physics
// derived from its mesh names: surface meshes are rasterised onto a cell grid (kind + height of the highest-priority
// mesh that covers the cell, water ignored) and the bottom edges of the wall meshes become circle-chain obstacles.
// buildDriftPhysics is pure (Node / Vitest); loadDriftTrack fetches the GLB in the browser.
import * as THREE from 'three';
import mapsCfg from '../../config/maps.json';
import type { Hardness } from '../../vehicle/damage';
import { Breakables } from './breakables';
import { CircleHash, FnGround, GameMapData, Surf, SurfaceKind } from './mapKit';
import { objMaterial } from '../../gfx/objMaterial';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const D = mapsCfg.maps.drift;

/** one mesh of the scene: world-space triangle list (x, y, z per vertex, 9 floats per triangle), metres */
export interface TrackMesh { name: string; pos: Float32Array }

export function buildDriftPhysics(meshes: TrackMesh[], build: GameMapData['build'] = () => ({ group: new THREE.Group(), update() {} })): GameMapData {
  const half = D.half, cell = D.cell;
  const n = Math.ceil((2 * half) / cell);
  const hgt = new Float32Array(n * n);
  const rank = new Int8Array(n * n).fill(-1);
  const kinds = D.surfaces.map(([, k]) => k as SurfaceKind);
  const byName = new Map(meshes.map((m) => [m.name, m]));
  // rasterise: later 'surfaces' entries win; the same mesh over itself keeps the higher triangle
  D.surfaces.forEach(([name], r) => {
    const m = byName.get(name);
    if (!m) return;
    const p = m.pos;
    for (let t = 0; t + 8 < p.length; t += 9) {
      const ax = p[t], ay = p[t + 1], az = p[t + 2], bx = p[t + 3], by = p[t + 4], bz = p[t + 5], cx = p[t + 6], cy = p[t + 7], cz = p[t + 8];
      const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(det) < 1e-9) continue; // vertical face
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) + half) / cell)), i1 = Math.min(n - 1, Math.floor((Math.max(ax, bx, cx) + half) / cell));
      const j0 = Math.max(0, Math.floor((Math.min(az, bz, cz) + half) / cell)), j1 = Math.min(n - 1, Math.floor((Math.max(az, bz, cz) + half) / cell));
      for (let j = j0; j <= j1; j++) {
        const z = (j + 0.5) * cell - half;
        for (let i = i0; i <= i1; i++) {
          const x = (i + 0.5) * cell - half;
          const w0 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det;
          const w1 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det;
          const w2 = 1 - w0 - w1;
          if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
          const y = w0 * ay + w1 * by + w2 * cy;
          const k = j * n + i;
          if (r > rank[k] || (r === rank[k] && y > hgt[k])) {
            rank[k] = r;
            hgt[k] = y;
          }
        }
      }
    }
  });
  const H = (i: number, j: number) => {
    const k = Math.min(n - 1, Math.max(0, j)) * n + Math.min(n - 1, Math.max(0, i));
    return rank[k] < 0 ? 0 : hgt[k];
  };
  const ground = new FnGround((x: number, z: number, out: Surf) => {
    const fx = (x + half) / cell - 0.5, fz = (z + half) / cell - 0.5;
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j;
    out.h = (H(i, j) * (1 - u) + H(i + 1, j) * u) * (1 - v) + (H(i, j + 1) * (1 - u) + H(i + 1, j + 1) * u) * v;
    const ci = Math.round(fx), cj = Math.round(fz);
    const r = ci < 0 || cj < 0 || ci >= n || cj >= n ? -1 : rank[cj * n + ci];
    out.kind = r < 0 ? 'grass' : kinds[r];
    return out;
  });

  // walls: every edge along the bottom of a wall mesh (within baseBand of its lowest point) -> circle chain
  const obstacles = new CircleHash();
  const W = D.walls;
  for (const [name, hard] of W.meshes as [string, Hardness][]) {
    const m = byName.get(name);
    if (!m) continue;
    const p = m.pos;
    let lo = Infinity, hi = -Infinity;
    for (let i = 1; i < p.length; i += 3) {
      lo = Math.min(lo, p[i]);
      hi = Math.max(hi, p[i]);
    }
    const seen = new Set<string>();
    for (let t = 0; t + 8 < p.length; t += 9)
      for (let e = 0; e < 3; e++) {
        const a = t + e * 3, b = t + ((e + 1) % 3) * 3;
        if (p[a + 1] > lo + W.baseBand || p[b + 1] > lo + W.baseBand) continue;
        const key = [p[a], p[a + 2], p[b], p[b + 2]].map((v) => v.toFixed(1));
        const k1 = key.join(','), k2 = [key[2], key[3], key[0], key[1]].join(',');
        if (seen.has(k1) || seen.has(k2)) continue;
        seen.add(k1);
        obstacles.wall(p[a], p[a + 2], p[b], p[b + 2], W.r, hard, hi);
      }
  }
  const spawns = D.spawns.map((s) => ({ id: s.id, name: s.name, name_ar: s.name_ar, x: s.x, z: s.z, heading: s.heading }));
  return { id: 'drift', half, bounds: D.bounds, ground, obstacles, breakables: new Breakables(), spawns, paths: [], build };
}

/** browser: fetch the baked scene, derive the physics, render it with the game's object material */
export async function loadDriftTrack(): Promise<GameMapData> {
  const url = new URL(D.model.url, document.baseURI).href;
  const gltf = await new GLTFLoader().loadAsync(url).catch(() => {
    throw new Error(`drift map: ${D.model.url} is missing (local-only model, see public/local/README.md)`);
  });
  const root = gltf.scene;
  root.updateMatrixWorld(true);
  const meshes: TrackMesh[] = [];
  const water = new Set(D.water);
  const mats = new Map<THREE.Material, THREE.Material>();
  const v = new THREE.Vector3();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    // the GLB names the node; assimp may split a node into several primitives (children named <node>_1 ...)
    const name = mesh.name.replace(/_\d+$/, '');
    const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
    const pa = g.getAttribute('position');
    const pos = new Float32Array(pa.count * 3);
    for (let i = 0; i < pa.count; i++) {
      v.fromBufferAttribute(pa, i).applyMatrix4(mesh.matrixWorld);
      pos[i * 3] = v.x;
      pos[i * 3 + 1] = v.y;
      pos[i * 3 + 2] = v.z;
    }
    if (!water.has(name)) meshes.push({ name, pos });
    const src = mesh.material as THREE.MeshStandardMaterial;
    let m = mats.get(src);
    if (!m) {
      const map = src.map ?? null;
      if (map) map.colorSpace = THREE.SRGBColorSpace;
      m = objMaterial({ map: map ?? undefined, color: map ? 0xffffff : src.color.getHex(), receiveShadow: true, gloss: water.has(name) ? 0.8 : 0 });
      mats.set(src, m);
    }
    mesh.material = m;
    mesh.userData.noShadow = true;
  });
  return buildDriftPhysics(meshes, () => ({ group: (() => { const g = new THREE.Group(); g.add(root); return g; })(), update() {} }));
}
