// Drift-track scene (third-party FBX, kept local) -> one self-contained GLB for the 'drift' map.
//   1. FBX -> GLB with fbx2glb.mjs, textures found by file stem in <texDir> (the FBX names .tif/.tga/.jpg files that
//      ship as .png/.jpeg), resized with tex_tool.py (Pillow, via uv).
//      Embedded images are resized too (max 1024 px for files over 2 MB, else 512).
//   2. The scene is wrapped in a root node with the scale and offset of maps.json drift.model (cm -> m, track at y = 0).
// Usage: node Tools/Models/track_glb.mjs <in.fbx> <texDir> <out.glb>
// The game derives the physics (surfaces, walls) from the mesh names at load time: src/world/maps/driftTrack.ts.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const [fbx, texDir, out] = process.argv.slice(2);
if (!fbx || !texDir || !out) {
  console.error('usage: node Tools/Models/track_glb.mjs <in.fbx> <texDir> <out.glb>');
  process.exit(2);
}
const cfg = JSON.parse(fs.readFileSync(path.join(HERE, '../../src/config/maps.json'), 'utf8')).maps.drift.model;
const W = fs.mkdtempSync(path.join(os.tmpdir(), 'track_'));
const have = fs.readdirSync(texDir);
const stem = (f) => path.basename(f).replace(/\.[^.]+$/, '').toLowerCase();

// pass 1: FBX -> GLB (embedded textures come along; the ones it only references are missing)
const raw = path.join(W, 'raw.glb');
execFileSync('node', [path.join(HERE, 'fbx2glb.mjs'), fbx, raw], { stdio: 'inherit' });
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(raw);

// pass 2: every texture resized (embedded) or filled from the shipped file with the same stem (.tif/.tga/.jpg in
// the FBX, .png/.jpeg on disk)
const jobs = [];
const texs = doc.getRoot().listTextures();
texs.forEach((tex, i) => {
  const want = tex.getURI() || tex.getName();
  let img = tex.getImage();
  const shipped = have.find((h) => stem(h) === stem(want));
  if ((!img || img.length < 200) && shipped) img = fs.readFileSync(path.join(texDir, shipped));
  if (!img || img.length < 200) return console.warn('no image for', want);
  const inF = path.join(W, 'in_' + i), jpg = /\.jpe?g$/i.test(want) || (img[0] === 0xff && img[1] === 0xd8);
  fs.writeFileSync(inF, img);
  jobs.push({ in: inF, out: path.join(W, 'out_' + i + (jpg ? '.jpg' : '.png')), max: img.length > 2e6 ? 1024 : 512, op: 'copy', format: jpg ? 'jpg' : 'png', i });
});
const jobsFile = path.join(W, 'jobs.json');
fs.writeFileSync(jobsFile, JSON.stringify(jobs));
execFileSync('uv', ['run', '--no-project', '--with', 'pillow', 'python', '-I', path.join(HERE, 'tex_tool.py'), jobsFile], { stdio: 'inherit' });
for (const j of jobs) texs[j.i].setImage(fs.readFileSync(j.out)).setMimeType(j.format === 'jpg' ? 'image/jpeg' : 'image/png').setURI('');

// pass 3: units and centre
const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
const root = doc.createNode('drift_track').setScale([cfg.scale, cfg.scale, cfg.scale]).setTranslation(cfg.offset);
for (const n of scene.listChildren()) {
  scene.removeChild(n);
  root.addChild(n);
}
scene.addChild(root);
await io.write(out, doc);
fs.rmSync(W, { recursive: true, force: true });
console.log('wrote', out, (fs.statSync(out).size / 1e6).toFixed(1), 'MB');
