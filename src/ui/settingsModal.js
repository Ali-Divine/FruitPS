import { CONTROL_LABELS, saveControls, resetControls, formatKeyCode } from '../data/controls.js';
import { sfx } from '../audio/sfx.js';

export class SettingsModal {
  constructor(controls, onChange) {
    this.controls = controls;
    this.onChange = onChange;
    this.listeningKey = null;

    this.elModal = document.getElementById('settings-modal');
    this.elGrid = document.getElementById('keybinds-grid');
    this.elSensSlider = document.getElementById('sens-slider');
    this.elSensVal = document.getElementById('sens-val');
    this.elVolSlider = document.getElementById('vol-slider');
    this.elVolVal = document.getElementById('vol-val');
    this.elClose = document.getElementById('settings-close-btn');
    this.elReset = document.getElementById('settings-reset-btn');

    this.bindEvents();
    this.render();
  }

  bindEvents() {
    this.elClose.addEventListener('click', () => this.close());
    this.elReset.addEventListener('click', () => {
      const fresh = resetControls();
      Object.assign(this.controls, fresh);
      sfx.setVolume(this.controls.volume);
      this.render();
      this.onChange(this.controls);
    });

    this.elSensSlider.addEventListener('input', () => {
      this.controls.sensitivity = Number(this.elSensSlider.value);
      this.elSensVal.textContent = `${this.controls.sensitivity.toFixed(1)}x`;
      saveControls(this.controls);
      this.onChange(this.controls);
    });

    this.elVolSlider.addEventListener('input', () => {
      this.controls.volume = Number(this.elVolSlider.value);
      this.elVolVal.textContent = `${Math.round(this.controls.volume * 100)}%`;
      sfx.setVolume(this.controls.volume);
      saveControls(this.controls);
      this.onChange(this.controls);
    });

    window.addEventListener('keydown', (e) => {
      if (!this.listeningKey) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.code !== 'Escape') {
        this.controls[this.listeningKey] = e.code;
        saveControls(this.controls);
        this.onChange(this.controls);
        sfx.clickCycle();
      }
      this.listeningKey = null;
      this.render();
    }, true);
  }

  open() {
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

  render() {
    this.elSensSlider.value = String(this.controls.sensitivity);
    this.elSensVal.textContent = `${this.controls.sensitivity.toFixed(1)}x`;
    this.elVolSlider.value = String(this.controls.volume);
    this.elVolVal.textContent = `${Math.round(this.controls.volume * 100)}%`;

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
