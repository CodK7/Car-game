// Village building pack (U9): low-poly OBJ/MTL models in src/world/village/models (heritage mud houses, watchtower,
// mosque, gas station, desert camp, telecom tower, solar street light). The OBJ text is bundled with ?raw and parsed
// once into one vertex-coloured geometry per model (MTL Kd colours baked in) so every building type is one
// instanced draw with the shared object material.
import * as THREE from 'three';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';

const OBJ = import.meta.glob('./village/models/*.obj', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const MTL = import.meta.glob('./village/models/*.mtl', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

export type VillageModel =
  | 'heritage_mud_house'
  | 'heritage_mud_watchtower'
  | 'arabian_desert_mosque'
  | 'desert_gas_station'
  | 'desert_camp_izbah'
  | 'desert_telecom_tower'
  | 'desert_solar_streetlight'
  | 'arabian_town_cluster_combined';

function parseMtl(text: string): Map<string, THREE.Color> {
  const out = new Map<string, THREE.Color>();
  let name = '';
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.trim().split(/\s+/);
    if (l[0] === 'newmtl') name = l.slice(1).join(' ');
    else if (l[0] === 'Kd' && name) out.set(name, new THREE.Color().setRGB(+l[1], +l[2], +l[3], THREE.SRGBColorSpace));
  }
  return out;
}

const cache = new Map<string, THREE.BufferGeometry>();

/** merged, vertex-coloured geometry of one model (y = 0 at ground level; the pack's foundations go below 0) */
export function villageGeometry(name: VillageModel): THREE.BufferGeometry {
  const hit = cache.get(name);
  if (hit) return hit;
  const objText = OBJ[`./village/models/${name}.obj`];
  if (!objText) throw new Error(`village model missing: ${name}`);
  const colors = parseMtl(MTL[`./village/models/${name}.mtl`] ?? '');
  const root = new OBJLoader().parse(objText);
  const pos: number[] = [], nor: number[] = [], col: number[] = [];
  const v = new THREE.Vector3(), n = new THREE.Vector3();
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    let g = m.geometry as THREE.BufferGeometry;
    if (g.index) g = g.toNonIndexed();
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const p = g.getAttribute('position'), nn = g.getAttribute('normal');
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    const groups = g.groups.length ? g.groups : [{ start: 0, count: p.count, materialIndex: 0 }];
    const nm = new THREE.Matrix3().getNormalMatrix(m.matrixWorld);
    for (const gr of groups) {
      const mat = mats[gr.materialIndex ?? 0] as THREE.Material | undefined;
      const c = colors.get(mat?.name ?? '') ?? new THREE.Color(0.75, 0.6, 0.45);
      for (let i = gr.start; i < Math.min(p.count, gr.start + gr.count); i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
        n.fromBufferAttribute(nn, i).applyMatrix3(nm).normalize();
        pos.push(v.x, v.y, v.z);
        nor.push(n.x, n.y, n.z);
        col.push(c.r, c.g, c.b);
      }
    }
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  out.computeBoundingBox();
  out.computeBoundingSphere();
  cache.set(name, out);
  return out;
}

/** plan-view footprint (x/z half sizes, height) of a model, for collision circles and spacing */
export function villageSize(name: VillageModel): { hx: number; hz: number; h: number } {
  const b = villageGeometry(name).boundingBox!;
  return { hx: Math.max(-b.min.x, b.max.x), hz: Math.max(-b.min.z, b.max.z), h: b.max.y };
}
