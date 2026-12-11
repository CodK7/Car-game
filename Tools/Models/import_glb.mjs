// Generic car model (GLB; FBX first through fbx2glb.mjs)  ->  game GLB for public/local (local use only, never commit).
//
// Output frame = the game's body frame used by src/vehicle/modelBody.ts: x right, y up, front = -z, metres, origin at
// the midpoint between the front and rear hub centres at hub height. Every mesh is baked to that frame and merged per
// material "kind" (paint, black, glass, chrome, lens, tail, ...). Each material carries `extras` {kind, color, gloss,
// emissive, opacity, shadow, interior, tint}. The four road wheels are removed from the body; the front-right wheel is
// written once as a node named "wheel" (centred on its hub, show face +x) that the game clones onto the simulated wheels.
// Logos / badges / plates are dropped by the recipe (no real logos in the game).
//
// A recipe (Tools/Models/recipes/<car>.json) says how the source is oriented and how its meshes map to kinds.
// Usage:
//   node Tools/Models/import_glb.mjs Tools/Models/recipes/jeep_jl.json <source.glb> public/local/jeep_jl.glb
import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptSimplifier } from 'meshoptimizer';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const [recipePath, srcPath, outPath] = process.argv.slice(2);
if (!recipePath || !srcPath || !outPath) {
  console.error('usage: node Tools/Models/import_glb.mjs <recipe.json> <source.glb> <out.glb>');
  process.exit(2);
}
const R = JSON.parse(fs.readFileSync(recipePath, 'utf8'));

//            gloss, emissive, opacity, casts shadow
const KIND_STYLE = {
  paint: [0.6, 0, 1, true], paint3: [0.4, 0, 1, true], black: [0.15, 0, 1, true], trim: [0.25, 0, 1, true],
  under: [0.05, 0, 1, true], chrome: [0.9, 0, 1, true], mirror: [0.95, 0, 1, true], alu: [0.6, 0, 1, true],
  glass: [0.9, 0, 0.42, false], lens: [0.9, 0.18, 0.55, false], tail: [0.7, 0.12, 1, false], amber: [0.7, 0.12, 1, false],
  interior: [0.05, 0, 1, false], wood: [0.4, 0, 1, false], gauge: [0.2, 0.6, 1, false], rubber: [0.08, 0, 1, true],
};
const KIND_COLOR = {
  chrome: '#c9ccd0', mirror: '#9aa3ab', alu: '#8c8f92', glass: '#1c252c', lens: '#d7e0e6', tail: '#9a1010', amber: '#d9790f',
  interior: '#4a4b4d', black: '#1e1f21', trim: '#555555', under: '#2a2a2a', rubber: '#1b1b1b', paint3: '#3c3e40', wood: '#5a3a22',
};
// fraction of triangles kept per kind (meshoptimizer keeps silhouettes); recipe.ratio overrides
const RATIO = { paint: 0.6, glass: 0.7, lens: 0.5, interior: 0.3, rubber: 0.35, ...(R.ratio ?? {}) };
const DEFAULT_RATIO = R.defaultRatio ?? 0.45;

const re = (s) => new RegExp(s, 'i');
const rules = (R.rules ?? []).map(([pat, kind, opt]) => ({ re: re(pat), kind, opt: opt ?? {} }));
const wheelRe = R.wheel ? re(R.wheel) : null;
const tyreRe = R.tyre ? re(R.tyre) : null;
const interiorRe = R.interior ? re(R.interior) : null;

// ---------------------------------------------------------------- math (column-major 4x4, like glTF)
function mul(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
function normalMat(m) {
  // inverse-transpose of the upper 3x3
  const a = m[0], b = m[4], c = m[8], d = m[1], e = m[5], f = m[9], g = m[2], h = m[6], i = m[10];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  const inv = [A, -(b * i - c * h), b * f - c * e, B, a * i - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d].map((v) => v / det);
  // inv is row-major inverse; its transpose read row-major = column layout we need
  return { n: [inv[0], inv[3], inv[6], inv[1], inv[4], inv[7], inv[2], inv[5], inv[8]], det };
}
const rad = (d) => (d * Math.PI) / 180;
function recipeMatrix() {
  const s = R.scale ?? 1;
  const ry = rad(R.rotateY ?? 0), rx = rad(R.rotateX ?? 0);
  const cy = Math.cos(ry), sy = Math.sin(ry), cx = Math.cos(rx), sx = Math.sin(rx);
  const Ry = [cy, 0, -sy, 0, 0, 1, 0, 0, sy, 0, cy, 0, 0, 0, 0, 1];
  const Rx = [1, 0, 0, 0, 0, cx, sx, 0, 0, -sx, cx, 0, 0, 0, 0, 1];
  const S = [s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1];
  // optional translate (source units, applied first) for sources not centred on the origin
  const t = R.translate ?? [0, 0, 0];
  const T = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, t[0], t[1], t[2], 1];
  return mul(Ry, mul(Rx, mul(S, T)));
}
const toHex = (c) => '#' + c.slice(0, 3).map((v) => Math.round(Math.pow(Math.max(0, Math.min(1, v)), 1 / 2.2) * 255).toString(16).padStart(2, '0')).join('');

// ---------------------------------------------------------------- read + classify
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const src = await io.read(srcPath);
const scene = src.getRoot().getDefaultScene() ?? src.getRoot().listScenes()[0];
let RM = recipeMatrix();
let wheelBoxes = null;
// the wheel template is cut from this corner; 'RR' for sources whose front wheels are modelled steered
const WHEEL_FROM = R.wheelFrom ?? 'FR';
// a mesh is a road wheel when its node path matches recipe.wheel; with recipe.wheelLabel the regex is tested on
// 'path|material' instead (merged Sketchfab exports keep all four wheels in one node, told apart only by material)
const wheelTest = (npath, label) => !!(wheelRe && wheelRe.test(R.wheelLabel ? label : npath));

// recipe.auto: centre the car on its four tyres (x, z) and scale it so the hub-to-hub wheelbase is auto.wheelbase metres.
// Sources come in any unit and offset; the tyres are the one thing every car has, so they set the frame.
if (R.auto) {
  const pts = [];
  const tp = [0, 0, 0];
  scene.traverse((node) => {
    const mesh = node.getMesh();
    if (!mesh) return;
    const names = [];
    for (let p = node; p && p.propertyType === 'Node'; p = p.getParentNode()) names.unshift(p.getName());
    const npath = names.join('/');
    const M = mul(RM, node.getWorldMatrix());
    for (const prim of mesh.listPrimitives()) {
      const label = `${npath}|${prim.getMaterial()?.getName() ?? ''}`;
      if (!wheelTest(npath, label) || !(tyreRe && tyreRe.test(label)) || classify(label).kind === 'drop') continue;
      const P = prim.getAttribute('POSITION');
      for (let v = 0; v < P.getCount(); v++) {
        P.getElement(v, tp);
        pts.push(M[0] * tp[0] + M[4] * tp[1] + M[8] * tp[2] + M[12], M[1] * tp[0] + M[5] * tp[1] + M[9] * tp[2] + M[13], M[2] * tp[0] + M[6] * tp[1] + M[10] * tp[2] + M[14]);
      }
    }
  });
  if (!pts.length) throw new Error('auto: no tyre vertices; check recipe.wheel / recipe.tyre');
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pts.length; i += 3) for (let a = 0; a < 3; a++) {
    lo[a] = Math.min(lo[a], pts[i + a]);
    hi[a] = Math.max(hi[a], pts[i + a]);
  }
  const cx = (lo[0] + hi[0]) / 2, cz = (lo[2] + hi[2]) / 2;
  const zc = { F: [Infinity, -Infinity], R: [Infinity, -Infinity] };
  for (let i = 0; i < pts.length; i += 3) {
    const s = pts[i + 2] < cz ? zc.F : zc.R;
    s[0] = Math.min(s[0], pts[i + 2]);
    s[1] = Math.max(s[1], pts[i + 2]);
  }
  const wb = (zc.R[0] + zc.R[1]) / 2 - (zc.F[0] + zc.F[1]) / 2;
  const s = R.auto.wheelbase ? R.auto.wheelbase / wb : 1;
  const T = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -cx, 0, -cz, 1];
  const S = [s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1];
  RM = mul(S, mul(T, RM));
  if (R.wheelAuto) {
    // four tyre boxes in the final frame, grown a little in x (rims sit slightly inboard of the tread)
    const box = {};
    for (let i = 0; i < pts.length; i += 3) {
      const p = [s * (pts[i] - cx), s * pts[i + 1], s * (pts[i + 2] - cz)];
      const c = (p[2] < 0 ? 'F' : 'R') + (p[0] > 0 ? 'R' : 'L');
      const bx = (box[c] ??= { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] });
      for (let a = 0; a < 3; a++) {
        bx.lo[a] = Math.min(bx.lo[a], p[a]);
        bx.hi[a] = Math.max(bx.hi[a], p[a]);
      }
    }
    const grow = R.wheelAuto.grow ?? 0.01, inboard = R.wheelAuto.inboard ?? 0.04;
    wheelBoxes = Object.values(box).map((bx) => {
      const out = bx.lo[0] + bx.hi[0] > 0 ? 1 : -1; // +1 = right-side wheel
      const lo = bx.lo.map((v) => v - grow), hi = bx.hi.map((v) => v + grow);
      if (out > 0) lo[0] -= inboard;
      else hi[0] += inboard;
      return { lo, hi };
    });
  }
  console.log('auto', JSON.stringify({ centre: [+cx.toFixed(3), +cz.toFixed(3)], wheelbaseSrc: +wb.toFixed(3), scale: +s.toFixed(5) }));
}

/** groups: key -> { kind, color, interior, tint, tex, texOp, pos[], nor[], uv[], idx[], wheel } */
const groups = new Map();
const tyreBox = {}; // corner -> {min, max}
const stats = { dropped: 0, kept: 0, wheel: 0 };

function classify(label) {
  for (const r of rules) if (r.re.test(label)) return r;
  return { kind: R.defaultKind ?? 'trim', opt: R.defaultOpt ?? {} };
}

scene.traverse((node) => {
  const mesh = node.getMesh();
  if (!mesh) return;
  const names = [];
  for (let p = node; p && p.propertyType === 'Node'; p = p.getParentNode()) names.unshift(p.getName());
  const npath = names.join('/');
  const M = mul(RM, node.getWorldMatrix());
  const { n: N, det } = normalMat(M);
  for (const prim of mesh.listPrimitives()) {
    if (prim.getMode() !== 4) continue;
    const mat = prim.getMaterial();
    const label = `${npath}|${mat?.getName() ?? ''}`;
    const isWheel = wheelTest(npath, label);
    const rule = classify(label);
    if (rule.kind === 'drop') {
      stats.dropped += (prim.getIndices()?.getCount() ?? prim.getAttribute('POSITION').getCount()) / 3;
      continue;
    }
    const o = rule.opt;
    const kind = rule.kind;
    const interior = o.interior ?? !!(interiorRe && interiorRe.test(label));
    const texObj = o.tex && mat?.getBaseColorTexture() && prim.getAttribute('TEXCOORD_0') ? mat.getBaseColorTexture() : null;
    const texOp = texObj ? (o.tex === 'grey' ? 'grey' : 'copy') : null;
    const tint = texOp === 'grey';
    // colour: recipe value, "mat" = the source material's base colour, else the kind's default
    const color = o.color === 'mat' && mat ? toHex(mat.getBaseColorFactor()) : o.color ?? KIND_COLOR[kind] ?? (mat ? toHex(mat.getBaseColorFactor()) : '#808080');
    const opacity = o.opacity ?? KIND_STYLE[kind]?.[2] ?? 1;
    const isTyre = isWheel && !!(tyreRe && tyreRe.test(label));

    const P = prim.getAttribute('POSITION'), NA = prim.getAttribute('NORMAL'), UV = prim.getAttribute('TEXCOORD_0');
    const I = prim.getIndices();
    const nv = P.getCount();
    const ntri = (I ? I.getCount() : nv) / 3;
    const pw = new Float32Array(nv * 3), nw = new Float32Array(nv * 3);
    const t = [0, 0, 0], tn = [0, 0, 0];
    for (let v = 0; v < nv; v++) {
      P.getElement(v, t);
      pw[v * 3] = M[0] * t[0] + M[4] * t[1] + M[8] * t[2] + M[12];
      pw[v * 3 + 1] = M[1] * t[0] + M[5] * t[1] + M[9] * t[2] + M[13];
      pw[v * 3 + 2] = M[2] * t[0] + M[6] * t[1] + M[10] * t[2] + M[14];
      if (NA) {
        NA.getElement(v, tn);
        const x = N[0] * tn[0] + N[3] * tn[1] + N[6] * tn[2], y = N[1] * tn[0] + N[4] * tn[1] + N[7] * tn[2], z = N[2] * tn[0] + N[5] * tn[1] + N[8] * tn[2];
        const l = Math.hypot(x, y, z) || 1;
        nw[v * 3] = x / l;
        nw[v * 3 + 1] = y / l;
        nw[v * 3 + 2] = z / l;
      }
    }
    const tri = (k, j) => (I ? I.getScalar(k * 3 + j) : k * 3 + j);
    // per-triangle corner for wheel parts
    const corner = (k) => {
      let cx = 0, cz = 0;
      for (let j = 0; j < 3; j++) {
        const v = tri(k, j);
        cx += pw[v * 3];
        cz += pw[v * 3 + 2];
      }
      return (cz < 0 ? 'F' : 'R') + (cx > 0 ? 'R' : 'L');
    };
    if (isTyre) {
      for (let k = 0; k < ntri; k++) {
        const c = corner(k);
        const b = (tyreBox[c] ??= { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] });
        for (let j = 0; j < 3; j++) {
          const v = tri(k, j);
          for (let a = 0; a < 3; a++) {
            b.min[a] = Math.min(b.min[a], pw[v * 3 + a]);
            b.max[a] = Math.max(b.max[a], pw[v * 3 + a]);
          }
        }
      }
    }
    const texKey = texObj ? `${src.getRoot().listTextures().indexOf(texObj)}:${texOp}` : '';
    const groupFor = (w) => {
      const key = `${w ? 'W' : 'B'}|${kind}|${color}|${interior}|${texKey}|${opacity}|${o.gloss ?? ''}|${o.emissive ?? ''}`;
      let G = groups.get(key);
      if (!G) groups.set(key, (G = { wheel: w, kind, color, interior, tint, texObj, texOp, opacity, gloss: o.gloss, emissive: o.emissive, pos: [], nor: [], uv: [], idx: [], hasUv: !!texObj, remap: null }));
      if (G.remapOwner !== prim) {
        G.remapOwner = prim;
        G.remap = new Int32Array(nv).fill(-1);
      }
      return G;
    };
    // recipe.wheelAuto: a body triangle that lies inside one tyre's box (rim, spokes, nuts, disc) belongs to that wheel
    const inWheelBox = (k) => {
      if (!wheelBoxes) return false;
      for (const bx of wheelBoxes) {
        let inside = true;
        for (let j = 0; j < 3 && inside; j++) {
          const v = tri(k, j);
          for (let a2 = 0; a2 < 3; a2++) {
            const p = pw[v * 3 + a2];
            if (p < bx.lo[a2] || p > bx.hi[a2]) {
              inside = false;
              break;
            }
          }
        }
        if (inside) return true;
      }
      return false;
    };
    const uvt = [0, 0];
    const flip = det < 0;
    for (let k = 0; k < ntri; k++) {
      const w = isWheel || inWheelBox(k);
      if (w && corner(k) !== WHEEL_FROM) continue;
      const G = groupFor(w);
      const remap = G.remap;
      const vs = [tri(k, 0), tri(k, 1), tri(k, 2)];
      if (flip) vs.reverse();
      for (const v of vs) {
        if (remap[v] < 0) {
          remap[v] = G.pos.length / 3;
          G.pos.push(pw[v * 3], pw[v * 3 + 1], pw[v * 3 + 2]);
          G.nor.push(nw[v * 3], nw[v * 3 + 1], nw[v * 3 + 2]);
          if (G.hasUv) {
            UV.getElement(v, uvt);
            G.uv.push(uvt[0], uvt[1]);
          }
        }
        G.idx.push(remap[v]);
      }
      if (w) stats.wheel++;
      else stats.kept++;
    }
  }
});

// ---------------------------------------------------------------- hubs + origin
for (const c of ['FL', 'FR', 'RL', 'RR']) if (!tyreBox[c]) throw new Error(`no tyre triangles found for corner ${c}; check recipe.tyre / recipe.wheel`);
const hub = {};
for (const [c, b] of Object.entries(tyreBox)) hub[c] = { c: b.min.map((v, a) => (v + b.max[a]) / 2), r: (b.max[1] - b.min[1]) / 2, w: b.max[0] - b.min[0] };
const zF = (hub.FL.c[2] + hub.FR.c[2]) / 2, zR = (hub.RL.c[2] + hub.RR.c[2]) / 2;
const origin = [(hub.FL.c[0] + hub.FR.c[0]) / 2, (hub.FL.c[1] + hub.FR.c[1] + hub.RL.c[1] + hub.RR.c[1]) / 4, (zF + zR) / 2];
const tyreR = (hub.FL.r + hub.FR.r + hub.RL.r + hub.RR.r) / 4;
const tyreW = WHEEL_FROM[0] === 'R' ? (hub.RL.w + hub.RR.w) / 2 : (hub.FL.w + hub.FR.w + hub.RL.w + hub.RR.w) / 4;
const info = {
  wheelbase: +(zR - zF).toFixed(3), trackF: +(hub.FR.c[0] - hub.FL.c[0]).toFixed(3), trackR: +(hub.RR.c[0] - hub.RL.c[0]).toFixed(3),
  tyreR: +tyreR.toFixed(3), tyreW: +tyreW.toFixed(3), hubHeight: +origin[1].toFixed(3),
};
console.log('hubs', JSON.stringify(info));

// ---------------------------------------------------------------- simplify
await MeshoptSimplifier.ready;
let trisAfter = 0;
for (const G of groups.values()) {
  const off = G.wheel ? hub[WHEEL_FROM].c : origin;
  for (let i = 0; i < G.pos.length; i += 3) {
    G.pos[i] -= off[0];
    G.pos[i + 1] -= off[1];
    G.pos[i + 2] -= off[2];
  }
  const pos = new Float32Array(G.pos);
  let idx = new Uint32Array(G.idx);
  // weld vertices that share position, normal and uv (sources are often split per triangle, which blocks simplification)
  const canon = new Uint32Array(pos.length / 3);
  const seen = new Map();
  for (let v = 0; v < canon.length; v++) {
    const q = (x, s) => Math.round(x / s);
    let k = `${q(pos[v * 3], 1e-4)},${q(pos[v * 3 + 1], 1e-4)},${q(pos[v * 3 + 2], 1e-4)},${q(G.nor[v * 3], 0.02)},${q(G.nor[v * 3 + 1], 0.02)},${q(G.nor[v * 3 + 2], 0.02)}`;
    if (G.hasUv) k += `,${q(G.uv[v * 2], 1e-3)},${q(G.uv[v * 2 + 1], 1e-3)}`;
    const c = seen.get(k);
    if (c === undefined) seen.set(k, (canon[v] = v));
    else canon[v] = c;
  }
  for (let i = 0; i < idx.length; i++) idx[i] = canon[idx[i]];
  const ratio = (G.interior ? 0.6 : 1) * (RATIO[G.kind] ?? DEFAULT_RATIO) * (G.wheel ? R.wheelRatio ?? 1 : 1);
  const target = Math.max(3, Math.floor((idx.length * ratio) / 3) * 3);
  if (idx.length > 300 && target < idx.length) {
    const err = G.wheel ? R.wheelError ?? 0.01 : R.simplifyError ?? 0.004;
    const [res, e] = MeshoptSimplifier.simplify(idx, pos, 3, target, err, []);
    if (process.env.DEBUG_SIMPLIFY) console.log(G.kind, G.wheel, idx.length / 3, "->", res.length / 3, "target", target / 3, "err", e, "uniq", seen.size, "of", canon.length);
    idx = res;
  }
  // compact the vertex arrays
  const map = new Int32Array(pos.length / 3).fill(-1);
  const P = [], N = [], U = [];
  const out = new Uint32Array(idx.length);
  for (let i = 0; i < idx.length; i++) {
    const v = idx[i];
    if (map[v] < 0) {
      map[v] = P.length / 3;
      P.push(pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2]);
      N.push(G.nor[v * 3], G.nor[v * 3 + 1], G.nor[v * 3 + 2]);
      if (G.hasUv) U.push(G.uv[v * 2], G.uv[v * 2 + 1]);
    }
    out[i] = map[v];
  }
  G.P = new Float32Array(P);
  G.N = new Float32Array(N);
  G.U = G.hasUv ? new Float32Array(U) : null;
  G.I = out;
  trisAfter += out.length / 3;
}

// ---------------------------------------------------------------- textures (Pillow: resize, grey shading maps)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'carimp-'));
const texJobs = new Map();
for (const G of groups.values()) {
  if (!G.texObj) continue;
  const key = `${src.getRoot().listTextures().indexOf(G.texObj)}:${G.texOp}`;
  if (texJobs.has(key)) continue;
  const mime = G.texObj.getMimeType();
  const inFile = path.join(tmp, `in_${texJobs.size}${mime === 'image/png' ? '.png' : '.jpg'}`);
  fs.writeFileSync(inFile, G.texObj.getImage());
  const alpha = ['lens', 'tail', 'amber', 'glass'].includes(G.kind) || G.opacity < 1;
  const fmt = G.texOp === 'grey' || !alpha ? 'jpg' : 'png';
  const outFile = path.join(tmp, `out_${texJobs.size}.${fmt}`);
  texJobs.set(key, { in: inFile, out: outFile, op: G.texOp, max: G.kind === 'paint' ? R.paintTexMax ?? 2048 : R.texMax ?? 1024, format: fmt });
}
if (texJobs.size) {
  const jobsFile = path.join(tmp, 'jobs.json');
  fs.writeFileSync(jobsFile, JSON.stringify([...texJobs.values()]));
  execFileSync('uv', ['run', '--no-project', '--with', 'pillow', 'python', '-I', path.join(HERE, 'tex_tool.py'), jobsFile], { stdio: 'inherit' });
}

// ---------------------------------------------------------------- write
const doc = new Document();
const buf = doc.createBuffer();
const outScene = doc.createScene('car');
const wheelNode = doc.createNode('wheel');
const texCache = new Map();
let gi = 0;
for (const G of groups.values()) {
  if (!G.I.length) continue;
  const [gloss, emissive, , shadow] = KIND_STYLE[G.kind] ?? [0.2, 0, 1, true];
  const m = doc.createMaterial(`${G.kind}_${gi}`).setDoubleSided(true).setBaseColorFactor([1, 1, 1, G.opacity]);
  if (G.opacity < 1) m.setAlphaMode('BLEND');
  m.setExtras({
    kind: G.kind, color: G.color ?? '#808080', gloss: G.gloss ?? gloss, emissive: G.emissive ?? emissive, opacity: G.opacity,
    shadow: shadow && !G.interior && G.opacity >= 1, interior: G.interior, tint: G.tint,
  });
  if (G.texObj) {
    const key = `${src.getRoot().listTextures().indexOf(G.texObj)}:${G.texOp}`;
    let tx = texCache.get(key);
    if (!tx) {
      const job = texJobs.get(key);
      tx = doc.createTexture(`tex_${texCache.size}`).setImage(fs.readFileSync(job.out)).setMimeType(job.format === 'png' ? 'image/png' : 'image/jpeg');
      texCache.set(key, tx);
    }
    m.setBaseColorTexture(tx);
  }
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(G.P).setBuffer(buf))
    .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(G.N).setBuffer(buf))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(G.I).setBuffer(buf))
    .setMaterial(m);
  if (G.U) prim.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(G.U).setBuffer(buf));
  const node = doc.createNode(`${G.wheel ? 'w_' : ''}${G.kind}${G.interior ? '_int' : ''}_${gi}`).setMesh(doc.createMesh(G.kind).addPrimitive(prim));
  if (G.wheel) wheelNode.addChild(node);
  else outScene.addChild(node);
  gi++;
}
outScene.addChild(wheelNode);
doc.getRoot().setExtras({
  source: path.basename(srcPath), recipe: path.basename(recipePath),
  hubF_z: zF - origin[2], hubR_z: zR - origin[2], hubY: 0, wheelR: tyreR, wheelW: tyreW, ...info, tris: trisAfter,
});
fs.mkdirSync(path.dirname(outPath), { recursive: true });
await new NodeIO().write(outPath, doc);
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`body tris kept ${stats.kept}, wheel(FR) ${stats.wheel}, dropped ${stats.dropped}; after simplify ${trisAfter}; groups ${groups.size}`);
console.log('wrote', outPath, (fs.statSync(outPath).size / 1e6).toFixed(1), 'MB');
