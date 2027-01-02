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

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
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
  gameMode: 'ffa'
};

const controls = loadControls();
sfx.setVolume(controls.volume);

const loadingScreen = new LoadingScreen();
const hud = new GameHUD();
hud.updateKeybindBadges(controls);

const fpsEngine = new FpsEngine(renderer, hud, controls, () => {
  returnToLobby();
});

const settingsModal = new SettingsModal(controls, (updated) => {
  hud.updateKeybindBadges(updated);
  fpsEngine.setControls(updated);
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
      : { fruit: matchConfig, arsenalId: matchConfig.arsenalId || 'rifle', gameMode: 'ffa' };
    const portraitUrl = lobby.capturePortrait(renderer);
    hud.setCharacterPortrait(portraitUrl);

    appState = 'LOADING';
    lobby.setVisible(false);

    loadingScreen.run(activeMatchConfig.fruit, () => {
      appState = 'PLAYING';
      sfx.startAmbience('game');
      fpsEngine.startMatch(activeMatchConfig.fruit, {
        arsenalId: activeMatchConfig.arsenalId,
        gameMode: activeMatchConfig.gameMode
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

function returnToLobby() {
  fpsEngine.stopMatch();
  appState = 'LOBBY';
  sfx.startAmbience('lobby');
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
    gameMode: activeMatchConfig.gameMode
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

window.addEventListener('keydown', (e) => {
  if (settingsModal.isOpen()) return;
  if (appState !== 'LOBBY') return;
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
function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - prevTime) / 1000);
  prevTime = now;
  const elapsed = now / 1000;

  if (appState === 'LOBBY') {
    lobby.update(dt, elapsed);
    renderPass.scene = lobby.scene;
    renderPass.camera = lobby.camera;
    composer.render();
  } else if (appState === 'PLAYING') {
    fpsEngine.update(dt, elapsed);
    renderPass.scene = fpsEngine.scene;
    renderPass.camera = fpsEngine.camera;
    composer.render();
  }
}

requestAnimationFrame(animate);
