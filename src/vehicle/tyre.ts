// Tyre model (pure TS). Combined-slip "similarity" model: normalised slips sx = κ/κpeak, sy = tanα/tanαpeak,
// force magnitude μ·Fz·shape(|s|) along the slip direction. Parameters depend on inflation pressure and sand type.
import { PSI_TO_KPA } from '../sand/sink';

export interface TyreSpec {
  radius: number; // m (unloaded)
  width: number; // m
  mu_hard: number; // peak friction on compacted ground at nominal pressure
  mu_sand: number; // peak friction on loose sand at nominal pressure
  kappaPeak: number; // slip ratio at peak (hard)
  alphaPeakDeg: number; // slip angle at peak (hard, nominal pressure)
  nominalPsi: number;
  shapeHard: number; // Pacejka-like C (higher = sharper drop after peak)
  shapeSand: number;
  sidewall_m: number; // sidewall height (for bulge / deflection)
  /** rear-axle friction scale (drift balance: < 1 = rear lets go before the front). Optional, default 1. */
  rearGrip?: number;
  /** load sensitivity: fractional drop of peak μ per unit of (load / static corner load − 1). Racing slicks ~0.1-0.2. */
  loadSens?: number;
  /** soft-peak slide grip (drift classes, drift.json): past the peak the force eases down to this fraction of the peak
   *  instead of following the Pacejka tail. Optional; absent = Pacejka tail only. */
  slideGrip?: number;
  /** how fast the force eases from the peak to slideGrip, per unit of normalised slip past the peak (default 1.2) */
  slideFalloff?: number;
}

export interface TyreState {
  mu: number;
  kappaPeak: number;
  tanAlphaPeak: number;
  C: number;
  B: number;
  /** extra rolling radius loss from deflection (m) */
  deflection: number;
  /** contact patch length (m) */
  patchLen: number;
  /** soft-peak slide grip fraction (0 = off) and its falloff rate */
  slideGrip: number;
  slideFalloff: number;
}

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

/**
 * Tyre parameters for a pressure (psi), sand looseness (0..1) and load (N).
 * ASSUMPTION (DECISIONS W3.4): airing down from 30 to 12 psi roughly doubles the contact patch length (deflection
 * grows ~1/p), raises peak grip on loose sand ~25 %, lowers it slightly on hard ground (sidewall squirm), and
 * softens cornering stiffness (peak slip angle grows).
 */
export function tyreState(t: TyreSpec, psi: number, loose: number, load: number, out: TyreState): TyreState {
  const p = clamp(psi, 6, 45);
  const l = clamp(loose, 0, 1);
  const pn = t.nominalPsi;
  // vertical deflection ≈ load / (pressure * k): contact patch length from chord of the deflected circle
  const pk = (p * PSI_TO_KPA + 55) * 1000; // Pa, same carcass model as the sink model
  const area = Math.max(load, 0) / pk; // m²
  // ASSUMPTION: effective patch width ≈ 0.6 × section width at road pressure (rounded shoulders)
  const patchLen = clamp(area / (t.width * 0.6), 0.05, t.radius * 1.2);
  const defl = clamp((patchLen * patchLen) / (8 * t.radius), 0, t.sidewall_m * 0.6);
  const softness = clamp((pn - p) / pn, -0.5, 0.75); // + when aired down
  const muHard = t.mu_hard * (1 - 0.06 * Math.max(softness, 0));
  const muSand = t.mu_sand * (1 + 0.38 * softness);
  out.mu = muHard * (1 - l) + muSand * l;
  out.kappaPeak = t.kappaPeak * (1 + 0.6 * l) * (1 + 0.4 * Math.max(softness, 0));
  const aPk = t.alphaPeakDeg * (1 + 0.9 * Math.max(softness, 0)) * (1 + 0.5 * l);
  out.tanAlphaPeak = Math.tan((aPk * Math.PI) / 180);
  out.C = t.shapeHard * (1 - l) + t.shapeSand * l;
  out.B = Math.tan(Math.PI / (2 * out.C));
  out.deflection = defl;
  out.patchLen = patchLen;
  out.slideGrip = t.slideGrip ?? 0;
  out.slideFalloff = t.slideFalloff ?? 1.2;
  return out;
}

/** Normalised force shape: 0 at s=0, 1 at s=1 (peak), falls off after depending on C. */
export function shape(s: number, B: number, C: number): number {
  return Math.sin(C * Math.atan(B * s));
}

/**
 * Shape with the optional soft-peak slide tail (drift spec rule 1, lateral grip): up to the peak it is the Pacejka
 * shape; past it the force eases from 1 down to slideGrip (continuous at s = 1, where the Pacejka slope is 0).
 * latShare = sy² / s², the sideways share of the slip: the tail only replaces that share, so a spinning driven wheel
 * keeps its drive force (a full tail there cut the push and the car stalled sideways, tests/drift.test.ts).
 */
export function slideShape(s: number, st: TyreState, latShare = 1): number {
  const base = shape(s, st.B, st.C);
  if (st.slideGrip <= 0 || s <= 1) return base;
  const tail = st.slideGrip + (1 - st.slideGrip) * Math.exp(-st.slideFalloff * (s - 1));
  return base + (tail - base) * latShare;
}

/**
 * Combined slip force (Fx along tyre forward, Fy along tyre right) for slip velocities.
 * vRef regularises low speed so the model behaves like a stiff damper near standstill.
 */
export function tyreForce(
  st: TyreState, fz: number, grip: number, wheelSurf: number, vLong: number, vLat: number, vRefL: number, vRefS: number, out: [number, number],
): [number, number] {
  if (fz <= 0) {
    out[0] = 0;
    out[1] = 0;
    return out;
  }
  const kappa = (wheelSurf - vLong) / Math.max(Math.abs(vLong), vRefL);
  const tanA = vLat / Math.max(Math.abs(vLong), vRefS);
  const sx = kappa / st.kappaPeak;
  const sy = tanA / st.tanAlphaPeak;
  const s = Math.sqrt(sx * sx + sy * sy);
  if (s < 1e-9) {
    out[0] = 0;
    out[1] = 0;
    return out;
  }
  const F = st.mu * grip * fz * slideShape(s, st, (sy * sy) / (s * s));
  out[0] = (F * sx) / s;
  out[1] = (-F * sy) / s;
  return out;
}
