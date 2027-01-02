const STORAGE_KEY = 'fruitps_controls_v1';

export const GRAPHICS_PRESETS = {
  low: {
    renderScale: 0.75,
    shadows: 'off',
    bloom: false,
    reflections: false,
    caustics: false
  },
  medium: {
    renderScale: 1.0,
    shadows: 'medium',
    bloom: true,
    reflections: false,
    caustics: true
  },
  high: {
    renderScale: 1.5,
    shadows: 'high',
    bloom: true,
    reflections: true,
    caustics: true
  }
};

export const DEFAULT_CONTROLS = {
  moveForward: 'KeyW',
  moveBackward: 'KeyS',
  moveLeft: 'KeyA',
  moveRight: 'KeyD',
  jump: 'Space',
  sprint: 'ShiftLeft',
  crouch: 'KeyC',
  power: 'KeyE',
  grenade: 'KeyG',
  scope: 'KeyV',
  reload: 'KeyR',
  inspect: 'KeyF',
  slotPrimary: 'Digit1',
  slotMelee: 'Digit2',
  quickSwitch: 'KeyQ',
  sensitivity: 1.0,
  volume: 0.85,
  playerName: '',
  sfxVolume: 1.25,
  musicVolume: 0.7,
  ambienceEnabled: true,
  gfxPreset: 'medium',
  renderScale: 1.0,
  shadows: 'medium',
  bloom: true,
  reflections: false,
  caustics: true,
  showFps: true,
  fov: 75,
  scopeMode: 'hold',
  adsSens: 0.55,
  autoReload: true,
  crosshairColor: '#38e8ff',
  botDifficulty: 'normal',
  bulletCamEnabled: true,
  autoFullscreen: false
};

export const CONTROL_LABELS = [
  { key: 'moveForward', label: 'Move Forward' },
  { key: 'moveBackward', label: 'Move Backward' },
  { key: 'moveLeft', label: 'Strafe Left' },
  { key: 'moveRight', label: 'Strafe Right' },
  { key: 'jump', label: 'Jump / Bunny Hop' },
  { key: 'sprint', label: 'Sprint' },
  { key: 'crouch', label: 'Crouch / Slide' },
  { key: 'power', label: 'Fruit Power' },
  { key: 'grenade', label: 'Pomegranate Grenade' },
  { key: 'scope', label: 'Toggle Scope / ADS' },
  { key: 'reload', label: 'Reload Weapon' },
  { key: 'inspect', label: 'Inspect Weapon' },
  { key: 'slotPrimary', label: 'Equip Primary Gun' },
  { key: 'slotMelee', label: 'Equip Melee Weapon' },
  { key: 'quickSwitch', label: 'Quick-Switch Weapon' }
];

export function loadControls() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CONTROLS };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_CONTROLS, ...parsed };
  } catch {
    return { ...DEFAULT_CONTROLS };
  }
}

export function saveControls(controls) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(controls));
  } catch {
    // Ignore storage quota errors
  }
}

export function resetControls() {
  const fresh = { ...DEFAULT_CONTROLS };
  saveControls(fresh);
  return fresh;
}

export function formatKeyCode(code) {
  if (!code) return '?';
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code === 'Space') return 'SPACE';
  if (code === 'ShiftLeft' || code === 'ShiftRight') return 'SHIFT';
  if (code === 'ControlLeft' || code === 'ControlRight') return 'CTRL';
  if (code === 'AltLeft' || code === 'AltRight') return 'ALT';
  if (code === 'Tab') return 'TAB';
  return code.toUpperCase();
}
