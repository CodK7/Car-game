// FBX -> GLB with assimpjs (WebAssembly build of assimp; no native install). Textures stay external: their URIs are
// rewritten to forward slashes and .dds images (browsers cannot decode them) point at a 1x1 white PNG instead.
// Usage: node Tools/Models/fbx2glb.mjs <in.fbx> <out.glb>   (keep the FBX's texture folder next to out.glb)
import assimpjs from 'assimpjs';
import fs from 'node:fs';
import path from 'node:path';

const [inp, out] = process.argv.slice(2);
if (!inp || !out) {
  console.error('usage: node Tools/Models/fbx2glb.mjs <in.fbx> <out.glb>');
  process.exit(2);
}
const ajs = await assimpjs();
const fl = new ajs.FileList();
fl.AddFile(path.basename(inp), fs.readFileSync(inp));
const r = ajs.ConvertFileList(fl, 'glb2');
if (!r.IsSuccess() || r.FileCount() === 0) {
  console.error('assimp failed:', r.GetErrorCode());
  process.exit(1);
}
const glb = Buffer.from(r.GetFile(0).GetContent());

// patch the JSON chunk
const jsonLen = glb.readUInt32LE(12);
const json = JSON.parse(glb.subarray(20, 20 + jsonLen).toString('utf8'));
const WHITE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/58BAwAI/AL+hc2rNAAAAABJRU5ErkJggg==';
for (const img of json.images ?? []) {
  if (!img.uri) continue;
  img.uri = img.uri.replace(/\\/g, '/');
  if (/\.dds$/i.test(img.uri) || !fs.existsSync(path.join(path.dirname(out), decodeURI(img.uri)))) img.uri = WHITE;
  else img.uri = img.uri.split('/').map(encodeURIComponent).join('/');
}
let js = Buffer.from(JSON.stringify(json), 'utf8');
const pad = (4 - (js.length % 4)) % 4;
js = Buffer.concat([js, Buffer.alloc(pad, 0x20)]);
const rest = glb.subarray(20 + jsonLen);
const head = Buffer.alloc(20);
head.writeUInt32LE(0x46546c67, 0);
head.writeUInt32LE(2, 4);
head.writeUInt32LE(20 + js.length + rest.length, 8);
head.writeUInt32LE(js.length, 12);
head.writeUInt32LE(0x4e4f534a, 16);
fs.writeFileSync(out, Buffer.concat([head, js, rest]));
console.log('wrote', out, (fs.statSync(out).size / 1e6).toFixed(1), 'MB');
