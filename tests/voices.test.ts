// Every car must sound like itself: render each car's engine voice (src/config/audio.json vehicles.<car>.voice) through
// the real DSP over the same script (idle, full-throttle rev to the redline, lift-off) and compare simple acoustic
// features. Two cars whose features are all within a few per cent would sound the same to the player.
import { describe, expect, it } from 'vitest';
import { EngineDsp, EngineCfg, TurboCfg } from '../src/audio/engineDsp';
import { engineVoice } from '../src/audio/audioSystem';
import cfg from '../src/config/audio.json';
import { getSpec } from '../src/vehicle/vehicleSim';

const SR = 24000;
const CARS = Object.keys(cfg.vehicles).filter((k) => !k.startsWith('_'));

interface Feat { idleRms: number; idleZcr: number; idleLow: number; revRms: number; revZcr: number; revLow: number; liftZcr: number }

function render(car: string): Feat {
  const va = (cfg.vehicles as unknown as Record<string, { engine: string; flutter: number; tuned?: number; voice?: Record<string, unknown> }>)[car];
  const spec = getSpec(car);
  const e = spec.engine;
  const dsp = new EngineDsp(engineVoice(va.engine, va.voice) as unknown as EngineCfg, cfg.turbo as TurboCfg, SR, 99);
  const L = new Float32Array(128), R = new Float32Array(128);
  const acc = () => ({ e: 0, lo: 0, z: 0, n: 0, prev: 0, lp: 0 });
  const seg = { idle: acc(), rev: acc(), lift: acc() };
  const a = 1 - Math.exp((-2 * Math.PI * 250) / SR);
  const total = 4.5;
  for (let t = 0; t < total; t += 128 / SR) {
    const idle = t < 1.5, rev = t >= 1.5 && t < 3.5;
    const f = rev ? (t - 1.5) / 2 : 0;
    const rpm = idle ? e.idleRpm : rev ? e.idleRpm + (e.redlineRpm - e.idleRpm) * f : Math.max(e.idleRpm, e.redlineRpm - (t - 3.5) * 2500);
    dsp.set({ rpm, load: rev ? 1 : 0, throttle: rev ? 1 : 0, boost: rev ? Math.min(1, f * 2) : 0, turbo: !!e.turbo, flutter: va.flutter, redline: e.redlineRpm, tuned: va.tuned ?? 0, cut: false });
    dsp.process(L, R, 128);
    const s = idle ? seg.idle : rev ? seg.rev : seg.lift;
    if (idle && t < 0.5) continue; // let the smoothing settle
    for (let i = 0; i < 128; i++) {
      const x = (L[i] + R[i]) / 2;
      s.e += x * x;
      s.lp += (x - s.lp) * a;
      s.lo += s.lp * s.lp;
      if ((x >= 0) !== (s.prev >= 0)) s.z++;
      s.prev = x;
      s.n++;
    }
  }
  const rms = (s: ReturnType<typeof acc>) => Math.sqrt(s.e / s.n);
  const zcr = (s: ReturnType<typeof acc>) => (s.z / s.n) * SR;
  const low = (s: ReturnType<typeof acc>) => s.lo / Math.max(1e-12, s.e);
  return { idleRms: rms(seg.idle), idleZcr: zcr(seg.idle), idleLow: low(seg.idle), revRms: rms(seg.rev), revZcr: zcr(seg.rev), revLow: low(seg.rev), liftZcr: zcr(seg.lift) };
}

describe('per-car engine voices', () => {
  const feats = Object.fromEntries(CARS.map((c) => [c, render(c)])) as Record<string, Feat>;

  it('every car has its own voice entry and renders a finite, audible signal', () => {
    for (const c of CARS) {
      const f = feats[c];
      expect((cfg.vehicles as unknown as Record<string, { voice?: unknown }>)[c].voice, c).toBeTruthy();
      for (const v of Object.values(f)) expect(Number.isFinite(v), c).toBe(true);
      expect(f.revRms, c).toBeGreaterThan(0.01);
      expect(f.idleRms, c).toBeGreaterThan(0.002);
    }
  });

  it('no two cars sound alike (features differ by > 12 % somewhere)', () => {
    const keys = Object.keys(feats[CARS[0]]) as (keyof Feat)[];
    const rows: string[] = [];
    for (const c of CARS) rows.push(c.padEnd(12) + keys.map((k) => feats[c][k].toFixed(k.endsWith('Zcr') ? 0 : 3).padStart(8)).join(''));
    console.log('VOICES\n' + ' '.repeat(12) + keys.map((k) => k.padStart(8)).join('') + '\n' + rows.join('\n'));
    let minPair = Infinity, minName = '';
    for (let i = 0; i < CARS.length; i++)
      for (let j = i + 1; j < CARS.length; j++) {
        const a = feats[CARS[i]], b = feats[CARS[j]];
        // largest relative difference across the features
        const d = Math.max(...keys.map((k) => Math.abs(a[k] - b[k]) / Math.max(1e-9, (Math.abs(a[k]) + Math.abs(b[k])) / 2)));
        if (d < minPair) [minPair, minName] = [d, `${CARS[i]} vs ${CARS[j]}`];
      }
    console.log(`closest pair: ${minName} (${(minPair * 100).toFixed(0)} %)`);
    expect(minPair).toBeGreaterThan(0.12);
  });
});
