// Vehicle cameras: chase (near/far, orbitable with mouse drag / right stick), bonnet, cockpit (mouse look).
// Speed-based FOV, optional impact shake. Smoothing is frame-rate independent (exp decay), the chase distance and
// height scale with the car's size, and the chase camera is pulled in front of terrain and obstacles (buildings,
// barriers) so it never ends up inside a dune or a wall.
import * as THREE from 'three';
import { bodyLayout, BodyLayout } from './vehicleMeshes';
import type { Obstacle, ObstacleSource, VehicleSim, VehicleSpec } from './vehicleSim';
import type { Input } from '../core/input';
import cfg from '../config/camera.json';

export type CamMode = 'chase' | 'far' | 'bonnet' | 'cockpit';
export const CAM_MODES: CamMode[] = ['chase', 'far', 'bonnet', 'cockpit'];

/** wrap an angle to (-PI, PI] */
export function wrapAngle(a: number): number {
  a = (a + Math.PI) % (2 * Math.PI);
  if (a < 0) a += 2 * Math.PI;
  return a - Math.PI;
}

/** exponential smoothing factor for a rate (1/s) over dt: identical result at any frame rate */
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

export class VehicleCamera {
  mode: CamMode = 'chase';
  fovBase = cfg.fovBase;
  fovSpeedGain = cfg.fovSpeedGain; // extra degrees at fovSpeedRef
  shake = true;
  /** keep a scripted orbit offset (lobby showroom / photo mode) instead of easing back behind the car */
  orbitHold = false;
  /** chase distance / height for a reference-size car (scaled per vehicle); the mouse wheel zooms `distance` */
  distance = cfg.chase.distance;
  height = cfg.chase.height;
  yawOff = 0;
  pitchOff = cfg.chase.pitch;
  /** obstacles the chase camera must stay out of (set by DriveSession.setWorld) */
  obstacles: ObstacleSource | null = null;
  private pos = new THREE.Vector3();
  /** smoothed camera offset from the car (chase): easing the offset, not the world position, so the camera does not
   * trail further behind the faster the car goes (a world-space lag of v / posRate metres) */
  private off = new THREE.Vector3();
  private look = new THREE.Vector3();
  private smoothFwd = new THREE.Vector3(0, 0, -1);
  private shakeAmp = 0;
  private init = false;
  private tv = new THREE.Vector3();
  private lastVel = new THREE.Vector3();
  private target = new THREE.Vector3();
  /** current (collision-limited, smoothed) fraction of the wanted chase distance */
  private reach = 1;
  private near: Obstacle[] = [];
  private layout: BodyLayout | null = null;
  private layoutSpec: VehicleSpec | null = null;
  private layoutAge = 0;

  constructor(readonly camera: THREE.PerspectiveCamera) {}

  /** next camera mode (C key / pad). Orbit offsets belong to the old view: start the new one straight ahead. */
  cycle(): void {
    this.setMode(CAM_MODES[(CAM_MODES.indexOf(this.mode) + 1) % CAM_MODES.length]);
  }

  setMode(m: CamMode): void {
    this.mode = m;
    this.yawOff = 0;
    this.pitchOff = cfg.chase.pitch;
    this.snap();
  }

  /** jump to the target this frame (teleport, reset, vehicle swap): no easing across the jump */
  snap(): void {
    this.init = false;
    this.reach = 1;
  }

  /** eye points of the body; cached (rebuilding the body shape every frame is wasteful) but refreshed now and then,
   * because a GLB body reports its own eye points only once it has loaded */
  private eyes(s: VehicleSpec): BodyLayout {
    if (!this.layout || this.layoutSpec !== s || ++this.layoutAge > 90) {
      this.layout = bodyLayout(s);
      this.layoutSpec = s;
      this.layoutAge = 0;
    }
    return this.layout;
  }

  update(dt: number, v: VehicleSim, input: Input, ground: (x: number, z: number) => number): void {
    const cam = this.camera;
    const sp = Math.abs(v.speed);
    // impact shake from sudden velocity change (landing, hitting a berm)
    const acc = this.tv.copy(v.vel).sub(this.lastVel).length() / Math.max(dt, 1e-3);
    this.lastVel.copy(v.vel);
    if (this.shake && this.init) this.shakeAmp = Math.max(this.shakeAmp * Math.exp(-dt * 6), Math.min(0.25, Math.max(0, acc - 14) * 0.006));
    else this.shakeAmp = 0;
    const fov = this.fovBase + this.fovSpeedGain * Math.min(1, sp / cfg.fovSpeedRef);
    if (Math.abs(cam.fov - fov) > 0.05) {
      cam.fov += (fov - cam.fov) * (this.init ? ease(3, dt) : 1);
      cam.updateProjectionMatrix();
    }
    if (this.mode === 'chase' || this.mode === 'far') this.chase(dt, v, input, ground);
    else this.attached(dt, v, input);
    if (this.shakeAmp > 0.001) {
      const t = performance.now() * 0.001;
      cam.position.x += Math.sin(t * 47) * this.shakeAmp * 0.3;
      cam.position.y += Math.sin(t * 59 + 1) * this.shakeAmp * 0.3;
      cam.rotateZ(Math.sin(t * 31) * this.shakeAmp * 0.05);
    }
    this.init = true;
  }

  private chase(dt: number, v: VehicleSim, input: Input, ground: (x: number, z: number) => number): void {
    const cam = this.camera;
    const far = this.mode === 'far';
    const C = cfg.chase;
    if (input.orbiting) {
      this.yawOff -= input.mouseDX * 0.005;
      this.pitchOff = Math.min(C.pitchMax, Math.max(C.pitchMin, this.pitchOff + input.mouseDY * 0.004));
    }
    const [lx, ly] = input.padLook();
    this.yawOff -= lx * dt * 2.5;
    this.pitchOff = Math.min(C.pitchMax, Math.max(C.pitchMin, this.pitchOff + ly * dt * 1.5));
    // the lobby orbit keeps adding to yawOff: wrap it, so easing back behind the car takes the short way round
    this.yawOff = wrapAngle(this.yawOff);
    if (!this.orbitHold && !input.orbiting && Math.abs(lx) < 0.01) {
      this.yawOff *= Math.exp(-dt * C.yawReturn);
      if (Math.abs(ly) < 0.01) this.pitchOff += (C.pitch - this.pitchOff) * ease(C.pitchReturn, dt);
    }
    if (input.wheel) this.distance = Math.min(C.zoomMax, Math.max(C.zoomMin, this.distance * (1 + input.wheel * 0.001)));
    // size of this car against the reference SUV
    const body = v.spec.body;
    const kL = Math.min(C.sizeMax, Math.max(C.sizeMin, body.length / C.refLength));
    const kH = Math.min(C.sizeMax, Math.max(C.heightMin, body.height / C.refHeight));
    const d = this.distance * kL * (far ? C.farScale : 1);
    const h = this.height * kH * (far ? C.farHeightScale : 1);
    // follow the body heading (smoothed; on its back or nose-down keep the last good heading)
    const f = this.tv.copy(v.fwd);
    f.y = 0;
    if (f.lengthSq() < 1e-4) f.copy(this.smoothFwd);
    f.normalize();
    this.smoothFwd.lerp(f, this.init ? ease(far ? C.followFar : C.follow, dt) : 1).normalize();
    const yaw = Math.atan2(this.smoothFwd.x, this.smoothFwd.z) + this.yawOff;
    const cp = Math.cos(this.pitchOff);
    const lookY = v.pos.y + C.lookHeight * kH;
    this.look.set(v.pos.x, lookY, v.pos.z);
    const t = this.target.set(v.pos.x - Math.sin(yaw) * d * cp, v.pos.y + h + Math.sin(this.pitchOff) * d, v.pos.z - Math.cos(yaw) * d * cp);
    // pull in in front of terrain / obstacles between the car and the camera; ease back out slowly
    const want = this.clearReach(this.look, t, ground);
    this.reach = !this.init || want < this.reach ? want : this.reach + (want - this.reach) * ease(C.reachOut, dt);
    t.lerpVectors(this.look, t, this.reach);
    const gy = ground(t.x, t.z) + C.groundClear;
    if (t.y < gy) t.y = gy;
    t.sub(v.pos);
    if (!this.init) this.off.copy(t);
    else this.off.lerp(t, ease(C.posRate, dt));
    this.pos.copy(v.pos).add(this.off);
    const gy2 = ground(this.pos.x, this.pos.z) + C.groundClear * 0.6;
    if (this.pos.y < gy2) this.pos.y = gy2;
    cam.position.copy(this.pos);
    cam.up.set(0, 1, 0);
    cam.lookAt(this.look);
  }

  /** largest fraction (C.minReach..1) of the look->camera segment that is free of terrain and obstacles */
  private clearReach(a: THREE.Vector3, b: THREE.Vector3, ground: (x: number, z: number) => number): number {
    const C = cfg.chase;
    const n = C.probes;
    const obs = this.obstacles;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    let near: Obstacle[] | null = null;
    if (obs && len > 0.5) {
      // one query around the segment midpoint covers the whole segment
      near = this.near;
      near.length = 0;
      obs.near((a.x + b.x) / 2, (a.z + b.z) / 2, len / 2 + 2, near);
      if (!near.length) near = null;
    }
    for (let i = 1; i <= n; i++) {
      const s = i / n;
      const x = a.x + (b.x - a.x) * s, y = a.y + (b.y - a.y) * s, z = a.z + (b.z - a.z) * s;
      let hit = ground(x, z) + C.groundClear * 0.5 > y;
      if (!hit && near)
        for (const o of near) {
          // obstacle circles: a wall/building blocks the view up to its top (no top = tall)
          if (o.broken) continue; // knocked-down lamp post
          const r = o.r + C.obstaclePad;
          if ((x - o.x) * (x - o.x) + (z - o.z) * (z - o.z) < r * r && (o.top === undefined || y < o.top + C.obstaclePad)) {
            hit = true;
            break;
          }
        }
      if (hit) return Math.max(C.minReach, (i - 1) / n);
    }
    return 1;
  }

  /** bonnet / cockpit: rigidly attached to the body; the cockpit can look around (mouse drag / right stick) */
  private attached(dt: number, v: VehicleSim, input: Input): void {
    const cam = this.camera;
    const L = this.eyes(v.spec);
    const local = this.tv.copy(this.mode === 'bonnet' ? L.eyeBonnet : L.eyeCockpit);
    local.applyQuaternion(v.quat).add(v.pos);
    cam.position.copy(local);
    cam.quaternion.copy(v.quat);
    if (this.mode === 'cockpit') {
      const [lx] = input.padLook();
      if (input.orbiting) this.yawOff -= input.mouseDX * 0.004;
      this.yawOff -= lx * dt * 2.5;
      this.yawOff = Math.max(-cfg.cockpitLookMax, Math.min(cfg.cockpitLookMax, wrapAngle(this.yawOff)));
      if (!input.orbiting && Math.abs(lx) < 0.01 && !this.orbitHold) this.yawOff *= Math.exp(-dt * 2);
    } else this.yawOff = 0;
    cam.rotateY(this.yawOff);
    cam.rotateX(cfg.attachedPitch);
  }
}
