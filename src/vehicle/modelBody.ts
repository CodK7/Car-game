// Optional imported body model (GLB) that replaces the procedural body when the file exists.
// The GLB is produced by Tools/Models/convert.py from a model the user owns locally; it lives in public/local/
// (git-ignored), so a clean checkout falls back to the procedural body. The converter writes the model in the game's
// body axes (x right, y up, front = -z) with the origin at the midpoint between the axle centres at hub height;
// each material carries `extras` (kind, colour, gloss...) that are mapped onto objMaterial here.
// Models made by Tools/Models/import_glb.mjs may also carry a node named "wheel" (one road wheel centred on its hub, show
// face +x); it is handed to VehicleView through `target.userData.modelWheel` and replaces the procedural wheels.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { objMaterial } from '../gfx/objMaterial';
import type { VehicleSpec } from './vehicleSim';

export interface ModelDef {
  /** URL relative to the site root, e.g. "local/patrol_vtc.glb" */
  url: string;
  /** extra vertical offset (m) on top of the hub alignment; + raises the body */
  yOffset?: number;
  /** nose-down positive (deg) */
  pitchDeg?: number;
  /** scale along z so the model's axles land on the preset's wheelbase */
  fitWheelbase?: boolean;
  /** cockpit eye in the model's frame (origin = axle midpoint at hub height) */
  eye?: [number, number, number];
  /** bonnet camera in the model's frame (low cars: the procedural design's bonnet would float above the roof) */
  bonnet?: [number, number, number];
  /** hide the procedural fallback body while the model loads (shown again only if loading fails) */
  hideFallback?: boolean;
  /** use the model's own "wheel" node instead of the procedural wheels */
  wheels?: boolean;
}

/** a road wheel taken from the model: centred on the hub, axle along x, show face +x */
export interface ModelWheel {
  group: THREE.Group;
  radius: number;
  width: number;
}

interface Extras {
  kind: string;
  color: string;
  gloss: number;
  emissive: number;
  opacity: number;
  shadow: boolean;
  interior: boolean;
  /** the map is a neutral shading map (import_glb.mjs "grey"): multiply it with the paint / colour */
  tint?: boolean;
}

/** Body-frame transform that puts the model's hub line on the sim's rest wheel centres. */
export function modelPlacement(spec: VehicleSpec, def: ModelDef, hubZ: [number, number]): { pos: THREE.Vector3; scaleZ: number; pitch: number } {
  const zF = -spec.wheelbase * (1 - spec.frontWeightFrac);
  const zR = spec.wheelbase * spec.frontWeightFrac;
  const yRest = -spec.cgHeight + spec.tyre.radius;
  const modelWb = hubZ[1] - hubZ[0];
  const scaleZ = def.fitWheelbase && modelWb > 0.5 ? spec.wheelbase / modelWb : 1;
  const mid = (hubZ[0] + hubZ[1]) / 2;
  return { pos: new THREE.Vector3(0, yRest + (def.yOffset ?? 0), (zF + zR) / 2 - mid * scaleZ), scaleZ, pitch: ((def.pitchDeg ?? 0) * Math.PI) / 180 };
}

/** per-channel scale that turns a baked paint colour into the chosen one (linear space, capped so a dark skin does not blow out) */
export function repaintTint(baked: string, paint: string): THREE.Color {
  const a = new THREE.Color(paint), b = new THREE.Color(baked);
  const f = (p: number, q: number) => Math.min(4, p / Math.max(0.03, q));
  return new THREE.Color(f(a.r, b.r), f(a.g, b.g), f(a.b, b.b));
}

function materialFor(x: Extras, paintHex: string, map: THREE.Texture | null, repaint = false): THREE.ShaderMaterial {
  // a baked skin texture already holds the config's paint colours, so it is used as-is (white tint) - unless the player
  // picked a paint in the garage: then the paint parts of the skin are scaled from the baked colour to the new one,
  // which keeps the texture's shading and detail
  const base = x.kind === 'paint' ? paintHex : x.color;
  let color: THREE.ColorRepresentation = map && !x.tint ? '#ffffff' : base;
  if (map && !x.tint && repaint && x.kind === 'paint' && x.color && paintHex.toLowerCase() !== x.color.toLowerCase()) color = repaintTint(x.color, paintHex);
  const transparent = x.opacity < 0.999;
  const m = objMaterial({
    color,
    gloss: x.gloss,
    emissive: x.emissive,
    opacity: x.opacity,
    transparent,
    receiveShadow: !x.interior && !transparent,
    side: THREE.DoubleSide,
    map,
  });
  if (transparent) m.depthWrite = false;
  return m;
}

/**
 * Load the model into `target` (a group already in the scene). On success the procedural children are hidden and
 * `onReady` gets the cockpit eye (body frame) if the def has one. Missing file or a load error keeps the procedural body.
 */
export function attachModel(target: THREE.Group, spec: VehicleSpec, def: ModelDef, paintHex: string, onReady?: (eye: THREE.Vector3 | null, bonnet: THREE.Vector3 | null) => void, repaint = false): void {
  if (typeof window === 'undefined') return;
  // the shareable zip (`npm run share`, Vite mode "share") never ships public/local, so do not even probe for it
  if (import.meta.env.MODE === 'share') return;
  const url = new URL(def.url, document.baseURI).href;
  const fallback = def.hideFallback ? target.children.filter((c) => c.visible) : [];
  for (const c of fallback) c.visible = false;
  // personal APK (`npm run apk:personal`): the model is packed in, load it directly (the WebView server may not answer HEAD)
  const probe = import.meta.env.MODE === 'personal' ? Promise.resolve(new Response(null, { status: 200, headers: { 'content-type': 'model/gltf-binary' } })) : fetch(url, { method: 'HEAD' });
  probe
    .then((r) => {
      if (!r.ok || (r.headers.get('content-type') ?? '').includes('text/html')) throw new Error('no model');
      return new GLTFLoader().loadAsync(url);
    })
    .then((gltf) => {
      const root = gltf.scene;
      const ex = (gltf.parser.json.extras ?? {}) as { hubF_z?: number; hubR_z?: number };
      const pl = modelPlacement(spec, def, [ex.hubF_z ?? -1.48, ex.hubR_z ?? 1.48]);
      const cache = new Map<string, THREE.ShaderMaterial>();
      const wheelNode = root.getObjectByName('wheel');
      if (wheelNode) wheelNode.removeFromParent();
      const convert = (o: THREE.Object3D) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const src = mesh.material as THREE.MeshStandardMaterial;
        const x = (src.userData ?? {}) as Extras;
        const map = src.map && mesh.geometry.getAttribute('uv') ? src.map : null;
        const key = JSON.stringify(x) + (map ? map.uuid : '');
        let m = cache.get(key);
        if (!m) cache.set(key, (m = materialFor(x, paintHex, map, repaint)));
        if (map) map.anisotropy = 4;
        src.dispose();
        mesh.material = m;
        if (!x.shadow) mesh.userData.noShadow = true;
        if (m.transparent) mesh.renderOrder = 2;
        mesh.geometry.computeBoundingSphere();
      };
      root.traverse(convert);
      if (wheelNode && def.wheels && wheelNode.children.length) {
        wheelNode.traverse(convert);
        wheelNode.traverse((o) => (o.userData.noShadowDetail = true));
        const wx = (gltf.parser.json.extras ?? {}) as { wheelR?: number; wheelW?: number };
        const group = new THREE.Group();
        group.add(wheelNode);
        target.userData.modelWheel = { group, radius: wx.wheelR ?? 0.4, width: wx.wheelW ?? 0.26 } satisfies ModelWheel;
        (target.userData.onModelWheel as (() => void) | undefined)?.();
      }
      const holder = new THREE.Group();
      holder.name = 'modelBody';
      holder.position.copy(pl.pos);
      holder.rotation.x = -pl.pitch;
      holder.scale.set(1, 1, pl.scaleZ);
      holder.add(root);
      for (const c of target.children) c.visible = false;
      target.add(holder);
      target.userData.model = true;
      const eye = def.eye ? new THREE.Vector3(def.eye[0], def.eye[1], def.eye[2] * pl.scaleZ).add(pl.pos) : null;
      const bonnet = def.bonnet ? new THREE.Vector3(def.bonnet[0], def.bonnet[1], def.bonnet[2] * pl.scaleZ).add(pl.pos) : null;
      onReady?.(eye, bonnet);
    })
    .catch(() => {
      /* no local model: keep the procedural body */
      for (const c of fallback) c.visible = true;
    });
}
