// Map registry: the real Wahiba desert (streamed terrain, src/world) plus the hand-made procedural maps.
import * as THREE from 'three';
import cfg from '../../config/maps.json';
import { buildCircuit } from './circuit';
import { buildHighway } from './highway';
import { buildCity } from './city';
import type { FnGround, GameMapData, MapSpawn } from './mapKit';
import { Batch } from './mapKit';

export type MapId = 'wahiba' | 'circuit' | 'highway' | 'city' | 'drift';
export type { GameMapData, MapSpawn };

/** maps built from local-only third-party models are hidden in share builds (they never ship public/local) */
export const MAP_IDS = (cfg.order as MapId[]).filter((id) => !(import.meta.env?.MODE === 'share' && (cfg.maps as Record<string, { localOnly?: boolean }>)[id].localOnly));

export function isMapId(s: unknown): s is MapId {
  return typeof s === 'string' && (MAP_IDS as string[]).includes(s);
}

export interface MapInfo { id: MapId; name: string; name_ar: string; desc: string; desc_ar: string; spawns: { id: string; name: string; name_ar: string }[] }

export function mapInfo(id: MapId): MapInfo {
  const m = (cfg.maps as Record<string, { name: string; name_ar: string; desc: string; desc_ar: string; spawns: { id: string; name: string; name_ar: string }[] }>)[id];
  return { id, name: m.name, name_ar: m.name_ar, desc: m.desc, desc_ar: m.desc_ar, spawns: m.spawns.map((s) => ({ id: s.id, name: s.name, name_ar: s.name_ar })) };
}

/** named spawn points of the real desert (heights come from the terrain at run time) */
export function wahibaSpawns(): MapSpawn[] {
  return cfg.maps.wahiba.spawns.map((s) => ({ id: s.id, name: s.name, name_ar: s.name_ar, x: s.x, z: s.z, heading: s.heading }));
}

const cache = new Map<MapId, GameMapData>();

/** build a procedural map's physics data (cached; render meshes come from `.build()`) */
export function loadMap(id: Exclude<MapId, 'wahiba' | 'drift'>): GameMapData {
  let m = cache.get(id);
  if (!m) {
    m = id === 'circuit' ? buildCircuit() : id === 'highway' ? buildHighway() : buildCity();
    cache.set(id, m);
  }
  return m;
}

/** a spawn by id (falls back to the map's first spawn) */
export function pickSpawn(spawns: MapSpawn[], id: string | undefined | null): MapSpawn {
  return spawns.find((s) => s.id === id) ?? spawns[0];
}

/** visible perimeter fence at the physics bounds (VehicleSim.bounds is an invisible square wall) */
export function perimeterFence(bounds: number, ground: FnGround, material: THREE.Material, keep: (x: number, z: number) => boolean = () => true): THREE.Mesh {
  const b = new Batch();
  const step = 4;
  for (const [ax, az, dx, dz] of [[-bounds, -bounds, 1, 0], [bounds, -bounds, 0, 1], [bounds, bounds, -1, 0], [-bounds, bounds, 0, -1]] as const) {
    for (let t = 0; t < 2 * bounds; t += step) {
      const x0 = ax + dx * t, z0 = az + dz * t, x1 = x0 + dx * step, z1 = z0 + dz * step;
      if (!keep(x0, z0) || !keep(x1, z1)) continue;
      const h0 = ground.heightAt(x0, z0), h1 = ground.heightAt(x1, z1);
      // chain-link panel (both faces) + post
      b.quad([x0, h0 + 0.1, z0], [x1, h1 + 0.1, z1], [x1, h1 + 2.2, z1], [x0, h0 + 2.2, z0], '#55595c');
      b.quad([x1, h1 + 0.1, z1], [x0, h0 + 0.1, z0], [x0, h0 + 2.2, z0], [x1, h1 + 2.2, z1], '#55595c');
      b.box(x0, h0, z0, 0.1, 2.4, 0.1, 0, '#7b7f83');
    }
  }
  const m = new THREE.Mesh(b.build(), material);
  m.userData.noShadow = true;
  return m;
}
