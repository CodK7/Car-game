// Drift feel (U14): a keyboard "player" through the real Input.controls + DriveController + VehicleSim (60 fps frames, 120 Hz physics)
import { describe, expect, it } from 'vitest';
import { getSpec, VehicleSim, VehicleSpec } from '../src/vehicle/vehicleSim';
import { PlaneGround } from '../src/world/terrainData';
import { DriveController } from '../src/game/driveController';
import { Input } from '../src/core/input';
import { fitKit, driftEffects, Effect } from '../src/game/garage';
import driftCfg from '../src/config/drift.json';

function mkInput(): Input {
  const i = Object.create(Input.prototype) as Input & Record<string, unknown>;
  Object.assign(i, { keys: new Set(), pressed: new Set(), padPrev: [], padPressed: new Set(), virt: { throttle: 0, brake: 0, handbrake: 0, steer: 0, steering: false }, steerKb: 0, mouseDX: 0, mouseDY: 0, wheel: 0 });
  (i as any).pad = () => null;
  return i;
}
const FR = 1 / 60;
interface Res { hold: number; band: number; sd: number; spins: number; switchOk: number; switchT: number; kmh: number; liftEntry: boolean; maxA: number }

// policy: d = drift side (+1 = left drift in this sim: beta>0 means nose left of travel). keys only, reaction delay.
function play(spec: VehicleSpec, loose: number, script: 'hold' | 'switch' | 'lift', target = 30, delay = 0.12): Res {
  const sim = new VehicleSim(spec, new PlaneGround(0, 0, loose, 0));
  sim.reset(0, 0, 0); sim.mode = '2H'; sim.rearLock = !!spec.driveline.rearLocker;
  const ctl = new DriveController(); const inp = mkInput(); const K = inp.keys as Set<string>;
  const hist: number[] = []; // delayed beta (deg, signed)
  const r: Res = { hold: 0, band: 0, sd: 0, spins: 0, switchOk: 0, switchT: 0, kmh: 0, liftEntry: false, maxA: 0 };
  let sumA = 0, sumA2 = 0, nA = 0, sumV = 0, nV = 0, phase = 0, side = 1, switchStart = -1;
  const speedTarget = loose > 0.5 ? 13 : 16.7;
  const T = script === 'switch' ? 16 : 14;
  for (let f = 0; f < T / FR; f++) {
    const t = f * FR;
    const vL = sim.vel.dot(sim.fwd), vT = sim.vel.dot(sim.right);
    const beta = (Math.atan2(vT, Math.abs(vL)) * 180) / Math.PI;
    hist.push(beta);
    const seen = hist[Math.max(0, hist.length - 1 - Math.round(delay / FR))];
    K.clear();
    if (t < 6) { if (sim.speed < speedTarget) K.add('KeyW'); }
    else if (phase === 0) {
      // entry
      if (script === 'lift') {
        // feint: flick right 0.35 s, then left with throttle off 0.4 s, then throttle on (no handbrake)
        if (t < 6.35) { K.add('KeyD'); }
        else if (t < 6.75) { K.add('KeyA'); }
        else { phase = 1; }
      } else {
        if (t < 6.4) { K.add('KeyA'); K.add('Space'); } else phase = 1;
      }
    }
    if (phase >= 1) {
      // hold: W on; steer by the seen angle relative to target on the current side
      const a = seen * side; // + = drifting on the wanted side
      K.add('KeyW');
      const inward = side > 0 ? 'KeyA' : 'KeyD', counter = side > 0 ? 'KeyD' : 'KeyA';
      if (a < target - 8) K.add(inward);
      else if (a > target + 10) { K.add(counter); if (a > target + 25) K.delete('KeyW'); }
      if (script === 'switch' && phase === 1 && t > 10) { phase = 2; switchStart = t; side = -side; }
      if (phase === 2 && switchStart > 0 && beta * side > 15 && r.switchOk === 0) { r.switchOk = 1; r.switchT = Math.round((t - switchStart) * 100) / 100; }
    }
    // frame: controller once, physics twice
    ctl.update(FR, inp, sim);
    (inp as any).pressed.clear();
    sim.step(FR / 2); sim.step(FR / 2);
    if (t > 6.4) {
      const A = Math.abs(beta);
      if (A > 100 || vL < -1) { r.spins++; break; }
      r.maxA = Math.max(r.maxA, A);
      if (A > 15 && vL > 4) r.hold += FR;
      if (A > 20 && A < 45 && vL > 4) r.band += FR;
      if (A > 15) { sumA += A; sumA2 += A * A; nA++; }
      sumV += Math.hypot(vL, vT); nV++;
      if (script === 'lift' && A > 15 && t < 8) r.liftEntry = true;
    }
  }
  const m = nA ? sumA / nA : 0;
  r.sd = nA ? Math.round(Math.sqrt(Math.max(0, sumA2 / nA - m * m)) * 10) / 10 : 0;
  r.kmh = nV ? Math.round((sumV / nV) * 36) / 10 : 0;
  r.hold = Math.round(r.hold * 100) / 100; r.band = Math.round(r.band * 100) / 100; r.maxA = Math.round(r.maxA);
  return r;
}

const CARS = ['patrol', 'lc76', 'jeep', 'gmc', 'lc200', 'bmw_m4_f82', 'nissan_s14', 'supra_gr', 'ferrari_f40', 'mustang_gt500', 'g63_amg', 'ford_f150_raptor'];
const SPORTS = ['bmw_m4_f82', 'nissan_s14', 'supra_gr', 'mustang_gt500'];
const spec = (k: string) => fitKit(structuredClone(getSpec(k)), driftEffects(k));

/**
 * Keys only (W, A/D, Space), 120 ms reaction, through the real Input.controls keyboard ramp, DriveController assist and
 * VehicleSim (60 fps frames, 120 Hz physics). Hold = keep a 30 deg drift for 7.6 s after a handbrake entry; switch =
 * flip to the other side after 3.6 s. On asphalt; the sand runs are reported only (2H + welded rear digs in from rest).
 */
describe('drift feel with a keyboard player (drift mode, assist on)', () => {
  it('no car spins; every car switches sides; the sports cars hold their drift (no pendulum)', () => {
    const rows: Record<string, unknown> = {};
    for (const k of CARS) {
      const h = play(spec(k), 0, 'hold'), s = play(spec(k), 0, 'switch');
      rows[k] = { hold: h.hold, sd: h.sd, max: h.maxA, switch: s.switchT };
      expect(h.spins + s.spins, k).toBe(0);
      expect(s.switchOk, k).toBe(1);
      expect(h.hold, k).toBeGreaterThan(SPORTS.includes(k) ? 5 : 4.5);
    }
    console.log('DRIFT FEEL', JSON.stringify(rows));
  });

  it('counterMix 1 (no stacking of player + assist counter-steer) holds longer than plain addition', () => {
    const A = driftCfg.assist as Record<string, number>;
    const was = A.counterMix;
    const total = () => SPORTS.reduce((t, k) => t + play(spec(k), 0, 'hold').hold, 0);
    A.counterMix = 0;
    const stacked = total();
    A.counterMix = 1;
    const mixed = total();
    A.counterMix = was;
    expect(mixed).toBeGreaterThan(stacked * 1.2);
  });
});
