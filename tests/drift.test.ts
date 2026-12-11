// Drift / hajwala setup: scripted handbrake-entry drift on flat asphalt and on loose sand.
// Metrics are written to tests/tmp/drift_metrics.json (stock-style setup vs the drift setup, assist on/off).
import { describe, expect, it, afterAll } from 'vitest';
import { writeFileSync, mkdirSync } from 'node:fs';
import { getSpec, VehicleSim, VehicleSpec } from '../src/vehicle/vehicleSim';
import { PlaneGround } from '../src/world/terrainData';
import { DriveController } from '../src/game/driveController';
import { fitKit, Effect, driftEffects } from '../src/game/garage';
import { tyreState, tyreForce, TyreState } from '../src/vehicle/tyre';
import driftCfg from '../src/config/drift.json';
import vehCfg from '../src/config/vehicles.json';

const DT = 1 / 120;
const metrics: Record<string, Record<string, number | boolean>> = {};

/** the pre-drift (W3) chassis numbers, for comparison */
function stockSetup(): VehicleSpec {
  const s = structuredClone(getSpec('patrol'));
  s.steer = { maxDeg: 33, speedReduce: 0.55 };
  s.susp.front.antiRoll = 26000;
  s.susp.rear.antiRoll = 12000;
  s.susp.rear.spring = 50000;
  s.brakes.handbrake = 2600;
  s.tyre.rearGrip = 1;
  return s;
}

interface Run { driftTime: number; maxAngle: number; spun: boolean; avgKmh: number; finite: boolean }

/**
 * 60 km/h straight, flick: full left lock + handbrake for 0.4 s, then full throttle holding light left steer for 5 s
 * (with assist: the controller adds counter-steer and eases the throttle past the target angle).
 * Drift = body slip angle > 15° while moving forward faster than 5 m/s. Spin = slip angle > 100°.
 */
function handbrakeDrift(spec: VehicleSpec, loose: number, assist: boolean, mode: '2H' | '4H' = '2H'): Run {
  const sim = new VehicleSim(spec, new PlaneGround(0, 0, loose, 0));
  sim.reset(0, 0, 0);
  sim.mode = mode;
  sim.rearLock = spec.driveline.rearLocker;
  const ctl = new DriveController();
  const r: Run = { driftTime: 0, maxAngle: 0, spun: false, avgKmh: 0, finite: true };
  let n = 0, sumV = 0;
  const target = loose > 0.5 ? 12 : 16.7;
  for (let i = 0; i < 20 / DT; i++) {
    const t = i * DT;
    const inp = sim.input;
    if (t < 9) {
      inp.throttle = sim.speed < target ? 1 : 0.2;
      inp.steer = 0;
      inp.handbrake = 0;
    } else if (t < 9.4) {
      inp.throttle = 0;
      inp.steer = -1;
      inp.handbrake = 1;
    } else if (t < 14.4) {
      inp.handbrake = 0;
      const c = { steer: -0.25, throttle: 1 };
      if (assist) ctl.assist(sim, c, DT);
      inp.steer = c.steer;
      inp.throttle = c.throttle;
    } else break;
    sim.step(DT);
    if (!Number.isFinite(sim.pos.x + sim.vel.x + sim.angVel.y)) {
      r.finite = false;
      break;
    }
    if (t >= 9) {
      const vLong = sim.vel.dot(sim.fwd), vLat = sim.vel.dot(sim.right);
      const ang = (Math.abs(Math.atan2(vLat, Math.abs(vLong))) * 180) / Math.PI;
      if (ang > 100 || vLong < -1) r.spun = true;
      if (!r.spun) {
        r.maxAngle = Math.max(r.maxAngle, ang);
        if (ang > 15 && vLong > 5) r.driftTime += DT;
      }
      sumV += Math.hypot(vLong, vLat);
      n++;
    }
  }
  r.avgKmh = n ? (sumV / n) * 3.6 : 0;
  r.driftTime = Math.round(r.driftTime * 100) / 100;
  r.maxAngle = Math.round(r.maxAngle * 10) / 10;
  r.avgKmh = Math.round(r.avgKmh * 10) / 10;
  return r;
}

describe('drift setup (Patrol VTC, hajwala)', () => {
  afterAll(() => {
    mkdirSync('tests/tmp', { recursive: true });
    writeFileSync('tests/tmp/drift_metrics.json', JSON.stringify(metrics, null, 2));
  });

  it('player car starts in 4H with the rear locker in (welded-diff style; 2H digs in at the dune spawn)', () => {
    const d = getSpec('patrol').driveline;
    expect(d.start?.mode).toBe('4H');
    expect(d.start?.rearLock).toBe(true);
  });

  it('asphalt: drift setup + assist holds a long drift without spinning; stock setup drifts less (with or without assist)', () => {
    const drift = handbrakeDrift(getSpec('patrol'), 0, true);
    const raw = handbrakeDrift(getSpec('patrol'), 0, false);
    const stock = handbrakeDrift(stockSetup(), 0, false);
    metrics['asphalt drift setup + assist'] = { ...drift };
    metrics['asphalt drift setup, no assist'] = { ...raw };
    metrics['asphalt stock setup, no assist'] = { ...stock };
    const stockAssist = handbrakeDrift(stockSetup(), 0, true);
    metrics['asphalt stock setup + assist'] = { ...stockAssist };
    expect(drift.finite && raw.finite && stock.finite).toBe(true);
    expect(drift.spun).toBe(false);
    expect(drift.driftTime).toBeGreaterThan(2.5);
    expect(drift.maxAngle).toBeGreaterThan(20);
    expect(drift.driftTime).toBeGreaterThan(stock.driftTime);
    expect(drift.driftTime).toBeGreaterThan(stockAssist.driftTime); // the chassis tune itself helps, not only the assist
  });

  it('loose sand: drift setup + assist slides without spinning or NaN (2H and the 4H start mode)', () => {
    const drift = handbrakeDrift(getSpec('patrol'), 1, true);
    const drift4 = handbrakeDrift(getSpec('patrol'), 1, true, '4H');
    metrics['sand drift setup + assist'] = { ...drift };
    metrics['sand 4H drift setup + assist'] = { ...drift4 };
    // 4H: the part-time transfer case ties the axles together, so a handbrake entry barely rotates the car;
    // it must stay stable (drifting is done in 2H, the start hint says so)
    expect(drift4.finite).toBe(true);
    expect(drift4.spun).toBe(false);
    expect(drift.finite).toBe(true);
    expect(drift.spun).toBe(false);
    expect(drift.driftTime).toBeGreaterThan(1);
  });
});

describe('drift mode kit (U12, drift.json kit)', () => {
  const cars = Object.keys(vehCfg).filter((k) => !k.startsWith('_'));
  const kit = (k: string) => fitKit(structuredClone(getSpec(k)), driftEffects(k));
  const kitOnly = (k: string) => fitKit(structuredClone(getSpec(k)), driftCfg.kit.effects as Effect[]);

  it('fits on every car: more lock, rear locker, no traction control, a rear-drive mode', () => {
    for (const k of cars) {
      const s = kit(k), stock = getSpec(k);
      expect(s.steer.maxDeg, k).toBeGreaterThanOrEqual(Math.max(50, stock.steer.maxDeg));
      expect(s.steer.speedReduce, k).toBeLessThanOrEqual(0.18);
      expect(s.driveline.rearLocker, k).toBe(true);
      expect(s.driveline.tc ?? null, k).toBeNull();
      expect(s.driveline.modes ?? ['2H'], k).toContain('2H');
      expect(s.brakes.handbrake, k).toBeGreaterThanOrEqual(6000);
      expect(s.susp.rear.antiRoll, k).toBeCloseTo(stock.susp.rear.antiRoll * 1.5, 3);
      expect(getSpec(k).steer.maxDeg, 'stock spec untouched').toBe(stock.steer.maxDeg);
    }
  });

  it('on asphalt the kit makes every car hold a drift without spinning, and helps the line-up on average (2H, assist on)', () => {
    const rows: Record<string, unknown> = {};
    let sumStock = 0, sumKit = 0;
    for (const k of cars) {
      const stockSpec = structuredClone(getSpec(k));
      const stock = handbrakeDrift(stockSpec, 0, true, (stockSpec.driveline.modes ?? ['2H']).includes('2H') ? '2H' : '4H');
      const d = handbrakeDrift(kit(k), 0, true);
      rows[k] = { stock: stock.driftTime, kit: d.driftTime, kitAngle: d.maxAngle, spun: d.spun };
      expect(d.finite, k).toBe(true);
      expect(d.spun, k).toBe(false);
      expect(d.driftTime, k).toBeGreaterThan(1.5);
      // the Patrol already ships with a drift setup: the kit may cost it a little, never much
      expect(d.driftTime, k).toBeGreaterThan(stock.driftTime * 0.85);
      sumStock += stock.driftTime;
      sumKit += d.driftTime;
    }
    expect(sumKit).toBeGreaterThan(sumStock * 1.3);
    console.log('DRIFT KIT', JSON.stringify(rows));
    metrics['drift mode kit per car'] = rows as Record<string, never>;
  });
});

describe('drift classes (U13, Forza sim-cade spec)', () => {
  const cars = Object.keys(vehCfg).filter((k) => !k.startsWith('_'));
  const classes = driftCfg.classes as unknown as Record<string, { effects: Effect[] }>;

  it('every car maps to a class and gets its spec values (steer 54-60 deg, peak slip 7-10 deg, slide grip 0.65-0.78)', () => {
    for (const k of cars) {
      const s = fitKit(structuredClone(getSpec(k)), driftEffects(k));
      expect(s.steer.maxDeg, k).toBeGreaterThanOrEqual(54);
      expect(s.steer.maxDeg, k).toBeLessThanOrEqual(62);
      expect(s.tyre.alphaPeakDeg, k).toBeGreaterThanOrEqual(7);
      expect(s.tyre.alphaPeakDeg, k).toBeLessThanOrEqual(10);
      expect(s.tyre.slideGrip!, k).toBeGreaterThanOrEqual(0.65);
      expect(s.tyre.slideGrip!, k).toBeLessThanOrEqual(0.78);
      expect(s.yawDamp!.rate, k).toBeGreaterThan(0);
      expect(getSpec(k).yawDamp, 'stock spec untouched').toBeUndefined();
    }
    expect(Object.keys(classes).filter((c) => !c.startsWith('_')).sort()).toEqual(['fullsize', 'midsize', 'pickup', 'sedan']);
  });

  it('soft-peak tyre: force peaks at the peak slip angle, then eases down to the slide grip share (no sudden cut)', () => {
    const t = { ...getSpec('patrol').tyre, alphaPeakDeg: 9.5, slideGrip: 0.7 };
    const st = tyreState(t, t.nominalPsi, 0, 6000, {} as TyreState);
    const out: [number, number] = [0, 0];
    const fy = (deg: number) => Math.abs(tyreForce(st, 6000, 1, 20, 20, 20 * Math.tan((deg * Math.PI) / 180), 1, 1, out)[1]);
    const peak = fy(9.5);
    let prev = 0;
    for (let d = 0.5; d <= 9.5; d += 0.5) {
      expect(fy(d)).toBeGreaterThanOrEqual(prev);
      prev = fy(d);
    }
    expect(fy(10) / peak).toBeGreaterThan(0.97); // smooth top, no step
    expect(fy(60) / peak).toBeGreaterThan(0.69);
    expect(fy(60) / peak).toBeLessThan(0.75);
  });

  it('yaw damping slows a spin when sliding sideways, and leaves a small slip angle alone', () => {
    const run = (yawDamp: VehicleSpec['yawDamp'], sideways: boolean) => {
      const spec = structuredClone(getSpec('patrol'));
      spec.yawDamp = yawDamp;
      const sim = new VehicleSim(spec, new PlaneGround(0, 0, 0, 0));
      sim.reset(0, 0, 0);
      sim.pos.y += 5; // airborne: only the damping acts on the yaw
      sim.vel.copy(sideways ? sim.right : sim.fwd).multiplyScalar(10);
      sim.angVel.set(0, 2, 0);
      for (let i = 0; i < 12; i++) sim.step(DT); // 0.1 s: the forward case turns ~11 deg, under fromDeg
      return Math.abs(sim.angVel.y);
    };
    const yd = { rate: 2.7, fromDeg: 25, fullDeg: 45 };
    expect(run(yd, true)).toBeLessThan(run(undefined, true) * 0.85);
    expect(run(yd, false)).toBeCloseTo(run(undefined, false), 3);
  });

  it('on asphalt every car holds a drift without spinning with its class values; line-up no worse than the plain kit', () => {
    const rows: Record<string, unknown> = {};
    let sumKit = 0, sumCls = 0;
    for (const k of cars) {
      const a = handbrakeDrift(fitKit(structuredClone(getSpec(k)), driftCfg.kit.effects as Effect[]), 0, true);
      const b = handbrakeDrift(fitKit(structuredClone(getSpec(k)), driftEffects(k)), 0, true);
      rows[k] = { kit: a.driftTime, classes: b.driftTime, angle: b.maxAngle, spun: b.spun, kmh: b.avgKmh };
      expect(b.finite, k).toBe(true);
      expect(b.spun, k).toBe(false);
      expect(b.driftTime, k).toBeGreaterThan(1.5);
      sumKit += a.driftTime;
      sumCls += b.driftTime;
    }
    console.log('DRIFT CLASSES', JSON.stringify(rows));
    metrics['drift classes per car'] = rows as Record<string, never>;
    expect(sumCls).toBeGreaterThanOrEqual(sumKit);
  });
});
