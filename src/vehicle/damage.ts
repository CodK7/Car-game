// Vehicle damage state (pure TypeScript, no DOM/WebGL): zone damage from impacts, and what it does to the car
// (engine power, radiator heat, steering pull, bent suspension). VehicleSim feeds impacts; VehicleView reads
// `events` to dent the body mesh. Data: src/config/damage.json.
import cfg from '../config/damage.json';

export type Zone = 'front' | 'rear' | 'left' | 'right' | 'roof' | 'under';
export type Hardness = keyof typeof cfg.impact.hardness;

/** one dent for the view: body-frame point, body-frame inward direction, depth (m) */
export interface DentEvent { x: number; y: number; z: number; nx: number; ny: number; nz: number; depth: number; zone: Zone }

export const DAMAGE = cfg;

export class Damage {
  zones: Record<Zone, number> = { front: 0, rear: 0, left: 0, right: 0, roof: 0, under: 0 };
  engine = 0;
  /** per wheel (FL, FR, RL, RR) bent suspension 0..1 */
  susp = [0, 0, 0, 0];
  /** signed steering pull (rad, + = right) from bent steering/front corners */
  steerPull = 0;
  /** dents waiting for the view (cleared by the view) */
  events: DentEvent[] = [];
  /** number of recorded impacts and the hardest one (m/s), for HUD / tests */
  hits = 0;
  hardest = 0;
  /** last impact (for sound/camera): speed m/s and sim time */
  lastImpact = { speed: 0, time: -1, severity: 0 };
  /** whether damage is enabled (settings) */
  enabled = true;

  /** overall 0..1 (HUD) */
  get total(): number {
    const z = this.zones;
    const zoneAvg = (z.front + z.rear + z.left + z.right + z.roof + z.under) / 6;
    const zoneMax = Math.max(z.front, z.rear, z.left, z.right, z.roof, z.under);
    return Math.min(1, 0.5 * zoneMax + 0.3 * zoneAvg + 0.2 * this.engine);
  }

  /** engine power multiplier */
  get powerMult(): number {
    return 1 - cfg.effects.enginePowerLossMax * this.engine;
  }

  /** radiator damage multiplies the coolant heat input */
  get heatMult(): number {
    return 1 + (cfg.effects.radiatorHeatMult - 1) * this.zones.front;
  }

  /** spring-force multiplier for wheel i: a bent arm lets that corner sag */
  springMult(i: number): number {
    return 1 - cfg.effects.suspSagMax * this.susp[i];
  }

  /** severity 0..1 of an impact at closing speed v (m/s) on a surface of the given hardness */
  static severity(v: number, hard: Hardness, minSpeed = cfg.impact.minSpeed): number {
    const I = cfg.impact;
    if (v <= minSpeed) return 0;
    return Math.min(1, Math.pow((v - minSpeed) / I.refSpeed, I.exponent) * I.hardness[hard]);
  }

  /**
   * Record an impact. p = body-frame contact point, n = body-frame inward direction (into the car), v = closing
   * speed (m/s). halfL / halfW = body footprint half sizes, zF/zR = front/rear axle z (body frame).
   */
  impact(p: { x: number; y: number; z: number }, n: { x: number; y: number; z: number }, v: number, hard: Hardness, time: number,
    geo: { halfW: number; zFront: number; zRear: number; yTop: number }, minSpeed?: number): number {
    if (!this.enabled) return 0;
    const sev = Damage.severity(v, hard, minSpeed);
    if (sev <= 0) return 0;
    const zone = Damage.zoneOf(p, n, geo);
    const z = this.zones;
    z[zone] = Math.min(1, z[zone] + sev);
    const E = cfg.effects;
    // engine/radiator sit behind the front bumper; a hard rear or side hit shakes it a little too
    this.engine = Math.min(1, this.engine + sev * (zone === 'front' ? E.frontToEngine : zone === 'under' ? 0.15 : 0.05));
    // wheel nearest the contact takes a share (bent arm / axle) when the hit is low and near a corner
    const lenH = (geo.zRear - geo.zFront) / 2;
    const front = p.z < (geo.zFront + geo.zRear) / 2;
    const left = p.x < 0;
    const wi = (front ? 0 : 2) + (left ? 0 : 1);
    const cornerness = Math.min(1, Math.abs(p.x) / geo.halfW) * Math.min(1, Math.abs(p.z - (geo.zFront + geo.zRear) / 2) / Math.max(lenH, 0.5));
    if (zone !== 'roof') this.susp[wi] = Math.min(1, this.susp[wi] + sev * (zone === 'under' ? 0.6 : 0.35 + 0.65 * cornerness));
    // steering pull: front-corner hits knock the toe out (pull toward the hit side)
    if (front && zone !== 'roof' && zone !== 'rear') {
      const maxPull = (E.steerPullMaxDeg * Math.PI) / 180;
      this.steerPull = Math.max(-maxPull, Math.min(maxPull, this.steerPull + (left ? -1 : 1) * sev * E.cornerToSteer * maxPull * (0.4 + cornerness)));
    }
    const V = cfg.visual;
    if (this.events.length < 64) this.events.push({ x: p.x, y: p.y, z: p.z, nx: n.x, ny: n.y, nz: n.z, depth: V.dentDepthMax_m * Math.min(1, sev * 1.4), zone });
    this.hits++;
    this.hardest = Math.max(this.hardest, v);
    this.lastImpact = { speed: v, time, severity: sev };
    return sev;
  }

  static zoneOf(p: { x: number; y: number; z: number }, n: { x: number; y: number; z: number }, geo: { halfW: number; zFront: number; zRear: number; yTop: number }): Zone {
    if (n.y < -0.6 || p.y > geo.yTop - 0.15) return 'roof';
    if (n.y > 0.6) return 'under';
    // horizontal: compare the push direction (into the car) with the body axes
    if (Math.abs(n.z) >= Math.abs(n.x)) return n.z > 0 ? 'front' : 'rear';
    return n.x > 0 ? 'left' : 'right';
  }

  repair(): void {
    for (const k of Object.keys(this.zones) as Zone[]) this.zones[k] = 0;
    this.engine = 0;
    this.susp = [0, 0, 0, 0];
    this.steerPull = 0;
    this.events.length = 0;
    this.hits = 0;
    this.hardest = 0;
    this.repaired++;
  }
  /** bumps on every repair so the view can restore the mesh */
  repaired = 0;

  /** repair cost (garage money) */
  get repairCost(): number {
    return Math.round(this.total * 100 * cfg.repair.costPerPercent);
  }
}
