// Hand-made maps (src/world/maps): they build in Node, the spawn points are studied (flat paved ground, clear of
// obstacles, inside the fence, facing along the road), a car settles and drives away from every spawn without hitting
// anything, and the real-desert spawn points sit on firm flat ground.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { loadMap, wahibaSpawns, MAP_IDS, mapInfo, pickSpawn } from '../src/world/maps';
import { getSpec, VehicleSim } from '../src/vehicle/vehicleSim';
import { loadTerrain } from './helpers';
import world from '../src/config/world.json';

const DT = 1 / 120;
const PROCEDURAL = ['circuit', 'highway', 'city'] as const;

describe('hand-made maps', () => {
  for (const id of PROCEDURAL) {
    describe(id, () => {
      const map = loadMap(id);
      // vegetation obstacles are added while building the meshes: build once before checking clearances
      const view = map.build();

      it('builds finite meshes within a triangle budget', () => {
        let tris = 0, meshes = 0;
        view.group.traverse((o) => {
          const m = o as THREE.Mesh;
          if (!m.isMesh) return;
          meshes++;
          const g = m.geometry;
          const p = g.getAttribute('position');
          tris += (g.index ? g.index.count : p.count) / 3;
          for (let i = 0; i < p.array.length; i += 97) expect(Number.isFinite(p.array[i])).toBe(true);
        });
        console.log(id, 'meshes', meshes, 'tris', Math.round(tris), 'obstacles', map.obstacles.list.length);
        expect(meshes).toBeGreaterThan(20);
        expect(tris).toBeLessThan(1_200_000);
        expect(map.bounds).toBeLessThan(map.half);
      });

      it('has at least three studied spawn points on flat, paved, open ground', () => {
        expect(map.spawns.length).toBeGreaterThanOrEqual(3);
        expect(map.spawns.map((s) => s.id)).toEqual(mapInfo(id).spawns.map((s) => s.id));
        const n = { x: 0, y: 0, z: 0 };
        for (const sp of map.spawns) {
          const kind = map.ground.kindAt(sp.x, sp.z);
          expect(['asphalt', 'shoulder', 'concrete']).toContain(kind);
          expect(map.ground.gripAt(sp.x, sp.z)).toBeGreaterThan(0.85);
          // the whole footprint (5 m x 2 m, along the heading) is flat
          const r = (sp.heading * Math.PI) / 180, fx = Math.sin(r), fz = -Math.cos(r);
          for (const [a, b] of [[2.5, 1], [-2.5, 1], [2.5, -1], [-2.5, -1], [0, 0]]) {
            map.ground.normalAt(sp.x + fx * a - fz * b, sp.z + fz * a + fx * b, n);
            expect(n.y).toBeGreaterThan(0.99);
          }
          expect(map.obstacles.clearance(sp.x, sp.z)).toBeGreaterThan(3.5);
          expect(Math.max(Math.abs(sp.x), Math.abs(sp.z))).toBeLessThan(map.bounds - 30);
        }
      });

      it('a car settles and drives 8 s straight away from every spawn without an impact', () => {
        for (const sp of map.spawns) {
          const sim = new VehicleSim(getSpec('patrol'), map.ground);
          sim.obstacles = map.obstacles;
          sim.bounds = map.bounds;
          sim.mode = '2H';
          sim.reset(sp.x, sp.z, sp.heading);
          for (let i = 0; i < 120; i++) sim.step(DT);
          expect(sim.up.y).toBeGreaterThan(0.98);
          const x0 = sim.pos.x, z0 = sim.pos.z;
          sim.input.throttle = 0.45;
          for (let i = 0; i < 8 / DT; i++) sim.step(DT);
          expect(Number.isFinite(sim.pos.x + sim.pos.y + sim.pos.z)).toBe(true);
          expect(sim.damage.events.length, `${id}/${sp.id} hit something`).toBe(0);
          const moved = Math.hypot(sim.pos.x - x0, sim.pos.z - z0);
          expect(moved).toBeGreaterThan(40);
          // it went the way the spawn faces
          const r = (sp.heading * Math.PI) / 180;
          expect(((sim.pos.x - x0) * Math.sin(r) - (sim.pos.z - z0) * Math.cos(r)) / moved).toBeGreaterThan(0.9);
        }
      });
    });
  }

  it('the circuit is a closed 3.5-5 km loop with no corner tighter than 30 m', () => {
    const track = loadMap('circuit').paths[0];
    expect(track.length).toBeGreaterThan(3500);
    expect(track.length).toBeLessThan(5000);
    // total heading change of one lap: a full turn (radians)
    expect(Math.abs(Math.abs(track.turning()) - 2 * Math.PI)).toBeLessThan(0.05);
    let kMax = 0;
    for (let i = 0; i < track.n; i++) kMax = Math.max(kMax, Math.abs(track.k[i]));
    expect(1 / kMax).toBeGreaterThan(30);
  });

  it('every map in the order has names in both languages and a fallback spawn', () => {
    expect(MAP_IDS).toEqual(['wahiba', 'circuit', 'highway', 'city', 'drift']); // drift: local-only scene, hidden in share builds
    for (const id of MAP_IDS) {
      const m = mapInfo(id);
      expect(m.name.length).toBeGreaterThan(3);
      expect(m.name_ar.length).toBeGreaterThan(3);
      expect(m.spawns.every((s) => s.name && s.name_ar)).toBe(true);
    }
    const sp = wahibaSpawns();
    expect(pickSpawn(sp, 'nope').id).toBe(sp[0].id);
    expect(pickSpawn(sp, 'highdunes').id).toBe('highdunes');
  });
});

describe('Wahiba spawn points', () => {
  it('sit on firm, flat ground (the default one matches world.json)', () => {
    const { data } = loadTerrain();
    const sp = wahibaSpawns();
    expect(sp[0].x).toBe(world.spawn.x);
    expect(sp[0].z).toBe(world.spawn.z);
    expect(sp[0].heading).toBe(world.spawn.heading_deg);
    const n = { x: 0, y: 0, z: 0 };
    for (const s of sp) {
      for (const [dx, dz] of [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4]]) {
        data.normalAt(s.x + dx, s.z + dz, n);
        expect(n.y, s.id).toBeGreaterThan(0.99);
      }
      expect(data.looseAt(s.x, s.z), s.id).toBeLessThan(0.3);
    }
  });
});
