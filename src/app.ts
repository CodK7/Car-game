// Application shell: owns the renderer, the world and the frame loop. Game systems plug in here.
import * as THREE from 'three';
import { P } from './core/params';
import { Input } from './core/input';
import { Perf } from './core/perf';
import { FlyCam } from './core/flycam';
import { tun } from './core/tunables';
import { QualityManager, Quality } from './gfx/quality';
import { loadWorld, WorldAssets } from './world/assets';
import { atmo, TimeOfDay } from './world/atmosphere';
import { Terrain } from './world/terrain';
import { Sky } from './world/sky';
import { RoadNet } from './world/roadNet';
import { buildRoads } from './world/roads';
import { Props } from './world/props';
import { MapEdge } from './world/edge';
import { TerrainShadowBaker } from './world/shadowBake';
import worldCfg from './config/world.json';
import mapsCfg from './config/maps.json';
import { isMapId, loadMap, MapId, pickSpawn, wahibaSpawns, perimeterFence, GameMapData, MapSpawn } from './world/maps';
import { loadDriftTrack } from './world/maps/driftTrack';
import { objMaterial } from './gfx/objMaterial';
import type { Ground } from './world/terrainData';
import { DriveSession } from './game/driveSession';
import { buildBody } from './vehicle/vehicleMeshes';
import { PRESETS } from './vehicle/vehicleSim';
import { Game } from './game/game';
import { NetClient } from './game/net';
import { AudioSystem } from './audio/audioSystem';
import { ObjShadows } from './gfx/shadows';
import { PostFx } from './gfx/post';
import { Settings, loadSettings, writeSettings, FrameLimiter, maxDpr } from './core/settings';

export class App {
  renderer!: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(60, 1, 0.4, 45000);
  input!: Input;
  perf = new Perf();
  /** player settings (gear button); URL parameters (?quality, ?scale) still win for scripts */
  settings: Settings = loadSettings();
  quality = new QualityManager(P.raw.has('quality') ? P.quality : this.settings.quality, this.settings.scale);
  limiter = new FrameLimiter();
  private fpsEl = document.getElementById('fps');
  private fpsT = 0;
  tod = new TimeOfDay();
  /** which map to load (set by the lobby before init; ?map= wins) */
  mapId: MapId = isMapId(P.map) ? P.map : 'wahiba';
  /** preferred spawn id (lobby); ?spawn= wins */
  spawnId = '';
  /** spawn points of the loaded map */
  spawns: MapSpawn[] = [];
  /** the ground under everything (real terrain or a hand-made map) */
  ground!: Ground;
  /** hand-made map (null on the real desert) */
  map: GameMapData | null = null;
  private mapView: { group: THREE.Group; update(x: number, z: number): void } | null = null;
  // the real Wahiba desert only (null on hand-made maps)
  assets: WorldAssets | null = null;
  terrain: Terrain | null = null;
  sky!: Sky;
  roads: RoadNet | null = null;
  props: Props | null = null;
  edge: MapEdge | null = null;
  shadowBaker: TerrainShadowBaker | null = null;
  fly!: FlyCam;
  drive: DriveSession | null = null;
  game: Game | null = null;
  net: NetClient | null = null;
  audio = new AudioSystem();
  shadows = new ObjShadows();
  post = new PostFx();
  vehName = 'patrol';
  flyMode = false;
  time = 0;
  frameCount = 0;
  private last = 0;
  manual = false;
  private statsEl = document.getElementById('stats')!;
  private statsT = 0;
  private bench: { t: number; dur: number; started: boolean } | null = null;

  constructor(readonly canvas: HTMLCanvasElement) {}

  async init(status: (m: string) => void): Promise<void> {
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.info.autoReset = false;
    const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    white.needsUpdate = true;
    atmo.uTerrShadow.value = white;
    atmo.uObjShadow.value = white;
    this.input = new Input(this.canvas);
    // audio may only start after a user gesture (browser autoplay policy)
    const startAudio = () => void this.audio.start().catch((e) => console.warn('audio start failed', e));
    for (const ev of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(ev, startAudio, { passive: true });
    if (P.tod !== undefined) this.tod.hour = P.tod;
    this.tod.update();

    const q = this.quality.q;
    this.sky = new Sky();
    this.scene.add(this.sky.mesh);
    let deformUniforms: { uniforms: Record<string, THREE.IUniform> };
    if (this.mapId === 'wahiba') {
      const assets = (this.assets = await loadWorld(status));
      status('terrain');
      const terrain = (this.terrain = new Terrain(assets.data, assets.maskTex, assets.rippleTex, q));
      this.scene.add(terrain.group);
      status('roads and props');
      const roads = (this.roads = new RoadNet(assets.osm.roads));
      const roadInfo = { kind: null as any };
      // tracks and paved roads are compacted ground for the sand model
      assets.data.looseOverride = (x, z, l) => {
        const d = roads.distance(x, z, roadInfo);
        if (d > 6) return l;
        const k = roadInfo.kind === 'paved' ? 0 : 0.15;
        const w = Math.min(Math.max((d - 2.5) / 3.5, 0), 1);
        return k + (l - k) * w;
      };
      this.scene.add(buildRoads(assets.osm, assets.data));
      this.props = new Props(assets.data, roads, assets.osm, q);
      this.scene.add(this.props.group);
      this.edge = new MapEdge(assets.data);
      this.scene.add(this.edge.group);
      this.shadowBaker = new TerrainShadowBaker(assets.data, q.terrainShadowRes);
      this.ground = assets.data;
      this.spawns = wahibaSpawns();
      deformUniforms = terrain;
    } else {
      status('map');
      const map = (this.map = this.mapId === 'drift' ? await loadDriftTrack() : loadMap(this.mapId));
      const view = (this.mapView = map.build());
      if (this.mapId !== 'drift') view.group.add(perimeterFence(map.bounds, map.ground, objMaterial({ vertexColors: true }), this.mapId === 'city' ? (_x, z) => z < mapsCfg.maps.city.corniche.parapet : undefined));
      this.scene.add(view.group);
      this.ground = map.ground;
      this.spawns = map.spawns;
      // no deformable sand surface on hand-made maps: the deformation uniforms go nowhere
      deformUniforms = { uniforms: { uDeform: { value: null }, uDeformTexel: { value: new THREE.Vector2() }, uDeformRect: { value: new THREE.Vector4() } } };
    }

    const sp = pickSpawn(this.spawns, P.spawn || this.spawnId);
    const sx = P.x ?? sp.x;
    const sz = P.z ?? sp.z;
    const heading = P.heading ?? sp.heading;
    this.camera.position.set(sx, this.ground.heightAt(sx, sz) + 25, sz);
    this.fly = new FlyCam(this.camera);
    this.fly.yaw = (-heading * Math.PI) / 180;
    if (P.mode !== 'fly' && !P.bench) {
      status('vehicle');
      const veh = PRESETS[P.veh] ? P.veh : 'patrol';
      this.vehName = veh;
      this.drive = new DriveSession(this.ground, deformUniforms, this.camera, q, veh, { x: sx, z: sz, heading }, (sim, kind, paint) => (P.box ? null : buildBody(sim.spec, kind, paint)));
      this.scene.add(this.drive.group);
      if (this.map) {
        this.drive.setWorld(this.map.obstacles, this.map.bounds);
        this.drive.roadStart();
      }
      else this.drive.setWorld(this.props, this.edge!.bounds);
      this.game = new Game(this.drive, this.scene, this.renderer, this.tod, (n) => (this.vehName = n));
      // the missions are laid out on the real desert
      this.game.missionsEnabled = this.mapId === 'wahiba';
      if (P.mp) {
        this.net = new NetClient(P.server || `ws://${location.hostname || 'localhost'}:8787`, this.drive, this.audio, this.drive.bodyFactory);
        this.net.map = this.mapId;
        this.drive.netRope = () => this.net!.ropeKey();
        this.game.netLine = () => this.net!.hudLine();
        this.game.netMessages = this.net.messages;
      }
    } else this.flyMode = true;

    this.drive?.spray.mesh && (this.drive.spray.mesh.userData.noShadow = true);
    const world = this.props ? this.props.group : this.mapView!.group;
    this.shadows.setRoots(this.drive ? [world, this.drive.group] : [world]);
    tun('Effects', this.shadows, 'enabled', undefined, undefined, undefined, undefined, 'object shadows');
    tun('Effects', this.post.fx, 'shimmer');
    tun('Effects', this.post.fx, 'haze');
    tun('Effects', this.post.fx, 'hazeDensity', 0, 0.0005, 0.00001);
    tun('Effects', this.post.fx, 'lensDust');
    tun('Effects', this.post.fx, 'contrast', 0, 0.5, 0.01);
    if (this.terrain) tun('Effects', this.terrain.uniforms.uFx.value, 'y', 0, 1, 1, undefined, 'sand wisps (crests)');
    this.quality.onChange = (nq) => this.applyQuality(nq);
    this.applyQuality(q);
    window.addEventListener('resize', () => this.resize());
    this.resize();

    tun('Time of day', this.tod, 'hour', 4, 20, 0.05);
    tun('Time of day', this.tod, 'declinationDeg', -23.4, 23.4, 0.1);
    tun('Time of day', this.tod, 'windDirDeg', 0, 360, 1);
    tun('Time of day', this.tod, 'exposureBias', 0.3, 2.5, 0.01);
    tun('Time of day', this.tod, 'hazeScale', 0, 6, 0.05);
    tun('Quality', this.quality, 'name', ['low', 'medium', 'high', 'ultra', 'legendary', 'rage9'], undefined, undefined, (v) => {
      this.quality.auto = false;
      this.quality.name = '' as any;
      this.quality.set(v);
    }, 'preset');
    tun('Quality', this.quality, 'auto');
    tun('Quality', this.quality.q, 'renderScale', 0.3, 2, 0.05, () => this.resize());
    if (this.terrain) tun('Terrain', this.terrain, 'detail', 0.8, 4, 0.05);
    const baker = this.shadowBaker;
    if (baker) tun('Terrain', baker, 'softnessDeg', 0.3, 5, 0.1, () => (baker.lastVersion = -1), 'shadow softness');
    if (P.debug) this.statsEl.style.display = 'block';
    const cr = document.getElementById('credits');
    if (cr) cr.textContent = this.map ? 'Procedural map (original)' : 'DEM © DLR / Airbus (Copernicus) · Map data © OpenStreetMap contributors';
    if (P.bench) this.bench = { t: 0, dur: P.bench, started: false };
    (window as any).__app = this;
    (window as any).__THREE = THREE; // for measurement scripts (tests/measure_*.mjs)
  }

  applyQuality(q: Quality): void {
    // the cascade atlas is shadowMap × cascades wide: shrink it to what this GPU can allocate (Legendary on weak GPUs)
    const maxTex = this.renderer.capabilities.maxTextureSize;
    let size = q.shadowMap;
    while (size > 256 && size * Math.max(q.shadowSplits.length - 1, 1) > maxTex) size /= 2;
    this.shadows.configure({ size: P.noshadow ? 0 : size, splits: q.shadowSplits });
    this.terrain?.setQuality(q);
    this.props?.setQuality(q);
    this.drive?.setQuality(q);
    this.resize();
  }

  resize(): void {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    // Ultra/Legendary lift the DPR cap (sharp on retina/4K screens) on top of their supersampling renderScale
    const dpr = Math.min(window.devicePixelRatio || 1, this.quality.q.maxDpr || maxDpr()) * this.quality.q.renderScale;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(h, 1);
    this.camera.updateProjectionMatrix();
  }

  /** Apply (and save) player settings. Safe to call before init(): the renderer picks them up when it exists. */
  applySettings(s: Settings): void {
    this.settings = s;
    writeSettings(s);
    this.limiter.cap = s.fpsCap;
    if (this.drive) this.drive.ctl.driftAssist = s.driftAssist;
    this.audio.tunedExhaust = s.exhaust;
    if (typeof document !== 'undefined') document.documentElement.classList.toggle('steer-stick', s.steer === 'stick');
    if (!P.raw.has('quality')) this.quality.setMode(s.quality);
    this.quality.setScale(s.scale);
    if (this.fpsEl) this.fpsEl.style.display = s.showFps ? 'block' : 'none';
    if (this.renderer) this.resize();
  }

  /** internal render resolution in pixels (settings panel label) */
  renderSize(): [number, number] {
    if (!this.renderer) return [0, 0];
    const c = this.renderer.domElement;
    return [c.width, c.height];
  }

  start(): void {
    this.limiter.cap = this.settings.fpsCap;
    if (this.drive) this.drive.ctl.driftAssist = this.settings.driftAssist;
    this.audio.tunedExhaust = this.settings.exhaust;
    document.documentElement.classList.toggle('steer-stick', this.settings.steer === 'stick');
    if (this.fpsEl) this.fpsEl.style.display = this.settings.showFps ? 'block' : 'none';
    // U10: compile every material's shader program now, not the first time it comes into view (mid-drive hitches)
    try {
      this.renderer.compile(this.scene, this.camera);
    } catch (e) {
      console.warn('shader precompile failed', e);
    }
    this.last = performance.now();
    let lastRaf = performance.now();
    const loop = (now: number) => {
      requestAnimationFrame(loop);
      lastRaf = now;
      if (!this.manual && this.limiter.tick(now)) this.frame(now);
    };
    requestAnimationFrame(loop);
    // Hidden panes/tabs stop requestAnimationFrame; keep the simulation alive at a low rate so tools can still inspect it.
    setInterval(() => {
      const now = performance.now();
      if (!this.manual && now - lastRaf > 400) this.frame(now);
    }, 100);
  }

  /** Debug/automation: advance n frames with a fixed dt, independent of requestAnimationFrame. */
  step(n = 1, dtMs = 1000 / 60): void {
    this.manual = true;
    for (let i = 0; i < n; i++) this.frame(this.last + dtMs);
  }

  /** Debug/automation: time n synchronous frames (readPixels forces the GPU to finish). Returns ms per frame. */
  measure(n = 30, dtMs = 1000 / 60): { avgMs: number; maxMs: number; fpsBound: number } {
    this.manual = true;
    const gl = this.renderer.getContext();
    const px = new Uint8Array(4);
    const times: number[] = [];
    for (let i = 0; i < n + 3; i++) {
      const t0 = performance.now();
      this.frame(this.last + dtMs);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      if (i >= 3) times.push(performance.now() - t0);
    }
    const avg = times.reduce((a, b) => a + b, 0) / times.length;
    return { avgMs: Math.round(avg * 100) / 100, maxMs: Math.round(Math.max(...times) * 100) / 100, fpsBound: Math.round(1000 / avg) };
  }

  frame(now: number): void {
    const dtMs = now - this.last;
    this.last = now;
    const dt = Math.min(dtMs / 1000, 0.1);
    this.time += dt;
    this.frameCount++;
    this.perf.frame(dtMs);
    this.quality.frame(dt);
    this.input.poll();

    if (this.drive && P.debug && this.input.hit('KeyF')) {
      this.flyMode = !this.flyMode;
      if (this.flyMode) this.fly.yaw = this.camera.rotation.y;
    }
    if (this.drive && !this.flyMode) this.game?.update(dt, this.input);
    if (this.bench) this.runBench(dt);
    else if (this.drive && !this.flyMode) this.drive.update(dt, this.input, this.renderer);
    else this.fly.update(dt, this.input, (x, z) => this.ground.heightAt(x, z));
    if (this.drive) {
      // lamp posts / traffic lights the car knocked over this frame topple on the hand-made maps
      const br = this.drive.sim.breaks;
      if (this.map) for (const e of br) this.map.breakables.knock(e);
      br.length = 0;
      this.map?.breakables.update(dt);
    }
    this.net?.update(dt);
    this.audio.update(dt, this.drive && !this.flyMode ? this.drive.sim : null, this.vehName, this.camera, this.drive && !this.flyMode ? this.drive.cam.mode : 'fly');

    this.tod.update();
    atmo.uTime.value = this.time;
    this.renderer.toneMappingExposure = this.tod.exposure;
    this.camera.updateMatrixWorld();
    this.sky.mesh.position.copy(this.camera.position);
    this.terrain?.update(this.camera);
    this.props?.update(this.camera.position);
    this.edge?.update(this.camera.position);
    this.shadowBaker?.update(this.renderer, this.tod.version);
    this.mapView?.update(this.camera.position.x, this.camera.position.z);
    this.renderer.info.reset();
    this.shadows.update(this.renderer, this.scene, this.camera);
    if (this.quality.q.post && !P.nopost) this.post.render(this.renderer, this.scene, this.camera, this.quality.q, this.time, this.tod.elevationDeg);
    else this.renderer.render(this.scene, this.camera);
    this.game?.afterRender();
    this.input.endFrame();

    this.fpsT += dt;
    if (this.settings.showFps && this.fpsEl && this.fpsT > 0.5) {
      this.fpsT = 0;
      const s = this.perf.recent();
      const [w, h] = this.renderSize();
      this.fpsEl.textContent = `${s.fps.toFixed(0)} FPS · ${w}×${h}`;
    }
    this.statsT += dt;
    if (P.debug && this.statsT > 0.5) {
      this.statsT = 0;
      const s = this.perf.recent();
      const r = this.renderer.info.render;
      const c = this.camera.position;
      this.statsEl.textContent =
        `${s.fps.toFixed(1)} fps  ${s.avgMs.toFixed(1)} ms  1%low ${s.low1Fps.toFixed(0)}\n` +
        `quality ${this.quality.name}${this.quality.auto ? ' (auto)' : ''}  scale ${this.quality.q.renderScale}\n` +
        `calls ${r.calls}  tris ${(r.triangles / 1000).toFixed(0)}k  ${this.terrain ? 'nodes ' + this.terrain.stats.nodes : 'map ' + this.mapId}\n` +
        (this.props && this.shadowBaker ? `trees ${this.props.stats.ghaf}  shrubs ${this.props.stats.shrub}  tufts ${this.props.stats.tuft}  shadow bake ${this.shadowBaker.bakeMs.toFixed(1)} ms\n` : '') +
        `pos ${c.x.toFixed(0)}, ${c.y.toFixed(0)}, ${c.z.toFixed(0)}  sun ${this.tod.elevationDeg.toFixed(1)}°` +
        (this.drive ? `\nphysics ${this.drive.physMs.toFixed(2)} ms (${this.drive.steps} steps)  deform upload ${this.drive.deformTex.uploadMs.toFixed(2)} ms ${this.drive.deformTex.uploadedTexels} tx  spray ${this.drive.spray.spawned}` : '') +
        `
shadows ${this.shadows.renders} maps ${this.shadows.ms.toFixed(2)} ms  post ${this.quality.q.post ? this.post.ms.toFixed(2) + ' ms' : 'off'}` +
        `
audio ${this.audio.ctx ? this.audio.ctx.state : 'waiting for a click/key'}  update ${this.audio.updateMs.toFixed(2)} ms`;
    }
  }

  /** Move the player car to a named spawn point of the loaded map (lobby spawn picker). */
  teleport(id: string): void {
    const d = this.drive;
    if (!d) return;
    this.map?.breakables.reset();
    const sp = pickSpawn(this.spawns, id);
    this.spawnId = sp.id;
    if (this.game && this.game.missions.status === 'running') this.game.missions.stop();
    d.rec.release(false);
    d.rec.dismissPartner();
    d.sim.reset(sp.x, sp.z, sp.heading);
    d.grid.follow(sp.x, sp.z, true);
    d.cam.snap();
  }

  /** Smoke-test info: vehicle state if driving. */
  smokeInfo(): Record<string, unknown> {
    const d = this.drive;
    if (!d) return { mode: 'fly' };
    const s = d.sim;
    return { speed: s.speed, rpm: s.rpm, gear: s.gear, y: s.pos.y, ground: d.ground.heightAt(s.pos.x, s.pos.z), up: s.up.y, finite: Number.isFinite(s.pos.x + s.pos.y + s.pos.z + s.vel.length()) };
  }

  /** Scripted fly-through used by ?bench=<seconds>; publishes window.__bench when done. */
  private runBench(dt: number): void {
    const b = this.bench!;
    b.t += dt;
    const warm = 2;
    const sp = this.spawns[0] ?? { x: worldCfg.spawn.x, z: worldCfg.spawn.z };
    const t = Math.max(b.t - warm, 0);
    const x = sp.x + Math.sin(t * 0.21) * 300 + t * 12;
    const z = sp.z - t * 35;
    this.camera.position.set(x, this.ground.heightAt(x, z) + 12 + 10 * Math.sin(t * 0.5), z);
    this.camera.rotation.set(-0.12, 0.25 * Math.sin(t * 0.3), 0, 'YXZ');
    if (!b.started && b.t >= warm) {
      b.started = true;
      this.perf.startBench();
    }
    if (b.started && b.t >= warm + b.dur) {
      const r = { ...this.perf.endBench(), quality: this.quality.name, scale: this.quality.q.renderScale, width: this.renderer.domElement.width, height: this.renderer.domElement.height, tris: this.renderer.info.render.triangles, calls: this.renderer.info.render.calls };
      (window as any).__bench = r;
      console.log('BENCH ' + JSON.stringify(r));
      this.bench = null;
    }
  }
}
