// Small procedural set dressing shared by the hand-made maps: palms, street lamps, traffic lights, parked cars,
// benches. Everything goes into a Batch (vertex colours, flat shading) and, where it can be hit, a CircleHash.
import * as THREE from 'three';
import { Batch, CircleHash, rotY } from './mapKit';

const PALM_TRUNK = '#7a5c3e', PALM_LEAF = '#3f6a2a', PALM_LEAF2 = '#4d7c31';
const POLE = '#6c7176', LAMP = '#f3ecd2', DARK = '#26282b';

/** date palm: tapered trunk + drooping fronds (flat quads) */
export function palm(b: Batch, x: number, y: number, z: number, h: number, rnd: () => number, obs?: CircleHash): void {
  b.prism(x, y, z, 0.32, 0.22, h, 6, PALM_TRUNK);
  const fronds = 9;
  for (let i = 0; i < fronds; i++) {
    const a = (i / fronds) * Math.PI * 2 + rnd() * 0.5;
    const L = 3.2 + rnd() * 1.2, droop = 1.2 + rnd() * 0.8;
    const ca = Math.cos(a), sa = Math.sin(a);
    const w = 0.55;
    const p0: [number, number, number] = [x, y + h, z];
    const mid: [number, number, number] = [x + ca * L * 0.55, y + h + 0.45, z + sa * L * 0.55];
    const tip: [number, number, number] = [x + ca * L, y + h - droop, z + sa * L];
    const px = -sa * w, pz = ca * w;
    const col = i % 2 ? PALM_LEAF : PALM_LEAF2;
    b.quad(p0, [mid[0] + px, mid[1], mid[2] + pz], tip, [mid[0] - px, mid[1], mid[2] - pz], col);
    b.quad(p0, [mid[0] - px, mid[1], mid[2] - pz], tip, [mid[0] + px, mid[1], mid[2] + pz], col);
  }
  obs?.add(x, z, 0.35, 'tree', y + h);
}

/** single or double street lamp; `dir` = yaw (radians) the arm points to */
export function lamp(b: Batch, x: number, y: number, z: number, h: number, dir: number, double: boolean, obs?: CircleHash): void {
  b.prism(x, y, z, 0.12, 0.08, h, 6, POLE);
  for (const side of double ? [0, Math.PI] : [0]) {
    const a = dir + side;
    const ax = Math.sin(a), az = -Math.cos(a);
    const ex = x + ax * 1.6, ez = z + az * 1.6;
    b.box((x + ex) / 2, y + h - 0.12, (z + ez) / 2, 0.1, 0.1, 1.6, -a, POLE);
    b.box(ex, y + h - 0.32, ez, 0.4, 0.2, 0.7, -a, DARK, { top: DARK });
    b.box(ex, y + h - 0.36, ez, 0.3, 0.05, 0.55, -a, LAMP);
  }
  obs?.add(x, z, 0.18, 'pole', y + h);
}

/** traffic light on a pole facing yaw `dir` */
export function trafficLight(b: Batch, x: number, y: number, z: number, dir: number, obs?: CircleHash): void {
  b.prism(x, y, z, 0.09, 0.09, 3.2, 6, '#3a3c3f');
  const fx = Math.sin(dir), fz = -Math.cos(dir);
  b.box(x + fx * 0.15, y + 3.2, z + fz * 0.15, 0.36, 1.0, 0.3, -dir, '#1b1c1e');
  const cols = ['#c8352b', '#d9a12a', '#3a9b47'];
  cols.forEach((c, i) => b.box(x + fx * 0.31, y + 3.95 - i * 0.3, z + fz * 0.31, 0.2, 0.2, 0.04, -dir, c));
  obs?.add(x, z, 0.15, 'pole', y + 4.2);
}

const WHEEL = new THREE.CylinderGeometry(0.33, 0.33, 0.24, 8).rotateZ(Math.PI / 2);
const CAR_COLS = ['#d8d8d4', '#1d1f22', '#8a8d91', '#7b1f1f', '#2a3f66', '#c9c3b1', '#f0f0ee', '#38423a'];

/** generic parked car (no brand): body + cabin + wheels, `rot` = yaw */
export function parkedCar(b: Batch, x: number, y: number, z: number, rot: number, rnd: () => number, obs?: CircleHash): void {
  const col = CAR_COLS[Math.floor(rnd() * CAR_COLS.length)];
  const L = 4.4 + rnd() * 0.6, W = 1.8, suv = rnd() < 0.4;
  b.box(x, y + 0.3, z, W, suv ? 0.85 : 0.7, L, rot, col);
  const cl = L * (suv ? 0.62 : 0.5);
  b.box(x, y + (suv ? 1.15 : 1.0), z, W * 0.9, suv ? 0.7 : 0.55, cl, rot, '#2a3138', { top: col });
  const c = Math.cos(rot), s = Math.sin(rot);
  for (const [lx, lz] of [[-0.82, L * 0.33], [0.82, L * 0.33], [-0.82, -L * 0.33], [0.82, -L * 0.33]]) {
    const wx = x + lx * c + lz * s, wz = z - lx * s + lz * c;
    b.geo(WHEEL, rotY(rot, wx, y + 0.33, wz), '#151515');
  }
  obs?.box(x, z, W / 2, L / 2, rot, 'solid', y + 1.5);
}

/** bench / low planter */
export function planter(b: Batch, x: number, y: number, z: number, rot: number, obs?: CircleHash): void {
  b.box(x, y, z, 1.4, 0.55, 1.4, rot, '#b9ab93', { top: '#4f6b2c' });
  obs?.add(x, z, 0.8, 'solid', y + 0.55);
}
