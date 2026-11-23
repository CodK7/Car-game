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

const loading = document.getElementById('loading')!;
const msg = loading.querySelector('.msg') as HTMLElement;
const carsEl = loading.querySelector('.cars') as HTMLElement;
const goBtn = loading.querySelector('.go') as HTMLButtonElement;
const statsEl = loading.querySelector('.stats') as HTMLElement;
const modesEl = loading.querySelector('.modes') as HTMLElement;
const worldEl = loading.querySelector('.worldopts') as HTMLElement;

type Mode = 'free' | 'missions' | 'mp';
interface LobbyPrefs { mode: Mode; server: string; hour: number | null; damage: boolean }
const LOBBY_KEY = 'wahiba.lobby';
const HOURS: [string, number][] = [['dawn', 6.2], ['morning', 9], ['noon', 12.5], ['sunset', 17.6]];
function loadPrefs(): LobbyPrefs {
  const d: LobbyPrefs = { mode: P.mp ? 'mp' : 'free', server: P.server || '', hour: null, damage: true };
  try {
    const j = JSON.parse(localStorage.getItem(LOBBY_KEY) || '{}');
    return { ...d, ...j, mode: P.mp ? 'mp' : j.mode === 'mp' ? 'free' : (j.mode ?? d.mode) };
  } catch {
    return d;
  }
}
const prefs = loadPrefs();
function savePrefs(): void {
  try { localStorage.setItem(LOBBY_KEY, JSON.stringify(prefs)); } catch { /* private mode: keep in memory */ }
}
let tab = 'car';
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
  for (const b of loading.querySelectorAll<HTMLButtonElement>('[data-lang]')) b.classList.toggle('on', b.dataset.lang === getLang());
  carsEl.innerHTML = VEHICLES.map((k) => {
    const s = PRESETS[k];
    const kw = peakPowerKW(s);
    return `<button class="car${k === chosen ? ' on' : ''}" data-car="${k}"><b>${tf(s, 'name')}</b><span>${t('start.power', s.engineLayout, Math.round(kw * 1.341), s.mass)}</span><span>${driveText(s)}</span></button>`;
  }).join('');
  renderStats();
  modesEl.innerHTML = (['free', 'missions', 'mp'] as Mode[]).map((m) =>
    `<button class="mode${prefs.mode === m ? ' on' : ''}" data-mode="${m}"><b>${t('lobby.mode.' + m)}</b><span>${t('lobby.mode.' + m + '.d')}</span></button>`).join('') +
    (prefs.mode === 'mp' ? `<label class="field">${t('lobby.server')}<input class="server" placeholder="ws://${location.hostname || 'localhost'}:8787" value="${prefs.server.replace(/"/g, '')}"></label>` : '');
  worldEl.innerHTML = `<div class="group"><span>${t('lobby.time')}</span>` +
    [['auto', null] as [string, number | null], ...HOURS].map(([k, h]) => `<button data-hour="${h ?? ''}" class="${prefs.hour === h ? 'on' : ''}">${t('lobby.time.' + k)}</button>`).join('') + '</div>' +
    `<div class="group"><span>${t('lobby.damage')}</span><button data-damage="1" class="${prefs.damage ? 'on' : ''}">${t('lobby.on')}</button><button data-damage="0" class="${prefs.damage ? '' : 'on'}">${t('lobby.off')}</button></div>`;
  for (const b of loading.querySelectorAll<HTMLButtonElement>('[data-tab]')) b.classList.toggle('on', b.dataset.tab === tab);
  for (const p of loading.querySelectorAll<HTMLElement>('[data-pane]')) p.hidden = p.dataset.pane !== tab;
  if (!loading.classList.contains('err')) msg.textContent = ready ? '' : t('start.loading', stageText(stage || 'manifest'));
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
  statsEl.innerHTML = rows.map(([key, f, fmt]) => {
    const all = VEHICLES.map(f);
    const v = f(chosen), max = Math.max(...all) * 1.08;
    return `<span>${t('lobby.stat.' + key)}</span><div class="bar"><i style="width:${((v / max) * 100).toFixed(0)}%"></i></div><span class="v">${fmt(v)}</span>`;
  }).join('') + `<div class="desc">${tf(s, 'name')} · ${driveText(s)}</div>`;
}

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
  } else if (b.dataset.damage) {
    prefs.damage = b.dataset.damage === '1';
    savePrefs();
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
    if (prefs.mode === 'missions' && !skip) app.game.toggle();
  }
  document.documentElement.classList.add('playing');
  loading.style.opacity = '0';
  loading.style.pointerEvents = 'none';
  setTimeout(() => loading.remove(), 700);
  canvas.focus();
}

async function boot(): Promise<void> {
  renderTexts();
  app = new App(canvas);
  settingsUi = new SettingsUi(app);
  try {
    await app.init((m) => {
      stage = m;
      msg.textContent = t('start.loading', stageText(m));
    });
    if (app.game) {
      app.game.locked = !skip;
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
