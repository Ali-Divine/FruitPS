import {
  CONTROL_LABELS,
  GRAPHICS_PRESETS,
  saveControls,
  resetControls,
  formatKeyCode
} from '../data/controls.js';
import { sfx } from '../audio/sfx.js';

const CROSSHAIR_SWATCHES = ['#38e8ff', '#22c55e', '#facc15', '#ff4655', '#ffffff'];

export class SettingsModal {
  constructor(controls, onChange) {
    this.controls = controls;
    this.onChange = onChange;
    this.listeningKey = null;
    this.activeTab = 'graphics';

    this.elModal = document.getElementById('settings-modal');
    this.elTabs = Array.from(document.querySelectorAll('#settings-tabs .settings-tab-btn'));
    this.panels = {
      graphics: document.getElementById('panel-graphics'),
      sound: document.getElementById('panel-sound'),
      gameplay: document.getElementById('panel-gameplay'),
      controls: document.getElementById('panel-controls')
    };

    // Graphics controls
    this.elPresetBtns = {
      low: document.getElementById('gfx-preset-low'),
      medium: document.getElementById('gfx-preset-medium'),
      high: document.getElementById('gfx-preset-high')
    };
    this.elGfxScaleSlider = document.getElementById('gfx-scale-slider');
    this.elGfxScaleVal = document.getElementById('gfx-scale-val');
    this.elGfxShadows = document.getElementById('gfx-shadows-select');
    this.elGfxBloom = document.getElementById('gfx-bloom-chk');
    this.elGfxReflect = document.getElementById('gfx-reflect-chk');
    this.elGfxCaustics = document.getElementById('gfx-caustics-chk');
    this.elGfxFps = document.getElementById('gfx-fps-chk');

    // Sound controls
    this.elVolSlider = document.getElementById('vol-slider');
    this.elVolVal = document.getElementById('vol-val');
    this.elSfxVolSlider = document.getElementById('sfx-vol-slider');
    this.elSfxVolVal = document.getElementById('sfx-vol-val');
    this.elMusicVolSlider = document.getElementById('music-vol-slider');
    this.elMusicVolVal = document.getElementById('music-vol-val');
    this.elSndAmbience = document.getElementById('snd-ambience-chk');

    // Gameplay controls
    this.elFovSlider = document.getElementById('gp-fov-slider');
    this.elFovVal = document.getElementById('gp-fov-val');
    this.elScopeMode = document.getElementById('gp-scope-mode-select');
    this.elBotDiff = document.getElementById('gp-bot-diff-select');
    this.elCrosshairChips = document.getElementById('gp-crosshair-chips');
    this.elAutoReload = document.getElementById('gp-autoreload-chk');
    this.elBulletCam = document.getElementById('gp-bulletcam-chk');
    this.elAutoFullscreen = document.getElementById('gp-autofullscreen-chk');

    // Controls tab
    this.elGrid = document.getElementById('keybinds-grid');
    this.elSensSlider = document.getElementById('sens-slider');
    this.elSensVal = document.getElementById('sens-val');
    this.elAdsSensSlider = document.getElementById('ads-sens-slider');
    this.elAdsSensVal = document.getElementById('ads-sens-val');

    this.elClose = document.getElementById('settings-close-btn');
    this.elReset = document.getElementById('settings-reset-btn');

    this.bindEvents();
    this.render();
  }

  commit() {
    saveControls(this.controls);
    this.onChange(this.controls);
  }

  switchTab(tab) {
    this.activeTab = tab;
    this.listeningKey = null;
    this.elTabs.forEach((btn) => btn.classList.toggle('active', btn.dataset.tab === tab));
    Object.entries(this.panels).forEach(([key, el]) => {
      if (el) el.classList.toggle('hidden', key !== tab);
    });
  }

  bindEvents() {
    this.elTabs.forEach((btn) => {
      btn.addEventListener('click', () => {
        sfx.clickCycle();
        this.switchTab(btn.dataset.tab);
      });
    });

    this.elClose.addEventListener('click', () => this.close());
    this.elReset.addEventListener('click', () => {
      const fresh = resetControls();
      Object.assign(this.controls, fresh);
      this.render();
      this.commit();
      sfx.clickCycle();
    });

    // Graphics preset buttons
    Object.entries(this.elPresetBtns).forEach(([presetName, btn]) => {
      btn?.addEventListener('click', () => {
        const preset = GRAPHICS_PRESETS[presetName];
        if (!preset) return;
        this.controls.gfxPreset = presetName;
        Object.assign(this.controls, preset);
        sfx.clickCycle();
        this.render();
        this.commit();
      });
    });

    this.elGfxScaleSlider?.addEventListener('input', () => {
      this.controls.gfxPreset = 'custom';
      this.controls.renderScale = Number(this.elGfxScaleSlider.value);
      this.elGfxScaleVal.textContent = `${this.controls.renderScale.toFixed(2)}x`;
      this.renderPresets();
      this.commit();
    });
    this.elGfxShadows?.addEventListener('change', () => {
      this.controls.gfxPreset = 'custom';
      this.controls.shadows = this.elGfxShadows.value;
      this.renderPresets();
      this.commit();
    });
    this.elGfxBloom?.addEventListener('change', () => {
      this.controls.gfxPreset = 'custom';
      this.controls.bloom = this.elGfxBloom.checked;
      this.renderPresets();
      this.commit();
    });
    this.elGfxReflect?.addEventListener('change', () => {
      this.controls.gfxPreset = 'custom';
      this.controls.reflections = this.elGfxReflect.checked;
      this.renderPresets();
      this.commit();
    });
    this.elGfxCaustics?.addEventListener('change', () => {
      this.controls.gfxPreset = 'custom';
      this.controls.caustics = this.elGfxCaustics.checked;
      this.renderPresets();
      this.commit();
    });
    this.elGfxFps?.addEventListener('change', () => {
      this.controls.showFps = this.elGfxFps.checked;
      this.commit();
    });

    // Sound events
    this.elVolSlider.addEventListener('input', () => {
      this.controls.volume = Number(this.elVolSlider.value);
      this.elVolVal.textContent = `${Math.round(this.controls.volume * 100)}%`;
      this.commit();
    });
    this.elSfxVolSlider?.addEventListener('input', () => {
      this.controls.sfxVolume = Number(this.elSfxVolSlider.value);
      this.elSfxVolVal.textContent = `${Math.round(this.controls.sfxVolume * 100)}%`;
      this.commit();
    });
    this.elMusicVolSlider?.addEventListener('input', () => {
      this.controls.musicVolume = Number(this.elMusicVolSlider.value);
      this.elMusicVolVal.textContent = `${Math.round(this.controls.musicVolume * 100)}%`;
      this.commit();
    });
    this.elSndAmbience?.addEventListener('change', () => {
      this.controls.ambienceEnabled = this.elSndAmbience.checked;
      this.commit();
    });

    // Gameplay events
    this.elFovSlider?.addEventListener('input', () => {
      this.controls.fov = Number(this.elFovSlider.value);
      this.elFovVal.textContent = `${this.controls.fov}°`;
      this.commit();
    });
    this.elScopeMode?.addEventListener('change', () => {
      this.controls.scopeMode = this.elScopeMode.value;
      this.commit();
    });
    this.elBotDiff?.addEventListener('change', () => {
      this.controls.botDifficulty = this.elBotDiff.value;
      this.commit();
    });
    this.elAutoReload?.addEventListener('change', () => {
      this.controls.autoReload = this.elAutoReload.checked;
      this.commit();
    });
    this.elBulletCam?.addEventListener('change', () => {
      this.controls.bulletCamEnabled = this.elBulletCam.checked;
      this.commit();
    });
    this.elAutoFullscreen?.addEventListener('change', () => {
      this.controls.autoFullscreen = this.elAutoFullscreen.checked;
      this.commit();
    });

    // Controls events
    this.elSensSlider.addEventListener('input', () => {
      this.controls.sensitivity = Number(this.elSensSlider.value);
      this.elSensVal.textContent = `${this.controls.sensitivity.toFixed(1)}x`;
      this.commit();
    });
    this.elAdsSensSlider?.addEventListener('input', () => {
      this.controls.adsSens = Number(this.elAdsSensSlider.value);
      this.elAdsSensVal.textContent = `${this.controls.adsSens.toFixed(2)}x`;
      this.commit();
    });

    window.addEventListener('keydown', (e) => {
      if (!this.listeningKey) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.code !== 'Escape') {
        this.controls[this.listeningKey] = e.code;
        this.commit();
        sfx.clickCycle();
      }
      this.listeningKey = null;
      this.render();
    }, true);
  }

  open(tab = null) {
    if (tab) this.switchTab(tab);
    this.listeningKey = null;
    this.render();
    this.elModal.classList.remove('hidden');
  }

  close() {
    this.listeningKey = null;
    this.elModal.classList.add('hidden');
  }

  isOpen() {
    return !this.elModal.classList.contains('hidden');
  }

  renderPresets() {
    Object.entries(this.elPresetBtns).forEach(([name, btn]) => {
      btn?.classList.toggle('active', this.controls.gfxPreset === name);
    });
  }

  render() {
    this.renderPresets();
    if (this.elGfxScaleSlider) {
      this.elGfxScaleSlider.value = String(this.controls.renderScale ?? 1.0);
      this.elGfxScaleVal.textContent = `${(this.controls.renderScale ?? 1.0).toFixed(2)}x`;
    }
    if (this.elGfxShadows) this.elGfxShadows.value = this.controls.shadows || 'medium';
    if (this.elGfxBloom) this.elGfxBloom.checked = Boolean(this.controls.bloom);
    if (this.elGfxReflect) this.elGfxReflect.checked = Boolean(this.controls.reflections);
    if (this.elGfxCaustics) this.elGfxCaustics.checked = Boolean(this.controls.caustics);
    if (this.elGfxFps) this.elGfxFps.checked = Boolean(this.controls.showFps);

    this.elVolSlider.value = String(this.controls.volume);
    this.elVolVal.textContent = `${Math.round(this.controls.volume * 100)}%`;
    if (this.elSfxVolSlider) {
      this.elSfxVolSlider.value = String(this.controls.sfxVolume ?? 1.25);
      this.elSfxVolVal.textContent = `${Math.round((this.controls.sfxVolume ?? 1.25) * 100)}%`;
    }
    if (this.elMusicVolSlider) {
      this.elMusicVolSlider.value = String(this.controls.musicVolume ?? 0.7);
      this.elMusicVolVal.textContent = `${Math.round((this.controls.musicVolume ?? 0.7) * 100)}%`;
    }
    if (this.elSndAmbience) this.elSndAmbience.checked = this.controls.ambienceEnabled !== false;

    if (this.elFovSlider) {
      this.elFovSlider.value = String(this.controls.fov ?? 75);
      this.elFovVal.textContent = `${this.controls.fov ?? 75}°`;
    }
    if (this.elScopeMode) this.elScopeMode.value = this.controls.scopeMode || 'hold';
    if (this.elBotDiff) this.elBotDiff.value = this.controls.botDifficulty || 'normal';
    if (this.elAutoReload) this.elAutoReload.checked = this.controls.autoReload !== false;
    if (this.elBulletCam) this.elBulletCam.checked = this.controls.bulletCamEnabled !== false;
    if (this.elAutoFullscreen) this.elAutoFullscreen.checked = Boolean(this.controls.autoFullscreen);

    if (this.elCrosshairChips) {
      this.elCrosshairChips.innerHTML = '';
      CROSSHAIR_SWATCHES.forEach((col) => {
        const sw = document.createElement('button');
        sw.type = 'button';
        sw.className = `swatch-btn${(this.controls.crosshairColor || '#38e8ff') === col ? ' active' : ''}`;
        sw.style.background = col;
        sw.title = col;
        sw.addEventListener('click', () => {
          this.controls.crosshairColor = col;
          this.render();
          this.commit();
          sfx.clickCycle();
        });
        this.elCrosshairChips.appendChild(sw);
      });
    }

    this.elSensSlider.value = String(this.controls.sensitivity);
    this.elSensVal.textContent = `${this.controls.sensitivity.toFixed(1)}x`;
    if (this.elAdsSensSlider) {
      this.elAdsSensSlider.value = String(this.controls.adsSens ?? 0.55);
      this.elAdsSensVal.textContent = `${(this.controls.adsSens ?? 0.55).toFixed(2)}x`;
    }

    this.elGrid.innerHTML = '';
    for (const item of CONTROL_LABELS) {
      const row = document.createElement('div');
      row.className = 'keybind-row';

      const lbl = document.createElement('span');
      lbl.className = 'keybind-label';
      lbl.textContent = item.label;

      const btn = document.createElement('button');
      btn.type = 'button';
      const isWaiting = this.listeningKey === item.key;
      btn.className = `keybind-btn${isWaiting ? ' listening' : ''}`;
      btn.textContent = isWaiting ? 'PRESS KEY...' : formatKeyCode(this.controls[item.key]);
      btn.addEventListener('click', () => {
        this.listeningKey = item.key;
        this.render();
      });

      row.append(lbl, btn);
      this.elGrid.appendChild(row);
    }
  }
}
