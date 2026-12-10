// Coastal Highway: a ~9 km divided desert expressway loop (2 x 3 lanes, right-hand traffic like Oman) with hard
// shoulders, a concrete median barrier with lamps, guardrails on curves and at wadi crossings, overhead sign gantries,
// and a rest area (service road, fuel station with canopy, shop, small mosque, parking). Open gravel desert with
// acacia trees and a dry wadi around it; low hills on the horizon.
import * as THREE from 'three';
import cfg from '../../config/maps.json';
import { mulberry32 } from '../../core/rng';
import { objMaterial } from '../../gfx/objMaterial';
import {
  Chunked, CircleHash, FnGround, GameMapData, MapSpawn, Path, PathHit, SegIndex, Surf, SURF, cols, facadeTexture, fbm,
  fence, grainTexture, gridMeshes, groundGrid, headingOf, horizonRing, ribbon, rotY, smoothPath, smoothstep, Pt, vnoise,
} from './mapKit';
import { lamp, palm, parkedCar } from './mapProps';
import { Breakables } from './breakables';

const H = cfg.maps.highway;
const R = H.road;
const REST = H.rest;
const WADI = H.wadi;

export function buildHighway(): GameMapData {
  const seed = H.seed;
  const T = H.terrain;
  const road = new Path(smoothPath(R.ctrl as Pt[], true, R.step), true, R.curvSmooth);
  const L = road.length;
  const med = R.median / 2;
  const laneOut = med + R.lane * R.lanes; // outer edge of the traffic lanes
  const shOut = laneOut + R.shoulder; // outer edge of the hard shoulder
  const vergeOut = shOut + R.verge;

  // rest area service road (right side, tapers out of / back into the shoulder)
  const restOff = (s: number): number => {
    const a = REST.s, b = REST.s + REST.length, t = REST.taper;
    if (s < a || s > b) return -1;
    const e = Math.min((s - a) / t, (b - s) / t, 1);
    const w = e * e * (3 - 2 * e);
    return laneOut + 0.5 + (REST.offset - laneOut - 0.5) * w;
  };
  const restPts: Pt[] = [];
  for (let s = REST.s; s <= REST.s + REST.length; s += 3) restPts.push(road.point(s, restOff(s)));
  const rest = new Path(restPts, false, 10);
  const apS0 = REST.s + REST.taper + 15, apS1 = apS0 + REST.apron[0];
  const apO0 = REST.offset + REST.halfW, apO1 = apO0 + REST.apron[1];

  const idx = new SegIndex([road], 24, 130);
  const hit: PathHit = { path: 0, seg: 0, s: 0, off: 0, d: 0 };

  // dry wadi crossing the road at WADI.s (perpendicular there, wiggling); the road corridor stays level
  const wp = road.at(WADI.s);
  const wadiDip = (x: number, z: number, roadOff: number | null): number => {
    const dx = x - wp.x, dz = z - wp.z;
    const along = dx * wp.tx + dz * wp.tz; // distance across the wadi (along the road direction at the crossing)
    const lat = -dx * wp.tz + dz * wp.tx; // distance along the wadi
    const w = Math.abs(along + WADI.wiggle * Math.sin(lat / 140) + 0.4 * WADI.wiggle * Math.sin(lat / 53 + 1.3));
    let d = WADI.depth * (1 - smoothstep(WADI.halfW, WADI.halfW + WADI.bank, w));
    if (roadOff !== null) d *= smoothstep(WADI.protect[0], WADI.protect[1], Math.abs(roadOff));
    return d;
  };
  const baseH = (x: number, z: number): number => T.amp * fbm(x / T.wave - 2.3, z / T.wave + 0.7, seed);

  const surf = (x: number, z: number, out: Surf): Surf => {
    const h = baseH(x, z);
    const near = idx.nearest(x, z, hit);
    const off = near ? hit.off : null;
    const dip = wadiDip(x, z, off);
    out.h = h - dip;
    const sandy = vnoise(x / 70, z / 70, seed + 3);
    out.kind = dip > WADI.depth * 0.55 ? 'sand' : sandy > 0.72 ? 'sand' : 'dirt';
    if (!near) return out;
    const s = hit.s, a = Math.abs(hit.off);
    // rest area: service road, apron (parking + fuel forecourt)
    const ro = restOff(s);
    if (ro > 0 && hit.off > 0) {
      if (Math.abs(hit.off - ro) <= REST.halfW) {
        out.kind = 'asphalt';
        out.h = h;
        return out;
      }
      if (s > apS0 && s < apS1 && hit.off > apO0 - 0.5 && hit.off < apO1) {
        out.kind = hit.off < apO0 + 34 ? 'concrete' : 'asphalt';
        out.h = h + 0.02;
        return out;
      }
    }
    if (a < med) {
      out.kind = 'concrete';
      out.h = h;
    } else if (a <= laneOut) {
      out.kind = 'asphalt';
      out.h = h;
    } else if (a <= shOut) {
      out.kind = 'shoulder';
      out.h = h;
    } else if (a <= vergeOut) {
      // shallow drainage verge
      out.kind = 'dirt';
      out.h = h - dip - 0.18 * Math.sin((Math.PI * (a - shOut)) / R.verge);
    }
    return out;
  };
  const ground = new FnGround(surf);

  // ---- obstacles
  const obstacles = new CircleHash(12);
  const bk = new Breakables();
  // median barrier (New Jersey profile, 0.81 m)
  for (let s = 0; s < L; s += 0.5) {
    const [x, z] = road.point(s, 0);
    obstacles.add(x, z, 0.32, 'solid', ground.heightAt(x, z) + 0.81);
  }
  // guardrails: curves (R < 1/guardMinCurv), wadi crossings; not across the rest-area ramps
  const guard = (s: number, side: number): boolean => {
    if (side > 0 && restOff(s) > 0) return false;
    const p = road.at(s);
    if (Math.abs(p.k) > R.guardMinCurv) return true;
    const [x, z] = road.point(s, side * (R.guardOff + 6));
    return wadiDip(x, z, R.guardOff + 6) > 0.6;
  };
  const gStep = 0.7;
  const keep: Record<number, boolean[]> = { [-1]: [], [1]: [] };
  for (let s = 0, j = 0; s < L; s += gStep, j++)
    for (const side of [-1, 1]) {
      const ok = guard(s, side);
      keep[side][j] = ok;
      if (!ok) continue;
      const [x, z] = road.point(s, side * R.guardOff);
      obstacles.add(x, z, 0.3, 'fence', ground.heightAt(x, z) + 0.75);
    }
  // sign gantries
  const gantries: number[] = [];
  for (let s = 600; s < L - 200; s += R.gantryEvery) if (restOff(s) < 0 && Math.abs(s - WADI.s) > 200) gantries.push(s);
  for (const s of gantries)
    for (const side of [-1, 1]) {
      const [x, z] = road.point(s, side * (shOut + 1.8));
      obstacles.add(x, z, 0.45, 'pole', ground.heightAt(x, z) + 7);
    }

  // rest area buildings (obstacle footprints, shared with the render build)
  const P = (s: number, off: number) => road.point(s, off);
  const rot = (s: number) => {
    const p = road.at(s);
    return -Math.atan2(p.tx, -p.tz);
  };
  const canopy = { s: apS0 + 45, off: apO0 + 17, len: 36, dep: 22 };
  const shop = { s: apS0 + 50, off: apO1 - 9, len: 34, dep: 14 };
  const mosque = { s: apS0 + 118, off: apO1 - 12, size: 14 };
  const pumps: Pt[] = [];
  for (let i = 0; i < 4; i++)
    for (const o of [-5, 5]) pumps.push([canopy.s - 13.5 + i * 9, canopy.off + o]);
  for (const [s, o] of pumps) {
    const [x, z] = P(s, o);
    obstacles.box(x, z, 0.5, 1.3, rot(s), 'solid', ground.heightAt(x, z) + 1.9);
  }
  for (const [ds, dof] of [[-17, -10], [17, -10], [-17, 10], [17, 10]]) {
    const [x, z] = P(canopy.s + ds, canopy.off + dof);
    obstacles.add(x, z, 0.35, 'pole', ground.heightAt(x, z) + 6);
  }
  {
    const [x, z] = P(shop.s, shop.off);
    obstacles.box(x, z, shop.dep / 2, shop.len / 2, rot(shop.s), 'solid', ground.heightAt(x, z) + 5);
    const [mx, mz] = P(mosque.s, mosque.off);
    obstacles.box(mx, mz, mosque.size / 2, mosque.size / 2, rot(mosque.s), 'solid', ground.heightAt(mx, mz) + 9);
  }

  // ---- spawns
  const spawns: MapSpawn[] = H.spawns.map((sp) => {
    let x: number, z: number, hd: number;
    if ('rest' in sp && sp.rest) {
      const s = REST.s + REST.length * sp.u;
      [x, z] = road.point(s, restOff(s) + sp.off);
      const p = road.at(s);
      hd = headingOf(p.tx, p.tz);
    } else {
      const s = (sp as { s: number }).s;
      [x, z] = road.point(s, sp.off);
      const p = road.at(s);
      hd = headingOf(p.tx, p.tz) + ('reverse' in sp && sp.reverse ? 180 : 0);
    }
    return { id: sp.id, name: sp.name, name_ar: sp.name_ar, x, z, heading: hd % 360 };
  });

  const build = () => {
    const g = new THREE.Group();
    g.name = 'map:highway';
    const grain = grainTexture(seed, 0.72);
    const matGround = objMaterial({ vertexColors: true, map: grain, receiveShadow: true });
    const matOver = objMaterial({ vertexColors: true, map: grain, receiveShadow: true });
    matOver.polygonOffset = true;
    matOver.polygonOffsetFactor = -1;
    matOver.polygonOffsetUnits = -2;
    const matProp = objMaterial({ vertexColors: true, receiveShadow: true });
    const matFacade = objMaterial({ vertexColors: true, map: facadeTexture(), receiveShadow: true });
    const rnd = mulberry32(seed);
    const gc = new THREE.Color();
    const tiles = groundGrid(ground, H.half + 40, 8, 0.12, (x, z, kind) => {
      const v = fbm(x / 90, z / 90, seed + 7) * 0.5 + 0.5;
      if (kind === 'sand') return gc.set('#d8b07c').offsetHSL(0, 0, (v - 0.5) * 0.08);
      if (kind === 'dirt') return gc.set('#b99367').offsetHSL(0.01 * (v - 0.5), 0, (v - 0.5) * 0.12);
      return gc.set(SURF[kind].color);
    });
    const update = gridMeshes(tiles, matGround, g, 700);

    const over = new Chunked(200);
    const asph = new THREE.Color();
    const own = (s: number, x: number, z: number) => idx.nearest(x, z, hit) && Math.abs(((hit.s - s + L * 1.5) % L) - L / 2) < 40;
    const paint = (s: number, off: number, x: number, z: number): THREE.ColorRepresentation | null => {
      if (!own(s, x, z)) return null;
      const k = ground.kindAt(x, z);
      if (k === 'asphalt') return SURF.asphalt.color;
      if (k === 'shoulder' || k === 'concrete') return SURF[k].color;
      return null;
    };
    const edges = [-shOut, -laneOut, ...cols(-laneOut, -med, R.lane), ...cols(med, laneOut, R.lane), laneOut, shOut].filter((e, i, a) => i === 0 || e > a[i - 1] + 0.01);
    ribbon(over, road, ground, [-med, med], 0, paint, { step: 3 });
    ribbon(over, road, ground, edges.filter((e) => e <= -med + 0.01), 0, paint, { step: 3 });
    ribbon(over, road, ground, edges.filter((e) => e >= med - 0.01), 0, paint, { step: 3 });
    // rest area: service road + apron
    ribbon(over, rest, ground, cols(-REST.halfW, REST.halfW, 2.5), 0, () => asph.set(SURF.asphalt.color).getHex(), { step: 3 });
    ribbon(over, road, ground, cols(apO0 - 0.5, apO1, 3), 0, (s, o, x, z) => {
      const k = ground.kindAt(x, z);
      return k === 'concrete' ? SURF.concrete.color : k === 'asphalt' ? '#46474a' : null;
    }, { s0: apS0, s1: apS1, step: 3 });
    // markings: yellow inner edge, white outer edge, dashed lane lines (3 m dash, 9 m gap), rest-area bays
    const lines = new Chunked(200);
    const dash = (s: number) => (s % 12 < 3 ? '#efeee8' : null);
    for (const side of [-1, 1]) {
      const sg = (a: number, b: number) => (side > 0 ? [a, b] : [-b, -a]);
      ribbon(lines, road, ground, sg(med + 0.2, med + 0.35), 0.004, (s, o, x, z) => (own(s, x, z) ? '#e2b93b' : null), { step: 3 });
      ribbon(lines, road, ground, sg(laneOut - 0.1, laneOut + 0.1), 0.004, (s, o, x, z) => (own(s, x, z) && !(side > 0 && restOff(s) > 0) ? '#efeee8' : null), { step: 3 });
      for (let l = 1; l < R.lanes; l++) {
        const o = med + R.lane * l;
        ribbon(lines, road, ground, sg(o - 0.075, o + 0.075), 0.004, (s, oo, x, z) => (own(s, x, z) ? dash(s) : null), { step: 3 });
      }
    }
    for (let i = 0; i < 18; i++) {
      const s = apS0 + 70 + i * 3;
      ribbon(lines, road, ground, [apO1 - 22, apO1 - 16.5], 0.004, () => '#efeee8', { s0: s, s1: s + 0.15, step: 0.15 });
    }
    for (const m of [...over.meshes(matOver, false), ...lines.meshes(matOver, false)]) g.add(m);

    const props = new Chunked(200);
    // median barrier
    fence(props, road, ground, 0, 0, 0.81, '#cfcac0', () => true, { step: 4, thick: 0.6 });
    // guardrails
    for (const side of [-1, 1]) {
      const k = (s: number) => keep[side][Math.floor(s / gStep)] ?? false;
      fence(props, road, ground, side * R.guardOff, 0.42, 0.76, '#b9bdc1', k, { step: 3 });
      for (let s = 0; s < L; s += 4) {
        if (!k(s)) continue;
        const [x, z] = road.point(s, side * (R.guardOff + 0.12));
        props.at(x, z).box(x, ground.heightAt(x, z) - 0.2, z, 0.12, 0.98, 0.12, 0, '#7d8186');
      }
    }
    // median lamps
    for (let s = 0; s < L; s += R.lampEvery) {
      const [x, z] = road.point(s, 0);
      const p = road.at(s);
      lamp(props.at(x, z), x, ground.heightAt(x, z) + 0.81, z, 11, Math.atan2(-p.tz, -p.tx), true);
    }
    // gantries with blank green signs
    for (const s of gantries) {
      const r = rot(s);
      const [ax, az] = road.point(s, -(shOut + 1.8)), [bx, bz] = road.point(s, shOut + 1.8);
      for (const [x, z] of [[ax, az], [bx, bz]]) props.at(x, z).box(x, ground.heightAt(x, z), z, 0.6, 7.6, 0.6, r, '#8f959b');
      const [cx, cz] = road.point(s, 0);
      const cy = ground.heightAt(cx, cz);
      props.at(cx, cz).box(cx, cy + 6.9, cz, 2 * (shOut + 1.8), 0.6, 0.7, r, '#8f959b');
      for (const side of [-1, 1]) {
        const [sx, sz] = road.point(s + side * 0.5, side * (med + R.lane * 1.5));
        props.at(sx, sz).box(sx, cy + 5.2, sz, 9, 3.2, 0.15, r, '#1d6b3c');
        const [tx, tz] = road.point(s + side * 0.58, side * (med + R.lane * 1.5));
        props.at(tx, tz).box(tx, cy + 6.3, tz, 6.5, 0.35, 0.02, r, '#e8e8e8');
        props.at(tx, tz).box(tx, cy + 5.6, tz, 4.5, 0.35, 0.02, r, '#e8e8e8');
      }
    }
    // rest area: canopy, pumps, shop, mosque, palms, lamps, parked cars
    const fac = new Chunked(200);
    {
      const r = rot(canopy.s);
      const [x, z] = P(canopy.s, canopy.off);
      const y = ground.heightAt(x, z);
      props.at(x, z).box(x, y + 5.4, z, canopy.dep, 0.9, canopy.len, r, '#f2f2f0', { top: '#d2d4d6' });
      props.at(x, z).box(x, y + 5.3, z, canopy.dep + 0.2, 0.25, canopy.len + 0.2, r, '#c8312b');
      for (const [ds, dof] of [[-17, -10], [17, -10], [-17, 10], [17, 10]]) {
        const [px, pz] = P(canopy.s + ds, canopy.off + dof);
        props.at(px, pz).box(px, y, pz, 0.6, 5.4, 0.6, r, '#e6e6e4');
      }
      for (const [s, o] of pumps) {
        const [px, pz] = P(s, o);
        props.at(px, pz).box(px, y, pz, 0.6, 0.2, 3.2, r, '#d8d4cc');
        props.at(px, pz).box(px, y + 0.2, pz, 0.8, 1.7, 1.3, r, '#e9e9e7', { top: '#c8312b' });
      }
      const [sx, sz] = P(shop.s, shop.off);
      const sy = ground.heightAt(sx, sz);
      fac.at(sx, sz).box(sx, sy, sz, shop.dep, 4.6, shop.len, r, '#ece4d6', { uv: [4, 4.6], top: '#b7aa94' });
      props.at(sx, sz).box(sx, sy + 4.6, sz, shop.dep + 2, 0.4, shop.len + 2, r, '#8c6b46');
      // small mosque: cube + dome + minaret
      const [mx, mz] = P(mosque.s, mosque.off);
      const my = ground.heightAt(mx, mz);
      const mr = rot(mosque.s);
      props.at(mx, mz).box(mx, my, mz, mosque.size, 6, mosque.size, mr, '#f3efe6', { top: '#e5dfd2' });
      props.at(mx, mz).geo(new THREE.SphereGeometry(4.6, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), rotY(mr, mx, my + 6, mz), '#e9e4d8');
      const [nx, nz] = P(mosque.s + 9, mosque.off + 6);
      props.at(nx, nz).prism(nx, my, nz, 1.1, 0.9, 17, 8, '#f3efe6');
      props.at(nx, nz).prism(nx, my + 17, nz, 1.2, 0, 3, 8, '#cdbf9e');
      obstacles.add(nx, nz, 1.1, 'solid', my + 20);
      for (let i = 0; i < 12; i++) {
        const s = apS0 + 6 + i * 12;
        for (const o of [apO0 - 1.5, apO1 + 2]) {
          const [px, pz] = P(s, o);
          palm(props.at(px, pz), px, ground.heightAt(px, pz), pz, 5 + rnd() * 3, rnd, obstacles);
        }
      }
      for (let s = apS0 + 10; s < apS1; s += 35) {
        const [px, pz] = P(s, apO0 + 34);
        const py = ground.heightAt(px, pz);
        bk.add('lamp2', (b) => lamp(b, 0, 0, 0, 9, 0, true), px, py, pz, 0, obstacles, 0.18, py + 9, 'lamp');
      }
      for (let i = 0; i < 17; i++) {
        if (rnd() < 0.45) continue;
        const s = apS0 + 71.5 + i * 3;
        const [px, pz] = P(s, apO1 - 19.2);
        parkedCar(props.at(px, pz), px, ground.heightAt(px, pz), pz, r + Math.PI / 2, rnd, obstacles);
      }
    }
    // desert vegetation: acacia / ghaf, rocks (outside the road corridor)
    const veg = new Chunked(250);
    const crown = new THREE.IcosahedronGeometry(1, 0);
    const rock = new THREE.DodecahedronGeometry(1, 0);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < 1400; i++) {
      const x = (rnd() * 2 - 1) * (H.half - 30), z = (rnd() * 2 - 1) * (H.half - 30);
      if (idx.nearest(x, z, hit) && (hit.d < vergeOut + 8 || (restOff(hit.s) > 0 && hit.off > 0 && hit.off < apO1 + 10))) continue;
      const y = ground.heightAt(x, z);
      const b = veg.at(x, z);
      if (rnd() < 0.7) {
        const h = 2.2 + rnd() * 2.5;
        b.prism(x, y, z, 0.18, 0.12, h, 5, '#5d4630');
        m4.makeScale(2.4 + rnd() * 1.5, 0.9 + rnd() * 0.5, 2.4 + rnd() * 1.5).setPosition(x, y + h + 0.4, z);
        b.geo(crown, m4, rnd() < 0.5 ? '#61702f' : '#6f7a38');
        obstacles.add(x, z, 0.3, 'tree', y + h);
      } else {
        const sc = 0.4 + rnd() * 1.1;
        m4.makeScale(sc * 1.3, sc * 0.7, sc).setPosition(x, y + sc * 0.2, z);
        b.geo(rock, m4, '#8a6f55');
        if (sc > 0.8) obstacles.add(x, z, sc * 0.9, 'solid', y + sc * 0.8);
      }
    }
    for (const m of [...props.meshes(matProp), ...veg.meshes(matProp)]) g.add(m);
    for (const m of bk.build(matProp)) g.add(m);
    for (const m of fac.meshes(matFacade)) g.add(m);
    const ring = horizonRing(H.half + 40, baseH, '#a98a68', seed, 140);
    ring.material = matProp;
    g.add(ring);
    return { group: g, update };
  };

  return { id: 'highway', half: H.half, bounds: H.bounds, ground, obstacles, breakables: bk, spawns, paths: [road, rest], build };
}

