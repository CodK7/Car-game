// Rev in place (hajwala): at a standstill, handbrake + throttle puts the automatic in neutral, the engine reaches the
// rev limiter (limiter cut events = the bouncing the tuned exhaust bangs on), and releasing the handbrake drives off.
import { describe, expect, it } from 'vitest';
import { getSpec, VehicleSim } from '../src/vehicle/vehicleSim';
import { PlaneGround } from '../src/world/terrainData';
import { DriveController } from '../src/game/driveController';
import type { Controls, Input } from '../src/core/input';

const DT = 1 / 120;

function fakeInput(state: Partial<Controls>): Input {
  return {
    controls: (_dt: number, _sp: number, out: Controls) => Object.assign(out, { throttle: 0, brake: 0, steer: 0, handbrake: 0, clutch: 0 }, state),
    hit: () => false,
    padHit: () => false,
  } as unknown as Input;
}

describe('rev in place', () => {
  it('handbrake + gas at a standstill = neutral, engine bounces on the limiter, car stays put; release = drive', () => {
    const sim = new VehicleSim(getSpec('patrol'), new PlaneGround(0, 0, 0, 0));
    sim.reset(0, 0, 0);
    const ctl = new DriveController();
    for (let i = 0; i < 0.5 / DT; i++) sim.step(DT); // settle
    const state: Partial<Controls> = { throttle: 1, handbrake: 1 };
    const inp = fakeInput(state);
    const ev0 = sim.limiterEvents;
    let maxRpm = 0;
    for (let i = 0; i < 3 / DT; i++) {
      ctl.update(DT, inp, sim);
      sim.step(DT);
      maxRpm = Math.max(maxRpm, sim.rpm);
    }
    expect(sim.gear).toBe(0);
    expect(maxRpm).toBeGreaterThan(sim.spec.engine.limiterRpm - 50);
    expect(sim.limiterEvents - ev0).toBeGreaterThan(2);
    expect(Math.hypot(sim.pos.x, sim.pos.z)).toBeLessThan(0.5);
    state.handbrake = 0;
    for (let i = 0; i < 2 / DT; i++) {
      ctl.update(DT, inp, sim);
      sim.step(DT);
    }
    expect(sim.gear).toBeGreaterThan(0);
    expect(sim.speed).toBeGreaterThan(2);
  });
});
