// List a GLB's meshes in world space: node path, material, triangles, bounding box. Used to write the per-car
// import recipes in Tools/Models/import_glb.mjs.  Usage: node Tools/Models/inspect_glb.mjs <file.glb> [filter]
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { getBounds } from '@gltf-transform/core';

const [file, filter] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(file);
const root = doc.getRoot();
const scene = root.getDefaultScene() ?? root.listScenes()[0];
const sb = getBounds(scene);
console.log('scene bounds', sb.min.map((v) => v.toFixed(3)), sb.max.map((v) => v.toFixed(3)));
console.log('materials', root.listMaterials().length, 'textures', root.listTextures().length, 'meshes', root.listMeshes().length);
const rows = [];
scene.traverse((n) => {
  const m = n.getMesh();
  if (!m) return;
  const path = [];
  for (let p = n; p && p.propertyType === 'Node'; p = p.getParentNode()) path.unshift(p.getName());
  const b = getBounds(n);
  let tris = 0;
  const mats = new Set();
  for (const pr of m.listPrimitives()) {
    const idx = pr.getIndices();
    tris += (idx ? idx.getCount() : pr.getAttribute('POSITION').getCount()) / 3;
    mats.add(pr.getMaterial()?.getName() ?? '-');
  }
  rows.push({ path: path.join('/'), mats: [...mats].join(','), tris, min: b.min, max: b.max });
});
for (const r of rows) {
  if (filter && !new RegExp(filter, 'i').test(r.path + ' ' + r.mats)) continue;
  console.log(`${r.tris.toString().padStart(7)}  ${r.path.slice(-70).padEnd(70)}  [${r.mats.slice(0, 60)}]  ${r.min.map((v) => v.toFixed(2)).join(',')} .. ${r.max.map((v) => v.toFixed(2)).join(',')}`);
}
console.log('total tris', rows.reduce((a, r) => a + r.tris, 0), 'mesh nodes', rows.length);
for (const m of root.listMaterials()) {
  const t = m.getBaseColorTexture();
  console.log('MAT', m.getName(), m.getBaseColorFactor().map((v) => v.toFixed(2)).join(','), 'metal', m.getMetallicFactor(), 'rough', m.getRoughnessFactor(), 'alpha', m.getAlphaMode(), t ? 'tex:' + (t.getName() || t.getURI()) + ' ' + (t.getSize() ?? []).join('x') : '');
}
