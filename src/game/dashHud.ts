// Top-right HUD drawn as a car instrument cluster: analog tachometer (SVG, red zone from the redline, needle updated
// every frame) with the digital speed and the gear in its centre, plus a side column (4x4 mode, lockers, tyre psi,
// sinkage, coolant temperature). Mission / drift / rope lines go into a text area below the cluster.
// DOM is built once; per-frame work only sets a transform and changes text when it differs.
import { t } from '../core/i18n';

const CSS = `
#hud.dash { padding: 8px 10px 8px 8px; min-width: 0; white-space: normal; font: 12px/1.3 "Segoe UI", Tahoma, system-ui, sans-serif; background: radial-gradient(120% 120% at 30% 20%, rgba(40,30,22,.92), rgba(12,9,7,.9)); border-radius: 14px; box-shadow: inset 0 0 0 1px rgba(255,220,170,.08), 0 2px 10px rgba(0,0,0,.35); }
#hud .cl { display: flex; align-items: center; gap: 8px; direction: ltr; }
#hud .tacho { position: relative; width: 150px; height: 150px; flex: none; }
#hud .tacho svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
#hud .tacho .ndl { transform-origin: 100px 100px; transform-box: view-box; transition: transform 60ms linear; }
#hud .ctr { position: absolute; left: 0; right: 0; top: 50%; transform: translateY(-58%); text-align: center; pointer-events: none; }
#hud .spd { display: block; font: 700 34px/1 Consolas, "Segoe UI", monospace; color: #fff3e0; letter-spacing: -1px; font-variant-numeric: tabular-nums; text-shadow: 0 0 8px rgba(255,170,90,.35); }
#hud .unit { display: block; font-size: 10px; color: #c9b296; margin-top: 1px; }
#hud .gear { display: inline-block; margin-top: 7px; min-width: 30px; padding: 2px 6px; border-radius: 6px; font: 700 20px/1.1 Consolas, monospace; color: #1b130c; background: #e2a15c; }
#hud .gear small { font-size: 11px; margin-left: 2px; opacity: .75; }
#hud .gear.shift { background: #ff4a33; color: #fff; box-shadow: 0 0 10px #ff4a33; }
#hud .gear.rev { background: #f2f2f2; }
#hud .side { display: grid; grid-template-columns: auto auto; gap: 3px 8px; align-items: baseline; font-variant-numeric: tabular-nums; }
#hud .side b { font: 700 15px/1.1 Consolas, monospace; color: #fff3e0; text-align: right; }
#hud .side span { color: #c9b296; font-size: 11px; }
#hud .side b.bad { color: #ff6a4a; }
#hud .side b.warn { color: #ffc14a; }
#hud .extra { white-space: pre; font: 12px/1.45 Consolas, "Segoe UI", Tahoma, monospace; margin-top: 4px; }
#hud .extra:empty { display: none; }
@media (max-width: 900px), (max-height: 520px) {
  #hud.dash { padding: 5px 7px 5px 5px; }
  #hud .tacho { width: 124px; height: 124px; }
  #hud .spd { font-size: 26px; }
  #hud .gear { font-size: 15px; margin-top: 4px; min-width: 24px; }
  #hud .side b { font-size: 12px; }
  #hud .side span { font-size: 10px; }
  #hud .extra { font-size: 10px; }
}`;

const A0 = 135, SWEEP = 270; // tacho dial: 0 rpm at bottom-left, sweeping clockwise to bottom-right

function pt(deg: number, r: number): string {
  const a = (deg * Math.PI) / 180;
  return `${(100 + r * Math.cos(a)).toFixed(2)} ${(100 + r * Math.sin(a)).toFixed(2)}`;
}
function arc(d0: number, d1: number, r: number): string {
  return `M ${pt(d0, r)} A ${r} ${r} 0 ${d1 - d0 > 180 ? 1 : 0} 1 ${pt(d1, r)}`;
}

export interface DashState {
  kmh: number; rpm: number; redline: number; limiter: number;
  gear: string; auto: boolean;
  mode: string; lock: string; psi: number; sinkCm: number; beached: boolean; tempC: number;
  /** overall damage 0..1 (hidden while 0) */
  dmg?: number;
}

export class DashHud {
  private maxRpm = 7000;
  private ndl!: SVGGElement;
  private spd!: HTMLElement;
  private unit!: HTMLElement;
  private gear!: HTMLElement;
  private side!: HTMLElement;
  private extraEl!: HTMLElement;
  private dialKey = '';
  private last: Record<string, string> = {};

  constructor(private el: HTMLElement) {
    if (!document.getElementById('dash-css')) {
      const st = document.createElement('style');
      st.id = 'dash-css';
      st.textContent = CSS;
      document.head.appendChild(st);
    }
    el.classList.add('dash');
    el.innerHTML = `<div class="cl"><div class="tacho"><svg viewBox="0 0 200 200"></svg><div class="ctr"><span class="spd">0</span><span class="unit"></span><span class="gear">N</span></div></div><div class="side"></div></div><div class="extra"></div>`;
    this.spd = el.querySelector('.spd')!;
    this.unit = el.querySelector('.unit')!;
    this.gear = el.querySelector('.gear')!;
    this.side = el.querySelector('.side')!;
    this.extraEl = el.querySelector('.extra')!;
  }

  private buildDial(redline: number, limiter: number): void {
    const key = `${redline}/${limiter}`;
    if (key === this.dialKey) return;
    this.dialKey = key;
    this.maxRpm = (Math.ceil(limiter / 1000) + 1) * 1000;
    const ang = (r: number) => A0 + (SWEEP * r) / this.maxRpm;
    let s = `<circle cx="100" cy="100" r="96" fill="rgba(0,0,0,.35)" stroke="rgba(255,220,170,.18)" stroke-width="2"/>`;
    s += `<path d="${arc(A0, A0 + SWEEP, 84)}" fill="none" stroke="rgba(255,235,210,.12)" stroke-width="8"/>`;
    s += `<path d="${arc(ang(redline), A0 + SWEEP, 84)}" fill="none" stroke="#e8432d" stroke-width="8"/>`;
    for (let r = 0; r <= this.maxRpm; r += 500) {
      const major = r % 1000 === 0;
      const a = ang(r);
      s += `<path d="M ${pt(a, major ? 72 : 77)} L ${pt(a, 88)}" stroke="${r >= redline ? '#ff6a4a' : '#f3e2c8'}" stroke-width="${major ? 3 : 1.5}" stroke-linecap="round"/>`;
      if (major) {
        const [x, y] = pt(a, 59).split(' ');
        s += `<text x="${x}" y="${y}" fill="${r >= redline ? '#ff6a4a' : '#f3e2c8'}" font-size="15" font-weight="700" font-family="Consolas, monospace" text-anchor="middle" dominant-baseline="central">${r / 1000}</text>`;
      }
    }
    s += `<text x="100" y="160" fill="#c9b296" font-size="10" text-anchor="middle" font-family="Segoe UI, sans-serif">×1000 rpm</text>`;
    s += `<g class="ndl"><path d="M 92 100 L 100 96.5 L 186 100 L 100 103.5 Z" fill="#ff5a36"/></g>`;
    s += `<circle cx="100" cy="100" r="9" fill="#2a1f16" stroke="#ff5a36" stroke-width="2"/>`;
    const svg = this.el.querySelector('svg')!;
    svg.innerHTML = s;
    this.ndl = svg.querySelector('.ndl') as SVGGElement;
  }

  /** every frame: needle */
  needle(rpm: number, redline: number, limiter: number): void {
    this.buildDial(redline, limiter);
    const r = Math.max(0, Math.min(this.maxRpm, rpm));
    this.ndl.style.transform = `rotate(${(A0 + (SWEEP * r) / this.maxRpm).toFixed(1)}deg)`;
  }

  private setText(k: string, el: HTMLElement, v: string, html = false): void {
    if (this.last[k] === v) return;
    this.last[k] = v;
    if (html) el.innerHTML = v;
    else el.textContent = v;
  }

  /** ~10 Hz: digits and the side column */
  update(s: DashState, extra: string): void {
    this.setText('spd', this.spd, s.kmh.toFixed(0));
    this.setText('unit', this.unit, t('hud.kmh'));
    this.setText('gear', this.gear, `${s.gear}<small>${s.gear === 'N' || s.gear === 'R' ? '' : s.auto ? 'A' : 'M'}</small>`, true);
    this.gear.classList.toggle('shift', s.rpm > s.redline - 250);
    this.gear.classList.toggle('rev', s.gear === 'R');
    const sinkCls = s.beached ? 'bad' : s.sinkCm > 15 ? 'warn' : '';
    const tempCls = s.tempC > 115 ? 'bad' : s.tempC > 104 ? 'warn' : '';
    const side =
      `<b>${s.mode}</b><span>4×4</span>` +
      `<b>${s.lock}</b><span>${t('hud.lockers')}</span>` +
      `<b>${s.psi.toFixed(0)}</b><span>psi</span>` +
      `<b class="${sinkCls}">${s.sinkCm.toFixed(0)}</b><span>${t('hud.sink')} ${t('hud.cm')}</span>` +
      `<b class="${tempCls}">${s.tempC.toFixed(0)}°</b><span>${t('hud.temp')}</span>` +
      (s.dmg ? `<b class="${s.dmg > 0.5 ? 'bad' : s.dmg > 0.2 ? 'warn' : ''}">${Math.round(s.dmg * 100)}%</b><span>${t('hud.dmg')}</span>` : '') +
      (s.beached ? `<b class="bad" style="grid-column:1/3;text-align:center">${t('hud.beached')}</b>` : '');
    this.setText('side', this.side, side, true);
    this.setText('extra', this.extraEl, extra.replace(/^\n/, ''), true);
  }
}
