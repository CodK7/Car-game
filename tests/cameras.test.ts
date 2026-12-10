// Vehicle cameras: mode cycling resets the orbit, the lobby's accumulated orbit eases back the short way, smoothing
// does not depend on the frame rate, the chase distance follows the car's size, and the chase camera stays in front of
// walls and terrain between it and the car.
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { VehicleCamera, wrapAngle, CAM_MODES } from '../src/vehicle/cameras';
import { getSpec, VehicleSim, Obstacle } from '../src/vehicle/vehicleSim';
import { PlaneGround } from '../src/world/terrainData';
import type { Input } from '../src/core/input';

const input = (o: Partial<{ orbiting: boolean; mouseDX: number; mouseDY: number; wheel: number }> = {}) =>
  ({ orbiting: false, mouseDX: 0, mouseDY: 0, wheel: 0, padLook: () => [0, 0], ...o }) as unknown as Input;

function car(kind = 'patrol', heading = 0): VehicleSim {
  const sim = new VehicleSim(getSpec(kind), new PlaneGround(0, 0, 0, 0));
  sim.reset(0, 0, heading);
  for (let i = 0; i < 120; i++) sim.step(1 / 120);
  return sim;
}

const flat = () => 0;

describe('vehicle camera', () => {
  it('wrapAngle maps any angle into (-PI, PI]', () => {
    for (const a of [0, 1, -1, 3, -3, 7, -7, 40, -40]) {
      const w = wrapAngle(a);
      expect(w).toBeGreaterThan(-Math.PI - 1e-9);
      expect(w).toBeLessThanOrEqual(Math.PI + 1e-9);
      expect(Math.abs(Math.sin(w) - Math.sin(a))).toBeLessThan(1e-9);
      expect(Math.abs(Math.cos(w) - Math.cos(a))).toBeLessThan(1e-9);
    }
  });

  it('cycles through every mode and each switch starts straight ahead', () => {
    const c = new VehicleCamera(new THREE.PerspectiveCamera());
    const seen: string[] = [];
    for (let i = 0; i < CAM_MODES.length; i++) {
      c.yawOff = 2;
      c.cycle();
      expect(c.yawOff).toBe(0);
      seen.push(c.mode);
    }
    expect(new Set(seen).size).toBe(CAM_MODES.length);
    expect(c.mode).toBe('chase');
  });

  it('a long lobby orbit eases back behind the car the short way (no spinning)', () => {
    const sim = car();
    const c = new VehicleCamera(new THREE.PerspectiveCamera());
    c.yawOff = 20 * Math.PI + 0.3; // ~10 turns of showroom orbit
    for (let i = 0; i < 600; i++) c.update(1 / 60, sim, input(), flat);
    expect(Math.abs(c.yawOff)).toBeLessThan(0.01);
  });

  it('chase smoothing gives the same result at 30 and 144 fps', () => {
    const end = (fps: number) => {
      const sim = car();
      const c = new VehicleCamera(new THREE.PerspectiveCamera());
      c.update(1 / fps, sim, input(), flat);
      sim.reset(0, 0, 90); // the car turns: the camera swings round behind it
      for (let i = 0; i < fps * 0.5; i++) c.update(1 / fps, sim, input(), flat);
      return c.camera.position.clone();
    };
    expect(end(30).distanceTo(end(144))).toBeLessThan(0.35);
  });

  it('sits further back from a long car than from a short one', () => {
    const dist = (kind: string) => {
      const sim = car(kind);
      const c = new VehicleCamera(new THREE.PerspectiveCamera());
      c.update(1 / 60, sim, input(), flat);
      return Math.hypot(c.camera.position.x - sim.pos.x, c.camera.position.z - sim.pos.z);
    };
    expect(dist('patrol')).toBeGreaterThan(dist('jeep') + 0.3);
  });

  it('stays in front of a wall behind the car and of a dune between it and the car', () => {
    const sim = car('patrol', 0); // facing north (-z): the chase camera sits to the south (+z)
    const wall: Obstacle[] = [];
    for (let x = -10; x <= 10; x += 0.5) wall.push({ x, z: sim.pos.z + 4, r: 0.4, top: 20 });
    const c = new VehicleCamera(new THREE.PerspectiveCamera());
    c.obstacles = { near: (_x, _z, _r, out) => out.push(...wall) };
    c.update(1 / 60, sim, input(), flat);
    expect(c.camera.position.z - sim.pos.z).toBeLessThan(3.7);
    // a ridge 3-5 m behind the car, taller than the camera line: pulled in front of it, never inside it
    const ridge = (_x: number, z: number) => (z > sim.pos.z + 3 && z < sim.pos.z + 5 ? 6 : 0);
    const c2 = new VehicleCamera(new THREE.PerspectiveCamera());
    c2.update(1 / 60, sim, input(), ridge);
    expect(c2.camera.position.z - sim.pos.z).toBeLessThan(3.2);
  });
});

describe('chase camera at speed (U12)', () => {
  it('stays about as close at 216 km/h as when parked (offset smoothed in the car frame, not world lag)', () => {
    const sim = car('patrol', 0);
    const c = new VehicleCamera(new THREE.PerspectiveCamera());
    const dt = 1 / 60;
    for (let i = 0; i < 120; i++) c.update(dt, sim, input(), flat);
    const d0 = Math.hypot(c.camera.position.x - sim.pos.x, c.camera.position.z - sim.pos.z);
    const fov0 = c.camera.fov;
    const v = 60;
    sim.vel.set(0, 0, -v);
    let dMax = 0;
    for (let i = 0; i < 180; i++) {
      sim.pos.z -= v * dt;
      c.update(dt, sim, input(), flat);
      dMax = Math.max(dMax, Math.hypot(c.camera.position.x - sim.pos.x, c.camera.position.z - sim.pos.z));
    }
    expect(dMax).toBeLessThan(d0 * 1.1);
    expect(c.camera.fov - fov0).toBeLessThan(8); // a little speed widening, not a fisheye that shrinks the car
  });
});
