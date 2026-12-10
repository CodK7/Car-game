// Old Town Downtown: a flat coastal city centre in the style of the Gulf capitals. A street grid (150 m x 120 m
// blocks), a 3+3-lane palm boulevard (z = 0) crossing a main avenue (x = 0) at a roundabout with a monument, 4.5 m
// raised sidewalks, low white/cream buildings that rise to towers near the centre, a grand mosque, parks, parking
// lots, traffic lights, zebra crossings, and a corniche promenade with a sea wall along the southern seafront.
import * as THREE from 'three';
import cfg from '../../config/maps.json';
import { mulberry32 } from '../../core/rng';
import { objMaterial } from '../../gfx/objMaterial';
import { Batch, Chunked, CircleHash, FnGround, GameMapData, MapSpawn, Surf, SURF, facadeTexture, grainTexture, horizonRing, rotY } from './mapKit';
import { lamp, palm, parkedCar, planter, trafficLight } from './mapProps';
import { Breakables } from './breakables';

const C = cfg.maps.city;
const G = C.grid;
const AV = G.avenues;
const ST = G.streets;
const SW = G.sidewalk;
const KH = G.kerbH;
const RB = C.roundabout;
const CN = C.corniche;
const BL = C.buildings;

type BlockType = 'tower' | 'mid' | 'low' | 'park' | 'parking' | 'mosque';

const hwAv = (ax: number) => (ax === 0 ? G.avenueHalfW : G.halfW);
const hwSt = (sz: number) => (sz === 0 ? G.boulevardHalfW : G.halfW);
const nearestIn = (arr: number[], v: number): number => {
  let best = arr[0];
  for (const a of arr) if (Math.abs(a - v) < Math.abs(best - v)) best = a;
  return best;
};
const SOUTH = ST[ST.length - 1]; // the corniche road
const PROM0 = SOUTH + G.halfW; // promenade starts at the corniche road's south edge

/** road surface classification (flat city: roads at y = 0, everything else raised by the kerb height) */
type RoadKind = 'road' | 'island' | 'medianGrass' | 'medianConcrete' | 'none';
function roadAt(x: number, z: number): RoadKind {
  const r = Math.hypot(x, z);
  if (r < RB.outer) return r < RB.island ? 'island' : 'road';
  const ax = nearestIn(AV, x), sz = nearestIn(ST, z);
  const onAv = Math.abs(x - ax) <= hwAv(ax) && z <= SOUTH + G.halfW;
  const onSt = Math.abs(z - sz) <= hwSt(sz);
  if (!onAv && !onSt) return 'none';
  if (onSt && sz === 0 && !onAv && Math.abs(z) < G.boulevardMedian / 2) return 'medianGrass';
  if (onAv && ax === 0 && !onSt && Math.abs(x) < G.avenueMedian / 2) return 'medianConcrete';
  return 'road';
}

interface Block { i: number; j: number; x0: number; x1: number; z0: number; z1: number; type: BlockType }

export function buildCity(): GameMapData {
  const seed = C.seed;
  const half = C.half;
  const rnd = mulberry32(seed);
  const edge = half + 30;
  // blocks between consecutive roads (edge blocks run out past the fence so the skyline has no gaps)
  const xs: [number, number][] = [];
  for (let i = 0; i <= AV.length; i++) xs.push([i === 0 ? -edge : AV[i - 1] + hwAv(AV[i - 1]), i === AV.length ? edge : AV[i] - hwAv(AV[i])]);
  const zs: [number, number][] = [];
  for (let j = 0; j < ST.length; j++) zs.push([j === 0 ? -edge : ST[j - 1] + hwSt(ST[j - 1]), ST[j] - hwSt(ST[j])]);
  const blocks: Block[] = [];
  const mosqueAt = { x: 225, z: -180 };
  let mosqueBest = Infinity, mosqueIdx = -1;
  xs.forEach(([x0, x1], i) =>
    zs.forEach(([z0, z1], j) => {
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      const r = Math.hypot(cx, cz);
      const v = rnd();
      let type: BlockType;
      if (r < BL.towerR) type = v < 0.6 ? 'tower' : v < 0.85 ? 'mid' : 'park';
      else if (r < BL.midR) type = v < 0.62 ? 'mid' : v < 0.8 ? 'low' : v < 0.9 ? 'parking' : 'park';
      else type = v < 0.75 ? 'low' : v < 0.88 ? 'mid' : v < 0.95 ? 'parking' : 'park';
      blocks.push({ i, j, x0, x1, z0, z1, type });
      const dm = Math.hypot(cx - mosqueAt.x, cz - mosqueAt.z);
      if (dm < mosqueBest) {
        mosqueBest = dm;
        mosqueIdx = blocks.length - 1;
      }
    }),
  );
  blocks[mosqueIdx].type = 'mosque';
  const blockAt = (x: number, z: number): Block | null => {
    let i = 0;
    while (i < AV.length && x > AV[i]) i++;
    let j = 0;
    while (j < ST.length && z > ST[j]) j++;
    if (j >= ST.length) return null;
    return blocks[i * zs.length + j];
  };
  const interior = (b: Block, x: number, z: number) => x > b.x0 + SW && x < b.x1 - SW && z > b.z0 + SW && z < b.z1 - SW && Math.hypot(x, z) > RB.outer + SW;

  const surf = (x: number, z: number, out: Surf): Surf => {
    const rk = roadAt(x, z);
    if (rk === 'road') {
      out.kind = 'asphalt';
      out.h = 0;
      return out;
    }
    out.h = KH;
    if (rk === 'island' || rk === 'medianGrass') {
      out.kind = 'grass';
      return out;
    }
    if (rk === 'medianConcrete') {
      out.kind = 'concrete';
      return out;
    }
    if (z > CN.parapet) {
      // beach below the sea wall (unreachable: the parapet blocks it)
      const t = Math.min((z - CN.parapet) / (CN.beachTo - CN.parapet), 1.6);
      out.kind = 'sand';
      out.h = -1.0 - 1.6 * t;
      return out;
    }
    if (z > PROM0) {
      out.kind = 'pavers';
      return out;
    }
    const b = blockAt(x, z);
    out.kind = 'pavers';
    if (b && interior(b, x, z)) out.kind = b.type === 'park' ? 'grass' : b.type === 'parking' ? 'asphalt' : 'pavers';
    return out;
  };
  const ground = new FnGround(surf);
  const obstacles = new CircleHash(12);
  const bk = new Breakables();

  // ---- buildings (footprints decided here so physics and tests see them; meshes in build())
  interface Bld { x: number; z: number; w: number; d: number; h: number; col: string; glass: boolean; roof: number }
  const blds: Bld[] = [];
  const WHITE = ['#f3efe6', '#ece4d4', '#e7dcc6', '#f6f3ec', '#ddd2bd', '#e9e1cf', '#d8ccb3'];
  const GLASS = ['#9fb3bd', '#aebfc4', '#8fa5ad', '#b9c6c4'];
  const roundCut = (x: number, z: number, w: number, d: number) =>
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].some(([sx, sz]) => Math.hypot(x + (sx * w) / 2, z + (sz * d) / 2) < RB.outer + SW + 5);
  const addBld = (x: number, z: number, w: number, d: number, h: number, tower: boolean) => {
    if (w < 6 || d < 6 || roundCut(x, z, w, d)) return;
    const glass = tower && rnd() < 0.45;
    blds.push({ x, z, w, d, h, col: glass ? GLASS[Math.floor(rnd() * GLASS.length)] : WHITE[Math.floor(rnd() * WHITE.length)], glass, roof: Math.floor(rnd() * 3) });
    obstacles.box(x, z, w / 2, d / 2, 0, 'solid', KH + h);
  };
  const lerpR = (r: number[], t: number) => r[0] + (r[1] - r[0]) * t;
  for (const b of blocks) {
    const X0 = b.x0 + SW + 1.5, X1 = b.x1 - SW - 1.5, Z0 = b.z0 + SW + 1.5, Z1 = b.z1 - SW - 1.5;
    const W = X1 - X0, D = Z1 - Z0;
    if (W < 8 || D < 8) continue;
    if (b.type === 'tower') {
      const n = W > 90 && rnd() < 0.6 ? 2 : 1;
      for (let k = 0; k < n; k++) {
        const tw = Math.min(W / n - 14, 22 + rnd() * 14), td = Math.min(D - 20, 20 + rnd() * 12);
        const cx = X0 + (W / n) * (k + 0.5), cz = (Z0 + Z1) / 2;
        addBld(cx, cz, tw, td, lerpR(BL.towerH, rnd()), true);
        // podium
        addBld(cx, cz + td / 2 + 6, Math.min(W / n - 6, tw + 10), 8, 7 + rnd() * 3, false);
      }
    } else if (b.type === 'mid' || b.type === 'low') {
      const H = b.type === 'mid' ? BL.midH : BL.lowH;
      const lotW = b.type === 'mid' ? lerpR(BL.lot, rnd()) : 16 + rnd() * 8;
      const nx = Math.max(1, Math.round(W / lotW));
      const rows = D > 50 ? 2 : 1;
      for (let r = 0; r < rows; r++)
        for (let k = 0; k < nx; k++) {
          if (rnd() < 0.08) continue; // a gap: small yard / car park
          const lw = W / nx, ld = D / rows;
          const cx = X0 + lw * (k + 0.5), cz = Z0 + ld * (r + 0.5);
          const w = lw - 2 - rnd() * 3, d = ld - 2 - rnd() * 6;
          // front rows stay on the building line next to the sidewalk
          const off = rows === 2 ? (r === 0 ? -(ld - d) / 2 + 1 : (ld - d) / 2 - 1) : 0;
          addBld(cx, cz + off, w, d, lerpR(H, rnd()), false);
        }
    } else if (b.type === 'mosque') {
      const s = Math.min(W, D, 70) - 10;
      const cx = (X0 + X1) / 2, cz = (Z0 + Z1) / 2;
      blds.push({ x: cx, z: cz, w: s, d: s, h: 9, col: '#efe8da', glass: false, roof: -1 });
      obstacles.box(cx, cz, s / 2, s / 2, 0, 'solid', KH + 30);
      for (const [sx, sz] of [[-1, -1], [1, 1]]) obstacles.add(cx + (sx * s) / 2 + sx * 3, cz + (sz * s) / 2 + sz * 3, 2.2, 'solid', KH + 46);
    }
  }

  // ---- street furniture positions (obstacles now, meshes later)
  interface Furn { kind: 'lamp' | 'light' | 'palm' | 'planter' | 'car'; x: number; z: number; dir: number; h: number }
  const furn: Furn[] = [];
  const nearAvenue = (x: number, pad: number) => AV.some((ax) => Math.abs(x - ax) < hwAv(ax) + pad);
  const nearStreet = (z: number, pad: number) => ST.some((sz) => Math.abs(z - sz) < hwSt(sz) + pad);
  const inRound = (x: number, z: number, pad: number) => Math.hypot(x, z) < RB.outer + pad;
  // lamps along both sidewalks of every street and avenue
  for (const sz of ST)
    for (const side of [-1, 1]) {
      if (sz === SOUTH && side > 0) continue; // promenade side has its own lamps
      const z = sz + side * (hwSt(sz) + 0.8);
      for (let x = -half + 20; x < half - 20; x += 42) {
        if (nearAvenue(x, SW + 3) || inRound(x, z, SW + 4)) continue;
        furn.push({ kind: 'lamp', x, z, dir: side > 0 ? 0 : Math.PI, h: sz === 0 ? 10 : 8 });
      }
    }
  for (const ax of AV)
    for (const side of [-1, 1]) {
      const x = ax + side * (hwAv(ax) + 0.8);
      for (let z = -half + 20; z < SOUTH - 10; z += 42) {
        if (nearStreet(z, SW + 3) || inRound(x, z, SW + 4)) continue;
        furn.push({ kind: 'lamp', x, z, dir: side > 0 ? -Math.PI / 2 : Math.PI / 2, h: ax === 0 ? 10 : 8 });
      }
    }
  // boulevard median palms
  for (let x = -half + 10; x < half - 10; x += 14) {
    if (nearAvenue(x, 4) || inRound(x, 0, 4)) continue;
    furn.push({ kind: 'palm', x, z: 0, dir: 0, h: 7 + rnd() * 2.5 });
  }
  // traffic lights on intersection corners (not at the roundabout); facing the approaching traffic (right-hand)
  for (const ax of AV)
    for (const sz of ST) {
      if (ax === 0 && sz === 0) continue;
      const hx = hwAv(ax) + 0.9, hz = hwSt(sz) + 0.9;
      if (sz !== SOUTH) furn.push({ kind: 'light', x: ax + hx, z: sz + hz, dir: Math.PI, h: 0 }); // northbound, faces south (no avenue south of the corniche)
      furn.push({ kind: 'light', x: ax + hx, z: sz - hz, dir: Math.PI / 2, h: 0 }); // westbound, faces east
      furn.push({ kind: 'light', x: ax - hx, z: sz - hz, dir: 0, h: 0 }); // southbound, faces north
      furn.push({ kind: 'light', x: ax - hx, z: sz + hz, dir: -Math.PI / 2, h: 0 }); // eastbound, faces west
    }
  // roundabout island: ring of palms
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    furn.push({ kind: 'palm', x: Math.cos(a) * (RB.island - 3), z: Math.sin(a) * (RB.island - 3), dir: 0, h: 6 + rnd() * 2 });
  }
  // promenade: palms, lamps, planters
  for (let x = -half + 12; x < half - 12; x += 16) {
    furn.push({ kind: 'palm', x, z: PROM0 + 9, dir: 0, h: 6.5 + rnd() * 3 });
    if (Math.round(x / 16) % 2 === 0) furn.push({ kind: 'lamp', x: x + 8, z: CN.parapet - 2.5, dir: 0, h: 7 });
    else furn.push({ kind: 'planter', x: x + 8, z: PROM0 + 18, dir: 0, h: 0 });
  }
  // parks and parking lots
  for (const b of blocks) {
    const X0 = b.x0 + SW + 3, X1 = b.x1 - SW - 3, Z0 = b.z0 + SW + 3, Z1 = b.z1 - SW - 3;
    if (b.type === 'park') {
      for (let k = 0; k < 26; k++) {
        const x = X0 + rnd() * (X1 - X0), z = Z0 + rnd() * (Z1 - Z0);
        if (Math.abs(x - (X0 + X1) / 2) < 3 || Math.abs(z - (Z0 + Z1) / 2) < 3 || inRound(x, z, SW + 6)) continue;
        furn.push({ kind: 'palm', x, z, dir: 0, h: 5 + rnd() * 4 });
      }
    } else if (b.type === 'parking') {
      for (let z = Z0 + 4; z < Z1 - 4; z += 14)
        for (let x = X0 + 2; x < X1 - 2; x += 3) if (rnd() < 0.55 && !inRound(x, z, SW + 6)) furn.push({ kind: 'car', x, z, dir: rnd() < 0.5 ? 0 : Math.PI, h: 0 });
    }
  }
  for (const f of furn) {
    // lamp posts and traffic lights can be knocked over (drawn at the origin facing yaw 0, turned by -dir)
    if (f.kind === 'lamp') { const h = f.h; bk.add('lamp' + h, (b) => lamp(b, 0, 0, 0, h, 0, false), f.x, KH, f.z, -f.dir, obstacles, 0.18, KH + h, 'lamp'); }
    else if (f.kind === 'light') bk.add('light', (b) => trafficLight(b, 0, 0, 0, 0), f.x, KH, f.z, -f.dir, obstacles, 0.15, KH + 4.2, 'light');
    else if (f.kind === 'palm') obstacles.add(f.x, f.z, 0.35, 'tree', KH + f.h);
    else if (f.kind === 'planter') obstacles.add(f.x, f.z, 0.8, 'solid', KH + 0.55);
    else if (f.kind === 'car') obstacles.box(f.x, f.z, 0.9, 2.3, f.dir, 'solid', KH + 1.5);
  }
  // monument + sea wall parapet
  obstacles.add(0, 0, 4.6, 'solid', KH + 24);
  obstacles.wall(-half, CN.parapet + 0.3, half, CN.parapet + 0.3, 0.45, 'solid', KH + 0.95);

  const spawns: MapSpawn[] = C.spawns.map((sp) => ({ id: sp.id, name: sp.name, name_ar: sp.name_ar, x: sp.x, z: sp.z, heading: sp.heading }));

  const build = () => {
    const g = new THREE.Group();
    g.name = 'map:city';
    const grain = grainTexture(seed, 0.74);
    const matRoad = objMaterial({ vertexColors: true, map: grain, receiveShadow: true });
    const matOver = objMaterial({ vertexColors: true, map: grain, receiveShadow: true });
    matOver.polygonOffset = true;
    matOver.polygonOffsetFactor = -1;
    matOver.polygonOffsetUnits = -2;
    const matProp = objMaterial({ vertexColors: true, receiveShadow: true });
    const matFacade = objMaterial({ vertexColors: true, map: facadeTexture(), receiveShadow: true });
    const matGlass = objMaterial({ vertexColors: true, map: facadeTexture(), receiveShadow: true, gloss: 0.5 });
    const matSea = objMaterial({ color: '#2d6a80', gloss: 0.85, receiveShadow: false });

    // road plane (y = 0) under the whole city, cut into tiles for culling
    const roads = new Chunked(220);
    for (let x = -edge; x < edge; x += 110)
      for (let z = -edge; z < PROM0; z += 110) {
        const x1 = Math.min(x + 110, edge), z1 = Math.min(z + 110, PROM0 + 0.5);
        roads.at(x, z).quad([x, 0, z], [x, 0, z1], [x1, 0, z1], [x1, 0, z], SURF.asphalt.color, [x / 4, z / 4], [x / 4, z1 / 4], [x1 / 4, z1 / 4], [x1 / 4, z / 4]);
      }
    for (const m of roads.meshes(matRoad, false)) g.add(m);

    // raised blocks: kerb + sidewalk slab with the interior surface on top
    const slabs = new Chunked(220);
    const over = new Chunked(220);
    const KERB = '#bdb7ac', WALK = SURF.pavers.color;
    for (const b of blocks) {
      const pts = blockOutline(b.x0, b.x1, b.z0, b.z1, RB.outer);
      slab(slabs.at((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2), pts, 0, KH, WALK, KERB);
      const X0 = b.x0 + SW, X1 = b.x1 - SW, Z0 = b.z0 + SW, Z1 = b.z1 - SW;
      if (X1 - X0 < 2 || Z1 - Z0 < 2) continue;
      const col = b.type === 'park' ? '#5b7f30' : b.type === 'parking' ? '#4a4b4e' : b.type === 'mosque' ? '#e6dccb' : '#cfc3ad';
      const ipts = blockOutline(X0, X1, Z0, Z1, RB.outer + SW);
      flatPoly(over.at((X0 + X1) / 2, (Z0 + Z1) / 2), ipts, KH + 0.002, col);
      if (b.type === 'park') {
        // cross paths
        const cx = (X0 + X1) / 2, cz = (Z0 + Z1) / 2;
        flatRect(over.at(cx, cz), X0, X1, cz - 1.6, cz + 1.6, KH + 0.004, WALK);
        flatRect(over.at(cx, cz), cx - 1.6, cx + 1.6, Z0, Z1, KH + 0.004, WALK);
      }
      if (b.type === 'parking') for (let z = Z0 + 4; z < Z1 - 4; z += 14) for (let x = X0 + 0.5; x < X1 - 2; x += 3) flatRect(over.at(x, z), x, x + 0.12, z - 2.6, z + 2.6, KH + 0.004, '#e9e9e4');
    }
    // medians, roundabout island, promenade, sea wall
    // the medians stop at the roundabout ring (|x| or |z| < outer radius on the centre lines)
    const minusRing = (a: number, b: number): [number, number][] => [[a, Math.min(b, -RB.outer)], [Math.max(a, RB.outer), b]].filter(([p, q]) => q > p) as [number, number][];
    for (let i = 0; i <= AV.length; i++)
      for (const [p, q] of minusRing(xs[i][0], xs[i][1])) slab(slabs.at((p + q) / 2, 0), rect(p, q, -G.boulevardMedian / 2, G.boulevardMedian / 2), 0, KH, '#5b7f30', KERB);
    for (let j = 0; j < ST.length; j++)
      for (const [p, q] of minusRing(zs[j][0], zs[j][1])) slab(slabs.at(0, (p + q) / 2), rect(-G.avenueMedian / 2, G.avenueMedian / 2, p, q), 0, KH, '#c8c2b6', KERB);
    {
      const b = slabs.at(0, 0);
      b.prism(0, 0, 0, RB.island, RB.island, KH, 40, KERB, false);
      const disc = Array.from({ length: 40 }, (_, k): [number, number] => [Math.cos((-k / 40) * Math.PI * 2) * RB.island, Math.sin((-k / 40) * Math.PI * 2) * RB.island]);
      flatPoly(b, disc, KH, '#5b7f30');
      // monument: stone plinth, fluted shaft, dome and finial (an incense-burner silhouette)
      b.prism(0, KH, 0, 4.6, 4.2, 3, 8, '#d9ccb0');
      b.prism(0, KH + 3, 0, 2.6, 2.0, 12, 12, '#efe6d2');
      b.prism(0, KH + 15, 0, 3.2, 3.2, 1.2, 12, '#cdb487');
      b.geo(new THREE.SphereGeometry(3, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), rotY(0, 0, KH + 16.2, 0), '#d8c49a');
      b.prism(0, KH + 19, 0, 0.35, 0.05, 5, 6, '#b89555');
    }
    {
      const p = rect(-edge, edge, PROM0, CN.parapet);
      slab(slabs.at(0, (PROM0 + CN.parapet) / 2), p, 0, KH, '#d7c7a6', KERB);
      for (let x = -edge; x < edge; x += 40) {
        const b = slabs.at(x + 20, CN.parapet);
        b.box(x + 20, KH - 0.2, CN.parapet + 0.3, 40, 1.15, 0.6, 0, '#e6dccb', { top: '#d2c6b0' });
        // sea wall face down to the beach
        b.quad([x, -3, CN.parapet + 0.6], [x + 40, -3, CN.parapet + 0.6], [x + 40, KH, CN.parapet + 0.6], [x, KH, CN.parapet + 0.6], '#bfb39b');
      }
      // beach strip (sloping sand) and the sea
      const beach = new Batch();
      for (let x = -edge; x < edge; x += 20)
        for (let z = CN.parapet + 0.6; z < CN.beachTo + 60; z += 10) {
          const h0 = ground.heightAt(x, z), h1 = ground.heightAt(x, z + 10);
          beach.quad([x, h0, z], [x, h1, z + 10], [x + 20, h1, z + 10], [x + 20, h0, z], '#e0c492');
        }
      const bm = new THREE.Mesh(beach.build(), matProp);
      bm.userData.noShadow = true;
      g.add(bm);
      const sea = new THREE.Mesh(new THREE.PlaneGeometry(16000, 8000).rotateX(-Math.PI / 2), matSea);
      sea.position.set(0, CN.seaLevel, CN.parapet + 4000 + 25);
      sea.userData.noShadow = true;
      g.add(sea);
    }
    for (const m of [...slabs.meshes(matProp, false), ...over.meshes(matOver, false)]) g.add(m);

    // lane markings, stop lines, zebra crossings
    const marks = new Chunked(220);
    const Y = 0.004;
    const W = '#efeee8', YL = '#e2b93b';
    const runX = (sz: number, f: (x0: number, x1: number) => void) => {
      // street segments between avenues (and the roundabout)
      const cuts = AV.map((ax) => [ax - hwAv(ax) - 3, ax + hwAv(ax) + 3]);
      let x = -edge;
      for (const [a, b] of cuts) {
        let p = x, q = a;
        if (sz === 0) {
          if (p < RB.outer + 3 && q > -RB.outer - 3) q = Math.min(q, -RB.outer - 3);
        }
        if (q > p) f(p, q);
        x = b;
        if (sz === 0 && x < RB.outer + 3 && x > -RB.outer - 3) x = RB.outer + 3;
      }
      if (edge > x) f(x, edge);
    };
    const runZ = (ax: number, f: (z0: number, z1: number) => void) => {
      const cuts = ST.map((sz) => [sz - hwSt(sz) - 3, sz + hwSt(sz) + 3]);
      let z = -edge;
      for (const [a, b] of cuts) {
        let q = a;
        if (ax === 0 && z < RB.outer + 3 && q > -RB.outer - 3) q = Math.min(q, -RB.outer - 3);
        if (q > z) f(z, q);
        z = b;
        if (ax === 0 && z < RB.outer + 3 && z > -RB.outer - 3) z = RB.outer + 3;
        if (z > SOUTH) return;
      }
    };
    const dashX = (z: number, x0: number, x1: number, w = 0.15) => {
      for (let x = x0 + 2; x < x1 - 3; x += 9) flatRect(marks.at(x, z), x, x + 3, z - w / 2, z + w / 2, Y, W);
    };
    const dashZ = (x: number, z0: number, z1: number, w = 0.15) => {
      for (let z = z0 + 2; z < z1 - 3; z += 9) flatRect(marks.at(x, z), x - w / 2, x + w / 2, z, z + 3, Y, W);
    };
    for (const sz of ST)
      runX(sz, (x0, x1) => {
        if (sz === 0) {
          for (const sg of [-1, 1]) {
            flatRect(marks.at(x0, sz), x0, x1, sz + sg * (G.boulevardMedian / 2 + 0.15) - 0.07, sz + sg * (G.boulevardMedian / 2 + 0.15) + 0.07, Y, YL);
            dashX(sz + sg * (G.boulevardMedian / 2 + G.lane), x0, x1);
            dashX(sz + sg * (G.boulevardMedian / 2 + 2 * G.lane), x0, x1);
          }
        } else {
          flatRect(marks.at(x0, sz), x0, x1, sz - 0.25, sz - 0.1, Y, YL);
          flatRect(marks.at(x0, sz), x0, x1, sz + 0.1, sz + 0.25, Y, YL);
          dashX(sz - G.lane, x0, x1);
          dashX(sz + G.lane, x0, x1);
        }
      });
    for (const ax of AV)
      runZ(ax, (z0, z1) => {
        if (ax === 0) {
          for (const sg of [-1, 1]) {
            flatRect(marks.at(ax, z0), ax + sg * (G.avenueMedian / 2 + 0.15) - 0.07, ax + sg * (G.avenueMedian / 2 + 0.15) + 0.07, z0, z1, Y, YL);
            dashZ(ax + sg * (G.avenueMedian / 2 + G.lane), z0, z1);
          }
        } else {
          flatRect(marks.at(ax, z0), ax - 0.25, ax - 0.1, z0, z1, Y, YL);
          flatRect(marks.at(ax, z0), ax + 0.1, ax + 0.25, z0, z1, Y, YL);
          dashZ(ax - G.lane, z0, z1);
          dashZ(ax + G.lane, z0, z1);
        }
      });
    // zebra crossings + stop lines on every intersection approach (not the roundabout legs)
    for (const ax of AV)
      for (const sz of ST) {
        if (ax === 0 && sz === 0) continue;
        const hA = hwAv(ax), hS = hwSt(sz);
        for (const sg of [-1, 1]) {
          // crossing over the street, west/east of the avenue
          const xc = ax + sg * (hA + 2.2);
          for (let z = sz - hS + 0.6; z < sz + hS - 0.6; z += 1.1) flatRect(marks.at(xc, z), xc - 1.5, xc + 1.5, z, z + 0.55, Y, W);
          const xs2 = ax + sg * (hA + 4.4);
          const zr = sg < 0 ? [sz, sz + hS - 0.3] : [sz - hS + 0.3, sz]; // approach lanes (right-hand)
          flatRect(marks.at(xs2, sz), xs2 - 0.2, xs2 + 0.2, zr[0], zr[1], Y, W);
          if (sz === SOUTH && sg > 0) continue;
          // crossing over the avenue, north/south of the street
          const zc = sz + sg * (hS + 2.2);
          for (let x = ax - hA + 0.6; x < ax + hA - 0.6; x += 1.1) flatRect(marks.at(x, zc), x, x + 0.55, zc - 1.5, zc + 1.5, Y, W);
          const zs2 = sz + sg * (hS + 4.4);
          const xr = sg < 0 ? [ax - hA + 0.3, ax] : [ax, ax + hA - 0.3];
          flatRect(marks.at(ax, zs2), xr[0], xr[1], zs2 - 0.2, zs2 + 0.2, Y, W);
        }
      }
    for (const m of marks.meshes(matOver, false)) g.add(m);

    // buildings
    const fac = new Chunked(220);
    const glass = new Chunked(220);
    const props = new Chunked(220);
    for (const bd of blds) {
      if (bd.roof === -1) {
        // grand mosque: prayer hall, drum + main dome, four small domes, two minarets
        const b = props.at(bd.x, bd.z);
        b.box(bd.x, KH, bd.z, bd.w, bd.h, bd.d, 0, bd.col, { top: '#e2d9c6' });
        b.prism(bd.x, KH + bd.h, bd.z, 11, 11, 4, 20, '#e8dfcc');
        b.geo(new THREE.SphereGeometry(11, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), rotY(0, bd.x, KH + bd.h + 4, bd.z), '#d6c08e');
        b.prism(bd.x, KH + bd.h + 15, bd.z, 0.3, 0.05, 4, 6, '#b89555');
        for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.geo(new THREE.SphereGeometry(4, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), rotY(0, bd.x + sx * bd.w * 0.3, KH + bd.h, bd.z + sz * bd.d * 0.3), '#e9e1cf');
        for (const [sx, sz] of [[-1, -1], [1, 1]]) {
          const mx = bd.x + (sx * bd.w) / 2 + sx * 3, mz = bd.z + (sz * bd.d) / 2 + sz * 3;
          b.prism(mx, KH, mz, 2.2, 1.8, 38, 8, '#f1eadb');
          b.prism(mx, KH + 30, mz, 2.6, 2.6, 1.2, 8, '#d9ccb0');
          b.prism(mx, KH + 38, mz, 1.8, 0, 6, 8, '#cdb487');
        }
        continue;
      }
      const tgt = bd.glass ? glass : fac;
      tgt.at(bd.x, bd.z).box(bd.x, KH, bd.z, bd.w, bd.h, bd.d, 0, bd.col, { uv: [4, 3.5], top: '#d9d2c4' });
      const b = props.at(bd.x, bd.z);
      // roof parapet + tanks / AC units / a setback crown on towers
      b.box(bd.x - bd.w / 2 + 0.15, KH + bd.h, bd.z, 0.3, 0.9, bd.d, 0, bd.col);
      b.box(bd.x + bd.w / 2 - 0.15, KH + bd.h, bd.z, 0.3, 0.9, bd.d, 0, bd.col);
      b.box(bd.x, KH + bd.h, bd.z + bd.d / 2 - 0.15, bd.w, 0.9, 0.3, 0, bd.col);
      b.box(bd.x, KH + bd.h, bd.z - bd.d / 2 + 0.15, bd.w, 0.9, 0.3, 0, bd.col);
      if (bd.h > 22) b.box(bd.x, KH + bd.h, bd.z, bd.w * 0.55, 4.5, bd.d * 0.55, 0, bd.col, { top: '#c9c2b4' });
      for (let k = 0; k <= bd.roof; k++) {
        const tx = bd.x + (k - 1) * Math.min(4, bd.w / 4), tz = bd.z + bd.d * 0.25;
        b.prism(tx, KH + bd.h, tz, 0.9, 0.9, 1.6, 8, '#f4f4f2');
      }
    }
    // street furniture
    const rf = mulberry32(seed + 1);
    for (const f of furn) {
      const b = props.at(f.x, f.z);
      if (f.kind === 'palm') palm(b, f.x, KH, f.z, f.h, rf);
      else if (f.kind === 'planter') planter(b, f.x, KH, f.z, 0);
      else if (f.kind === 'car') parkedCar(b, f.x, KH, f.z, f.dir, rf);
    }
    for (const m of fac.meshes(matFacade)) g.add(m);
    for (const m of glass.meshes(matGlass)) g.add(m);
    for (const m of props.meshes(matProp)) g.add(m);
    for (const m of bk.build(matProp)) g.add(m);
    // mountains behind the city (sea side stays open: the ring dips below the water there)
    const ring = horizonRing(edge, (x, z) => (z > CN.parapet - 50 ? CN.seaLevel - 320 : 0), '#8b6e55', seed, 260);
    ring.material = matProp;
    g.add(ring);
    return { group: g, update: () => {} };
  };

  return { id: 'city', half, bounds: C.bounds, ground, obstacles, breakables: bk, spawns, paths: [], build };
}

// ---------------------------------------------------------------- flat geometry helpers (y-up, x/z plan)
type P2 = [number, number];
const rect = (x0: number, x1: number, z0: number, z1: number): P2[] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];

/** block rectangle with any corner inside the roundabout disc (radius r at the origin) replaced by an arc */
function blockOutline(x0: number, x1: number, z0: number, z1: number, r: number): P2[] {
  const corners = rect(x0, x1, z0, z1);
  const out: P2[] = [];
  for (let k = 0; k < 4; k++) {
    const c = corners[k];
    if (Math.hypot(c[0], c[1]) >= r) {
      out.push(c);
      continue;
    }
    // the corner nearest the origin: walk the arc between where the two edges leave the disc
    const prev = corners[(k + 3) % 4], next = corners[(k + 1) % 4];
    const exitPt = (a: P2, b: P2): P2 => {
      // point on segment a->b at distance r from the origin (a inside, b outside)
      let lo = 0, hi = 1;
      for (let it = 0; it < 30; it++) {
        const m = (lo + hi) / 2;
        const x = a[0] + (b[0] - a[0]) * m, z = a[1] + (b[1] - a[1]) * m;
        if (Math.hypot(x, z) < r) lo = m;
        else hi = m;
      }
      return [a[0] + (b[0] - a[0]) * hi, a[1] + (b[1] - a[1]) * hi];
    };
    const p = exitPt(c, prev), q = exitPt(c, next);
    const a0 = Math.atan2(p[1], p[0]), a1 = Math.atan2(q[1], q[0]);
    // go the short way round
    let d = a1 - a0;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    const n = 10;
    for (let i = 0; i <= n; i++) {
      const a = a0 + (d * i) / n;
      out.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
  }
  return out;
}

function upTri(b: Batch, a: [number, number, number], c: [number, number, number], d: [number, number, number], col: THREE.ColorRepresentation): void {
  const ny = (c[2] - a[2]) * (d[0] - a[0]) - (c[0] - a[0]) * (d[2] - a[2]);
  if (ny >= 0) b.tri(a, c, d, col, [a[0] / 4, a[2] / 4], [c[0] / 4, c[2] / 4], [d[0] / 4, d[2] / 4]);
  else b.tri(a, d, c, col, [a[0] / 4, a[2] / 4], [d[0] / 4, d[2] / 4], [c[0] / 4, c[2] / 4]);
}

function flatPoly(b: Batch, pts: P2[], y: number, col: THREE.ColorRepresentation): void {
  const v2 = pts.map((p) => new THREE.Vector2(p[0], p[1]));
  const tris = THREE.ShapeUtils.triangulateShape(v2, []);
  for (const [i, j, k] of tris) upTri(b, [pts[i][0], y, pts[i][1]], [pts[j][0], y, pts[j][1]], [pts[k][0], y, pts[k][1]], col);
}

function flatRect(b: Batch, x0: number, x1: number, z0: number, z1: number, y: number, col: THREE.ColorRepresentation): void {
  b.quad([x0, y, z0], [x0, y, z1], [x1, y, z1], [x1, y, z0], col, [x0 / 4, z0 / 4], [x0 / 4, z1 / 4], [x1 / 4, z1 / 4], [x1 / 4, z0 / 4]);
}

/** extruded flat polygon: top at y1, vertical sides down to y0 */
function slab(b: Batch, pts: P2[], y0: number, y1: number, top: THREE.ColorRepresentation, side: THREE.ColorRepresentation): void {
  flatPoly(b, pts, y1, top);
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    area += p[0] * q[1] - q[0] * p[1];
  }
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    const pb: [number, number, number] = [p[0], y0, p[1]], qb: [number, number, number] = [q[0], y0, q[1]];
    const pt: [number, number, number] = [p[0], y1, p[1]], qt: [number, number, number] = [q[0], y1, q[1]];
    if (area > 0) b.quad(qb, pb, pt, qt, side);
    else b.quad(pb, qb, qt, pt, side);
  }
}
