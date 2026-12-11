// 'drift' map physics (src/world/maps/driftTrack.ts): surfaces rasterised from mesh names, walls from the bottom edges
// of wall meshes. A synthetic scene always runs; the real baked scene (public/local/drift_tracks.glb, local only) is
// checked too when it is present on this machine.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { buildDriftPhysics, TrackMesh } from '../src/world/maps/driftTrack';
import { getSpec, VehicleSim } from '../src/vehicle/vehicleSim';
import cfg from '../src/config/maps.json';

const quad = (x0: number, z0: number, x1: number, z1: number, y: number): number[] => [x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z0, x1, y, z1, x0, y, z1];
const wallQuad = (x0: number, z0: number, x1: number, z1: number, h: number): number[] => [x0, 0, z0, x1, 0, z1, x1, h, z1, x0, 0, z0, x1, h, z1, x0, h, z0];

describe('drift map physics', () => {
  it('synthetic scene: priority, height, walls', () => {
    const meshes: TrackMesh[] = [
      { name: 'Ground.01', pos: new Float32Array(quad(-100, -100, 100, 100, 0)) },
      { name: 'Drift Track', pos: new Float32Array(quad(-50, -5, 50, 5, 0.02)) },
      { name: 'Pond Bench', pos: new Float32Array(quad(20, 30, 40, 50, -2)) },
      { name: 'Fence', pos: new Float32Array(wallQuad(-50, 8, 50, 8, 1.2)) },
    ];
    const m = buildDriftPhysics(meshes);
    expect(m.ground.kindAt(0, 0)).toBe('asphalt');
    expect(m.ground.heightAt(0, 0)).toBeCloseTo(0.02, 3);
    expect(m.ground.kindAt(0, 50)).toBe('grass');
    expect(m.ground.kindAt(30, 40)).toBe('concrete');
    expect(m.ground.heightAt(30, 40)).toBeCloseTo(-2, 2);
    expect(m.ground.kindAt(0, 300)).toBe('grass'); // outside the grid
    expect(m.obstacles.list.length).toBeGreaterThan(50);
    expect(m.obstacles.list.every((o) => Math.abs(o.z - 8) < 1e-6)).toBe(true);
  });

  const glb = 'public/local/drift_tracks.glb';
  it.skipIf(!fs.existsSync(glb))('real scene (local): spawns on asphalt, fenced, a car drives from the grid', async () => {
    const doc = await new NodeIO().registerExtensions(ALL_EXTENSIONS).read(glb);
    const meshes: TrackMesh[] = [];
    for (const node of doc.getRoot().listNodes()) {
      const mesh = node.getMesh();
      if (!mesh || cfg.maps.drift.water.includes(node.getName())) continue;
      const M = node.getWorldMatrix();
      const pos: number[] = [];
      for (const p of mesh.listPrimitives()) {
        const a = p.getAttribute('POSITION')!, idx = p.getIndices();
        const n = idx ? idx.getCount() : a.getCount();
        const e: number[] = [];
        for (let i = 0; i < n; i++) {
          a.getElement(idx ? idx.getScalar(i) : i, e);
          pos.push(M[0] * e[0] + M[4] * e[1] + M[8] * e[2] + M[12], M[1] * e[0] + M[5] * e[1] + M[9] * e[2] + M[13], M[2] * e[0] + M[6] * e[1] + M[10] * e[2] + M[14]);
        }
      }
      meshes.push({ name: node.getName(), pos: new Float32Array(pos) });
    }
    const m = buildDriftPhysics(meshes);
    const grid = m.spawns.find((s) => s.id === 'grid')!;
    expect(['asphalt', 'paint', 'kerb']).toContain(m.ground.kindAt(grid.x, grid.z));
    expect(Math.abs(m.ground.heightAt(grid.x, grid.z))).toBeLessThan(0.1);
    expect(m.obstacles.list.length).toBeGreaterThan(500);
    // straight ahead from the grid stays on the track for 40 m
    for (let d = 0; d <= 40; d += 2) expect(m.ground.kindAt(grid.x + d, grid.z), `+${d} m`).not.toBe('grass');
    const sim = new VehicleSim(getSpec('patrol'), m.ground);
    sim.reset(grid.x, grid.z, grid.heading);
    sim.obstacles = m.obstacles;
    sim.bounds = m.bounds;
    for (let i = 0; i < 4 * 120; i++) {
      sim.input.throttle = 0.6;
      sim.step(1 / 120);
    }
    expect(Number.isFinite(sim.pos.x)).toBe(true);
    expect(sim.speed).toBeGreaterThan(5);
  });
});
