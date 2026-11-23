// Visual representation of a VehicleSim: body + 4 wheels (spin, steer, suspension travel, sidewall bulge).
// 'box' is the W2 placeholder; detailed procedural bodies come from vehicleMeshes.ts.
import * as THREE from 'three';
import type { VehicleSim } from './vehicleSim';
import { objMaterial } from '../gfx/objMaterial';
import { detailedWheel, type WheelStyle } from './wheelMesh';
import type { ModelWheel } from './modelBody';
import { DAMAGE } from './damage';
import { hash2 } from '../core/rng';

const dv = new THREE.Vector3();
const dd = new THREE.Vector3();
const rel = new THREE.Matrix4();
const relInv = new THREE.Matrix4();
const inv = new THREE.Matrix4();
const n3 = new THREE.Matrix3();
const sph = new THREE.Sphere();

export function wheelMesh(radius: number, width: number): THREE.Group {
  const g = new THREE.Group();
  const tyreGeo = new THREE.CylinderGeometry(radius, radius, width, 28, 1);
  tyreGeo.rotateZ(Math.PI / 2);
  const tyre = new THREE.Mesh(tyreGeo, objMaterial({ color: 0x1d1b1a }));
  // tread blocks so the spin is visible
  const blocks: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 18; i++) {
    const b = new THREE.BoxGeometry(width * 0.92, 0.035, 0.07);
    b.translate(0, radius + 0.008, 0);
    b.rotateX((i / 18) * Math.PI * 2);
    blocks.push(b);
  }
  const tread = new THREE.Mesh(mergeGeos(blocks), objMaterial({ color: 0x262321 }));
  const rimGeo = new THREE.CylinderGeometry(radius * 0.52, radius * 0.52, width * 1.02, 14, 1);
  rimGeo.rotateZ(Math.PI / 2);
  const rim = new THREE.Mesh(rimGeo, objMaterial({ color: 0xb9b6ae, gloss: 0.5 }));
  g.add(tyre, tread, rim);
  return g;
}

export function mergeGeos(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let nPos = 0, nIdx = 0;
  for (const g of list) {
    nPos += g.getAttribute('position').count;
    nIdx += g.index ? g.index.count : g.getAttribute('position').count;
  }
  const pos = new Float32Array(nPos * 3), nor = new Float32Array(nPos * 3);
  const idx = new Uint32Array(nIdx);
  let po = 0, io = 0;
  for (const g of list) {
    const p = g.getAttribute('position'), n = g.getAttribute('normal');
    pos.set(p.array as Float32Array, po * 3);
    nor.set(n.array as Float32Array, po * 3);
    if (g.index) for (let i = 0; i < g.index.count; i++) idx[io++] = g.index.getX(i) + po;
    else for (let i = 0; i < p.count; i++) idx[io++] = i + po;
    po += p.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}

export class VehicleView {
  readonly group = new THREE.Group();
  readonly body = new THREE.Group();
  readonly wheels: THREE.Group[] = [];
  private q = new THREE.Quaternion();
  private qs = new THREE.Quaternion();
  private ax = new THREE.Vector3();
  private dentRepair = 0;
  private dented: { geo: THREE.BufferGeometry; orig: Float32Array }[] = [];
  /** sand dust on the car (0..1), builds up while driving on sand, washed off by a repair */
  dirt = 0;
  private dirtU = { value: new THREE.Vector4(0, 0, 1, 0) };
  private dirtBound = false;
  private lastT = 0;

  constructor(readonly sim: VehicleSim, bodyMesh: THREE.Object3D | null = null) {
    const s = sim.spec;
    if (bodyMesh) this.body.add(bodyMesh);
    else {
      // placeholder box body
      const b = s.body;
      const zF = -s.wheelbase * (1 - s.frontWeightFrac) - b.overhangF;
      const y0 = -s.cgHeight + b.groundClearance + 0.15;
      const h = b.height - b.groundClearance - 0.15;
      const bw = Math.min(b.width, Math.min(s.trackF, s.trackR) - s.tyre.width - 0.06);
      const box = new THREE.Mesh(new THREE.BoxGeometry(bw, h, b.length), objMaterial({ color: 0xd8d2c4, gloss: 0.3 }));
      box.position.set(0, y0 + h / 2, zF + b.length / 2);
      const nose = new THREE.Mesh(new THREE.BoxGeometry(b.width * 0.6, 0.2, 0.05), objMaterial({ color: 0x223355 }));
      nose.position.set(0, y0 + h * 0.6, zF - 0.02);
      this.body.add(box, nose);
    }
    this.group.add(this.body);
    const style = bodyMesh?.userData.wheelStyle as WheelStyle | undefined;
    for (const w of sim.wheels) {
      let m: THREE.Group;
      if (style) {
        // detailed wheel: show face looks to +x, so left wheels are turned around inside the spinning group
        m = new THREE.Group();
        const inner = detailedWheel(w.radius, w.width, style, s.tyre.sidewall_m);
        if (w.left) inner.rotation.y = Math.PI;
        m.add(inner);
      } else m = wheelMesh(w.radius, w.width);
      this.wheels.push(m);
      this.group.add(m);
    }
    // imported body model with its own wheel (modelBody.ts): swap it in once the model has loaded
    if (bodyMesh) {
      const apply = () => this.useModelWheel(bodyMesh.userData.modelWheel as ModelWheel);
      if (bodyMesh.userData.modelWheel) apply();
      else bodyMesh.userData.onModelWheel = apply;
    }
  }

  /** replace each wheel's mesh with a clone of the model's wheel, scaled to the simulated tyre size */
  useModelWheel(mw: ModelWheel): void {
    this.sim.wheels.forEach((w, i) => {
      const m = this.wheels[i];
      m.clear();
      const inner = mw.group.clone();
      const k = w.radius / mw.radius;
      inner.scale.set(w.width / mw.width, k, k);
      if (w.left) inner.rotation.y = Math.PI;
      m.add(inner);
    });
  }

  /** Crumple the body mesh at each new impact (body-frame dents from sim.damage.events); a repair restores it. */
  private applyDamage(): void {
    const d = this.sim.damage;
    if (d.repaired !== this.dentRepair) {
      this.dentRepair = d.repaired;
      this.dirt = 0;
      for (const e of this.dented) {
        (e.geo.getAttribute('position') as THREE.BufferAttribute).copyArray(e.orig).needsUpdate = true;
        e.geo.computeVertexNormals();
      }
    }
    if (!d.events.length) return;
    const evs = d.events.splice(0);
    const V = DAMAGE.visual, R = V.dentRadius_m;
    this.body.updateMatrixWorld(true);
    inv.copy(this.body.matrixWorld).invert();
    this.body.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || (m as any).isInstancedMesh || m.userData.noDent) return;
      let g = m.geometry;
      const pos0 = g.getAttribute('position');
      if (!pos0 || pos0.count > 600000) return;
      rel.multiplyMatrices(inv, m.matrixWorld);
      if (!g.boundingSphere) g.computeBoundingSphere();
      sph.copy(g.boundingSphere!).applyMatrix4(rel);
      const hit = evs.filter((e) => sph.center.distanceTo(dv.set(e.x, e.y, e.z)) < sph.radius + R);
      if (!hit.length) return;
      if (!m.userData.dentOwn) {
        // geometry may be shared with other cars (cloned models): give this car its own copy first
        g = m.geometry = g.clone();
        m.userData.dentOwn = true;
        this.dented.push({ geo: g, orig: new Float32Array((g.getAttribute('position').array as Float32Array)) });
      }
      relInv.copy(rel).invert();
      n3.setFromMatrix4(relInv);
      const pos = g.getAttribute('position') as THREE.BufferAttribute;
      let moved = false;
      for (let i = 0; i < pos.count; i++) {
        dv.fromBufferAttribute(pos, i).applyMatrix4(rel);
        dd.set(0, 0, 0);
        for (const e of hit) {
          const dist = Math.hypot(dv.x - e.x, dv.y - e.y, dv.z - e.z);
          if (dist >= R) continue;
          const f = (1 - dist / R) ** 2 * (1 + V.dentNoise * (hash2(Math.round(dv.x * 40), Math.round(dv.z * 40 + dv.y * 17), 7) - 0.5) * 2);
          dd.x += e.nx * e.depth * f;
          dd.y += e.ny * e.depth * f;
          dd.z += e.nz * e.depth * f;
        }
        if (dd.x === 0 && dd.y === 0 && dd.z === 0) continue;
        dd.applyMatrix3(n3);
        pos.setXYZ(i, pos.getX(i) + dd.x, pos.getY(i) + dd.y, pos.getZ(i) + dd.z);
        moved = true;
      }
      if (moved) {
        pos.needsUpdate = true;
        g.computeVertexNormals();
      }
    });
  }

  /** share one dust uniform across every material of this car (body + wheels) */
  private bindDirt(): void {
    this.dirtBound = true;
    this.group.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.ShaderMaterial | THREE.ShaderMaterial[] | undefined;
      for (const x of Array.isArray(m) ? m : m ? [m] : []) if (x.uniforms?.uDirt) x.uniforms.uDirt = this.dirtU;
    });
  }

  private updateDirt(): void {
    const now = performance.now() / 1000;
    const dt = Math.min(0.1, this.lastT ? now - this.lastT : 0);
    this.lastT = now;
    const sim = this.sim;
    if (!this.dirtBound) this.bindDirt();
    let spin = 0, onGround = 0;
    for (const w of sim.wheels) {
      if (!w.contact) continue;
      onGround++;
      spin += Math.min(1, Math.abs(w.slipSpeed) / 6);
    }
    const v = Math.abs(sim.speed);
    // ASSUMPTION: about 4 minutes of brisk dune driving coats the car; wheelspin throws sand up much faster
    if (onGround) this.dirt = Math.min(1, this.dirt + dt * (Math.min(1, v / 20) * 0.004 + spin * 0.006));
    const u = this.dirtU.value;
    u.set(this.dirt, sim.pos.y - sim.spec.cgHeight, sim.spec.body.height, 0);
  }

  update(): void {
    const sim = this.sim;
    this.applyDamage();
    this.updateDirt();
    const camber = (DAMAGE.effects.camberMaxDeg * Math.PI) / 180;
    this.body.position.copy(sim.pos);
    this.body.quaternion.copy(sim.quat);
    sim.wheels.forEach((w, i) => {
      const m = this.wheels[i];
      m.position.copy(w.center);
      this.q.copy(sim.quat);
      this.qs.setFromAxisAngle(this.ax.set(0, 1, 0), -w.steer);
      this.q.multiply(this.qs);
      const bent = sim.damage.susp[i];
      if (bent) {
        // bent arm / axle: the wheel leans out at the top
        this.qs.setFromAxisAngle(this.ax.set(0, 0, 1), (w.left ? 1 : -1) * camber * bent);
        this.q.multiply(this.qs);
      }
      this.qs.setFromAxisAngle(this.ax.set(1, 0, 0), -w.spin);
      this.q.multiply(this.qs);
      m.quaternion.copy(this.q);
      // aired-down sidewall bulge: widen + slightly flatten
      const bulge = Math.min(1, w.tyre.deflection / (w.radius * 0.2));
      m.scale.set(1 + 0.16 * bulge, 1 - 0.04 * bulge, 1 - 0.04 * bulge);
    });
  }
}
