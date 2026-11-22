import { describe, expect, it } from 'vitest';
import { getSpec, VehicleSim, PRESETS } from '../src/vehicle/vehicleSim';
import { PlaneGround } from '../src/world/terrainData';

const DT = 1 / 120;

function run(sim: VehicleSim, seconds: number, f?: (t: number) => void): void {
  for (let i = 0; i < seconds / DT; i++) {
    f?.(i * DT);
    sim.step(DT);
    if (!Number.isFinite(sim.pos.x + sim.pos.y + sim.vel.x + sim.angVel.y)) throw new Error('NaN at ' + i);
  }
}

describe('vehicle sim basics', () => {
  it('settles at rest on flat hard ground without jitter', () => {
    const sim = new VehicleSim(getSpec('patrol'), new PlaneGround(0, 0, 0, 0));
    sim.reset(0, 0, 0);
    sim.gear = 0;
    run(sim, 3);
    expect(sim.vel.length()).toBeLessThan(0.05);
    expect(sim.angVel.length()).toBeLessThan(0.05);
    const loads = sim.wheels.map((w) => w.load);
    const sum = loads.reduce((a, b) => a + b, 0);
    expect(sum / (sim.mass * 9.81)).toBeGreaterThan(0.95);
    expect(sum / (sim.mass * 9.81)).toBeLessThan(1.05);
    expect(sim.up.y).toBeGreaterThan(0.999);
  });

  it('accelerates forward on hard ground with throttle', () => {
    const sim = new VehicleSim(getSpec('patrol'), new PlaneGround(0, 0, 0, 0));
    sim.reset(0, 0, 0);
    run(sim, 1);
    sim.input.throttle = 1;
    run(sim, 8);
    expect(sim.speed).toBeGreaterThan(15);
    expect(sim.pos.z).toBeLessThan(-30); // heading 0 = north = -z
    expect(Math.abs(sim.pos.x)).toBeLessThan(3);
  });

  it('the Patrol is the only shareable car (U5; jeep / lc100 are local-only models) and it starts in 4H with the rear locker in', () => {
    expect(Object.keys(PRESETS).filter((k) => !k.startsWith('_') && !PRESETS[k].localOnly)).toEqual(['patrol']);
    expect(PRESETS.jeep.localOnly && PRESETS.lc100.localOnly).toBe(true);
    const s = getSpec('patrol');
    expect(s.driveline.start).toEqual({ mode: '4H', rearLock: true });
    expect(s.steer.maxDeg).toBeGreaterThanOrEqual(45);
  });
});

// U8: local-only model cars. Real references: JL Wrangler 2-door 3.6 auto 0-100 ~ 7.5-8.5 s (press tests),
// LC100 4.7 V8 ~ 10-11.5 s; both speed-limited / drag-limited around 160-190 km/h.
const REF: Record<string, { t100: [number, number]; top: [number, number] }> = {
  jeep: { t100: [6.5, 10.5], top: [150, 205] }, // no electronic governor in the sim (the real JL is limited ~160-180)
  lc100: { t100: [9, 13.5], top: [150, 200] },
};
for (const veh of Object.keys(REF)) {
  describe(`${veh} basics`, () => {
    it('0-100 km/h and top speed in 4H on flat hard ground match the real car', () => {
      const sim = new VehicleSim(getSpec(veh), new PlaneGround(0, 0, 0, 0));
      sim.reset(0, 0, 0);
      sim.mode = '4H';
      run(sim, 1);
      sim.input.throttle = 1;
      let t100 = -1, top = 0;
      run(sim, 90, (t) => {
        const kmh = sim.speed * 3.6;
        if (t100 < 0 && kmh >= 100) t100 = t;
        top = Math.max(top, kmh);
      });
      console.log(veh, '0-100', t100.toFixed(1), 's, top', top.toFixed(0), 'km/h');
      expect(t100).toBeGreaterThan(REF[veh].t100[0]);
      expect(t100).toBeLessThan(REF[veh].t100[1]);
      expect(top).toBeGreaterThan(REF[veh].top[0]);
      expect(top).toBeLessThan(REF[veh].top[1]);
      expect(sim.up.y).toBeGreaterThan(0.99);
    });

    it('settles on all four wheels and spawns in a transfer mode it has', () => {
      const s = getSpec(veh);
      expect(s.driveline.modes).toContain(s.driveline.start!.mode!);
      const sim = new VehicleSim(s, new PlaneGround(0, 0, 0, 0));
      sim.reset(0, 0, 0);
      sim.gear = 0;
      run(sim, 3);
      const sum = sim.wheels.reduce((a, w) => a + w.load, 0);
      expect(sum / (sim.mass * 9.81)).toBeGreaterThan(0.95);
      expect(sum / (sim.mass * 9.81)).toBeLessThan(1.05);
      expect(Math.min(...sim.wheels.map((w) => w.load))).toBeGreaterThan(0);
    });
  });
}
