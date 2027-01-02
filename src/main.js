import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

import './styles/main.css';
import { FRUITS } from './data/fruits.js';
import { loadControls } from './data/controls.js';
import { sfx } from './audio/sfx.js';
import { LobbyView } from './ui/lobby.js';
import { LoadingScreen } from './ui/loadingScreen.js';
import { GameHUD } from './ui/hud.js';
import { SettingsModal } from './ui/settingsModal.js';
import { FpsEngine } from './game/fpsEngine.js';

const canvasRoot = document.getElementById('canvas-root');
const fpsCounterEl = document.getElementById('fps-counter');

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.0));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.04;
canvasRoot.appendChild(renderer.domElement);

let appState = 'LOBBY';
let activeMatchConfig = {
  fruit: FRUITS[0],
  arsenalId: FRUITS[0].arsenalId || 'rifle',
  gameMode: 'ffa',
  multiplayer: false,
  botsFill: true
};

const controls = loadControls();

const loadingScreen = new LoadingScreen();
const hud = new GameHUD();

const fpsEngine = new FpsEngine(renderer, hud, controls, () => {
  returnToLobby();
});

const lobby = new LobbyView(
  canvasRoot,
  FRUITS,
  () => {
    sfx.clickCycle();
  },
  (matchConfig) => {
    sfx.startClick();
    activeMatchConfig = matchConfig?.fruit
      ? matchConfig
      : {
          fruit: matchConfig,
          arsenalId: matchConfig.arsenalId || 'rifle',
          gameMode: 'ffa',
          multiplayer: false,
          botsFill: true
        };
    const portraitUrl = lobby.capturePortrait(renderer);
    hud.setCharacterPortrait(portraitUrl);

    appState = 'LOADING';
    lobby.setVisible(false);

    loadingScreen.run(activeMatchConfig.fruit, () => {
      appState = 'PLAYING';
      sfx.startAmbience('game');
      fpsEngine.startMatch(activeMatchConfig.fruit, {
        arsenalId: activeMatchConfig.arsenalId,
        gameMode: activeMatchConfig.gameMode,
        multiplayer: activeMatchConfig.multiplayer,
        botsFill: activeMatchConfig.botsFill
      });
    });
  }
);

let audioUnlocked = false;
function unlockAudio() {
  if (audioUnlocked) return;
  audioUnlocked = true;
  if (!sfx.muted) {
    sfx.startAmbience(appState === 'PLAYING' ? 'game' : 'lobby');
  }
}
window.addEventListener('pointerdown', unlockAudio, { once: true });
window.addEventListener('keydown', unlockAudio, { once: true });

const composer = new EffectComposer(renderer);
const renderPass = new RenderPass(lobby.scene, lobby.camera);
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.22,
  0.32,
  1.25
);
const outputPass = new OutputPass();

composer.addPass(renderPass);
composer.addPass(bloomPass);
composer.addPass(outputPass);

function applySettings(cfg) {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const scale = Math.min(window.devicePixelRatio || 1, cfg.renderScale ?? 1.0);
  renderer.setPixelRatio(scale);
  renderer.setSize(w, h);
  composer.setSize(w, h);
  bloomPass.setSize(w, h);
  renderer.shadowMap.enabled = cfg.shadows !== 'off';

  lobby.setGraphicsQuality({ reflections: cfg.reflections, caustics: cfg.caustics });
  fpsEngine.setGraphicsQuality(cfg);
  fpsEngine.setControls(cfg);

  sfx.setVolume(cfg.volume ?? 0.85);
  sfx.setSfxVolume(cfg.sfxVolume ?? 1.25);
  sfx.setMusicVolume(cfg.musicVolume ?? 0.7);
  sfx.setAmbienceEnabled(cfg.ambienceEnabled !== false);

  hud.updateKeybindBadges(cfg);
  hud.setCrosshairColor(cfg.crosshairColor || '#38e8ff');
  if (fpsCounterEl) {
    fpsCounterEl.classList.toggle('hidden', !cfg.showFps);
  }
}

const settingsModal = new SettingsModal(controls, (updated) => {
  applySettings(updated);
});
applySettings(controls);

function returnToLobby() {
  fpsEngine.stopMatch();
  appState = 'LOBBY';
  sfx.startAmbience('lobby');
  lobby.pushLobbyNetUpdate?.();
  lobby.setVisible(true);
}

const muteBtn = document.getElementById('mute-btn');
const muteIcon = document.getElementById('mute-icon');
const muteLabel = document.getElementById('mute-label');
const pauseMuteTitle = document.getElementById('pause-mute-title');

function toggleMute() {
  const nextMuted = !sfx.muted;
  sfx.setMuted(nextMuted);
  muteIcon.textContent = nextMuted ? '🔇' : '🔊';
  muteLabel.textContent = nextMuted ? 'MUTED' : 'SFX ON';
  if (pauseMuteTitle) {
    pauseMuteTitle.textContent = nextMuted ? 'SOUND: MUTED' : 'SOUND: ON';
  }
}

muteBtn.addEventListener('click', toggleMute);
document.getElementById('pause-mute-btn').addEventListener('click', toggleMute);

document.getElementById('resume-btn').addEventListener('click', () => {
  if (!settingsModal.isOpen()) {
    fpsEngine.requestLock();
  }
});
document.getElementById('restart-match-btn').addEventListener('click', () => {
  fpsEngine.startMatch(activeMatchConfig.fruit, {
    arsenalId: activeMatchConfig.arsenalId,
    gameMode: activeMatchConfig.gameMode,
    multiplayer: activeMatchConfig.multiplayer,
    botsFill: activeMatchConfig.botsFill
  });
  fpsEngine.requestLock();
});
document.getElementById('back-lobby-btn').addEventListener('click', () => {
  returnToLobby();
});
document.getElementById('open-settings-lobby-btn').addEventListener('click', () => {
  settingsModal.open();
});
document.getElementById('open-settings-pause-btn').addEventListener('click', () => {
  settingsModal.open();
});

const pauseFullscreenBtn = document.getElementById('pause-fullscreen-btn');
const syncFullscreenBtnState = () => {
  const titleEl = pauseFullscreenBtn?.querySelector('.pause-nav-title');
  const subEl = pauseFullscreenBtn?.querySelector('.pause-nav-sub');
  const inFs = Boolean(document.fullscreenElement);
  if (titleEl) titleEl.textContent = inFs ? 'EXIT FULLSCREEN' : 'FULLSCREEN LOCK';
  if (subEl) {
    subEl.textContent = inFs
      ? 'Locked: Ctrl+W / Ctrl+R / Tab captured in-game'
      : 'Capture Ctrl+W / Tab / browser keys';
  }
};
pauseFullscreenBtn?.addEventListener('click', async () => {
  if (document.fullscreenElement) {
    fpsEngine.unlockKeyboardShortcuts();
    try { await document.exitFullscreen?.(); } catch {}
  } else {
    await fpsEngine.enterFullscreenAndLock();
    fpsEngine.requestLock();
  }
  syncFullscreenBtnState();
});
document.addEventListener('fullscreenchange', syncFullscreenBtnState);
syncFullscreenBtnState();

window.addEventListener('beforeunload', (e) => {
  if (appState === 'PLAYING' && fpsEngine.active) {
    e.preventDefault();
    e.returnValue = '';
  }
});

window.addEventListener('keydown', (e) => {
  if (settingsModal.isOpen()) return;
  if (appState !== 'LOBBY') return;
  const tag = e.target?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (e.code === 'ArrowLeft') {
    lobby.selectFruit((lobby.selectedIndex - 1 + FRUITS.length) % FRUITS.length);
  } else if (e.code === 'ArrowRight') {
    lobby.selectFruit((lobby.selectedIndex + 1) % FRUITS.length);
  } else if (e.code === 'Enter') {
    document.getElementById('start-game-btn').click();
  }
});

window.addEventListener('resize', () => {
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setSize(w, h);
  composer.setSize(w, h);
  bloomPass.setSize(w, h);
  lobby.resize(w, h);
  fpsEngine.resize(w, h);
});

let prevTime = performance.now();
let fpsAccum = 0;
let fpsFrames = 0;
function animate(now) {
  requestAnimationFrame(animate);
  const rawDt = Math.max(0.0001, (now - prevTime) / 1000);
  const dt = Math.min(0.05, rawDt);
  prevTime = now;
  const elapsed = now / 1000;

  if (controls.showFps && fpsCounterEl) {
    fpsAccum += rawDt;
    fpsFrames += 1;
    if (fpsAccum >= 0.35) {
      const fps = Math.round(fpsFrames / fpsAccum);
      const ms = Math.round((fpsAccum / fpsFrames) * 1000);
      fpsCounterEl.textContent = `${fps} FPS • ${ms}ms`;
      fpsCounterEl.style.color = fps >= 50 ? '#4ade80' : fps >= 30 ? '#fbbf24' : '#f87171';
      fpsAccum = 0;
      fpsFrames = 0;
    }
  }

  if (appState === 'LOBBY') {
    lobby.update(dt, elapsed);
    if (controls.bloom) {
      renderPass.scene = lobby.scene;
      renderPass.camera = lobby.camera;
      composer.render();
    } else {
      renderer.render(lobby.scene, lobby.camera);
    }
  } else if (appState === 'PLAYING') {
    fpsEngine.update(dt, elapsed);
    if (controls.bloom) {
      renderPass.scene = fpsEngine.scene;
      renderPass.camera = fpsEngine.camera;
      composer.render();
    } else {
      renderer.render(fpsEngine.scene, fpsEngine.camera);
    }
  }
}

requestAnimationFrame(animate);
