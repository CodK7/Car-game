// Knock-down street furniture: lamp posts and traffic lights. Each piece is a breakable obstacle in the map's CircleHash
// (VehicleSim knocks it over above `breakAt` m/s and reports a BreakEvent) and an instance of one InstancedMesh per
// shape. A knocked-over piece topples about its base like a rod falling under gravity, bounces once and lies there.
// Data (obstacles) and render (meshes) are split so Node tests can use the obstacles without building any geometry.
import * as THREE from 'three';
import { Batch, CircleHash } from './mapKit';
import type { BreakEvent, Obstacle } from '../../vehicle/vehicleSim';
import cfg from '../../config/maps.json';

export type BreakableType = keyof typeof cfg.breakable.types;

interface Kind { draw: (b: Batch) => void; items: Item[]; mesh: THREE.InstancedMesh | null }
interface Item { x: number; y: number; z: number; yaw: number; h: number; o: Obstacle; kind: Kind; i: number }
interface Fall { it: Item; ax: number; az: number; ang: number; w: number; bounces: number }

const UP = new THREE.Vector3(0, 1, 0);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _p = new THREE.Vector3(), _a = new THREE.Vector3();
const ONE = new THREE.Vector3(1, 1, 1);

export class Breakables {
  private kinds = new Map<string, Kind>();
  private byObs = new Map<Obstacle, Item>();
  private falls: Fall[] = [];

  /** number of pieces (tests) */
  get count(): number {
    return this.byObs.size;
  }

  /**
   * Register one piece. `draw` makes the shape at the origin facing yaw 0 (called once per `key`, at build time).
   * `yaw` turns the shape about +y; `r` / `top` = collision circle radius and absolute top height.
   */
  add(key: string, draw: (b: Batch) => void, x: number, y: number, z: number, yaw: number, obs: CircleHash, r: number, top: number, type: BreakableType): Obstacle {
    let k = this.kinds.get(key);
    if (!k) this.kinds.set(key, (k = { draw, items: [], mesh: null }));
    const B = cfg.breakable.types[type];
    const o = obs.add(x, z, r, 'pole', top);
    o.breakAt = B.breakAt;
    o.mass = B.mass;
    const it: Item = { x, y, z, yaw, h: Math.max(1, top - y), o, kind: k, i: k.items.length };
    k.items.push(it);
    this.byObs.set(o, it);
    return o;
  }

  /** one InstancedMesh per shape (browser) */
  build(mat: THREE.Material): THREE.InstancedMesh[] {
    const out: THREE.InstancedMesh[] = [];
    for (const k of this.kinds.values()) {
      if (k.mesh || !k.items.length) continue;
      const b = new Batch();
      k.draw(b);
      const mesh = new THREE.InstancedMesh(b.build(), mat, k.items.length);
      for (const it of k.items) this.place(mesh, it, 0, 0, 0);
      mesh.computeBoundingSphere();
      k.mesh = mesh;
      out.push(mesh);
    }
    return out;
  }

  private place(mesh: THREE.InstancedMesh, it: Item, ax: number, az: number, ang: number): void {
    _q.setFromAxisAngle(UP, it.yaw);
    if (ang) _q.premultiply(_q2.setFromAxisAngle(_a.set(ax, 0, az), ang));
    mesh.setMatrixAt(it.i, _m.compose(_p.set(it.x, it.y, it.z), _q, ONE));
    mesh.instanceMatrix.needsUpdate = true;
  }

  /** the car knocked an obstacle over: topple its mesh (false if the obstacle is not one of ours) */
  knock(e: BreakEvent): boolean {
    const it = this.byObs.get(e.o);
    if (!it) return false;
    // tip toward the car's direction of travel: rotation axis = up x dir
    const l = Math.hypot(e.dx, e.dz) || 1;
    this.falls.push({ it, ax: e.dz / l, az: -e.dx / l, ang: 0.02, w: Math.min(2.5, 0.5 + e.v * 0.12), bounces: 0 });
    return true;
  }

  /** animate the falling pieces */
  update(dt: number): void {
    if (!this.falls.length) return;
    const g = cfg.breakable.gravity;
    for (const f of this.falls) {
      // uniform rod pivoting on its base: angular acceleration 3 g sin(angle) / (2 h)
      f.w += ((3 * g) / (2 * f.it.h)) * Math.sin(f.ang) * dt;
      f.ang += f.w * dt;
      const rest = cfg.breakable.restAngle;
      if (f.ang >= rest) {
        f.ang = rest;
        f.w = f.bounces++ < 1 ? -f.w * 0.22 : 0;
      }
      const m = f.it.kind.mesh;
      if (m) this.place(m, f.it, f.ax, f.az, f.ang);
    }
    this.falls = this.falls.filter((f) => f.w !== 0 || f.ang < cfg.breakable.restAngle);
  }

  /** stand everything back up (new spawn) */
  reset(): void {
    this.falls = [];
    for (const it of this.byObs.values()) {
      it.o.broken = false;
      if (it.kind.mesh) this.place(it.kind.mesh, it, 0, 0, 0);
    }
  }
}
