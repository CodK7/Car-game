// Sharqiya Circuit: a ~4.4 km permanent race track. Counter-clockwise loop with a 800 m main straight, a hairpin,
// esses, a fast sweeper and a chicane; painted kerbs on every corner, gravel traps outside the tight ones, grass
// run-off, Armco barriers, a pit lane with pit wall and garages, grandstands and a start/finish gantry.
// Heights come from one gentle analytic terrain (a 7 m crest in the north-east), so the track has real elevation.
import * as THREE from 'three';
import cfg from '../../config/maps.json';
import { mulberry32 } from '../../core/rng';
import { objMaterial } from '../../gfx/objMaterial';
import {
  Chunked, CircleHash, FnGround, GameMapData, MapSpawn, Path, PathHit, SegIndex, Surf, cols, facadeTexture, fbm,
  fence, grainTexture, gridMeshes, groundGrid, headingOf, horizonRing, ribbon, smoothPath, Pt, SURF,
} from './mapKit';
import { lamp, palm } from './mapProps';
import { Breakables } from './breakables';

const C = cfg.maps.circuit;
const TR = C.track;
const PIT = C.pit;

export function buildCircuit(): GameMapData {
  const seed = C.seed;
  const T = C.terrain;
  const baseH = (x: number, z: number): number => {
    const dx = x - T.crest.x, dz = z - T.crest.z;
    return T.amp * fbm(x / T.wave + 3.1, z / T.wave - 1.7, seed) + T.crest.h * Math.exp(-(dx * dx + dz * dz) / (T.crest.r * T.crest.r));
  };

  const track = new Path(smoothPath(C.track.ctrl as Pt[], true, TR.step), true, TR.curvSmooth);
  const L = track.length;
  const sd = (a: number, b: number) => {
    let d = (a - b) % L;
    if (d > L / 2) d -= L;
    if (d < -L / 2) d += L;
    return d;
  };
  // per-sample corner flags: kerbs on both sides of a corner, gravel outside tight ones (+ run-on after the exit)
  const n = track.n;
  const kerb = new Uint8Array(n);
  const gravel = new Int8Array(n); // -1 left, +1 right, 0 none
  const stepS = L / n;
  for (let i = 0; i < n; i++) {
    const k = track.k[i];
    if (Math.abs(k) > TR.kerbMinCurv) kerb[i] = 1;
    if (Math.abs(k) > TR.gravelMinCurv) {
      const side = k > 0 ? -1 : 1; // outside of the turn
      const after = Math.round(TR.gravelAfter / stepS), before = Math.round(25 / stepS);
      for (let j = -before; j <= after; j++) gravel[(i + j + n) % n] = side;
    }
  }
  // grow kerbs a little into the straights so they start before the turn-in
  const kerbG = kerb.slice();
  const grow = Math.round(12 / stepS);
  for (let i = 0; i < n; i++) if (kerb[i]) for (let j = -grow; j <= grow; j++) kerbG[(i + j + n) % n] = 1;

  // pit lane: offset from the track centre as a function of track s (tapers in and out)
  const pitOff = (s: number): number => {
    const a = PIT.fromS, b = PIT.toS, t = PIT.taper;
    if (s < a || s > b) return -1;
    const e = Math.min((s - a) / t, (b - s) / t, 1);
    const w = e * e * (3 - 2 * e);
    return TR.halfW - PIT.halfW + 1 + (PIT.offset - (TR.halfW - PIT.halfW + 1)) * w;
  };
  const pitFull = (s: number) => s > PIT.fromS + PIT.taper && s < PIT.toS - PIT.taper;
  const pitPts: Pt[] = [];
  for (let s = PIT.fromS; s <= PIT.toS; s += TR.step) pitPts.push(track.point(s, pitOff(s)));
  const pit = new Path(pitPts, false, 10);

  const idx = new SegIndex([track], 16, 80);
  const hit: PathHit = { path: 0, seg: 0, s: 0, off: 0, d: 0 };
  const kHalf = TR.halfW, kOut = TR.halfW + TR.kerbW;

  const surf = (x: number, z: number, out: Surf): Surf => {
    let h = baseH(x, z);
    out.kind = 'dirt';
    if (Math.abs(x) > C.half || Math.abs(z) > C.half) {
      out.h = h - 0.05;
      return out;
    }
    if (!idx.nearest(x, z, hit)) {
      out.h = h - 0.05;
      return out;
    }
    const s = hit.s, off = hit.off, a = Math.abs(off);
    const i = Math.min(hit.seg, n - 1);
    const side = off >= 0 ? 1 : -1;
    // pit complex (right side of the main straight)
    const po = pitOff(s);
    if (po > 0 && off > 0) {
      const lane = Math.abs(off - po) <= PIT.halfW;
      if (lane) {
        out.kind = 'asphalt';
        out.h = h;
        return out;
      }
      if (pitFull(s) && off > kOut && off < PIT.offset + PIT.halfW + 6) {
        out.kind = 'concrete';
        out.h = h;
        return out;
      }
    }
    if (a <= kHalf) {
      out.kind = 'asphalt';
      out.h = h;
      return out;
    }
    if (a <= kOut && kerbG[i]) {
      const u = (a - kHalf) / TR.kerbW;
      out.kind = 'kerb';
      out.h = h + TR.kerbH * Math.sin(Math.PI * Math.min(u * 1.4, 1)) * (u < 0.72 ? 1 : 1 - (u - 0.72) / 0.28);
      return out;
    }
    if (a <= kOut) {
      out.kind = 'asphalt';
      out.h = h;
      return out;
    }
    if (gravel[i] === side && a > kOut + 2 && a < kHalf + TR.gravelW) {
      const e = Math.min(a - (kOut + 2), kHalf + TR.gravelW - a, 1);
      out.kind = 'gravel';
      out.h = h - 0.12 * e;
      return out;
    }
    const ro = kHalf + (gravel[i] === side ? TR.gravelW + 3 : TR.runoff);
    out.kind = a < ro ? 'grass' : 'dirt';
    out.h = h - 0.05 * Math.min(a - kOut, 1);
    return out;
  };
  const ground = new FnGround(surf);

  // ---- barriers (Armco) where they do not cut into another part of the track or the pit complex
  const obstacles = new CircleHash(12);
  const bk = new Breakables();
  const barrierOff = (s: number, side: number): number => {
    const i = track.index(s);
    return kHalf + (gravel[i] === side ? TR.gravelW + 3 : TR.runoff);
  };
  const barrierHere = (s: number, side: number): boolean => {
    if (side > 0 && s > PIT.fromS - 30 && s < PIT.toS + 30) return false;
    const [x, z] = track.point(s, side * barrierOff(s, side));
    if (!idx.nearest(x, z, hit)) return true;
    if (Math.abs(sd(hit.s, s)) > 40) return false; // that spot belongs to another section
    if (hit.d < barrierOff(s, side) - 2) return false;
    return true;
  };
  const bStep = TR.barrierGap;
  const keepL: boolean[] = [], keepR: boolean[] = [];
  for (let s = 0, j = 0; s < L; s += bStep, j++) {
    for (const side of [-1, 1]) {
      const ok = barrierHere(s, side);
      (side < 0 ? keepL : keepR)[j] = ok;
      if (!ok) continue;
      const [x, z] = track.point(s, side * (barrierOff(s, side) + TR.barrierR * 0.6));
      obstacles.add(x, z, TR.barrierR, 'fence', ground.heightAt(x, z) + TR.barrierH);
    }
  }
  // pit wall between the track and the pit lane
  for (let s = PIT.fromS + PIT.taper; s < PIT.toS - PIT.taper; s += 0.8) {
    const [x, z] = track.point(s, PIT.wallOff);
    obstacles.add(x, z, 0.4, 'solid', ground.heightAt(x, z) + 1.1);
  }
  // pit building + grandstands
  const pitBld = { s0: PIT.fromS + PIT.taper + 20, s1: PIT.toS - PIT.taper - 20, off: PIT.buildingOff, depth: 16, h: 10 };
  const stand = { s0: 220, s1: 520, off: -(kHalf + 30), depth: 18 };
  const along = (s0: number, s1: number, off: number, depth: number, hgt: number, hard: 'solid') => {
    for (let s = s0; s < s1; s += 6) {
      const [x, z] = track.point(s + 3, off);
      const p = track.at(s + 3);
      obstacles.box(x, z, depth / 2, 3.2, -Math.atan2(p.tx, -p.tz), hard, ground.heightAt(x, z) + hgt);
    }
  };
  along(pitBld.s0, pitBld.s1, pitBld.off, pitBld.depth, pitBld.h, 'solid');
  along(stand.s0, stand.s1, stand.off, stand.depth, 12, 'solid');

  // ---- spawns
  const spawns: MapSpawn[] = C.spawns.map((sp) => {
    // grid / track spawns are relative to the start line, pit spawns use the absolute track s (inside the pit lane)
    const s = 'pit' in sp && sp.pit ? sp.s : track.wrap(TR.startS + sp.s);
    let x: number, z: number;
    if ('pit' in sp && sp.pit) [x, z] = track.point(s, pitOff(s) + sp.off);
    else [x, z] = track.point(s, sp.off);
    const p = track.at(s);
    return { id: sp.id, name: sp.name, name_ar: sp.name_ar, x, z, heading: headingOf(p.tx, p.tz) };
  });

  const build = () => {
    const g = new THREE.Group();
    g.name = 'map:circuit';
    const grain = grainTexture(seed, 0.7);
    const matGround = objMaterial({ vertexColors: true, map: grain, receiveShadow: true });
    const matOver = objMaterial({ vertexColors: true, map: grain, receiveShadow: true });
    matOver.polygonOffset = true;
    matOver.polygonOffsetFactor = -1;
    matOver.polygonOffsetUnits = -2;
    const matProp = objMaterial({ vertexColors: true, receiveShadow: true });
    const matFacade = objMaterial({ vertexColors: true, map: facadeTexture(), receiveShadow: true });
    const rnd = mulberry32(seed);

    // ground: green irrigated grass near the track, dry desert beyond the barriers
    const gcol = new THREE.Color();
    const tiles = groundGrid(ground, C.half + 30, 6, 0.1, (x, z, kind) => {
      const v = fbm(x / 60, z / 60, seed + 9) * 0.5 + 0.5;
      if (kind === 'grass') return gcol.set('#557a2c').offsetHSL(0, 0, (v - 0.5) * 0.08);
      if (kind === 'dirt') return gcol.set('#c39a6b').offsetHSL(0, 0, (v - 0.5) * 0.1);
      return gcol.set(SURF[kind].color);
    });
    const update = gridMeshes(tiles, matGround, g, 520);

    // overlay: asphalt, kerbs, gravel, concrete, pit lane (one band along the track, coloured per quad)
    const over = new Chunked(160);
    const W = kHalf + TR.gravelW + 1;
    const edges = [...cols(-W, -kOut - 2, 2.2), -kOut, -kHalf, ...cols(-kHalf, kHalf, 3.6), kOut, ...cols(kOut + 2, W, 2.2)];
    edges.sort((a, b) => a - b);
    const uniq = edges.filter((e, i) => i === 0 || e - edges[i - 1] > 0.05);
    const asph = new THREE.Color();
    const own = (s: number, x: number, z: number) => idx.nearest(x, z, hit) && Math.abs(sd(hit.s, s)) < 30;
    const paint = (s: number, off: number, x: number, z: number): THREE.ColorRepresentation | null => {
      if (!own(s, x, z)) return null;
      const k = ground.kindAt(x, z);
      if (k === 'grass' || k === 'dirt') return null;
      if (k === 'kerb') return Math.floor(track.wrap(s) / TR.kerbStripe) % 2 ? '#c4302b' : '#ecebe6';
      if (k === 'asphalt') {
        // darker rubbered racing line in the middle of the track (colours are per quad: no noise here, it shows
        // as blocks; the grain texture gives the fine variation)
        const rub = Math.abs(off) < kHalf ? 0.035 * Math.exp(-((off / 2.6) ** 2)) : 0;
        return asph.set(SURF.asphalt.color).offsetHSL(0, 0, -rub);
      }
      return SURF[k].color;
    };
    ribbon(over, track, ground, uniq, 0, paint, { step: TR.step });
    // pit complex: lane + concrete aprons out to the garages
    ribbon(over, track, ground, cols(W, PIT.offset + PIT.halfW + 6, 2.5), 0, (s, off, x, z) => {
      if (pitOff(s) < 0) return null;
      const k = ground.kindAt(x, z);
      return k === 'asphalt' ? SURF.asphalt.color : k === 'concrete' ? SURF.concrete.color : null;
    }, { s0: PIT.fromS, s1: PIT.toS, step: TR.step });
    // white edge lines, start/finish line, grid boxes, pit lane lines
    const lines = new Chunked(160);
    ribbon(lines, track, ground, [-kHalf + 0.05, -kHalf + 0.25], 0.004, (s, o, x, z) => (own(s, x, z) ? '#f2f1ec' : null), { step: TR.step });
    ribbon(lines, track, ground, [kHalf - 0.25, kHalf - 0.05], 0.004, (s, o, x, z) => (own(s, x, z) && !(pitOff(s) > 0 && pitOff(s) < kHalf + 2) ? '#f2f1ec' : null), { step: TR.step });
    ribbon(lines, track, ground, cols(-kHalf, kHalf, 0.5), 0.005, (s, off) => ((Math.floor((off + kHalf) / 0.5) + Math.floor((s - TR.startS) / 0.5)) % 2 ? '#111111' : '#f4f4f4'), { s0: TR.startS - 0.5, s1: TR.startS + 0.5, step: 0.5 });
    for (let k = 0; k < 20; k++) {
      const s = TR.startS - 12 - 8 * k, o = k % 2 ? -3 : 3;
      ribbon(lines, track, ground, [o - 1.4, o + 1.4], 0.005, () => '#f2f1ec', { s0: s + 0.4, s1: s + 0.7, step: 0.3 });
      ribbon(lines, track, ground, [o - 1.4, o - 1.2], 0.005, () => '#f2f1ec', { s0: s - 4, s1: s + 0.7, step: 0.6 });
      ribbon(lines, track, ground, [o + 1.2, o + 1.4], 0.005, () => '#f2f1ec', { s0: s - 4, s1: s + 0.7, step: 0.6 });
    }
    ribbon(lines, pit, ground, [-PIT.halfW + 0.1, -PIT.halfW + 0.3], 0.004, () => '#f2f1ec', { step: 3 });
    ribbon(lines, pit, ground, [PIT.halfW - 0.3, PIT.halfW - 0.1], 0.004, () => '#f2f1ec', { step: 3 });
    // pit speed-limit lines across the lane (where the taper ends)
    for (const s of [PIT.fromS + PIT.taper - PIT.fromS, PIT.toS - PIT.taper - PIT.fromS])
      ribbon(lines, pit, ground, [-PIT.halfW, PIT.halfW], 0.005, () => '#e9d34a', { s0: s, s1: s + 0.4, step: 0.4 });
    for (const m of [...over.meshes(matOver, false), ...lines.meshes(matOver, false)]) g.add(m);

    // barriers: Armco rail + posts, pit wall
    const props = new Chunked(160);
    for (const side of [-1, 1]) {
      const keep = side < 0 ? keepL : keepR;
      const k = (s: number) => keep[Math.floor(s / bStep)] ?? false;
      for (let s0 = 0; s0 < L; s0 += 600) {
        // the barrier offset changes with gravel zones: sweep it in pieces at a constant offset per 3 m
        for (let s = s0; s < Math.min(L, s0 + 600); s += 3) {
          const off = side * barrierOff(s + 1.5, side);
          fence(props, track, ground, off, 0.45, 0.78, '#b8bcc0', k, { s0: s, s1: s + 3, step: 3 });
          if (Math.round(s / 3) % 2 === 0 && k(s)) {
            const [x, z] = track.point(s, off + side * 0.15);
            props.at(x, z).box(x, ground.heightAt(x, z), z, 0.12, 0.8, 0.12, 0, '#7d8186');
          }
        }
      }
    }
    fence(props, track, ground, PIT.wallOff, 0, 1.1, '#d9d6cf', () => true, { s0: PIT.fromS + PIT.taper, s1: PIT.toS - PIT.taper, step: 4, thick: 0.6 });
    // debris fence on top of the pit wall
    fence(props, track, ground, PIT.wallOff, 1.1, 3.6, '#5a5f63', () => true, { s0: PIT.fromS + PIT.taper, s1: PIT.toS - PIT.taper, step: 4 });

    // pit building with garages (facade texture), roof, sponsor-free bridge-style control tower
    const fac = new Chunked(200);
    for (let s = pitBld.s0; s < pitBld.s1; s += 12) {
      const [x, z] = track.point(s + 6, pitBld.off);
      const p = track.at(s + 6);
      const rot = -Math.atan2(p.tx, -p.tz);
      const y = ground.heightAt(x, z);
      fac.at(x, z).box(x, y - 0.3, z, pitBld.depth, pitBld.h + 0.3, 12.2, rot, '#e7e3dc', { uv: [4, 3.5], top: '#9aa0a6' });
      const [gx, gz] = track.point(s + 6, pitBld.off - pitBld.depth / 2 - 0.02);
      props.at(gx, gz).box(gx, y, gz, 0.05, 4.2, 9.5, rot, '#3b4147'); // garage door
    }
    {
      const sm = (pitBld.s0 + pitBld.s1) / 2;
      const [x, z] = track.point(sm, pitBld.off + 4);
      const p = track.at(sm);
      const rot = -Math.atan2(p.tx, -p.tz);
      const y = ground.heightAt(x, z);
      fac.at(x, z).box(x, y + pitBld.h, z, 12, 14, 26, rot, '#f1efe9', { uv: [4, 3.5], top: '#c4c8cc' });
      obstacles.box(x, z, 6, 13, rot, 'solid', y + pitBld.h + 14);
    }
    // grandstands: stepped tiers + roof on columns
    for (let s = stand.s0; s < stand.s1; s += 30) {
      const sm = s + 15;
      const p = track.at(sm);
      const rot = -Math.atan2(p.tx, -p.tz);
      for (let t = 0; t < 6; t++) {
        const [x, z] = track.point(sm, stand.off - t * 3);
        const y = ground.heightAt(x, z);
        props.at(x, z).box(x, y, z, 3.1, 1.2 + t * 1.6, 30.2, rot, t % 2 ? '#8c9196' : '#a7acb1', { top: t % 2 ? '#2f5b8f' : '#c9c9c9' });
      }
      const [rx, rz] = track.point(sm, stand.off - 8);
      const ry = ground.heightAt(rx, rz);
      props.at(rx, rz).box(rx, ry + 15, rz, 22, 0.5, 30.2, rot, '#dcdcdc');
      for (const dz of [-14, 14]) {
        const [cx, cz] = track.point(sm + dz, stand.off - 17);
        props.at(cx, cz).box(cx, ground.heightAt(cx, cz), cz, 0.5, 15, 0.5, rot, '#9aa0a6');
      }
    }
    // start/finish gantry with start lights
    {
      const [lx, lz] = track.point(TR.startS, -kHalf - 2), [rx, rz] = track.point(TR.startS, kHalf + 2);
      const p = track.at(TR.startS);
      const rot = -Math.atan2(p.tx, -p.tz);
      for (const [x, z] of [[lx, lz], [rx, rz]]) {
        props.at(x, z).box(x, ground.heightAt(x, z), z, 0.7, 7.5, 0.7, rot, '#33373b');
        obstacles.add(x, z, 0.5, 'pole', ground.heightAt(x, z) + 7.5);
      }
      const [cx, cz] = track.point(TR.startS, 0);
      const cy = ground.heightAt(cx, cz);
      props.at(cx, cz).box(cx, cy + 6.3, cz, 2 * kHalf + 4.7, 1.2, 0.8, rot, '#25282b');
      for (let i = 0; i < 5; i++) {
        const [bx, bz] = track.point(TR.startS - 0.45, -2 + i);
        props.at(bx, bz).box(bx, cy + 6.55, bz, 0.5, 0.7, 0.1, rot, '#7a1712');
      }
    }
    // marshal posts + light towers along the lap, palms in the infield, floodlight-free (day racing)
    for (let s = 150; s < L; s += 420) {
      const side = -1;
      const off = side * (barrierOff(s, side) + 4);
      const [x, z] = track.point(s, off);
      if (!own(s, x, z) || Math.abs(sd(s, TR.startS)) < 300) continue;
      const y = ground.heightAt(x, z);
      props.at(x, z).box(x, y, z, 2.4, 2.6, 2.4, 0, '#f0eee8', { top: '#c4302b' });
      obstacles.box(x, z, 1.2, 1.2, 0, 'solid', y + 2.6);
    }
    const veg = new Chunked(200);
    let palms = 0;
    for (let tries = 0; tries < 6000 && palms < 260; tries++) {
      const x = (rnd() * 2 - 1) * (C.half - 40), z = (rnd() * 2 - 1) * (C.half - 40);
      if (!idx.nearest(x, z, hit)) continue;
      if (hit.d < kHalf + TR.gravelW + 10 || hit.d > 75) continue;
      if (pitOff(hit.s) > 0 && hit.off > 0) continue;
      if (hit.s > stand.s0 - 20 && hit.s < stand.s1 + 20 && hit.off < 0) continue;
      const y = ground.heightAt(x, z);
      palm(veg.at(x, z), x, y, z, 6 + rnd() * 5, rnd, obstacles);
      palms++;
    }
    // paddock lamps behind the garages
    for (let s = pitBld.s0; s < pitBld.s1; s += 40) {
      const [x, z] = track.point(s, pitBld.off + pitBld.depth / 2 + 6);
      const y = ground.heightAt(x, z);
      bk.add('lamp2', (b) => lamp(b, 0, 0, 0, 9, 0, true), x, y, z, 0, obstacles, 0.18, y + 9, 'lamp');
    }
    for (const m of bk.build(matProp)) g.add(m);
    for (const m of [...props.meshes(matProp), ...veg.meshes(matProp)]) g.add(m);
    for (const m of fac.meshes(matFacade)) g.add(m);
    const ring = horizonRing(C.half + 30, baseH, '#c7a374', seed);
    ring.material = matProp;
    g.add(ring);
    return { group: g, update };
  };

  return { id: 'circuit', half: C.half, bounds: C.bounds, ground, obstacles, breakables: bk, spawns, paths: [track, pit], build };
}

