import { config } from '../config';

/**
 * Title, pause, and settings menus (specs/07). Every row is operable by
 * keyboard AND mouse — a mouse-only player must never dead-end (v1.0.1:
 * keyboard-only menus shipped a game nobody could start by clicking).
 * Settings persisted separately from saves.
 */
export interface Settings {
  music: number;
  sfx: number;
  sensitivity: number;
  invertY: boolean;
  quality: 'high' | 'low';
  aimAssist: boolean;
}

const SETTINGS_KEY = 'sundown.settings.v1';

export function loadSettings(): Settings {
  const fallback: Settings = {
    music: 0.7,
    sfx: 0.8,
    sensitivity: 1,
    invertY: false,
    quality: 'high',
    aimAssist: true,
  };
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return {
      music: clamp01(parsed.music ?? fallback.music),
      sfx: clamp01(parsed.sfx ?? fallback.sfx),
      sensitivity: Math.max(0.2, Math.min(3, parsed.sensitivity ?? 1)),
      invertY: parsed.invertY ?? false,
      quality: parsed.quality === 'low' ? 'low' : 'high',
      aimAssist: parsed.aimAssist ?? true,
    };
  } catch {
    return fallback;
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    // Storage unavailable: settings live for this session only.
  }
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export type MenuScreen = 'none' | 'title' | 'pause' | 'settings';

export interface MenuActions {
  newGame: () => void;
  continueGame: () => boolean;
  save: () => boolean;
  load: () => boolean;
  resume: () => void;
  quitToTitle: () => void;
  onSettingsChanged: (s: Settings) => void;
}

interface Row {
  label: () => string;
  activate?: () => void;
  left?: () => void;
  right?: () => void;
  enabled?: () => boolean;
}

export class Menus {
  screen: MenuScreen = 'title';
  settings: Settings;
  private index = 0;
  private readonly root: HTMLDivElement;
  private readonly title: HTMLDivElement;
  private readonly list: HTMLDivElement;
  private readonly hint: HTMLDivElement;
  private rows: Row[] = [];

  constructor(
    parent: HTMLElement,
    private readonly actions: MenuActions,
    private readonly hasSave: () => boolean,
  ) {
    this.settings = loadSettings();
    this.root = document.createElement('div');
    this.root.style.cssText = [
      'position:fixed',
      'inset:0',
      'display:none',
      'flex-direction:column',
      'align-items:center',
      'justify-content:center',
      'gap:26px',
      'background:linear-gradient(180deg,#2a1a33 0%,#6e3a56 55%,#ff9b54 100%)',
      'font:16px/1.5 system-ui,sans-serif',
      'color:#fff',
      'z-index:1600',
    ].join(';');
    this.title = document.createElement('div');
    this.title.style.cssText =
      'font:700 54px/1 system-ui,sans-serif;letter-spacing:0.22em;text-transform:uppercase;color:#ffd9a0;text-shadow:0 4px 24px rgba(0,0,0,0.5)';
    this.list = document.createElement('div');
    this.list.style.cssText = 'display:flex;flex-direction:column;gap:10px;min-width:340px';
    this.hint = document.createElement('div');
    this.hint.style.cssText = 'opacity:0.72;font-size:13px;letter-spacing:0.08em';
    this.root.append(this.title, this.list, this.hint);
    parent.appendChild(this.root);
    this.show('title');
  }

  get isOpen(): boolean {
    return this.screen !== 'none';
  }

  show(screen: MenuScreen): void {
    this.screen = screen;
    this.index = 0;
    this.root.style.display = screen === 'none' ? 'none' : 'flex';
    if (screen === 'none') return;
    this.rows = this.buildRows(screen);
    this.title.textContent =
      screen === 'title' ? 'Sundown City' : screen === 'pause' ? 'Paused' : 'Settings';
    this.hint.textContent =
      screen === 'settings'
        ? 'Arrows or click adjust · Enter toggles · Esc back'
        : 'Arrows move · Enter or click select · Esc back';
    this.render();
  }

  private buildRows(screen: MenuScreen): Row[] {
    const s = this.settings;
    const pct = (v: number): string => `${Math.round(v * 100)}%`;
    const bump = (key: 'music' | 'sfx' | 'sensitivity', delta: number): void => {
      const max = key === 'sensitivity' ? 3 : 1;
      const min = key === 'sensitivity' ? 0.2 : 0;
      s[key] = Math.max(min, Math.min(max, Math.round((s[key] + delta) * 100) / 100));
      this.commitSettings();
    };

    if (screen === 'title') {
      return [
        { label: () => 'New Game', activate: () => this.actions.newGame() },
        {
          // The action owns unfreezing; a refused load must leave us here.
          label: () => 'Continue',
          enabled: () => this.hasSave(),
          activate: () => void this.actions.continueGame(),
        },
        { label: () => 'Settings', activate: () => this.openSettingsFrom('title') },
      ];
    }
    if (screen === 'pause') {
      return [
        { label: () => 'Resume', activate: () => this.actions.resume() },
        { label: () => 'Save', activate: () => void this.actions.save() },
        {
          label: () => 'Load',
          enabled: () => this.hasSave(),
          activate: () => void this.actions.load(),
        },
        { label: () => 'Settings', activate: () => this.openSettingsFrom('pause') },
        { label: () => 'Quit to Title', activate: () => this.actions.quitToTitle() },
      ];
    }
    return [
      { label: () => `Music  ${pct(s.music)}`, left: () => bump('music', -0.1), right: () => bump('music', 0.1) },
      { label: () => `SFX  ${pct(s.sfx)}`, left: () => bump('sfx', -0.1), right: () => bump('sfx', 0.1) },
      {
        label: () => `Sensitivity  ${s.sensitivity.toFixed(1)}x`,
        left: () => bump('sensitivity', -0.1),
        right: () => bump('sensitivity', 0.1),
      },
      {
        label: () => `Invert Y  ${s.invertY ? 'on' : 'off'}`,
        activate: () => {
          s.invertY = !s.invertY;
          this.commitSettings();
        },
      },
      {
        label: () => `Quality  ${s.quality}`,
        activate: () => {
          s.quality = s.quality === 'high' ? 'low' : 'high';
          this.commitSettings();
        },
      },
      {
        label: () => `Aim assist  ${s.aimAssist ? 'on' : 'off'}`,
        activate: () => {
          s.aimAssist = !s.aimAssist;
          this.commitSettings();
        },
      },
      { label: () => 'Back', activate: () => this.show(this.returnScreen) },
    ];
  }

  private returnScreen: MenuScreen = 'title';

  private commitSettings(): void {
    saveSettings(this.settings);
    this.actions.onSettingsChanged(this.settings);
    this.render();
  }

  /** Keyboard navigation; returns true when the key was handled. */
  handleKey(code: string): boolean {
    if (this.screen === 'none') return false;
    const rows = this.rows;
    if (code === 'ArrowDown' || code === 'KeyS') {
      this.moveSelection(1);
      return true;
    }
    if (code === 'ArrowUp' || code === 'KeyW') {
      this.moveSelection(-1);
      return true;
    }
    const row = rows[this.index];
    if (!row) return true;
    if (code === 'ArrowLeft' || code === 'KeyA') {
      row.left?.();
      return true;
    }
    if (code === 'ArrowRight' || code === 'KeyD') {
      row.right?.();
      return true;
    }
    if (code === 'Enter' || code === 'Space') {
      if (row.enabled?.() === false) return true;
      row.activate?.();
      return true;
    }
    if (code === 'Escape') {
      if (this.screen === 'settings') this.show(this.returnScreen);
      else if (this.screen === 'pause') this.actions.resume();
      return true;
    }
    return true;
  }

  /** Remember where Settings was opened from so Back never dead-ends. */
  openSettingsFrom(screen: MenuScreen): void {
    this.returnScreen = screen;
    this.show('settings');
  }

  private moveSelection(delta: number): void {
    const n = this.rows.length;
    for (let i = 1; i <= n; i++) {
      const next = (this.index + delta * i + n * i) % n;
      if (this.rows[next]?.enabled?.() !== false) {
        this.index = next;
        break;
      }
    }
    this.render();
  }

  private render(): void {
    this.list.textContent = '';
    this.rows.forEach((row, i) => {
      const el = document.createElement('div');
      const disabled = row.enabled?.() === false;
      const selected = i === this.index;
      el.textContent = `${selected ? '▸ ' : '  '}${row.label()}`;
      el.style.cssText = [
        'padding:8px 18px',
        'border-radius:8px',
        `background:${selected ? 'rgba(255,140,66,0.22)' : 'rgba(12,12,16,0.45)'}`,
        `color:${disabled ? 'rgba(255,255,255,0.35)' : '#fff'}`,
        'letter-spacing:0.06em',
        `font-weight:${selected ? '600' : '400'}`,
        `cursor:${disabled ? 'default' : 'pointer'}`,
      ].join(';');
      el.addEventListener('mouseenter', () => {
        if (this.index === i || row.enabled?.() === false) return;
        this.index = i;
        this.render();
      });
      el.addEventListener('click', (e) => {
        if (row.enabled?.() === false) return;
        this.index = i;
        if (row.activate) {
          row.activate();
        } else if (row.left && row.right) {
          // Slider rows: left half steps down, right half steps up.
          const box = el.getBoundingClientRect();
          (e.clientX < box.left + box.width / 2 ? row.left : row.right)();
        }
        if (this.screen !== 'none') this.render();
      });
      this.list.appendChild(el);
    });
  }
}

void config;
