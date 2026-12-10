// Procedural engine synthesiser (pure TS, no DOM): runs inside the AudioWorklet and in Vitest.
// Model: the crank angle advances with rpm; each cylinder fires at its slot in the firing order and launches a smooth
// exhaust pressure pulse into its bank's exhaust (a few resonators = pipe formants). Banks are panned slightly, so a
// cross-plane V8's uneven per-bank firing gives the burble while an I6 stays smooth. On top: diesel knock, mechanical
// noise, intake roar, turbo whine/hiss, blow-off flutter, limiter-cut pops and overrun crackle.
// "Tuned" exhaust (params.tuned 0..1, config `tune`): raspier straight-pipe tone, a burble window after every lift-off
// with crackles and heavy bangs (backfire), and loud bangs while bouncing on the rev limiter.
// Every control is smoothed per sample (no zipper noise or clicks); pulses are raised-cosine (no steps).

export interface EngineCfg {
  cylinders: number;
  firingOrder: number[];
  bankOf: number[];
  bankFormants: number[][];
  bankPan: number[];
  pulseWidthMs: number;
  cylVar: number;
  jitter: number;
  knock: number;
  mech: number;
  crackle: number;
  limiterPops: number;
  intake: number;
  gain: number;
  tune?: Partial<TuneCfg>;
  /** muffler: low-pass cutoff (Hz) of the whole exhaust note; 0 / absent = open race pipe. Opens up with load and the
   * tuned exhaust. A quiet luxury V8 sits low, a straight-through race pipe has none. */
  muffleHz?: number;
  /** tailpipe resonance: feedback comb (delay ms, feedback 0..0.7) = the car's own pipe length / box colouring */
  pipeMs?: number;
  pipeFb?: number;
  /** idle cam lope: rpm wobble (rpm) near idle, fading out by ~1400 rpm (big-cam / old V8 hunting idle) */
  lope?: number;
  /** scales turbo whine, hiss and blow-off flutter (big single turbo vs small twins) */
  turboGain?: number;
}
/** tuned-exhaust character (applied in proportion to EngineParams.tuned) */
export interface TuneCfg {
  /** seconds of burble after a lift-off from high rpm (scaled by how high the rpm was) */
  burbleTime: number;
  burbleMinRpm: number;
  /** per-firing chance of a crackle / a heavy bang inside the burble window */
  burbleCrackle: number;
  burbleBang: number;
  /** per-firing chance of a bang while the limiter cuts fuel, and the chance of one when the cut ends */
  limiterBang: number;
  cutReleaseBang: number;
  bangGain: number;
  /** soft-clip drive on the exhaust pulses (straight-pipe rasp) */
  rasp: number;
  /** extra low formant (big-bore exhaust boom) */
  boom: number;
}
const TUNE_DEFAULT: TuneCfg = { burbleTime: 1.1, burbleMinRpm: 1900, burbleCrackle: 0.3, burbleBang: 0.06, limiterBang: 0.35, cutReleaseBang: 0.9, bangGain: 1, rasp: 0.6, boom: 0.4 };
export interface TurboCfg {
  whineHzMin: number; whineHzMax: number; whineGain: number; hissGain: number; flutterHz: number; flutterGain: number; flutterTime: number;
}
export interface EngineParams {
  rpm: number;
  load: number; // 0..1 torque fraction
  throttle: number;
  boost: number; // 0..1
  cut: boolean; // rev limiter fuel cut active
  turbo: boolean;
  flutter: number; // blow-off valve strength 0..1
  pitch: number; // Doppler factor (1 = none)
  gain: number;
  redline: number;
  active: boolean;
  /** tuned exhaust amount 0 (stock) .. 1 (full) */
  tuned: number;
  /** per-layer gains for the audition panel */
  layers: { pulses: number; intake: number; turbo: number; mech: number; pops: number };
}

class Biquad {
  b0 = 0; b1 = 0; b2 = 0; a1 = 0; a2 = 0; z1 = 0; z2 = 0;
  /** RBJ band-pass, 0 dB peak gain */
  bp(f: number, q: number, sr: number): this {
    const w = (2 * Math.PI * Math.min(f, sr * 0.45)) / sr;
    const al = Math.sin(w) / (2 * q), c = Math.cos(w), a0 = 1 + al;
    this.b0 = al / a0; this.b1 = 0; this.b2 = -al / a0; this.a1 = (-2 * c) / a0; this.a2 = (1 - al) / a0;
    return this;
  }
  hp(f: number, q: number, sr: number): this {
    const w = (2 * Math.PI * Math.min(f, sr * 0.45)) / sr;
    const al = Math.sin(w) / (2 * q), c = Math.cos(w), a0 = 1 + al;
    this.b0 = (1 + c) / 2 / a0; this.b1 = -(1 + c) / a0; this.b2 = (1 + c) / 2 / a0; this.a1 = (-2 * c) / a0; this.a2 = (1 - al) / a0;
    return this;
  }
  run(x: number): number {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
}

export type EngineParamsIn = Partial<Omit<EngineParams, 'layers'>> & { layers?: Partial<EngineParams['layers']> };

interface Burst { env: number; decay: number; amp: number; }

export class EngineDsp {
  readonly p: EngineParams;
  /** total firings (tests) and an optional log of [sampleIndex, bank] */
  firings = 0;
  log: number[][] | null = null;
  private sr: number;
  private seed: number;
  private slotPos = 0; // fraction of the way to the next firing slot
  private next = 0; // next firing slot index
  private cylAmp: number[];
  private bankPulse: { p: number; amp: number; inc: number }[];
  private bankRes: Biquad[][];
  private bankLp: number[];
  private knockEnv = 0;
  private knockHp = new Biquad();
  private mechBp = new Biquad();
  private intakeBp = new Biquad();
  private hissHp = new Biquad();
  private popBp = new Biquad();
  private crackBp = new Biquad();
  private flutBp = new Biquad();
  private pop: Burst = { env: 0, decay: 0, amp: 0 };
  private bang: Burst = { env: 0, decay: 0, amp: 0 };
  private bangBp = new Biquad();
  private bangPh = 0;
  private bangT = 0;
  private burbleT = 0;
  private thrPrev = 0;
  private readonly tune: TuneCfg;
  private crack: Burst = { env: 0, decay: 0, amp: 0 };
  private flutterT = 0;
  private flutterPh = 0;
  private whinePh = 0;
  private wasCut = false;
  private thrHist = 0; // slow throttle follower for blow-off detection
  private rpmS: number;
  private loadS = 0;
  private thrS = 0;
  private boostS = 0;
  private gainS = 0;
  private pitchS = 1;
  private rpmPrev = 0;
  private rpmRate = 0;
  private dcL = { x: 0, y: 0 };
  private dcR = { x: 0, y: 0 };
  private nSamples = 0;
  private pipeL = new Float32Array(2048);
  private pipeR = new Float32Array(2048);
  private pipeI = 0;
  private pipeN = 0;
  private mufL = 0;
  private mufR = 0;
  private lopePh = 0;
  private lopeF = 1.6;

  constructor(readonly cfg: EngineCfg, readonly turbo: TurboCfg, sampleRate: number, seed = 12345) {
    this.sr = sampleRate;
    this.seed = seed >>> 0 || 1;
    this.p = {
      rpm: 800, load: 0, throttle: 0, boost: 0, cut: false, turbo: false, flutter: 0, pitch: 1, gain: 1, redline: 5500, active: true, tuned: 0,
      layers: { pulses: 1, intake: 1, turbo: 1, mech: 1, pops: 1 },
    };
    this.rpmS = 800;
    this.cylAmp = cfg.firingOrder.map(() => 1 + (this.rnd() * 2 - 1) * cfg.cylVar);
    this.bankPulse = [0, 1].map(() => ({ p: 1, amp: 0, inc: 0 }));
    this.bankRes = cfg.bankFormants.map(() => [new Biquad(), new Biquad(), new Biquad()]);
    this.bankLp = [0, 0];
    this.knockHp.hp(2500, 0.7, this.sr);
    this.popBp.bp(650, 0.9, this.sr);
    this.crackBp.bp(1900, 1.1, this.sr);
    this.flutBp.bp(1100, 1.4, this.sr);
    this.hissHp.hp(5000, 0.7, this.sr);
    this.bangBp.bp(240, 0.8, this.sr);
    this.tune = { ...TUNE_DEFAULT, ...(cfg.tune ?? {}) };
    this.pipeN = cfg.pipeMs ? Math.max(1, Math.min(2047, Math.round((cfg.pipeMs / 1000) * sampleRate))) : 0;
  }

  set(p: EngineParamsIn): void {
    if (p.layers) Object.assign(this.p.layers, p.layers);
    const { layers, ...rest } = p;
    void layers;
    Object.assign(this.p, rest);
  }

  private rnd(): number {
    // xorshift32
    let x = this.seed;
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    this.seed = x >>> 0;
    return this.seed / 4294967296;
  }

  private updateFilters(): void {
    const ps = this.pitchS;
    const bright = 0.85 + 0.3 * this.loadS;
    for (let b = 0; b < this.bankRes.length; b++) {
      const f = this.cfg.bankFormants[b];
      this.bankRes[b][0].bp(f[0] * ps, 1.6, this.sr);
      this.bankRes[b][1].bp(f[1] * ps * bright, 2.2, this.sr);
      this.bankRes[b][2].bp(f[2] * ps * bright, 2.8, this.sr);
    }
    this.mechBp.bp(2600 * ps, 1.2, this.sr);
    this.intakeBp.bp((180 + this.rpmS * 0.12) * ps, 1.2, this.sr);
  }

  private fire(slot: number, sampleIdx: number): void {
    const cfg = this.cfg;
    const cyl = cfg.firingOrder[slot];
    const bank = cfg.bankOf[cyl - 1];
    this.firings++;
    this.log?.push([sampleIdx, bank]);
    const p = this.p;
    const tu = this.tune, tn = p.tuned;
    if (p.cut) {
      // fuel cut: no combustion; sometimes unburnt fuel lights in the hot exhaust
      if (this.rnd() < 0.07 * cfg.limiterPops * p.layers.pops) this.trigPop(0.7 + 0.3 * this.rnd());
      if (tn > 0 && this.rnd() < tu.limiterBang * tn * p.layers.pops) this.trigBang(0.7 + 0.3 * this.rnd());
      return;
    }
    // tuned burble after a lift-off: rich overrun mixture lights in the exhaust (crackle + occasional heavy bang)
    if (tn > 0 && this.burbleT > 0 && this.thrS < 0.12) {
      const r = this.rnd();
      if (r < tu.burbleBang * tn * p.layers.pops) this.trigBang(0.55 + 0.45 * this.rnd());
      else if (r < (tu.burbleBang + tu.burbleCrackle) * tn * p.layers.pops) this.trigCrack(0.35 + 0.65 * this.rnd());
    }
    const rpmF = Math.min(1.2, this.rpmS / p.redline);
    let amp = (0.22 + 0.78 * this.loadS) * (0.55 + 0.45 * rpmF) * this.cylAmp[slot] * (1 + (this.rnd() * 2 - 1) * cfg.jitter);
    if (this.thrS < 0.04) amp *= 0.55; // overrun: weak, partly misfiring pulses
    const bp = this.bankPulse[bank];
    // pulse width: config width, but never longer than 60 % of the per-bank spacing
    const spacing = 120 / Math.max(200, this.rpmS * this.pitchS) / cfg.cylinders; // s between firings
    const w = Math.max(0.0006, Math.min(cfg.pulseWidthMs / 1000, spacing * 1.2));
    bp.p = 0;
    bp.amp = amp;
    bp.inc = 1 / (w * this.sr);
    this.knockEnv = Math.max(this.knockEnv, cfg.knock * amp * (0.4 + 0.6 * this.loadS));
    // overrun crackle (petrol, lifting off at high rpm while rpm is falling)
    if (this.thrS < 0.05 && this.rpmS > 2200 && this.rpmRate < -60) {
      const ch = cfg.crackle * 0.07 * Math.min(1, (this.rpmS - 2200) / 2500) * p.layers.pops;
      if (this.rnd() < ch) this.trigCrack(0.25 + 0.6 * this.rnd());
    }
  }

  private trigCrack(a: number): void {
    this.crack.env = 1;
    this.crack.amp = a;
    this.crack.decay = Math.exp(-1 / ((0.002 + this.rnd() * 0.006) * this.sr));
  }

  /** heavy backfire: low thump (falling sine) + a band-passed blast */
  private trigBang(a: number): void {
    if (this.bang.env > 0.3) return; // one bang at a time
    this.bang.env = 1;
    this.bang.amp = a;
    this.bang.decay = Math.exp(-1 / ((0.025 + this.rnd() * 0.035) * this.sr));
    this.bangPh = 0;
    this.bangT = 0;
  }

  private trigPop(a: number): void {
    this.pop.env = 1;
    this.pop.amp = a;
    this.pop.decay = Math.exp(-1 / ((0.012 + this.rnd() * 0.02) * this.sr));
  }

  /** Writes n samples to L/R (overwrites). */
  process(L: Float32Array, R: Float32Array, n: number): void {
    const p = this.p;
    if (!p.active && this.gainS < 1e-4) {
      L.fill(0, 0, n);
      if (R !== L) R.fill(0, 0, n);
      return;
    }
    const sr = this.sr;
    const k = 1 - Math.exp(-1 / (0.03 * sr)); // 30 ms smoothing
    const kG = 1 - Math.exp(-1 / (0.02 * sr));
    const cfg = this.cfg, t = this.turbo, lay = p.layers;
    const nb = this.bankRes.length;
    const panL = cfg.bankPan.map((x) => Math.cos(((x + 1) * Math.PI) / 4));
    const panR = cfg.bankPan.map((x) => Math.sin(((x + 1) * Math.PI) / 4));
    // block-rate: filters, cut edge, blow-off detection
    this.updateFilters();
    const tu = this.tune, tn = p.tuned;
    if (this.wasCut && !p.cut && this.rnd() < 0.6 * cfg.limiterPops * lay.pops) this.trigPop(0.8 + 0.4 * this.rnd());
    if (this.wasCut && !p.cut && tn > 0 && this.rnd() < tu.cutReleaseBang * tn * lay.pops) this.trigBang(0.8 + 0.2 * this.rnd());
    this.wasCut = p.cut;
    const dtBlock = n / sr;
    // lift-off from high rpm opens the burble window (longer the higher the rpm)
    if (tn > 0 && this.thrPrev > 0.35 && p.throttle < 0.12 && this.rpmS > tu.burbleMinRpm) {
      this.burbleT = tu.burbleTime * (0.5 + Math.min(1, (this.rpmS - tu.burbleMinRpm) / Math.max(500, p.redline - tu.burbleMinRpm)));
    }
    if (p.throttle > 0.3) this.burbleT = 0;
    this.burbleT = Math.max(0, this.burbleT - dtBlock);
    this.thrPrev = p.throttle;
    const rasp = tu.rasp * tn, boom = 1 + tu.boom * tn;
    if (p.turbo && p.flutter > 0 && this.thrHist > 0.55 && p.throttle < 0.2 && this.boostS > 0.4 && this.flutterT <= 0) this.flutterT = t.flutterTime;
    this.thrHist += (p.throttle - this.thrHist) * Math.min(1, dtBlock / 0.25);
    this.rpmRate = (this.rpmS - this.rpmPrev) / dtBlock;
    this.rpmPrev = this.rpmS;
    const g0 = cfg.gain * 0.5;
    const ncyl = cfg.firingOrder.length;
    // muffler cut-off for this block: opens with load and with the tuned exhaust (one-pole low-pass)
    const muf = cfg.muffleHz ? 1 - Math.exp((-2 * Math.PI * Math.min(sr * 0.45, cfg.muffleHz * (1 + 0.7 * tn) * (0.75 + 0.5 * this.loadS))) / sr) : 1;
    const pfb = Math.min(0.7, Math.max(0, cfg.pipeFb ?? 0)), pN = this.pipeN, pNorm = 1 - pfb * 0.5;
    const lope = cfg.lope ?? 0, tg = cfg.turboGain ?? 1;
    for (let i = 0; i < n; i++) {
      this.rpmS += (p.rpm - this.rpmS) * k;
      this.loadS += (p.load - this.loadS) * k;
      this.thrS += (p.throttle - this.thrS) * k;
      this.boostS += ((p.turbo ? p.boost : 0) - this.boostS) * k;
      this.pitchS += (p.pitch - this.pitchS) * k;
      this.gainS += ((p.active ? p.gain : 0) - this.gainS) * kG;
      // idle cam lope: the idle hunts a little (slow wobble with a drifting rate), gone by ~1400 rpm
      let rpmFire = this.rpmS;
      if (lope > 0 && this.rpmS < 1400) {
        this.lopePh += this.lopeF / sr;
        if (this.lopePh > 1) {
          this.lopePh -= 1;
          this.lopeF = 1.2 + this.rnd() * 0.9;
        }
        rpmFire += lope * Math.min(1, (1400 - this.rpmS) / 600) * Math.sin(2 * Math.PI * this.lopePh);
      }
      // crank: one engine cycle = 2 revolutions; slots are evenly spaced in crank angle (firing order picks the cylinder)
      this.slotPos += ((Math.max(0, rpmFire) * this.pitchS) / 120 / sr) * ncyl;
      while (this.slotPos >= 1) {
        this.slotPos -= 1;
        this.fire(this.next, this.nSamples + i);
        this.next = (this.next + 1) % ncyl;
      }
      let l = 0, r = 0;
      for (let b = 0; b < nb; b++) {
        const bp = this.bankPulse[b];
        let e = 0;
        if (bp.p < 1) {
          e = bp.amp * 0.5 * (1 - Math.cos(2 * Math.PI * bp.p));
          bp.p += bp.inc;
        }
        this.bankLp[b] += (e - this.bankLp[b]) * 0.25;
        const rs = this.bankRes[b];
        let y = (this.bankLp[b] * 0.9 * boom + rs[0].run(e) * 1.4 * boom + rs[1].run(e) * 0.7 + rs[2].run(e) * 0.3 * (0.5 + this.loadS) * (1 + rasp)) * lay.pulses;
        // straight-pipe rasp: asymmetric soft clip adds odd + even harmonics, more under load
        if (rasp > 0) {
          const x = y * (1 + rasp * (2 + 4 * this.loadS));
          y = ((x + 0.15 * x * Math.abs(x)) / (1 + Math.abs(x))) * (1 + rasp * 0.5);
        }
        l += y * panL[b];
        r += y * panR[b];
      }
      // diesel knock / combustion clatter
      let c = 0;
      if (this.knockEnv > 1e-4) {
        c += this.knockHp.run((this.rnd() * 2 - 1) * this.knockEnv) * 0.5 * lay.pulses;
        this.knockEnv *= 0.985;
      }
      const rpmF = Math.min(1.3, this.rpmS / p.redline);
      // mechanical whirr
      c += this.mechBp.run(this.rnd() * 2 - 1) * cfg.mech * (0.3 + rpmF) * lay.mech;
      // intake roar
      c += this.intakeBp.run(this.rnd() * 2 - 1) * cfg.intake * this.thrS * Math.pow(rpmF, 1.3) * 1.6 * lay.intake;
      // turbo whine + hiss + blow-off flutter
      if (p.turbo) {
        const fw = (t.whineHzMin + (t.whineHzMax - t.whineHzMin) * this.boostS) * this.pitchS;
        this.whinePh += fw / sr;
        if (this.whinePh > 1) this.whinePh -= 1;
        c += Math.sin(2 * Math.PI * this.whinePh) * t.whineGain * tg * this.boostS * this.boostS * lay.turbo;
        c += this.hissHp.run(this.rnd() * 2 - 1) * t.hissGain * tg * this.boostS * this.thrS * lay.turbo;
        if (this.flutterT > 0) {
          this.flutterPh += t.flutterHz / sr;
          if (this.flutterPh > 1) this.flutterPh -= 1;
          const env = this.flutterT / t.flutterTime;
          const m = Math.pow(Math.abs(Math.sin(Math.PI * this.flutterPh)), 3);
          c += this.flutBp.run(this.rnd() * 2 - 1) * t.flutterGain * tg * p.flutter * env * m * 3 * lay.turbo;
          this.flutterT -= 1 / sr;
        }
      }
      // pops and crackle
      if (this.pop.env > 1e-4) {
        const x = this.popBp.run((this.rnd() * 2 - 1) * this.pop.env * this.pop.amp) * 2.2;
        c += x;
        l += x * 0.3; // a pop shakes the whole exhaust
        r += x * 0.3;
        this.pop.env *= this.pop.decay;
      }
      if (this.crack.env > 1e-4) {
        c += this.crackBp.run((this.rnd() * 2 - 1) * this.crack.env * this.crack.amp) * 1.8 * (1 + tn);
        this.crack.env *= this.crack.decay;
      }
      if (this.bang.env > 1e-4) {
        const be = this.bang.env * this.bang.amp * tu.bangGain;
        this.bangT += 1 / sr;
        this.bangPh += (55 + 110 * Math.exp(-this.bangT * 40)) / sr;
        const atk = Math.min(1, this.bangT / 0.0015);
        const x = (Math.sin(2 * Math.PI * this.bangPh) * 1.6 + this.bangBp.run(this.rnd() * 2 - 1) * 3.2) * be * atk;
        c += x;
        l += x * 0.25;
        r += x * 0.25;
        this.bang.env *= this.bang.decay;
      }
      let oL = (l + c) * g0 * this.gainS;
      let oR = (r + c) * g0 * this.gainS;
      // the car's own tailpipe (comb resonance) and muffler (low-pass)
      if (pN > 0) {
        const j = (this.pipeI - pN + 2048) & 2047;
        oL = (oL + pfb * this.pipeL[j]) * pNorm;
        oR = (oR + pfb * this.pipeR[j]) * pNorm;
        this.pipeL[this.pipeI] = oL;
        this.pipeR[this.pipeI] = oR;
        this.pipeI = (this.pipeI + 1) & 2047;
      }
      if (muf < 1) {
        this.mufL += (oL - this.mufL) * muf;
        this.mufR += (oR - this.mufR) * muf;
        oL = this.mufL;
        oR = this.mufR;
      }
      // DC blocker (the pulses are one-sided) + soft clip
      const yl = oL - this.dcL.x + 0.995 * this.dcL.y; this.dcL.x = oL; this.dcL.y = yl; oL = yl;
      const yr = oR - this.dcR.x + 0.995 * this.dcR.y; this.dcR.x = oR; this.dcR.y = yr; oR = yr;
      L[i] = oL / (1 + Math.abs(oL) * 0.4);
      if (R !== L) R[i] = oR / (1 + Math.abs(oR) * 0.4);
    }
    this.nSamples += n;
  }
}
