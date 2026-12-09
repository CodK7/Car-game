// BMW M4 GT3 EVO (local-only model) + the race-car physics it needs: sequential gearbox launch, clutch-type LSD,
// ABS, aerodynamic downforce, tyre load sensitivity and per-surface grip (SimGround.gripAt).
// Real references (GT3 class, BoP-dependent): 0-100 km/h ~3.4-4.2 s, top speed ~270-295 km/h,
// 100-0 km/h ~30-36 m on slicks, ~1.4-1.7 g mid-speed cornering on dry asphalt.
import { describe, expect, it } from 'vitest';
import { getSpec, VehicleSim, SimGround } from '../src/vehicle/vehicleSim';
import { PlaneGround } from '../src/world/terrainData';

const DT = 1 / 120;

function run(sim: VehicleSim, seconds: number, f?: (t: number) => void): void {
  for (let i = 0; i < seconds / DT; i++) {
    f?.(i * DT);
    sim.step(DT);
    if (!Number.isFinite(sim.pos.x + sim.pos.y + sim.vel.x + sim.angVel.y)) throw new Error('NaN at ' + i);
  }
}

function gt3(ground: SimGround = new PlaneGround(0, 0, 0, 0)): VehicleSim {
  const sim = new VehicleSim(getSpec('bmw_m4_gt3'), ground);
  sim.reset(0, 0, 0);
  run(sim, 1);
  return sim;
}

/** flat ground with a grip multiplier (asphalt 1, wet / grass lower) */
class GripGround extends PlaneGround {
  constructor(public grip: number) {
    super(0, 0, 0, 0);
  }
  gripAt(): number {
    return this.grip;
  }
}

describe('BMW M4 GT3 EVO', () => {
  it('is a local-only rear-drive car with a sequential gearbox, LSD, ABS and downforce', () => {
    const s = getSpec('bmw_m4_gt3');
    expect(s.localOnly).toBe(true);
    expect(s.driveline.modes).toEqual(['2H']);
    expect(s.gearbox.type).toBe('sequential');
    expect(s.driveline.lsd).toBeTruthy();
    expect(s.brakes.abs).toBeTruthy();
    expect(s.aero.liftA).toBeLessThan(0);
  });

  it('0-100 km/h and top speed match a GT3 car', () => {
    const sim = gt3();
    sim.input.throttle = 1;
    let t100 = -1, t200 = -1, top = 0;
    run(sim, 60, (t) => {
      const kmh = sim.speed * 3.6;
      if (t100 < 0 && kmh >= 100) t100 = t;
      if (t200 < 0 && kmh >= 200) t200 = t;
      top = Math.max(top, kmh);
    });
    console.log('gt3 0-100', t100.toFixed(2), 's, 0-200', t200.toFixed(1), 's, top', top.toFixed(0), 'km/h, gear', sim.gear);
    expect(t100).toBeGreaterThan(3.0);
    expect(t100).toBeLessThan(4.6);
    expect(top).toBeGreaterThan(255);
    expect(top).toBeLessThan(305);
    expect(Math.abs(sim.pos.x)).toBeLessThan(5); // the LSD keeps it straight
    expect(sim.up.y).toBeGreaterThan(0.99);
  });

  it('makes downforce that grows with v² (~4-5 kN at 200 km/h)', () => {
    const sim = gt3();
    sim.input.throttle = 1;
    let df200 = 0, df100 = 0;
    run(sim, 20, () => {
      const kmh = sim.speed * 3.6;
      if (!df100 && kmh >= 100) df100 = sim.downforce;
      if (!df200 && kmh >= 200) df200 = sim.downforce;
    });
    console.log('gt3 downforce 100/200 km/h', df100.toFixed(0), df200.toFixed(0), 'N');
    expect(df200).toBeGreaterThan(3500);
    expect(df200).toBeLessThan(5500);
    expect(df200 / df100).toBeGreaterThan(3.5);
  });

  it('ABS: a panic stop from 100 km/h keeps the wheels turning and stops in ~30-40 m', () => {
    for (const absOn of [true, false]) {
      const sim = gt3();
      sim.absOn = absOn;
      sim.input.throttle = 1;
      run(sim, 8, () => {
        if (sim.speed * 3.6 > 102) sim.input.throttle = 0;
      });
      sim.input.throttle = 0;
      run(sim, 0.3);
      const v0 = sim.speed * 3.6;
      const z0 = sim.pos.z;
      sim.input.brake = 1;
      let locked = 0, n = 0;
      run(sim, 6, () => {
        if (sim.speed > 3) {
          n++;
          if (sim.wheels.some((w) => w.contact && Math.abs(w.omega * sim.spec.tyre.radius) < 0.3 * sim.speed)) locked++;
        }
      });
      const dist = Math.abs(sim.pos.z - z0) * Math.pow(100 / v0, 2);
      console.log('gt3 brake abs', absOn, 'from', v0.toFixed(0), 'km/h, scaled 100-0', dist.toFixed(1), 'm, locked frac', (locked / Math.max(1, n)).toFixed(2));
      expect(sim.speed).toBeLessThan(0.5);
      if (absOn) {
        expect(dist).toBeGreaterThan(26);
        expect(dist).toBeLessThan(42);
        expect(locked / Math.max(1, n)).toBeLessThan(0.15);
      }
    }
  });

  it('grip follows the surface: on half grip it pulls away slower and spins the rears more', () => {
    const t100 = (g: number) => {
      const sim = gt3(new GripGround(g));
      sim.tcOn = false;
      sim.input.throttle = 1;
      let t = -1;
      run(sim, 25, (tt) => {
        if (t < 0 && sim.speed * 3.6 >= 100) t = tt;
      });
      return t;
    };
    const dry = t100(1), slick = t100(0.5);
    console.log('gt3 0-100 dry / half grip (TC off)', dry.toFixed(2), slick.toFixed(2));
    expect(slick).toBeGreaterThan(dry * 1.25);
  });

  it('corners hard on a skidpad (lateral g well above a road SUV)', () => {
    const sim = gt3();
    // hold ~120 km/h and steer into a steady turn
    let ay = 0;
    run(sim, 14, (t) => {
      const kmh = sim.speed * 3.6;
      sim.input.throttle = kmh < 118 ? 0.7 : 0.25;
      sim.input.steer = t > 6 ? Math.min(1, (t - 6) * 0.5) * 0.35 : 0;
      if (t > 11) ay = Math.max(ay, (sim.speed * Math.abs(sim.angVel.y)) / 9.81);
    });
    console.log('gt3 skidpad lateral', ay.toFixed(2), 'g at', (sim.speed * 3.6).toFixed(0), 'km/h');
    expect(ay).toBeGreaterThan(1.1);
    expect(ay).toBeLessThan(2.3);
    expect(sim.up.y).toBeGreaterThan(0.97);
  });
});
