// Instanced vegetation (streamed around the camera) and static settlement props (buildings, camps, shelters, poles).
import * as THREE from 'three';
import { objMaterial } from '../gfx/objMaterial';
import { hash2, mulberry32 } from '../core/rng';
import { TerrainData } from './terrainData';
import { RoadNet } from './roadNet';
import { OsmData } from './assets';
import { placeAround, Placed, PropRule } from './placement';
import * as meshes from './propMeshes';
import world from '../config/world.json';
import { Quality } from '../gfx/quality';
import type { Obstacle, ObstacleSource } from '../vehicle/vehicleSim';
import { villageGeometry, villageSize, VillageModel } from './village';

const OBS_CELL = 48;
/** U10: side of the square cells the static village instances are grouped in (m) */
const STATIC_CELL = 1500;

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpS = new THREE.Vector3();
const tmpP = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

interface Layer {
  rule: PropRule & { fade: number[] };
  mesh: THREE.InstancedMesh;
  range: number;
  seed: number;
  cx: number;
  cz: number;
  placed: Placed[];
  max: number;
}

function setInst(mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, rot: number, sx: number, sy = sx, sz = sx): void {
  tmpQ.setFromAxisAngle(UP, rot);
  tmpM.compose(tmpP.set(x, y, z), tmpQ, tmpS.set(sx, sy, sz));
  mesh.setMatrixAt(i, tmpM);
}

export class Props implements ObstacleSource {
  readonly group = new THREE.Group();
  private layers: Layer[] = [];
  private density = 1;
  stats = { ghaf: 0, shrub: 0, tuft: 0, buildings: 0, huts: 0, shelters: 0, poles: 0, lights: 0 };
  /** where the village landmarks went (debug / tests / missions) */
  landmarks: { kind: VillageModel; x: number; z: number }[] = [];
  /** Camp centres (used by missions). */
  camps: { x: number; z: number; name: string }[] = [];
  /** Solid obstacles for vehicle collision: centre + radius. */
  obstacles: Obstacle[] = [];
  private obsGrid = new Map<number, Obstacle[]>();
  private obsGridN = 0;
  private query = 0;
  /** U10: static instanced cells (village pack) and the distance they are drawn to */
  private cells: { mesh: THREE.InstancedMesh; x: number; z: number; r: number; far: boolean }[] = [];
  private buildingRange = 1e9;

  constructor(readonly t: TerrainData, readonly roads: RoadNet, osm: OsmData, q: Quality, readonly seed = world.seed) {
    const P = world.props;
    const mk = (geo: THREE.BufferGeometry, rule: any, max: number, sway: number, seedOff: number) => {
      const mesh = new THREE.InstancedMesh(geo, objMaterial({ vertexColors: true, sway, fade: [0, 0] }), max);
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      this.group.add(mesh);
      const l: Layer = { rule, mesh, range: 0, seed: seed + seedOff, cx: 1e9, cz: 1e9, placed: [], max };
      this.layers.push(l);
      return l;
    };
    mk(meshes.ghafTree(), P.ghaf, 4000, 0.25, 100);
    mk(meshes.shrub(), P.shrub, 6000, 0.6, 200);
    mk(meshes.tuft(), P.tuft, 8000, 1.5, 300);
    this.setQuality(q);
    this.buildStatic(osm);
  }

  setQuality(q: Quality): void {
    this.density = q.propDensity;
    this.buildingRange = q.buildingRange;
    const ranges = [q.treeRange, q.shrubRange, q.shrubRange * world.props.tuft.rangeOfShrub];
    this.layers.forEach((l, i) => {
      l.range = ranges[i];
      l.cx = 1e9; // force rebuild
      const f = l.rule.fade;
      (l.mesh.material as THREE.ShaderMaterial).uniforms.uFade.value.set(l.range * f[0], l.range * f[1]);
    });
  }

  /** Re-place a layer when the camera moved far enough from its last centre. */
  update(cam: THREE.Vector3): void {
    for (const c of this.cells) if (!c.far) c.mesh.visible = Math.hypot(cam.x - c.x, cam.z - c.z) - c.r < this.buildingRange;
    for (const l of this.layers) {
      const moved = Math.hypot(cam.x - l.cx, cam.z - l.cz);
      if (moved < l.range * 0.12) continue;
      l.cx = cam.x;
      l.cz = cam.z;
      placeAround(this.t, this.roads, l.rule, l.seed, cam.x, cam.z, l.range, this.density, l.placed);
      const n = Math.min(l.placed.length, l.max);
      for (let i = 0; i < n; i++) {
        const p = l.placed[i];
        setInst(l.mesh, i, p.x, p.y - 0.15 * p.s, p.z, p.rot, p.s);
      }
      l.mesh.count = n;
      l.mesh.instanceMatrix.needsUpdate = true;
    }
    this.stats.ghaf = this.layers[0].mesh.count;
    this.stats.shrub = this.layers[1].mesh.count;
    this.stats.tuft = this.layers[2].mesh.count;
  }

  /** ObstacleSource for VehicleSim: static obstacles from a hashed grid plus the streamed ghaf trees. */
  near(x: number, z: number, r: number, out: Obstacle[]): void {
    if (this.obsGridN !== this.obstacles.length) this.rebuildObsGrid();
    this.query++;
    const c0 = Math.floor((x - r - 10) / OBS_CELL), c1 = Math.floor((x + r + 10) / OBS_CELL);
    const r0 = Math.floor((z - r - 10) / OBS_CELL), r1 = Math.floor((z + r + 10) / OBS_CELL);
    for (let cz = r0; cz <= r1; cz++)
      for (let cx = c0; cx <= c1; cx++) {
        const l = this.obsGrid.get(cz * 100003 + cx);
        if (l)
          for (const o of l) {
            const st = o as Obstacle & { q?: number };
            if (st.q === this.query) continue; // filed in several cells: report once
            st.q = this.query;
            if (Math.abs(o.x - x) < r + o.r && Math.abs(o.z - z) < r + o.r) out.push(o);
          }
      }
    const l = this.layers[0];
    for (const p of l.placed) if (Math.abs(p.x - x) < r && Math.abs(p.z - z) < r) out.push({ x: p.x, z: p.z, r: 0.35 * p.s, hard: 'tree' });
  }

  private rebuildObsGrid(): void {
    this.obsGrid.clear();
    for (const o of this.obstacles) {
      // an obstacle is filed in every cell its circle touches
      for (let cz = Math.floor((o.z - o.r) / OBS_CELL); cz <= Math.floor((o.z + o.r) / OBS_CELL); cz++)
        for (let cx = Math.floor((o.x - o.r) / OBS_CELL); cx <= Math.floor((o.x + o.r) / OBS_CELL); cx++) {
          const k = cz * 100003 + cx;
          let l = this.obsGrid.get(k);
          if (!l) this.obsGrid.set(k, (l = []));
          l.push(o);
        }
    }
    this.obsGridN = this.obstacles.length;
  }

  /** Trees near a point (vehicle collision). */
  treesNear(x: number, z: number, r: number, out: { x: number; z: number; r: number }[]): void {
    const l = this.layers[0];
    for (const p of l.placed) if (Math.abs(p.x - x) < r && Math.abs(p.z - z) < r) out.push({ x: p.x, z: p.z, r: 0.4 * p.s });
  }

  private ground(x: number, z: number): number {
    // lowest of a few samples, so footprints sit into slopes instead of floating
    const t = this.t;
    return Math.min(t.heightAt(x, z), t.heightAt(x + 2, z + 2), t.heightAt(x - 2, z - 2), t.heightAt(x + 2, z - 2), t.heightAt(x - 2, z + 2));
  }

  private buildStatic(osm: OsmData): void {
    const P = world.props;
    const rnd = mulberry32(this.seed + 900);
    // Buildings: OSM centroids plus procedural houses lining residential streets.
    // ASSUMPTION: OSM maps only 90 of the town's buildings and no footprints; sizes come from config ranges and
    // streets get one house per `street.spacing_m` per side (skipped at random) so Al Mintarib reads as a town.
    const B = P.building as any;
    const houses: number[][] = osm.buildings.map((b) => [b[0], b[1], rnd() * Math.PI]);
    for (const r of osm.roads) {
      if (r.c !== 'residential') continue;
      let acc = 0;
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const ax = r.p[i], az = r.p[i + 1], bx = r.p[i + 2], bz = r.p[i + 3];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 1e-3) continue;
        const ux = (bx - ax) / len, uz = (bz - az) / len;
        for (let s = B.street.spacing_m - acc; s <= len; s += B.street.spacing_m) {
          for (const side of [-1, 1]) {
            const x = ax + ux * s - uz * B.street.offset_m * side;
            const z = az + uz * s + ux * B.street.offset_m * side;
            if (hash2(Math.round(x), Math.round(z), this.seed) < B.street.skip) continue;
            if (this.roads.distance(x, z) < B.street.offset_m - 4) continue; // would sit on another street
            houses.push([x, z, Math.atan2(ux, uz)]);
          }
        }
        acc = (acc + len) % B.street.spacing_m;
        if (houses.length >= B.street.max) break;
      }
    }
    // U9: the old box houses are replaced by the village pack (src/world/village.ts)
    const V = P.village;
    // U10: each model is split into square cells (one instanced draw per cell) so frustum culling works and cells
    // beyond the quality preset building range are hidden; before, all ~6k houses were drawn every frame (~700k tris).
    const inst = (name: VillageModel, list: number[][], fade?: [number, number], far = false) => {
      const geo = villageGeometry(name);
      const mat = objMaterial({ vertexColors: true, receiveShadow: true, fade, side: THREE.DoubleSide });
      const byCell = new Map<number, number[][]>();
      for (const b of list) {
        const k = Math.floor(b[1] / STATIC_CELL) * 1000 + Math.floor(b[0] / STATIC_CELL);
        let c = byCell.get(k);
        if (!c) byCell.set(k, (c = []));
        c.push(b);
      }
      for (const cl of byCell.values()) {
        const m = new THREE.InstancedMesh(geo, mat, cl.length);
        cl.forEach((b, i) => setInst(m, i, b[0], b[3] ?? this.ground(b[0], b[1]), b[1], b[2], b[4] ?? 1));
        m.computeBoundingSphere();
        if (fade) m.frustumCulled = false;
        this.group.add(m);
        const bs = m.boundingSphere!;
        this.cells.push({ mesh: m, x: bs.center.x, z: bs.center.z, r: bs.radius, far: far || !!fade });
      }
    };
    /** collision circles for a rectangle footprint (local half sizes hx, hz, local centre offset cz) */
    const footprint = (x: number, z: number, rot: number, hx: number, hz: number, s: number, cz = 0, hard?: Obstacle['hard']) => {
      const long = Math.max(hx, hz), short = Math.min(hx, hz);
      const n = Math.max(1, Math.round(long / short));
      const ax = hx >= hz ? 1 : 0;
      for (let i = 0; i < n; i++) {
        const t = n === 1 ? 0 : (i / (n - 1) - 0.5) * 2 * (long - short);
        const lx = ax ? t : 0, lz = (ax ? 0 : t) + cz;
        this.obstacles.push({ x: x + (lx * Math.cos(rot) + lz * Math.sin(rot)) * s, z: z + (-lx * Math.sin(rot) + lz * Math.cos(rot)) * s, r: short * s * 1.02, hard });
      }
    };
    // town centre = mean of the OSM buildings (Al Mintarib)
    let tcx = 0, tcz = 0;
    for (const b of osm.buildings) { tcx += b[0]; tcz += b[1]; }
    tcx /= Math.max(1, osm.buildings.length);
    tcz /= Math.max(1, osm.buildings.length);
    const byCentre = houses.map((h, i) => [Math.hypot(h[0] - tcx, h[1] - tcz), i]).sort((a, b) => a[0] - b[0]);
    const mosqueIdx = new Set<number>();
    for (let k = 0; k < V.mosques && byCentre.length; k++) mosqueIdx.add(byCentre[Math.min(byCentre.length - 1, Math.floor((k / V.mosques) * byCentre.length * 0.5))][1]);
    const mud: number[][] = [], towers: number[][] = [], mosques: number[][] = [];
    const sh = villageSize('heritage_mud_house'), st = villageSize('heritage_mud_watchtower'), sm0 = villageSize('arabian_desert_mosque');
    houses.forEach((b, i) => {
      const y = this.ground(b[0], b[1]);
      if (mosqueIdx.has(i)) {
        mosques.push([b[0], b[1], b[2], y, 1]);
        footprint(b[0], b[1], b[2], sm0.hx, sm0.hz, 1);
        this.landmarks.push({ kind: 'arabian_desert_mosque', x: b[0], z: b[1] });
      } else if (hash2(Math.round(b[0]), Math.round(b[1]), this.seed + 77) < V.towerFrac) {
        const s = V.houseScale[0] + rnd() * (V.houseScale[1] - V.houseScale[0]);
        towers.push([b[0], b[1], b[2], y, s]);
        this.obstacles.push({ x: b[0], z: b[1], r: st.hx * s });
      } else {
        const s = V.houseScale[0] + rnd() * (V.houseScale[1] - V.houseScale[0]);
        mud.push([b[0], b[1], b[2], y, s]);
        footprint(b[0], b[1], b[2], sh.hx, sh.hz, s);
      }
    });
    inst('heritage_mud_house', mud);
    inst('heritage_mud_watchtower', towers);
    inst('arabian_desert_mosque', mosques);
    this.stats.buildings = houses.length;

    // gas station beside the main road nearest the town centre
    let best = { d: 1e9, x: 0, z: 0, rot: 0, ux: 1, uz: 0 };
    for (const r of osm.roads) {
      if (r.c !== 'primary' && r.c !== 'motorway' && r.c !== 'secondary') continue;
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const ax = r.p[i], az = r.p[i + 1], bx = r.p[i + 2], bz = r.p[i + 3];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 1e-3) continue;
        const d = Math.hypot((ax + bx) / 2 - tcx, (az + bz) / 2 - tcz);
        if (d < best.d) best = { d, x: (ax + bx) / 2, z: (az + bz) / 2, rot: Math.atan2(bx - ax, bz - az), ux: (bx - ax) / len, uz: (bz - az) / len };
      }
    }
    if (best.d < 1e8) {
      const sg = villageSize('desert_gas_station');
      const off = sg.hz + 9;
      const gx = best.x - best.uz * off, gz = best.z + best.ux * off;
      const rot = best.rot + Math.PI / 2;
      inst('desert_gas_station', [[gx, gz, rot]]);
      footprint(gx, gz, rot, sg.hx * 0.85, sg.hz * 0.85, 1);
      this.landmarks.push({ kind: 'desert_gas_station', x: gx, z: gz });
    }

    // solar street lights along the residential streets (opposite side to nothing: the houses sit further out)
    const lights: number[][] = [];
    for (const r of osm.roads) {
      if (r.c !== 'residential' || lights.length >= V.lightMax) continue;
      let acc = V.lightSpacing_m * 0.5;
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const ax = r.p[i], az = r.p[i + 1], bx = r.p[i + 2], bz = r.p[i + 3];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 1e-3) continue;
        const ux = (bx - ax) / len, uz = (bz - az) / len;
        for (let s = V.lightSpacing_m - acc; s <= len; s += V.lightSpacing_m) {
          const x = ax + ux * s - uz * V.lightOffset_m, z = az + uz * s + ux * V.lightOffset_m;
          lights.push([x, z, Math.atan2(ux, uz) + Math.PI / 2, this.t.heightAt(x, z) - 0.3]);
          this.obstacles.push({ x, z, r: 0.22, hard: 'pole' });
        }
        acc = (acc + len) % V.lightSpacing_m;
      }
    }
    inst('desert_solar_streetlight', lights, [P.poles.fade_m * 0.4, P.poles.fade_m * 0.5]);
    this.stats.lights = lights.length;

    // telecom tower on the highest dune of the map
    let top = { h: -1e9, x: 0, z: 0 };
    const lim = this.t.half - 500;
    for (let z = -lim; z <= lim; z += V.towerSearchStep_m)
      for (let x = -lim; x <= lim; x += V.towerSearchStep_m) {
        const h = this.t.heightAt(x, z);
        if (h > top.h) top = { h, x, z };
      }
    // refine on a fine grid around the coarse maximum
    for (let z = top.z - V.towerSearchStep_m; z <= top.z + V.towerSearchStep_m; z += 10)
      for (let x = top.x - V.towerSearchStep_m; x <= top.x + V.towerSearchStep_m; x += 10) {
        const h = this.t.heightAt(x, z);
        if (h > top.h) top = { h, x, z };
      }
    inst('desert_telecom_tower', [[top.x, top.z, 0.4, this.ground(top.x, top.z)]], undefined, true);
    this.obstacles.push({ x: top.x, z: top.z, r: villageSize('desert_telecom_tower').hx, hard: 'pole' });
    this.landmarks.push({ kind: 'desert_telecom_tower', x: top.x, z: top.z });

    // camps: OSM camp sites + a few extra desert camps placed on interdune floors (ASSUMPTION: OSM camp list is incomplete)
    const sites = osm.pois.filter((p) => p.k === 'camp_site').map((p) => ({ x: p.x, z: p.z, name: p.n ?? 'Camp' }));
    const xr = mulberry32(this.seed + P.camp.extraCampsSeed);
    for (let tries = 0, added = 0; tries < 400 && added < P.camp.extraCamps; tries++) {
      const x = (xr() - 0.5) * this.t.half * 1.6;
      const z = (xr() - 0.5) * this.t.half * 1.6;
      if (this.t.slopeDegAt(x, z) < 4 && this.t.looseAt(x, z) < 0.3 && this.roads.distance(x, z) > 40) {
        sites.push({ x, z, name: `Desert camp ${added + 1}` });
        added++;
      }
    }
    this.camps = sites;
    // each camp: izbah tents (goat-hair tent + red majlis + fire) facing the centre
    const iz = villageSize('desert_camp_izbah');
    const izb = villageGeometry('desert_camp_izbah').boundingBox!;
    const izCz = (izb.min.z + izb.max.z) / 2;
    const tents: number[][] = [];
    sites.forEach((c, ci) => {
      for (let i = 0; i < V.izbahsPerCamp; i++) {
        const a = (i / V.izbahsPerCamp) * Math.PI * 2 + hash2(ci, i, 3) * 0.6;
        const x = c.x + Math.cos(a) * V.izbahRadius_m;
        const z = c.z + Math.sin(a) * V.izbahRadius_m;
        const rot = -a - Math.PI / 2;
        tents.push([x, z, rot, this.ground(x, z) - 0.1]);
        footprint(x, z, rot, iz.hx, (izb.max.z - izb.min.z) / 2, 1, izCz);
      }
    });
    inst('desert_camp_izbah', tents);
    this.stats.huts = tents.length;

    // shade shelters along sand tracks and power poles along main roads
    const shelters: number[][] = [];
    const poles: number[][] = [];
    const poleClasses = new Set(P.poles.roadClasses);
    for (const r of osm.roads) {
      const isTrack = r.c === 'track';
      const isPole = poleClasses.has(r.c);
      if (!isTrack && !isPole) continue;
      const every = isTrack ? P.shelterAlongTracks_m : P.poles.spacing_m;
      let acc = isTrack ? every * 0.5 : 0;
      for (let i = 0; i + 3 < r.p.length; i += 2) {
        const ax = r.p[i], az = r.p[i + 1], bx = r.p[i + 2], bz = r.p[i + 3];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 1e-3) continue;
        const ux = (bx - ax) / len, uz = (bz - az) / len;
        let s = every - acc;
        while (s <= len) {
          const off = isTrack ? 7 : P.poles.offset_m;
          const x = ax + ux * s - uz * off;
          const z = az + uz * s + ux * off;
          (isTrack ? shelters : poles).push([x, z, Math.atan2(ux, uz)]);
          s += every;
        }
        acc = (acc + len) % every;
      }
    }
    const sm = new THREE.InstancedMesh(meshes.shelter(), objMaterial({ vertexColors: true }), Math.max(shelters.length, 1));
    shelters.forEach((p, i) => {
      setInst(sm, i, p[0], this.ground(p[0], p[1]), p[1], p[2], 1);
      this.obstacles.push({ x: p[0], z: p[1], r: 2.2 });
    });
    sm.count = shelters.length;
    sm.computeBoundingSphere();
    const pm = new THREE.InstancedMesh(meshes.powerPole(), objMaterial({ vertexColors: true, fade: [P.poles.fade_m * 0.8, P.poles.fade_m] }), Math.max(poles.length, 1));
    poles.forEach((p, i) => {
      setInst(pm, i, p[0], this.t.heightAt(p[0], p[1]) - 0.5, p[1], p[2], 1);
      this.obstacles.push({ x: p[0], z: p[1], r: 0.3, hard: 'pole' });
    });
    pm.count = poles.length;
    pm.frustumCulled = false;
    this.group.add(sm, pm);
    this.stats.shelters = shelters.length;
    this.stats.poles = poles.length;
  }
}
