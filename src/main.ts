// Boot: lobby (language, car with stats, game mode, time of day, settings) while the world loads behind it, then
// hand over to the App. The chase camera slowly orbits the chosen car while the lobby is open.
// Automation (puppeteer: navigator.webdriver) and ?play skip the start screen so scripts see the game directly.
import { App } from './app';
import { P } from './core/params';
import { t, tf, getLang, setLang, applyDocLang, onLangChange, Lang } from './core/i18n';
import { PRESETS } from './vehicle/vehicleSim';
import { peakPowerKW } from './game/garage';
import { VEHICLES, driveText } from './game/game';
import { loadSave } from './game/save';
import { SettingsUi } from './game/settingsUi';
import { TouchControls } from './core/touch';
import { MAP_IDS, mapInfo, isMapId, MapId } from './world/maps';

const loading = document.getElementById('loading')!;
const msg = loading.querySelector('.msg') as HTMLElement;
const carsEl = loading.querySelector('.cars') as HTMLElement;
const goBtn = loading.querySelector('.go') as HTMLButtonElement;
const statsEl = loading.querySelector('.stats') as HTMLElement;
const modesEl = loading.querySelector('.modes') as HTMLElement;
const worldEl = loading.querySelector('.worldopts') as HTMLElement;
const garageEl = loading.querySelector('.garageopts') as HTMLElement;
const titleEl = loading.querySelector('.ptitle') as HTMLElement;
const creditsEl = loading.querySelector('.credits span') as HTMLElement | null;

// U10 lobby art: optional images in src/ui/lobby (see docs/AI_IMAGE_PROMPTS.md). A missing file is simply not in the
// glob, so the CSS gradient fallback shows and nothing 404s.
const LOBBY_IMG = import.meta.glob('./ui/lobby/*.{webp,jpg,jpeg,png}', { eager: true, import: 'default', query: '?url' }) as Record<string, string>;
function lobbyImg(name: string): string | undefined {
  for (const [k, v] of Object.entries(LOBBY_IMG)) if (k.slice(k.lastIndexOf('/') + 1, k.lastIndexOf('.')) === name) return v;
  return undefined;
}
const imgVar = (name: string): string => {
  const u = lobbyImg(name);
  return u ? ` style="--img:url('${u}')"` : '';
};
const MODE_ICON: Record<string, string> = {
  free: '<path d="M2 20c4-7 8-7 11-3s6 2 9-3"/><circle cx="17" cy="6" r="3"/>',
  missions: '<path d="M5 21V4h11l-2 4 2 4H5"/>',
  drift: '<path d="M4 18c3-1 5-4 6-7s4-6 10-6"/><path d="M3 21c4 0 7-2 9-5" stroke-dasharray="2 2.5"/><circle cx="18" cy="5" r="2"/>',
  mp: '<circle cx="8" cy="8" r="3"/><circle cx="16" cy="8" r="3"/><path d="M2 20c0-3.5 2.7-6 6-6s6 2.5 6 6M12 20c0-3.5 1.8-6 4-6 3.3 0 6 2.5 6 6"/>',
};
const svgIco = (k: string) => `<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="#fff3e2" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${MODE_ICON[k]}</svg>`;
/** stylised map card (dune contour lines + a pin on Al Mintarib) under an optional map image */
function mapCard(): string {
  const lines = Array.from({ length: 9 }, (_, i) => {
    const y = 18 + i * 16;
    return `<path d="M-10 ${y} Q40 ${y - 12} 90 ${y} T190 ${y} T290 ${y}" />`;
  }).join('');
  const art = lobbyImg('map') ? '' : `<svg viewBox="0 0 280 190" preserveAspectRatio="xMidYMid slice"><g fill="none" stroke="#5a3218" stroke-opacity=".35" stroke-width="1.4">${lines}</g><path d="M30 170 L95 120 L150 128 L250 40" fill="none" stroke="#fff3e2" stroke-opacity=".55" stroke-width="2" stroke-dasharray="5 5"/></svg>`;
  return `<div class="map"${imgVar('map')}>${art}<svg viewBox="0 0 280 190" preserveAspectRatio="xMidYMid slice"><g transform="translate(70 150)"><circle r="10" fill="#ff7b35" fill-opacity=".3"/><circle r="4.5" fill="#ff7b35" stroke="#fff3e2" stroke-width="1.5"/><text x="12" y="4" font-size="11" font-weight="700" fill="#fff3e2" style="paint-order:stroke" stroke="#1b0f08" stroke-width="3">${t('lobby.map.pin')}</text></g></svg><div class="cap">${t('lobby.map')}</div></div>`;
}

/** small line icons of the maps (lobby map picker) */
const MAP_ICON: Record<MapId, string> = {
  wahiba: '<path d="M2 17c3-5 6-6 9-3s5 1 7-3 3-2 4-1"/><path d="M2 21c4-3 8-3 11-1s6 1 9-1"/>',
  circuit: '<path d="M6 19c-3 0-4-3-2-5l5-6c2-2 5-3 7-1s1 4-1 5-1 3 1 3h2c2 0 3 2 2 3s-2 1-3 1z"/><path d="M9 5v-2h3v2"/>',
  highway: '<path d="M9 22 11 2M15 22 13 2"/><path d="M12 20v-2M12 14v-2M12 8v-2"/><path d="M3 22 9 2M21 22 15 2" stroke-opacity=".5"/>',
  city: '<path d="M3 21h18M5 21V9h5v12M10 21V4h6v17M16 21v-9h4v9"/><path d="M7 12h1M7 15h1M12 7h2M12 10h2M12 13h2"/>',
  drift: '<path d="M4 18c0-6 4-9 8-9s8 3 8 9"/><path d="M7 18c0-3 2-5 5-5s5 2 5 5"/><path d="M3 21c2-1 3-1 5 0s3 1 5 0 3-1 5 0" stroke-opacity=".5"/>',
};
/** world tab: the big Wahiba card (real desert only), the map picker and the spawn points of the loaded map */
function mapsHtml(): string {
  const ar = getLang() === 'ar';
  const cards = MAP_IDS.map((id) => {
    const m = mapInfo(id);
    return `<button class="mapb${id === activeMap ? ' on' : ''}" data-map="${id}"><svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${MAP_ICON[id]}</svg><b>${ar ? m.name_ar : m.name}</b><span>${ar ? m.desc_ar : m.desc}</span></button>`;
  }).join('');
  const info = mapInfo(activeMap);
  const cur = app?.spawnId || prefs.spawn[activeMap] || info.spawns[0].id;
  const spawns = `<div class="group"><span>${t('lobby.spawn')}</span>` +
    info.spawns.map((s) => `<button data-spawn="${s.id}" class="${s.id === cur ? 'on' : ''}">${ar ? s.name_ar : s.name}</button>`).join('') + '</div>';
  return (activeMap === 'wahiba' ? mapCard() : '') + `<div class="maps">${cards}</div>` + spawns;
}

type Mode = 'free' | 'drift' | 'missions' | 'mp';
interface LobbyPrefs { mode: Mode; server: string; hour: number | null; damage: boolean; map: MapId; spawn: Record<string, string> }
const LOBBY_KEY = 'wahiba.lobby';
const HOURS: [string, number][] = [['dawn', 6.2], ['morning', 9], ['noon', 12.5], ['sunset', 17.6]];
function loadPrefs(): LobbyPrefs {
  const d: LobbyPrefs = { mode: P.mp ? 'mp' : 'free', server: P.server || '', hour: null, damage: true, map: 'wahiba', spawn: {} };
  try {
    const j = JSON.parse(localStorage.getItem(LOBBY_KEY) || '{}');
    return { ...d, ...j, map: isMapId(j.map) ? j.map : 'wahiba', spawn: j.spawn && typeof j.spawn === 'object' ? j.spawn : {}, mode: P.mp ? 'mp' : j.mode === 'mp' ? 'free' : (j.mode ?? d.mode) };
  } catch {
    return d;
  }
}
const prefs = loadPrefs();
function savePrefs(): void {
  try { localStorage.setItem(LOBBY_KEY, JSON.stringify(prefs)); } catch { /* private mode: keep in memory */ }
}
/** the map this page loads: ?map= wins, else the lobby choice */
const activeMap: MapId = isMapId(P.map) ? P.map : prefs.map;
const TAB_KEY = 'wahiba.lobbyTab';
let tab = 'car';
try {
  // a map change reloads the page: come back to the world tab
  tab = sessionStorage.getItem(TAB_KEY) || 'car';
  sessionStorage.removeItem(TAB_KEY);
} catch { /* storage blocked */ }
const canvas = document.getElementById('view') as HTMLCanvasElement;
const skip = P.raw.has('play') || (typeof navigator !== 'undefined' && navigator.webdriver === true);

let chosen = P.veh && PRESETS[P.veh] ? P.veh : loadSave().vehicle;
if (!VEHICLES.includes(chosen)) chosen = VEHICLES[0];
let stage = '';
let app: App | null = null;
let ready = false;
let settingsUi: SettingsUi | null = null;
let touch: TouchControls | null = null;

function stageText(m: string): string {
  const hm = /^heightmap (.*)$/.exec(m);
  if (hm) return t('load.heightmap', hm[1]);
  return t('load.' + m);
}

function renderTexts(): void {
  applyDocLang();
  for (const el of loading.querySelectorAll<HTMLElement>('[data-i]')) el.textContent = t(el.dataset.i!);
  for (const el of loading.querySelectorAll<HTMLElement>('[data-i-title]')) el.title = t(el.dataset.iTitle!);
  titleEl.textContent = t(tab === 'car' ? 'lobby.pick' : 'lobby.tab.' + tab);
  if (creditsEl) creditsEl.textContent = t('lobby.credits', (app?.game ? app.game.save.credits : loadSave().credits).toLocaleString());
  for (const b of loading.querySelectorAll<HTMLButtonElement>('[data-lang]')) b.classList.toggle('on', b.dataset.lang === getLang());
  carsEl.innerHTML = VEHICLES.map((k) => {
    const s = PRESETS[k];
    const kw = peakPowerKW(s);
    return `<button class="car${k === chosen ? ' on' : ''}" data-car="${k}"><b>${tf(s, 'name')}</b><span>${t('start.power', s.engineLayout, Math.round(kw * 1.341), s.mass)}</span><span>${driveText(s)}</span></button>`;
  }).join('');
  renderStats();
  modesEl.innerHTML = (['free', 'drift', 'missions', 'mp'] as Mode[]).map((m) =>
    `<button class="mode${prefs.mode === m ? ' on' : ''}" data-mode="${m}"${imgVar('mode_' + m)}>${svgIco(m)}<b>${t('lobby.mode.' + m)}</b><span>${t('lobby.mode.' + m + '.d')}</span></button>`).join('') +
    (prefs.mode === 'mp' ? `<label class="field">${t('lobby.server')}<input class="server" placeholder="ws://${location.hostname || 'localhost'}:8787" value="${prefs.server.replace(/"/g, '')}"></label>` : '');
  worldEl.innerHTML = mapsHtml() + `<div class="group"><span>${t('lobby.time')}</span>` +
    [['auto', null] as [string, number | null], ...HOURS].map(([k, h]) => `<button data-hour="${h ?? ''}" class="${prefs.hour === h ? 'on' : ''}">${t('lobby.time.' + k)}</button>`).join('') + '</div>' +
    `<div class="group"><span>${t('lobby.damage')}</span><button data-damage="1" class="${prefs.damage ? 'on' : ''}">${t('lobby.on')}</button><button data-damage="0" class="${prefs.damage ? '' : 'on'}">${t('lobby.off')}</button></div>`;
  renderGarage();
  for (const b of loading.querySelectorAll<HTMLButtonElement>('[data-tab]')) b.classList.toggle('on', b.dataset.tab === tab);
  for (const p of loading.querySelectorAll<HTMLElement>('[data-pane]')) p.hidden = p.dataset.pane !== tab;
  if (!loading.classList.contains('err')) msg.textContent = ready ? '' : t('start.loading', stageText(stage || 'manifest'));
}

/** garage tab: paint (liveries + custom colour) and upgrade parts of the chosen car, same rules as the B menu */
function renderGarage(): void {
  const g = app?.game;
  if (!g || !ready) {
    garageEl.innerHTML = `<div class="note">${t('start.loading', stageText(stage || 'manifest'))}</div>`;
    return;
  }
  garageEl.innerHTML = `<div class="gcar"><b>${tf(PRESETS[g.drive.kind], 'name')}</b><span>${t('lobby.credits', g.save.credits.toLocaleString())}</span></div>` +
    `<div class="err">${g.garageErr}</div>` + g.garageHtml('data-g') + `<div class="note">${t('lobby.garage.note')}</div>`;
}

/** stat bars for the chosen car, scaled against the whole line-up */
function renderStats(): void {
  const rows: [string, (k: string) => number, (v: number) => string][] = [
    ['power', (k) => peakPowerKW(PRESETS[k]) * 1.341, (v) => `${Math.round(v)} hp`],
    ['torque', (k) => Math.max(...PRESETS[k].engine.torqueCurve.map((p) => p[1])), (v) => `${Math.round(v)} Nm`],
    ['ratio', (k) => (peakPowerKW(PRESETS[k]) * 1341) / PRESETS[k].mass, (v) => `${Math.round(v)} hp/t`],
    ['weight', (k) => PRESETS[k].mass, (v) => `${Math.round(v)} kg`],
    ['travel', (k) => (PRESETS[k].susp.front.travel + PRESETS[k].susp.rear.travel) * 500, (v) => `${Math.round(v)} mm`],
    ['clearance', (k) => PRESETS[k].body.groundClearance * 1000, (v) => `${Math.round(v)} mm`],
  ];
  const s = PRESETS[chosen];
  statsEl.innerHTML = `<div class="name">${tf(s, 'name')}</div><div class="desc">${driveText(s)}</div>` + rows.map(([key, f, fmt]) => {
    const all = VEHICLES.map(f);
    const v = f(chosen), max = Math.max(...all) * 1.08;
    return `<span>${t('lobby.stat.' + key)}</span><div class="bar"><i style="width:${((v / max) * 100).toFixed(0)}%"></i></div><span class="v">${fmt(v)}</span>`;
  }).join('');
}

loading.addEventListener('change', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.classList.contains('paintc') && app?.game) {
    app.game.garageAct('livery', el.value);
    renderTexts();
  }
});

loading.addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.classList.contains('server')) { prefs.server = el.value.trim(); savePrefs(); }
});

loading.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('button');
  if (!b) return;
  if (b.dataset.lang) {
    if (app?.game) app.game.setLanguage(b.dataset.lang as Lang);
    else setLang(b.dataset.lang as Lang);
  } else if (b.dataset.car) {
    chosen = b.dataset.car;
    if (app?.game && app.game.drive.kind !== chosen) app.game.applyVehicle(chosen);
    renderTexts();
  } else if (b.dataset.tab) {
    tab = b.dataset.tab;
    renderTexts();
  } else if (b.dataset.mode) {
    prefs.mode = b.dataset.mode as Mode;
    savePrefs();
    renderTexts();
  } else if (b.dataset.hour !== undefined) {
    prefs.hour = b.dataset.hour === '' ? null : Number(b.dataset.hour);
    if (app && prefs.hour != null) app.tod.hour = prefs.hour;
    savePrefs();
    renderTexts();
  } else if (b.dataset.map) {
    const id = b.dataset.map;
    if (!isMapId(id) || id === activeMap) return;
    // a different world: reload into it (the world is built at boot), keeping the car and the world tab
    prefs.map = id;
    savePrefs();
    try { sessionStorage.setItem(TAB_KEY, 'world'); } catch { /* storage blocked */ }
    const q = new URLSearchParams(location.search);
    q.set('map', id);
    q.set('veh', chosen);
    for (const k of ['spawn', 'x', 'z', 'heading']) q.delete(k);
    location.search = q.toString();
    return;
  } else if (b.dataset.spawn) {
    const id = b.dataset.spawn;
    prefs.spawn[activeMap] = id;
    savePrefs();
    if (app?.drive) app.teleport(id);
    else if (app) app.spawnId = id;
    renderTexts();
  } else if (b.dataset.damage) {
    prefs.damage = b.dataset.damage === '1';
    savePrefs();
    renderTexts();
  } else if (b.dataset.g) {
    const [a, x, y] = b.dataset.g.split(':');
    app?.game?.garageAct(a, x, y);
    renderTexts();
  } else if (b.dataset.act === 'settings') settingsUi?.toggle();
  else if (b === goBtn) enter();
});
onLangChange(() => renderTexts());

function enter(): void {
  if (!ready) return;
  if (prefs.mode === 'mp' && !P.mp && !skip) {
    // multiplayer needs the net client from boot: reload with ?mp (and the server) straight into the game
    const q = new URLSearchParams(location.search);
    q.set('mp', '');
    if (prefs.server) q.set('server', prefs.server);
    q.set('veh', chosen);
    q.set('map', activeMap);
    q.set('play', '');
    location.search = q.toString();
    return;
  }
  orbiting = false;
  if (app?.game) {
    if (app.game.drive.kind !== chosen) app.game.applyVehicle(chosen);
    app.game.drive.sim.damage.enabled = prefs.damage;
    app.game.drive.cam.orbitHold = false;
    app.game.locked = false;
    app.game.setDriftMode(prefs.mode === 'drift');
    if (prefs.mode === 'missions' && !skip) app.game.toggle();
  }
  document.documentElement.classList.add('playing');
  loading.style.opacity = '0';
  loading.style.pointerEvents = 'none';
  // kept (hidden) so the back-to-lobby button can show it again
  setTimeout(() => {
    if (document.documentElement.classList.contains('playing')) loading.style.display = 'none';
  }, 700);
  canvas.focus();
}

/** HUD / B-menu button: stop driving and go back to the lobby (car, mode, garage, world), the car orbiting behind it */
function backToLobby(): void {
  const g = app?.game;
  if (!g || !ready || !document.documentElement.classList.contains('playing')) return;
  if (g.open) g.toggle();
  if (g.missions.status === 'running') g.missions.stop();
  g.locked = true;
  chosen = g.drive.kind;
  document.documentElement.classList.remove('playing');
  loading.style.display = '';
  loading.style.pointerEvents = '';
  requestAnimationFrame(() => (loading.style.opacity = '1'));
  renderTexts();
  startOrbit();
}

const lobbyBtn = document.createElement('button');
lobbyBtn.id = 'lobbybtn';
lobbyBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-7 9 7"/><path d="M5 10v10h5v-6h4v6h5V10"/></svg>';
lobbyBtn.addEventListener('click', backToLobby);
document.getElementById('ui')?.appendChild(lobbyBtn);
function labelLobbyBtn(): void {
  lobbyBtn.title = t('hud.lobby');
  lobbyBtn.setAttribute('aria-label', t('hud.lobby'));
}
labelLobbyBtn();
onLangChange(labelLobbyBtn);

async function boot(): Promise<void> {
  renderTexts();
  app = new App(canvas);
  app.mapId = activeMap;
  app.spawnId = prefs.spawn[activeMap] ?? '';
  settingsUi = new SettingsUi(app);
  try {
    await app.init((m) => {
      stage = m;
      msg.textContent = t('start.loading', stageText(m));
    });
    if (app.game) {
      app.game.locked = !skip;
      app.game.onLobby = backToLobby;
      if (app.game.drive.kind !== chosen && !P.veh) app.game.applyVehicle(chosen);
    }
    app.start();
    if (app.input && app.game) {
      touch = new TouchControls(app.input, canvas, document.getElementById('ui')!);
      settingsUi.onTouch = (on) => !on && touch?.reset();
      onLangChange(() => touch?.relabel());
    }
    if (prefs.hour != null && !skip) app.tod.hour = prefs.hour;
    if (app.game && !skip && !app.flyMode) startOrbit();
    ready = true;
    goBtn.disabled = false;
    loading.classList.add('ready');
    renderTexts();
    (window as any).__ready = true;
    if (skip || app.flyMode) enter();
  } catch (e) {
    console.error(e);
    loading.classList.add('err');
    msg.textContent = t('start.failed', (e as Error).message);
    (window as any).__ready = 'error';
  }
}
/** lobby showroom: slowly orbit the chase camera around the car while the menu is open */
let orbiting = false;
function startOrbit(): void {
  const cam = app!.game!.drive.cam;
  orbiting = true;
  cam.orbitHold = true;
  let last = performance.now();
  const tick = (now: number) => {
    if (!orbiting) return;
    cam.yawOff += ((now - last) / 1000) * 0.22;
    last = now;
    requestAnimationFrame(tick);
  };
  cam.yawOff = Math.PI * 0.75;
  requestAnimationFrame(tick);
}

void boot();
