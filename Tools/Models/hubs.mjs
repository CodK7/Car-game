// Print the hub data an imported car GLB carries in its root extras (wheelbase, tracks, tyre radius/width).
// Usage: node Tools/Models/hubs.mjs public/local/*.glb
import fs from 'node:fs';
for (const f of process.argv.slice(2)) {
  const b = fs.readFileSync(f);
  const len = b.readUInt32LE(12);
  const j = JSON.parse(b.subarray(20, 20 + len).toString('utf8'));
  const x = j.extras ?? {};
  console.log(f.split(/[\\/]/).pop().replace('.glb', ''), JSON.stringify({ wb: x.wheelbase, tF: x.trackF, tR: x.trackR, r: x.wheelR, w: x.wheelW, tris: x.tris }));
}
