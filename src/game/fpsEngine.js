import * as THREE from 'three';
import { FRUITS, ARSENAL_WEAPONS } from '../data/fruits.js';
import { createFruitCharacter, animateFruitCharacter, createFirstPersonViewmodel } from '../models/fruitModels.js';
import { buildSupermarketMap } from '../world/supermarketMap.js';
import { mpClient } from '../net/multiplayerClient.js';
import { sfx } from '../audio/sfx.js';

function circleIntersectsAABB(x, z, r, box) {
  const closestX = Math.max(box.minX, Math.min(x, box.maxX));
  const closestZ = Math.max(box.minZ, Math.min(z, box.maxZ));
  const dx = x - closestX;
  const dz = z - closestZ;
  return dx * dx + dz * dz < r * r;
}

function resolveCircleAABB(pos, feetY, radius, colliders) {
  for (const box of colliders) {
    if (feetY > box.maxY - 0.15) continue;
    if (box.minY !== undefined && feetY + 1.65 < box.minY) continue;
    const closestX = Math.max(box.minX, Math.min(pos.x, box.maxX));
    const closestZ = Math.max(box.minZ, Math.min(pos.z, box.maxZ));
    const dx = pos.x - closestX;
    const dz = pos.z - closestZ;
    const distSq = dx * dx + dz * dz;
    if (distSq < radius * radius) {
      const dist = Math.sqrt(distSq);
      if (dist > 0.0001) {
        const push = radius - dist;
        pos.x += (dx / dist) * push;
        pos.z += (dz / dist) * push;
      } else {
        const penLeft = Math.abs(pos.x - box.minX);
        const penRight = Math.abs(box.maxX - pos.x);
        const penTop = Math.abs(pos.z - box.minZ);
        const penBot = Math.abs(box.maxZ - pos.z);
        const minPen = Math.min(penLeft, penRight, penTop, penBot);
        if (minPen === penLeft) pos.x = box.minX - radius;
        else if (minPen === penRight) pos.x = box.maxX + radius;
        else if (minPen === penTop) pos.z = box.minZ - radius;
        else pos.z = box.maxZ + radius;
      }
    }
  }
}

function getFloorSupportHeight(x, z, feetY, colliders) {
  let supportY = 0;
  for (const box of colliders) {
    if (x >= box.minX - 0.3 && x <= box.maxX + 0.3 && z >= box.minZ - 0.3 && z <= box.maxZ + 0.3) {
      if (feetY >= box.maxY - 0.42 && box.maxY <= 4.0 && box.maxY > supportY) {
        supportY = box.maxY;
      }
    }
  }
  return supportY;
}

function pointInsideColliders(x, y, z, colliders) {
  for (const box of colliders) {
    const minY = box.minY !== undefined ? box.minY : -0.5;
    if (y >= minY && y <= box.maxY && x >= box.minX && x <= box.maxX && z >= box.minZ && z <= box.maxZ) {
      return true;
    }
  }
  return false;
}

function hasLineOfSight(a, b, colliders) {
  const dist = a.distanceTo(b);
  const steps = Math.max(2, Math.ceil(dist / 1.1));
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = THREE.MathUtils.lerp(a.x, b.x, t);
    const y = THREE.MathUtils.lerp(a.y, b.y, t);
    const z = THREE.MathUtils.lerp(a.z, b.z, t);
    if (pointInsideColliders(x, y, z, colliders)) return false;
  }
  return true;
}

function distSqPointToSegment(pt, a, b) {
  const abX = b.x - a.x;
  const abY = b.y - a.y;
  const abZ = b.z - a.z;
  const abLenSq = abX * abX + abY * abY + abZ * abZ;
  if (abLenSq < 0.000001) {
    return {
      distSq: (pt.x - a.x) ** 2 + (pt.y - a.y) ** 2 + (pt.z - a.z) ** 2,
      closest: a.clone(),
      t: 0
    };
  }
  const t = THREE.MathUtils.clamp(
    ((pt.x - a.x) * abX + (pt.y - a.y) * abY + (pt.z - a.z) * abZ) / abLenSq,
    0,
    1
  );
  const cx = a.x + abX * t;
  const cy = a.y + abY * t;
  const cz = a.z + abZ * t;
  return {
    distSq: (pt.x - cx) ** 2 + (pt.y - cy) ** 2 + (pt.z - cz) ** 2,
    closest: new THREE.Vector3(cx, cy, cz),
    t
  };
}

export class FpsEngine {
  constructor(renderer, hud, controls, onExitToLobby) {
    this.renderer = renderer;
    this.hud = hud;
    this.controls = controls;
    this.onExitToLobby = onExitToLobby;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xdbeafe);
    this.scene.fog = new THREE.Fog(0xe2e8f0, 34, 88);

    this.camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 140);
    this.camera.rotation.order = 'YXZ';
    this.scene.add(this.camera);

    this.muzzleLight = new THREE.PointLight(0xffdd88, 0, 7.5);
    this.muzzleLight.position.set(0.32, -0.15, -1.0);
    this.camera.add(this.muzzleLight);

    this.active = false;
    this.isLocked = false;
    this.bulletCam = null;
    this.bulletCamCooldown = 0;
    this.keys = new Set();
    this.mouseDown = false;
    this.scopeHeld = false;

    this.projectiles = [];
    this.tracers = [];
    this.particles = [];
    this.splatDecals = [];
    this.peelTraps = [];
    this.boulders = [];
    this.grenades = [];
    this.pureeMines = [];
    this.smoothiePickups = [];
    this.juiceOrbs = [];
    this.bots = [];
    this.remotePlayers = new Map();
    this.multiplayer = false;
    this.botsFill = true;
    this.netSendTimer = 0;
    this.gameMode = 'ffa';
    this.activeWeapon = ARSENAL_WEAPONS[0];

    this.setupLighting();
    this.map = buildSupermarketMap(this.scene);
    this.bindInputs();
    this.bindNetworkEvents();
  }

  setControls(newControls) {
    this.controls = newControls;
  }

  setGraphicsQuality(cfg) {
    if (this.sunLight) {
      const shadowsOn = cfg.shadows !== 'off';
      this.sunLight.castShadow = shadowsOn;
      const targetSize = cfg.shadows === 'high' ? 2048 : 1024;
      if (this.sunLight.shadow.mapSize.width !== targetSize) {
        this.sunLight.shadow.mapSize.set(targetSize, targetSize);
        if (this.sunLight.shadow.map) {
          this.sunLight.shadow.map.dispose();
          this.sunLight.shadow.map = null;
        }
      }
    }
    this.map?.setGraphicsQuality({
      reflections: Boolean(cfg.reflections),
      caustics: cfg.caustics !== false
    });
  }

  setupLighting() {
    const hemi = new THREE.HemisphereLight(0xffffff, 0x94a3b8, 0.98);
    this.scene.add(hemi);

    const dir = new THREE.DirectionalLight(0xfffbeb, 1.3);
    dir.position.set(18, 30, 18);
    dir.castShadow = true;
    dir.shadow.mapSize.set(1024, 1024);
    dir.shadow.radius = 2.5;
    dir.shadow.bias = -0.0005;
    dir.shadow.normalBias = 0.025;
    dir.shadow.camera.near = 2;
    dir.shadow.camera.far = 95;
    const d = 40;
    dir.shadow.camera.left = -d;
    dir.shadow.camera.right = d;
    dir.shadow.camera.top = d;
    dir.shadow.camera.bottom = -d;
    this.scene.add(dir);
    this.sunLight = dir;

    const fillDir = new THREE.DirectionalLight(0x93c5fd, 0.45);
    fillDir.position.set(-20, 16, -24);
    this.scene.add(fillDir);

    const produceLight = new THREE.PointLight(0xfff3b0, 1.35, 28);
    produceLight.position.set(0, 6.5, 27);
    this.scene.add(produceLight);
  }

  bindInputs() {
    const shouldSuppressBrowserShortcut = (e) => {
      if (!this.active || e.code === 'Escape') return false;
      const tag = e.target?.tagName;
      if (!this.isLocked && (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable)) {
        return false;
      }
      if (this.isLocked) {
        if (e.ctrlKey || e.metaKey || e.altKey) return true;
        if (/^(Tab|Space|Backspace|ContextMenu|AltLeft|AltRight|Slash|Quote|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|PageUp|PageDown|Home|End|F([1-9]|10))$/.test(e.code)) {
          return true;
        }
        const c = this.controls;
        if (c && [c.forward, c.backward, c.left, c.right, c.jump, c.crouch, c.sprint, c.reload, c.power, c.grenade, c.scope, c.inspect, c.slotPrimary, c.slotMelee, c.quickSwitch].includes(e.code)) {
          return true;
        }
      } else if (e.code === 'Tab' || e.code === 'Space' || /^F([1-9]|10)$/.test(e.code)) {
        return true;
      }
      return false;
    };

    this._onKeyDown = (e) => {
      if (!this.active) return;
      if (shouldSuppressBrowserShortcut(e)) {
        e.preventDefault();
      }
      if (e.code === 'Tab') {
        if (this.isLocked) {
          this.refreshScoreboard();
          this.hud.setScoreboardVisible(true);
        }
        return;
      }
      this.keys.add(e.code);
      if (!this.isLocked || !this.player || this.bulletCam) return;

      const c = this.controls;
      if (e.code === c.reload) this.startReload();
      if (e.code === c.power) this.activatePlayerPower();
      if (e.code === c.grenade) this.throwPomegranateGrenade();
      if (e.code === c.scope && !e.repeat) {
        if (this.player.weaponSlot !== 'primary') {
          this.switchWeapon('primary');
        }
        this.player.scopeToggled = !this.player.scopeToggled;
        sfx.scopeToggle(this.player.scopeToggled);
      }
      if (e.code === c.inspect) {
        this.player.inspectTimer = 2.1;
        sfx.inspect();
      }
      if (e.code === c.slotPrimary) this.switchWeapon('primary');
      if (e.code === c.slotMelee) this.switchWeapon('melee');
      if (e.code === c.quickSwitch) {
        this.switchWeapon(this.player.weaponSlot === 'primary' ? 'melee' : 'primary');
      }

      if (e.code === c.jump) {
        if (this.fruit?.id === 'avocado' && this.player.bikeActive) {
          this.dismountAvocadoBike(true);
        } else {
          this.player.jumpBufferTimer = 0.16;
        }
      }

      if (e.code === c.crouch && !e.repeat) {
        const p = this.player;
        const speed = Math.hypot(p.velX, p.velZ);
        if (p.onGround && speed > this.fruit.moveSpeed * 0.88 && p.slideTimer <= 0 && !p.bikeActive) {
          const onBeat = sfx.getBeatAlignment() >= 0.45;
          p.slideTimer = onBeat ? 0.8 : 0.65;
          const dirX = p.velX / Math.max(0.01, speed);
          const dirZ = p.velZ / Math.max(0.01, speed);
          const dashBoost = onBeat ? 5.8 : 3.6;
          p.velX += dirX * dashBoost;
          p.velZ += dirZ * dashBoost;
          if (onBeat) {
            p.juiceMeter = Math.min(1, p.juiceMeter + 0.1);
            this.hud.flashCritSqueeze();
          }
          sfx.slide();
        }
      }
    };
    this._onKeyUp = (e) => {
      if (shouldSuppressBrowserShortcut(e)) {
        e.preventDefault();
      }
      if (e.code === 'Tab') {
        if (this.active) this.hud.setScoreboardVisible(false);
        return;
      }
      this.keys.delete(e.code);
    };
    this._onMouseMove = (e) => {
      if (!this.active || !this.isLocked || this.bulletCam) return;
      const adsSens = this.controls.adsSens ?? 0.55;
      const scopeScale = 1 - (this.player?.adsBlend || 0) * (1 - adsSens);
      const sens = 0.0021 * (this.controls.sensitivity || 1.0) * scopeScale;
      this.player.yaw -= e.movementX * sens;
      this.player.pitch = THREE.MathUtils.clamp(
        this.player.pitch - e.movementY * sens,
        -Math.PI / 2 + 0.08,
        Math.PI / 2 - 0.08
      );
    };
    this._onMouseDown = (e) => {
      if (!this.active) return;
      if (e.button === 3 || e.button === 4) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (!this.isLocked || this.bulletCam) return;
      if (e.button === 1) {
        e.preventDefault();
      }
      if (e.button === 0) {
        this.mouseDown = true;
        if (this.player.weaponSlot === 'melee') {
          this.swingMelee(false);
        }
      }
      if (e.button === 2) {
        if (this.player.weaponSlot === 'melee') {
          this.swingMelee(true);
        } else if (this.controls.scopeMode === 'toggle') {
          this.player.scopeToggled = !this.player.scopeToggled;
          sfx.scopeToggle(this.player.scopeToggled);
        } else if (!this.scopeHeld) {
          this.scopeHeld = true;
          sfx.scopeToggle(true);
        }
      }
    };
    this._onMouseUp = (e) => {
      if (this.active && (e.button === 3 || e.button === 4)) {
        e.preventDefault();
        e.stopPropagation();
      }
      if (e.button === 0) this.mouseDown = false;
      if (e.button === 2 && this.scopeHeld) {
        this.scopeHeld = false;
        if (this.controls.scopeMode !== 'toggle' && this.player && !this.player.scopeToggled && this.player.weaponSlot === 'primary') {
          sfx.scopeToggle(false);
        }
      }
    };
    this._onAuxClick = (e) => {
      if (!this.active) return;
      if (e.button === 3 || e.button === 4 || (this.isLocked && e.button === 1)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    this._onWheel = (e) => {
      if (!this.active) return;
      if (e.ctrlKey || e.metaKey || this.isLocked) {
        e.preventDefault();
      }
      if (!this.isLocked || !this.player || this.bulletCam) return;
      this.switchWeapon(this.player.weaponSlot === 'primary' ? 'melee' : 'primary');
    };
    this._onContextMenu = (e) => {
      if (this.active && (this.isLocked || e.target === this.renderer.domElement)) e.preventDefault();
    };
    this._onDragSelectBlock = (e) => {
      if (this.active && this.isLocked) e.preventDefault();
    };
    this._onWindowBlur = () => {
      this.mouseDown = false;
      this.scopeHeld = false;
      this.keys.clear();
      if (this.active) this.hud.setScoreboardVisible(false);
    };
    this._onFullscreenChange = () => {
      if (document.fullscreenElement && this.active) {
        this.lockKeyboardShortcuts();
      } else {
        this.unlockKeyboardShortcuts();
      }
    };
    this._onPointerLockChange = () => {
      this.isLocked = document.pointerLockElement === this.renderer.domElement;
      if (this.isLocked && this.active && document.fullscreenElement) {
        this.lockKeyboardShortcuts();
      }
      if (!this.isLocked && this.bulletCam) {
        this.endBulletCam();
      }
      if (this.active) {
        this.hud.setPauseVisible(!this.isLocked, 'GAME MENU');
      }
      if (!this.isLocked) {
        this.mouseDown = false;
        this.scopeHeld = false;
        if (this.player) this.player.scopeToggled = false;
        this.keys.clear();
      }
    };

    window.addEventListener('keydown', this._onKeyDown, { capture: true });
    window.addEventListener('keyup', this._onKeyUp, { capture: true });
    window.addEventListener('mousemove', this._onMouseMove);
    window.addEventListener('mousedown', this._onMouseDown, { capture: true });
    window.addEventListener('mouseup', this._onMouseUp, { capture: true });
    window.addEventListener('auxclick', this._onAuxClick, { capture: true });
    window.addEventListener('wheel', this._onWheel, { passive: false, capture: true });
    window.addEventListener('contextmenu', this._onContextMenu, { capture: true });
    window.addEventListener('dragstart', this._onDragSelectBlock, { capture: true });
    window.addEventListener('selectstart', this._onDragSelectBlock, { capture: true });
    window.addEventListener('blur', this._onWindowBlur);
    document.addEventListener('fullscreenchange', this._onFullscreenChange);
    document.addEventListener('pointerlockchange', this._onPointerLockChange);
  }

  async lockKeyboardShortcuts() {
    if (!this.active || !document.fullscreenElement) return false;
    try {
      await navigator.keyboard?.lock?.([
        'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyQ', 'KeyE', 'KeyR', 'KeyT', 'KeyY', 'KeyU',
        'KeyF', 'KeyG', 'KeyH', 'KeyJ', 'KeyK', 'KeyL', 'KeyZ', 'KeyX', 'KeyC', 'KeyV',
        'KeyB', 'KeyN', 'KeyM', 'KeyP', 'Tab', 'Space', 'AltLeft', 'AltRight',
        'ControlLeft', 'ControlRight', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5',
        'F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10'
      ]);
      return true;
    } catch {
      return false;
    }
  }

  unlockKeyboardShortcuts() {
    try {
      navigator.keyboard?.unlock?.();
    } catch {}
  }

  async enterFullscreenAndLock() {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen?.({ navigationUI: 'hide' });
      }
      await this.lockKeyboardShortcuts();
    } catch {}
  }

  requestLock() {
    if (this.controls?.autoFullscreen && !document.fullscreenElement) {
      this.enterFullscreenAndLock();
    } else if (document.fullscreenElement) {
      this.lockKeyboardShortcuts();
    }
    this.renderer.domElement.requestPointerLock?.();
  }

  startMatch(fruit, opts = {}) {
    this.active = true;
    this.fruit = fruit;
    this.gameMode = opts.gameMode || 'ffa';
    this.multiplayer = Boolean(opts.multiplayer);
    this.botsFill = opts.botsFill !== false;
    this.netSendTimer = 0;
    const arsenalId = opts.arsenalId || fruit.arsenalId || 'rifle';
    const baseArsenal = ARSENAL_WEAPONS.find((w) => w.id === arsenalId) || ARSENAL_WEAPONS[0];
    this.activeWeapon = {
      ...baseArsenal,
      name: arsenalId === fruit.arsenalId ? fruit.weaponName : baseArsenal.name,
      magSize: arsenalId === fruit.arsenalId ? fruit.magSize : baseArsenal.magSize,
      fireRate: arsenalId === fruit.arsenalId ? fruit.fireRate : baseArsenal.fireRate,
      damage: arsenalId === fruit.arsenalId ? fruit.damage : baseArsenal.damage,
      recoilKick: baseArsenal.recoilKick || fruit.recoilKick || 0.019,
      projectileSpeed: baseArsenal.projectileSpeed || fruit.projectileSpeed || 60
    };
    sfx.setJuiceIntensity(0);

    this.clearDynamicEntities();

    if (this.viewmodel) {
      this.camera.remove(this.viewmodel);
    }
    this.viewmodel = createFirstPersonViewmodel(fruit, this.activeWeapon.id);
    this.camera.add(this.viewmodel);

    this.mangoAuraMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.6, 7.0, 32),
      new THREE.MeshBasicMaterial({ color: 0xff9b26, side: THREE.DoubleSide, transparent: true, opacity: 0.28 })
    );
    this.mangoAuraMesh.rotation.x = -Math.PI / 2;
    this.mangoAuraMesh.visible = false;
    this.scene.add(this.mangoAuraMesh);

    const spawnPos = this.multiplayer && mpClient.players.length > 1
      ? this.map.botSpawnPoints[(mpClient.players.length - 1) % this.map.botSpawnPoints.length].clone().setY(1.72)
      : this.map.playerSpawn.clone();

    this.player = {
      pos: spawnPos,
      feetY: 0,
      eyeHeight: 1.72,
      velX: 0,
      velZ: 0,
      velY: 0,
      onGround: true,
      groundedTime: 0,
      jumpBufferTimer: 0,
      slideTimer: 0,
      crouching: false,
      sprinting: false,
      bhopChain: 0,
      yaw: 0,
      pitch: -0.03,
      cameraRoll: 0,
      hp: fruit.maxHp,
      maxHp: fruit.maxHp,
      ammo: this.activeWeapon.magSize,
      magSize: this.activeWeapon.magSize,
      weaponSlot: 'primary',
      meleeDrawTimer: 0,
      meleeSwingTimer: 0,
      meleeHeavySwing: false,
      meleeCooldown: 0,
      fireTimer: 0,
      reloading: false,
      reloadTimer: 0,
      kills: 0,
      deaths: 0,
      headshots: 0,
      killStreak: 0,
      smoothieScore: 0,
      carriedOrbs: 0,
      juiceMeter: 0,
      grenadeCooldown: 0,
      cooldown: 0,
      speedBoostTimer: 0,
      slipTimer: 0,
      slipDir: new THREE.Vector3(0, 0, -1),
      invulnTimer: 0,
      mangoAuraTimer: 0,
      mangoSyrupTimer: 0,
      syrupPullPos: null,
      bikeActive: false,
      bikeTimer: 0,
      boulderPendingCooldown: false,
      lastMoveDir: new THREE.Vector3(0, 0, -1),
      tomatoMode: 'power',
      megaGrapesTimer: 0,
      grapeArmorPips: 8,
      blindTimer: 0,
      orangeDropletTimer: 0,
      dotTimer: 0,
      dotTickTimer: 0,
      recoil: 0,
      recoilPitch: 0,
      spraySpread: 0,
      adsBlend: 0,
      scopeToggled: false,
      flashTimer: 0,
      inspectTimer: 0,
      powerAnimTimer: 0,
      powerAnimType: null,
      powerFovPunch: 0,
      stepTimer: 0,
      isMoving: false,
      onSlipFloor: false
    };

    this.hud.initFruit(fruit, {
      weaponName: this.activeWeapon.name,
      magSize: this.activeWeapon.magSize,
      gameMode: this.gameMode,
      multiplayer: this.multiplayer
    });
    this.hud.setVisible(true);
    this.hud.setPauseVisible(true, 'CLICK TO DROP IN');
    const modeBanner = this.multiplayer
      ? `🌐 ROOM ${mpClient.roomCode || 'LIVE'} • RMB/[V] Scope • [TAB] Scoreboard • [E] Power`
      : this.gameMode === 'smoothie'
        ? `🥤 SMOOTHIE KING: Bring Orbs to Blender! • RMB/[V] Scope • [E] Power • [G] Grenade`
        : `🍎 [1] ${this.activeWeapon.short} • RMB/[V] Scope • [E] ${fruit.powerName} • [G] Grenade`;
    this.hud.showBanner(modeBanner, 4200);

    const rivals = FRUITS.filter((f) => f.id !== fruit.id);
    const botCount = this.multiplayer ? (this.botsFill ? 4 : 0) : 6;
    for (let i = 0; i < botCount; i++) {
      const botFruit = rivals[i % rivals.length];
      const spawn = this.map.botSpawnPoints[i % this.map.botSpawnPoints.length];
      this.spawnBot(botFruit, spawn, i);
    }

    if (this.multiplayer && mpClient.inRoom()) {
      mpClient.sendLobbyUpdate({
        fruitId: fruit.id,
        arsenalId: this.activeWeapon.id,
        maxHp: fruit.maxHp,
        inMatch: true
      });
      this.syncRemoteRoster(mpClient.players);
    }

    this.syncCamera(0);
  }

  stopMatch() {
    this.active = false;
    this.mouseDown = false;
    this.keys.clear();
    this.unlockKeyboardShortcuts();
    this.hud.setScoreboardVisible(false);
    if (this.multiplayer && mpClient.inRoom()) {
      mpClient.sendLobbyUpdate({ inMatch: false });
    }
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock?.();
    }
    this.hud.setVisible(false);
    this.clearDynamicEntities();
  }

  clearDynamicEntities() {
    if (this.bulletCam?.bulletGroup) {
      this.scene.remove(this.bulletCam.bulletGroup);
    }
    this.bulletCam = null;
    this.bulletCamCooldown = 0;
    this.hud.setBulletCamActive(false);
    if (this.viewmodel) this.viewmodel.visible = true;

    for (const p of this.projectiles) this.scene.remove(p.mesh);
    for (const tr of this.tracers) this.scene.remove(tr.mesh);
    for (const pt of this.particles) this.scene.remove(pt.mesh);
    for (const sd of this.splatDecals) this.scene.remove(sd.mesh);
    for (const trap of this.peelTraps) this.scene.remove(trap.mesh);
    for (const b of this.boulders) this.scene.remove(b.mesh);
    for (const g of this.grenades) this.scene.remove(g.mesh);
    for (const pm of this.pureeMines) this.scene.remove(pm.mesh);
    for (const sp of this.smoothiePickups) this.scene.remove(sp.mesh);
    for (const orb of this.juiceOrbs) this.scene.remove(orb.mesh);
    for (const bot of this.bots) this.scene.remove(bot.group);
    for (const rp of this.remotePlayers.values()) {
      if (rp.nameSprite?.material?.map) rp.nameSprite.material.map.dispose();
      this.scene.remove(rp.group);
    }
    if (this.mangoAuraMesh) this.scene.remove(this.mangoAuraMesh);
    this.projectiles = [];
    this.tracers = [];
    this.particles = [];
    this.splatDecals = [];
    this.peelTraps = [];
    this.boulders = [];
    this.grenades = [];
    this.pureeMines = [];
    this.smoothiePickups = [];
    this.juiceOrbs = [];
    this.bots = [];
    this.remotePlayers.clear();
  }

  createNameplateSprite(label, accentHex = '#38e8ff') {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = 'rgba(9, 15, 32, 0.82)';
    ctx.fillRect(10, 12, 236, 40);
    ctx.strokeStyle = accentHex;
    ctx.lineWidth = 3;
    ctx.strokeRect(10, 12, 236, 40);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 24px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, 128, 40);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: true });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(1.55, 0.39, 1);
    sprite.position.y = 2.66;
    return sprite;
  }

  bindNetworkEvents() {
    mpClient.on('roster', (data) => {
      if (!this.active || !this.multiplayer) return;
      this.syncRemoteRoster(data.players || []);
      this.refreshScoreboard();
    });

    mpClient.on('peer_left', ({ id, name }) => {
      if (!this.active || !this.multiplayer) return;
      this.removeRemotePlayer(id);
      if (name) this.hud.pushFeed(`🌐 ${name} left the arena`);
    });

    mpClient.on('peer_state', (msg) => {
      if (!this.active || !this.multiplayer || msg.id === mpClient.playerId) return;
      let rp = this.remotePlayers.get(msg.id);
      if (!rp) {
        this.syncRemoteRoster(mpClient.players);
        rp = this.remotePlayers.get(msg.id);
      }
      if (!rp) return;

      if (msg.fruitId && rp.fruit.id !== msg.fruitId) {
        this.rebuildRemoteModel(rp, msg.fruitId);
      }
      rp.targetPos.set(msg.x || 0, 0, msg.z || 0);
      rp.targetFeetY = msg.feetY || 0;
      rp.targetYaw = msg.yaw || 0;
      rp.weaponSlot = msg.weaponSlot || 'primary';
      rp.crouching = Boolean(msg.crouching);
      rp.isMoving = Boolean(msg.isMoving);
      rp.bikeActive = Boolean(msg.bikeActive);
      rp.invulnTimer = msg.invuln ? 0.35 : 0;
      rp.megaGrapesTimer = msg.megaGrapes ? 0.35 : 0;
      rp.grapeArmorPips = msg.grapeArmorPips ?? 8;
      rp.tomatoMode = msg.tomatoMode || 'power';
      rp.hp = typeof msg.hp === 'number' ? msg.hp : rp.hp;
      rp.alive = typeof msg.alive === 'boolean' ? msg.alive : rp.alive;
      rp.group.visible = rp.alive;
      if (rp.model?.userData) {
        const isMelee = rp.weaponSlot === 'melee';
        if (rp.model.userData.blaster) rp.model.userData.blaster.visible = !isMelee && !rp.bikeActive;
        if (rp.model.userData.meleePreview) rp.model.userData.meleePreview.visible = isMelee && !rp.bikeActive;
      }
    });

    mpClient.on('peer_shoot', (msg) => {
      if (!this.active || !this.multiplayer || msg.id === mpClient.playerId || !msg.origin || !msg.dir) return;
      const origin = new THREE.Vector3(msg.origin.x, msg.origin.y, msg.origin.z);
      const dir = new THREE.Vector3(msg.dir.x, msg.dir.y, msg.dir.z).normalize();
      const dist = origin.distanceTo(this.player.pos);
      sfx.botShoot(dist);
      this.spawnTracer(origin, dir, msg.isCritSqueeze ? 0xfacc15 : 0xfff3a1, 32);
      this.spawnProjectile(
        origin,
        dir,
        msg.speed || 120,
        0,
        msg.color || 0xffde1a,
        `peer-${msg.id}`,
        msg.radius || 0.13,
        false,
        {
          kind: msg.kind || 'rifle',
          gravity: msg.gravity || 0,
          bounces: msg.bounces || 0,
          life: msg.life || 1.8
        }
      );
    });

    mpClient.on('peer_power', (msg) => {
      if (!this.active || !this.multiplayer || msg.id === mpClient.playerId) return;
      const rp = this.remotePlayers.get(msg.id);
      if (rp) rp.powerAnimTimer = 0.65;
      const pPos = msg.pos ? new THREE.Vector3(msg.pos.x, msg.pos.y, msg.pos.z) : rp?.pos?.clone();
      if (!pPos) return;

      switch (msg.kind) {
        case 'banana_peel':
          sfx.peelSlap();
          this.dropPeelTrap(pPos.x, pPos.z, `peer-${msg.id}`);
          break;
        case 'apple_shield':
          sfx.iphoneFlex();
          if (rp) rp.invulnTimer = 2.0;
          this.spawnParticles(pPos.clone().setY(1.3), 0xffffff, 10, 4.5, 0.06);
          break;
        case 'mango_aura':
          sfx.power();
          this.spawnRingWave(pPos.x, 0.25, pPos.z, 0xff9b26, 7.0);
          if (Math.hypot(this.player.pos.x - pPos.x, this.player.pos.z - pPos.z) < 7.5) {
            this.player.mangoSyrupTimer = 2.4;
            this.player.syrupPullPos = pPos.clone();
            this.hud.showBanner('🥭 MANGO SYRUP DRAG! Aim pulled!', 1300);
          }
          break;
        case 'avocado_boulder': {
          const dir = msg.dir ? new THREE.Vector3(msg.dir.x, 0, msg.dir.z).normalize() : new THREE.Vector3(0, 0, 1);
          const mesh = new THREE.Mesh(
            new THREE.DodecahedronGeometry(0.66, 1),
            new THREE.MeshStandardMaterial({ color: 0x6b3e1d, flatShading: true, roughness: 0.45 })
          );
          const startPos = pPos.clone().addScaledVector(dir, 1.3);
          mesh.position.copy(startPos);
          this.scene.add(mesh);
          this.boulders.push({ mesh, pos: startPos, dir, speed: 22, velY: 0.8, life: 4.0, fromPlayer: false, peerOwnerId: msg.id, hitIds: new Set() });
          sfx.boulderRoll();
          break;
        }
        case 'pomegranate_burst':
          sfx.seedPop();
          this.spawnRingWave(pPos.x, 0.4, pPos.z, 0xff1e56, 6.0);
          this.spawnParticles(pPos.clone().setY(1.1), 0xff1e56, 20, 9.5, 0.12);
          break;
        case 'orange_spray':
          sfx.citrusSpritz();
          this.spawnParticles(pPos.clone().setY(1.2), 0xff8800, 22, 9.5);
          break;
        case 'grenade_throw': {
          sfx.grenadeThrow();
          const gMesh = new THREE.Mesh(
            new THREE.DodecahedronGeometry(0.24, 1),
            new THREE.MeshStandardMaterial({ color: 0xe11d48, emissive: 0xbe123c, emissiveIntensity: 0.75 })
          );
          const gp = pPos.clone();
          gMesh.position.copy(gp);
          this.scene.add(gMesh);
          const gv = msg.vel ? new THREE.Vector3(msg.vel.x, msg.vel.y, msg.vel.z) : new THREE.Vector3(0, 4, 8);
          this.grenades.push({ mesh: gMesh, pos: gp, vel: gv, fuse: 1.15, fromPeerId: msg.id });
          break;
        }
        case 'melee_swing':
          sfx.meleeSlash(Boolean(msg.extra?.heavy));
          this.spawnRingWave(pPos.x, 1.1, pPos.z, 0xbef264, 2.8);
          break;
      }
    });

    mpClient.on('damaged', (msg) => {
      if (!this.active || !this.multiplayer) return;
      const p = this.player;
      const attackerFruit = FRUITS.find((f) => f.id === msg.attackerFruitId) || FRUITS[0];

      if (msg.targetId === mpClient.playerId) {
        if (this.bulletCam || p.invulnTimer > 0) return;
        if (msg.orangeCitrus) p.orangeDropletTimer = 2.6;
        p.hp = msg.newHp;
        this.hud.flashDamageArc();
        if (msg.isHeadshot) sfx.headshot();
        else sfx.hit();

        if (msg.killed) {
          p.hp = p.maxHp;
          p.ammo = p.magSize;
          p.killStreak = 0;
          p.deaths += 1;
          p.velX = 0;
          p.velZ = 0;
          p.bhopChain = 0;
          p.invulnTimer = 1.4;
          const sp = this.map.botSpawnPoints[Math.floor(Math.random() * this.map.botSpawnPoints.length)];
          p.pos.set(sp.x, 1.72, sp.z);
          p.feetY = 0;
          p.velY = 0;
          p.bikeActive = false;
          p.boulderPendingCooldown = false;
          if (this.gameMode === 'smoothie') p.carriedOrbs = 0;
          this.spawnSplatterDecal(p.pos, this.fruit.juiceColor, 1.6);
          this.hud.pushFeed(`${attackerFruit.emoji} ${msg.attackerName || attackerFruit.name} ▸ ${this.fruit.emoji} YOU`);
          this.hud.showBanner(`🧃 SPLATTED BY ${msg.attackerName || attackerFruit.name}!`, 2000);
          mpClient.sendSelfRespawn(false);
        }
        return;
      }

      const rp = this.remotePlayers.get(msg.targetId);
      if (rp) {
        rp.hp = msg.newHp;
        if (msg.killed) {
          rp.alive = false;
          rp.group.visible = false;
          this.spawnParticles(rp.pos.clone().setY(1.4), rp.fruit.juiceColor, 22, 8.5);
          this.spawnSplatterDecal(rp.pos, rp.fruit.juiceColor, 1.9);
          if (this.gameMode === 'smoothie') {
            this.spawnJuiceOrbs(rp.pos, rp.fruit.juiceColor, 2);
          }
          if (msg.attackerId === mpClient.playerId) {
            p.kills += 1;
            p.killStreak += 1;
            p.juiceMeter = Math.min(1, p.juiceMeter + 0.22);
            sfx.setJuiceIntensity(p.juiceMeter);
            p.hp = Math.min(p.maxHp, p.hp + 15);
            sfx.juiceKill(p.killStreak);
            if (msg.isHeadshot || msg.sourceLabel) {
              this.spawnSmoothiePickup(rp.pos, rp.fruit.juiceColor);
            }
          }
          const tag = msg.isHeadshot ? '🎯 HEADSHOT' : msg.sourceLabel;
          this.hud.pushFeed(
            `${attackerFruit.emoji} ${msg.attackerName} ▸ ${rp.fruit.emoji} ${rp.name}${tag ? ` [${tag}]` : ''}`
          );
        }
      }
    });

    mpClient.on('peer_respawn', (msg) => {
      if (!this.active || !this.multiplayer) return;
      const rp = this.remotePlayers.get(msg.id);
      if (rp) {
        rp.hp = msg.hp ?? rp.maxHp;
        rp.alive = true;
        if (msg.spawn) {
          rp.pos.set(msg.spawn.x, 0, msg.spawn.z);
          rp.targetPos.copy(rp.pos);
        }
        rp.group.visible = true;
      }
    });

    mpClient.on('orbs_banked', (msg) => {
      if (!this.active || !this.multiplayer || msg.id === mpClient.playerId) return;
      const f = FRUITS.find((x) => x.id === msg.fruitId) || FRUITS[0];
      this.spawnRingWave(0, 0.45, 0, 0x38e8ff, 4.6);
      this.hud.pushFeed(`🥤 ${f.emoji} ${msg.name} BLENDED x${msg.count} ORBS (+${msg.pts})`);
    });
  }

  rebuildRemoteModel(rp, newFruitId) {
    const fruitObj = FRUITS.find((f) => f.id === newFruitId) || FRUITS[0];
    rp.fruit = fruitObj;
    rp.maxHp = fruitObj.maxHp;
    if (rp.model) rp.group.remove(rp.model);
    rp.model = createFruitCharacter(fruitObj.id, {
      includeBlaster: true,
      weaponType: fruitObj.weaponType,
      meleeStyle: fruitObj.meleeStyle
    });
    rp.group.add(rp.model);
  }

  syncRemoteRoster(rosterList = []) {
    const seen = new Set();
    for (const pl of rosterList) {
      if (pl.id === mpClient.playerId || !pl.inMatch) continue;
      seen.add(pl.id);
      if (!this.remotePlayers.has(pl.id)) {
        const fObj = FRUITS.find((f) => f.id === pl.fruitId) || FRUITS[0];
        const group = new THREE.Group();
        const model = createFruitCharacter(fObj.id, {
          includeBlaster: true,
          weaponType: fObj.weaponType,
          meleeStyle: fObj.meleeStyle
        });
        group.add(model);

        const hpBg = new THREE.Mesh(
          new THREE.PlaneGeometry(1.1, 0.14),
          new THREE.MeshBasicMaterial({ color: 0x0f172a, side: THREE.DoubleSide })
        );
        hpBg.position.y = 2.34;
        const hpFill = new THREE.Mesh(
          new THREE.PlaneGeometry(1.04, 0.09),
          new THREE.MeshBasicMaterial({ color: 0xff4655, side: THREE.DoubleSide })
        );
        hpFill.position.set(0, 2.34, 0.01);
        const nameSprite = this.createNameplateSprite(`${fObj.emoji} ${pl.name}`, fObj.color);
        group.add(hpBg, hpFill, nameSprite);

        group.position.set(0, 0, 12);
        this.scene.add(group);

        this.remotePlayers.set(pl.id, {
          id: pl.id,
          isRemote: true,
          name: pl.name,
          fruit: fObj,
          group,
          model,
          hpBg,
          hpFill,
          nameSprite,
          pos: new THREE.Vector3(0, 0, 12),
          targetPos: new THREE.Vector3(0, 0, 12),
          targetFeetY: 0,
          yaw: 0,
          targetYaw: 0,
          hp: pl.hp ?? fObj.maxHp,
          maxHp: pl.maxHp ?? fObj.maxHp,
          alive: pl.alive !== false,
          weaponSlot: 'primary',
          crouching: false,
          isMoving: false,
          bikeActive: false,
          invulnTimer: 0,
          megaGrapesTimer: 0,
          grapeArmorPips: 8,
          tomatoMode: 'power',
          powerAnimTimer: 0
        });
      }
    }

    for (const [id] of this.remotePlayers) {
      if (!seen.has(id)) {
        this.removeRemotePlayer(id);
      }
    }
  }

  removeRemotePlayer(id) {
    const rp = this.remotePlayers.get(id);
    if (!rp) return;
    if (rp.nameSprite?.material?.map) rp.nameSprite.material.map.dispose();
    this.scene.remove(rp.group);
    this.remotePlayers.delete(id);
  }

  updateRemotePlayers(dt, elapsed) {
    for (const rp of this.remotePlayers.values()) {
      rp.invulnTimer = Math.max(0, rp.invulnTimer - dt);
      rp.megaGrapesTimer = Math.max(0, rp.megaGrapesTimer - dt);
      rp.powerAnimTimer = Math.max(0, rp.powerAnimTimer - dt);
      if (!rp.alive) {
        rp.group.visible = false;
        continue;
      }
      rp.group.visible = true;
      rp.pos.lerp(rp.targetPos, Math.min(1, dt * 15));
      const curY = THREE.MathUtils.lerp(rp.group.position.y, rp.targetFeetY, Math.min(1, dt * 15));

      let yawDiff = rp.targetYaw - rp.yaw;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      rp.yaw += yawDiff * Math.min(1, dt * 15);

      rp.group.position.set(rp.pos.x, curY, rp.pos.z);
      rp.model.rotation.y = rp.yaw + Math.PI;
      rp.model.scale.y = THREE.MathUtils.lerp(rp.model.scale.y, rp.crouching ? 0.72 : 1.0, Math.min(1, dt * 14));

      const hideTag = rp.fruit.id === 'tomato' && rp.tomatoMode === 'stealth';
      rp.nameSprite.visible = !hideTag;
      rp.hpBg.visible = !hideTag;
      rp.hpFill.visible = !hideTag;

      const hpRatio = Math.max(0.01, rp.hp / rp.maxHp);
      rp.hpFill.scale.x = hpRatio;
      rp.hpFill.position.x = -(1 - hpRatio) * 0.52;
      rp.hpBg.lookAt(this.camera.position);
      rp.hpFill.lookAt(this.camera.position);

      animateFruitCharacter(rp.model, elapsed, {
        isMoving: rp.isMoving,
        shieldActive: rp.invulnTimer > 0,
        powerCasting: rp.powerAnimTimer > 0,
        megaGrapes: rp.megaGrapesTimer > 0,
        grapeArmorVisibleCount: rp.grapeArmorPips,
        tomatoMode: rp.tomatoMode,
        bikeActive: rp.bikeActive
      });
    }
  }

  getCombatTargets() {
    const targets = [];
    for (const bot of this.bots) {
      if (bot.alive) targets.push(bot);
    }
    for (const rp of this.remotePlayers.values()) {
      if (rp.alive) targets.push(rp);
    }
    return targets;
  }

  applyTargetHit(target, amount, sourceLabel = '', isHeadshot = false, hitOrigin = null, hitPos = null) {
    if (!target || !target.alive) return;
    if (target.isRemote) {
      if (target.invulnTimer > 0) {
        this.spawnParticles(target.pos.clone().setY(1.4), 0xffffff, 5, 4, 0.06);
        return;
      }
      this.hud.flashHitmarker(isHeadshot);
      if (isHeadshot) {
        sfx.headshot();
        this.player.headshots += 1;
        this.hud.showBanner(`🎯 HEADSHOT ON ${target.name}!`, 1100);
        if (hitOrigin && this.controls.bulletCamEnabled !== false && !this.bulletCam && this.bulletCamCooldown <= 0) {
          this.startBulletCam(target, hitOrigin, hitPos || target.pos.clone().setY(1.74), false);
        }
      } else {
        sfx.hit();
      }
      mpClient.sendHit({
        targetId: target.id,
        damage: amount,
        sourceLabel,
        isHeadshot,
        orangeCitrus: this.fruit.id === 'orange' || this.activeWeapon.id === 'citrus'
      });
      return;
    }
    this.damageBot(target, amount, sourceLabel, isHeadshot, hitOrigin, hitPos);
  }

  refreshScoreboard() {
    const p = this.player;
    if (!p) return;
    const rows = [];
    if (this.multiplayer && mpClient.players.length > 0) {
      for (const pl of mpClient.players) {
        const fObj = FRUITS.find((f) => f.id === pl.fruitId) || FRUITS[0];
        const isMe = pl.id === mpClient.playerId;
        rows.push({
          emoji: fObj.emoji,
          name: pl.name,
          kills: isMe ? p.kills : pl.kills || 0,
          deaths: isMe ? p.deaths : pl.deaths || 0,
          score: isMe ? (this.gameMode === 'smoothie' ? p.smoothieScore : p.kills) : pl.score || 0,
          ping: isMe ? mpClient.pingMs : pl.ping || 0,
          isMe,
          isBot: false
        });
      }
    } else {
      rows.push({
        emoji: this.fruit.emoji,
        name: 'YOU',
        kills: p.kills,
        deaths: p.deaths || 0,
        score: this.gameMode === 'smoothie' ? p.smoothieScore : p.kills,
        ping: 0,
        isMe: true,
        isBot: false
      });
    }
    for (const bot of this.bots) {
      rows.push({
        emoji: bot.fruit.emoji,
        name: bot.fruit.name,
        kills: bot.kills || 0,
        deaths: bot.deaths || 0,
        score: bot.kills || 0,
        isMe: false,
        isBot: true
      });
    }
    this.hud.renderScoreboard({
      roomCode: this.multiplayer ? mpClient.roomCode : '',
      gameMode: this.gameMode,
      rows
    });
  }

  spawnBot(botFruit, spawnVec, idx) {
    const group = new THREE.Group();
    const model = createFruitCharacter(botFruit.id, {
      includeBlaster: true,
      weaponType: botFruit.weaponType,
      meleeStyle: botFruit.meleeStyle
    });
    group.add(model);

    const hpBg = new THREE.Mesh(
      new THREE.PlaneGeometry(1.1, 0.14),
      new THREE.MeshBasicMaterial({ color: 0x0f172a, side: THREE.DoubleSide })
    );
    hpBg.position.y = 2.32;
    const hpFill = new THREE.Mesh(
      new THREE.PlaneGeometry(1.04, 0.09),
      new THREE.MeshBasicMaterial({ color: 0x22c55e, side: THREE.DoubleSide })
    );
    hpFill.position.set(0, 2.32, 0.01);
    group.add(hpBg, hpFill);

    group.position.set(spawnVec.x, 0, spawnVec.z);
    this.scene.add(group);

    this.bots.push({
      id: idx,
      fruit: botFruit,
      group,
      model,
      hpBg,
      hpFill,
      pos: new THREE.Vector3(spawnVec.x, 0, spawnVec.z),
      yaw: Math.random() * Math.PI * 2,
      hp: botFruit.maxHp,
      maxHp: botFruit.maxHp,
      alive: true,
      respawnTimer: 0,
      fireTimer: 0.8 + Math.random() * 1.2,
      powerTimer: 3 + Math.random() * 5,
      wanderDir: new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).normalize(),
      wanderTimer: 1 + Math.random() * 2,
      slipTimer: 0,
      slipDir: new THREE.Vector3(0, 0, 1),
      seducedTimer: 0,
      blindTimer: 0,
      dotTimer: 0,
      dotTickTimer: 0,
      invulnTimer: 0,
      megaGrapesTimer: 0,
      powerAnimTimer: 0,
      grapeArmorPips: 8,
      tomatoMode: 'power'
    });
  }

  switchWeapon(slot) {
    const p = this.player;
    if (!p || p.weaponSlot === slot) return;
    p.weaponSlot = slot;
    p.reloading = false;
    p.scopeToggled = false;
    this.scopeHeld = false;
    p.inspectTimer = 0;
    if (slot === 'melee') {
      p.meleeDrawTimer = 0.36;
      sfx.meleeDraw();
    } else {
      sfx.clickCycle();
    }
  }

  swingMelee(heavy = false) {
    const p = this.player;
    if (p.meleeCooldown > 0 || p.bikeActive) return;
    p.inspectTimer = 0;
    p.meleeHeavySwing = heavy;
    p.meleeSwingTimer = heavy ? 0.36 : 0.24;
    p.meleeCooldown = heavy ? 0.62 : 0.38;
    p.recoil = 0.08;
    sfx.meleeSlash(heavy);

    const forward = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(p.pitch, p.yaw, 0, 'YXZ')).normalize();
    const reach = heavy ? 2.95 : 2.6;
    const baseDmg = heavy ? 80 : 48;

    // Durian Flail releases a spiky stun cloud on swing!
    if (this.fruit.meleeStyle === 'durian') {
      const cloudPos = p.pos.clone().addScaledVector(forward, 1.45);
      cloudPos.y = p.feetY + 1.1;
      const cloudRad = heavy ? 3.5 : 2.75;
      this.spawnRingWave(cloudPos.x, cloudPos.y, cloudPos.z, 0xbef264, cloudRad);
      this.spawnParticles(cloudPos, 0xbef264, heavy ? 16 : 10, 5.2, 0.12);
      for (const target of this.getCombatTargets()) {
        if (Math.hypot(target.pos.x - cloudPos.x, target.pos.z - cloudPos.z) <= cloudRad) {
          if (target.isRemote) {
            this.applyTargetHit(target, heavy ? 28 : 16, 'Durian Cloud', false);
          } else {
            target.seducedTimer = Math.max(target.seducedTimer, heavy ? 2.2 : 1.4);
            target.blindTimer = Math.max(target.blindTimer, 1.1);
            const push = new THREE.Vector3(target.pos.x - p.pos.x, 0, target.pos.z - p.pos.z).normalize();
            target.pos.addScaledVector(push, heavy ? 2.4 : 1.2);
            target.lastHitByPlayer = 4.0;
          }
        }
      }
    }

    if (this.multiplayer) {
      mpClient.sendPower({ kind: 'melee_swing', pos: { x: p.pos.x, y: p.pos.y, z: p.pos.z }, extra: { heavy } });
    }

    // Also allow melee slicing Banana peels off the floor!
    for (let t = this.peelTraps.length - 1; t >= 0; t--) {
      const trap = this.peelTraps[t];
      if (trap.pos.distanceTo(p.pos) < reach) {
        this.spawnParticles(trap.pos.clone().setY(0.2), 0xffe135, 8, 4);
        this.scene.remove(trap.mesh);
        this.peelTraps.splice(t, 1);
      }
    }

    let bestTarget = null;
    let bestDist = Infinity;
    for (const target of this.getCombatTargets()) {
      const toBot = new THREE.Vector3(target.pos.x - p.pos.x, 1.3 - p.pos.y, target.pos.z - p.pos.z);
      const dist = toBot.length();
      if (dist <= reach && dist < bestDist) {
        const dot = toBot.normalize().dot(forward);
        if (dot > 0.42) {
          bestDist = dist;
          bestTarget = target;
        }
      }
    }

    if (bestTarget) {
      const hitY = p.pos.y + forward.y * bestDist;
      const isHeadshot = hitY >= 1.48;
      sfx.meleeHit();
      this.spawnParticles(bestTarget.pos.clone().setY(1.4), bestTarget.fruit.juiceColor, 12, 6);
      this.spawnSplatterDecal(bestTarget.pos, bestTarget.fruit.juiceColor, 0.95);
      this.applyTargetHit(bestTarget, baseDmg, heavy ? 'Durian Heavy' : 'Durian Flail', isHeadshot);
    }
  }

  startReload() {
    if (this.player.weaponSlot !== 'primary') return;
    if (this.player.reloading || this.player.ammo === this.player.magSize) return;
    this.player.reloading = true;
    this.player.reloadTimer = 1.15;
    this.player.scopeToggled = false;
    this.scopeHeld = false;
    this.player.inspectTimer = 0;
    sfx.reload();
  }

  throwPomegranateGrenade() {
    const p = this.player;
    if (p.grenadeCooldown > 0 || (this.fruit.id === 'apple' && p.invulnTimer > 0)) return;
    p.grenadeCooldown = 9.0;
    p.powerAnimType = 'pomegranate';
    p.powerAnimTimer = 0.45;
    sfx.grenadeThrow();

    const forward = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(p.pitch, p.yaw, 0, 'YXZ')).normalize();
    const origin = p.pos.clone().addScaledVector(forward, 0.85);
    origin.y -= 0.1;

    const mesh = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.24, 1),
      new THREE.MeshStandardMaterial({
        color: 0xe11d48,
        emissive: 0xbe123c,
        emissiveIntensity: 0.75,
        roughness: 0.3
      })
    );
    mesh.castShadow = true;
    mesh.position.copy(origin);
    this.scene.add(mesh);

    const vel = forward.multiplyScalar(19.5);
    vel.y += 4.8;
    this.grenades.push({
      mesh,
      pos: origin,
      vel,
      fuse: 1.15
    });
    if (this.multiplayer) {
      mpClient.sendPower({
        kind: 'grenade_throw',
        pos: { x: origin.x, y: origin.y, z: origin.z },
        vel: { x: vel.x, y: vel.y, z: vel.z }
      });
    }
    this.hud.showBanner('💣 POMEGRANATE CLUSTER GRENADE THROWN!', 1500);
  }

  activatePlayerPower() {
    const p = this.player;
    const f = this.fruit;

    if (f.id === 'avocado' && p.bikeActive) {
      this.dismountAvocadoBike(true);
      return;
    }

    if (p.cooldown > 0 || p.boulderPendingCooldown) return;

    p.powerAnimType = f.id;
    p.powerAnimTimer = 0.65;

    switch (f.id) {
      case 'banana': {
        p.cooldown = f.powerCooldown;
        sfx.peelSlap();
        this.dropPeelTrap(p.pos.x, p.pos.z, 'player');
        if (this.multiplayer) mpClient.sendPower({ kind: 'banana_peel', pos: { x: p.pos.x, y: p.feetY, z: p.pos.z } });
        this.hud.showBanner('🍌 Peel Trap dropped! Step on it to boost or bait rivals!');
        break;
      }
      case 'apple': {
        p.cooldown = f.powerCooldown;
        p.invulnTimer = 2.0;
        p.powerAnimTimer = 2.0;
        p.powerFovPunch = -3.5;
        sfx.iphoneFlex();
        if (this.multiplayer) mpClient.sendPower({ kind: 'apple_shield', pos: { x: p.pos.x, y: p.pos.y, z: p.pos.z } });
        this.spawnParticles(p.pos.clone().add(new THREE.Vector3(0, -0.1, 0)), 0xffffff, 12, 5, 0.06);
        this.hud.showBanner('📱 iPHONE FLEX! Invulnerable 2.0s (cannot shoot while posing)');
        break;
      }
      case 'mango': {
        p.cooldown = f.powerCooldown;
        p.mangoAuraTimer = 3.5;
        p.powerAnimTimer = 0.85;
        p.powerFovPunch = 4.0;
        sfx.power();
        if (this.multiplayer) mpClient.sendPower({ kind: 'mango_aura', pos: { x: p.pos.x, y: p.feetY, z: p.pos.z } });
        this.spawnRingWave(p.pos.x, 0.25, p.pos.z, 0xff9b26, 7.0);
        this.spawnParticles(p.pos.clone().setY(1.2), 0xff4d6d, 18, 6.5, 0.11);
        this.hud.showBanner('🥭 SWEET SEDUCTION AURA! Enemies slowed & pulled for 3.5s!');
        break;
      }
      case 'avocado': {
        p.bikeActive = true;
        p.bikeTimer = 4.5;
        p.boulderPendingCooldown = true;
        p.powerFovPunch = 5.5;
        sfx.bikeRev();
        this.hud.showBanner('🥑 PIT-BIKE MOUNTED! Press E or Space to launch boulder!');
        break;
      }
      case 'tomato': {
        p.cooldown = f.powerCooldown;
        p.tomatoMode = p.tomatoMode === 'power' ? 'stealth' : 'power';
        p.powerAnimTimer = 0.5;
        p.powerFovPunch = p.tomatoMode === 'power' ? -3.0 : 3.5;
        sfx.stancePop();
        this.spawnParticles(p.pos.clone().setY(1.2), p.tomatoMode === 'power' ? 0xff2d2d : 0x4ade80, 14, 5);
        this.hud.showBanner(
          p.tomatoMode === 'power'
            ? '🍅 POWER MODE! (+25% Damage & Faster Fire)'
            : '🍅 STEALTH MODE! (Translucent, Silent & +15% Speed)'
        );
        break;
      }
      case 'pomegranate': {
        p.cooldown = f.powerCooldown;
        p.powerAnimTimer = 0.55;
        p.powerFovPunch = 6.5;
        sfx.seedPop();
        sfx.triggerCombatIntensity();
        if (this.multiplayer) mpClient.sendPower({ kind: 'pomegranate_burst', pos: { x: p.pos.x, y: p.feetY, z: p.pos.z } });
        this.spawnRingWave(p.pos.x, p.feetY + 0.45, p.pos.z, 0xff1e56, 6.0);
        for (const target of this.getCombatTargets()) {
          const push = new THREE.Vector3(target.pos.x - p.pos.x, 0, target.pos.z - p.pos.z);
          const d = push.length();
          if (d < 6.2) {
            push.normalize();
            if (!target.isRemote) {
              target.pos.addScaledVector(push, 4.2);
              target.lastHitByPlayer = 4.0;
            }
            this.applyTargetHit(target, 34, 'Seed Panic Burst');
          }
        }
        for (let i = 0; i < 24; i++) {
          const a = (i / 24) * Math.PI * 2 + (Math.random() - 0.5) * 0.14;
          const spreadDir = new THREE.Vector3(Math.cos(a), (Math.random() - 0.35) * 0.22, Math.sin(a)).normalize();
          const origin = p.pos.clone().addScaledVector(spreadDir, 0.7);
          origin.y = p.feetY + 1.15;
          this.spawnProjectile(origin, spreadDir, 135, 16, 0xff1e56, 'player', 0.12, true, {
            kind: 'shrapnel',
            sourceLabel: 'Seed Burst'
          });
        }
        this.hud.showBanner('🔴 360° SEED PANIC BURST! Knocked back close attackers!');
        break;
      }
      case 'grapes': {
        p.cooldown = f.powerCooldown;
        p.megaGrapesTimer = 4.0;
        p.grapeArmorPips = 8;
        p.powerAnimTimer = 0.7;
        p.powerFovPunch = -5.0;
        sfx.power();
        if (this.multiplayer) mpClient.sendPower({ kind: 'grapes_cluster', pos: { x: p.pos.x, y: p.feetY, z: p.pos.z } });
        this.spawnRingWave(p.pos.x, 0.25, p.pos.z, 0x8b5cf6, 4.5);
        this.spawnParticles(p.pos.clone().setY(1.2), 0x8b5cf6, 16, 6, 0.14);
        this.hud.showBanner('🍇 MEGA CLUSTER! 55% Damage Reduction for 4s!');
        break;
      }
      case 'orange': {
        p.cooldown = f.powerCooldown;
        p.powerAnimTimer = 0.6;
        p.powerFovPunch = 3.5;
        sfx.citrusSpritz();
        const forward = new THREE.Vector3(-Math.sin(p.yaw), 0, -Math.cos(p.yaw)).normalize();
        if (this.multiplayer) {
          mpClient.sendPower({
            kind: 'orange_spray',
            pos: { x: p.pos.x, y: p.feetY, z: p.pos.z },
            dir: { x: forward.x, y: 0, z: forward.z }
          });
        }
        this.spawnParticles(
          p.pos.clone().addScaledVector(forward, 2.0).setY(1.2),
          0xff8800,
          28,
          9.5
        );
        let hitCount = 0;
        for (const target of this.getCombatTargets()) {
          const toTarget = target.pos.clone().sub(p.pos);
          toTarget.y = 0;
          const dist = toTarget.length();
          if (dist <= 8.5 && toTarget.normalize().dot(forward) > 0.35) {
            if (target.isRemote) {
              this.applyTargetHit(target, 22, '🍊 Citrus Mist');
            } else {
              target.blindTimer = 2.0;
              target.dotTimer = 2.5;
              target.dotTickTimer = 0.5;
            }
            hitCount++;
          }
        }
        this.hud.showBanner(`🍊 CITRUS SPRAY! ${hitCount} rival(s) squinting & burning!`);
        break;
      }
    }
  }

  dismountAvocadoBike(manual = false) {
    const p = this.player;
    if (!p.bikeActive) return;
    p.bikeActive = false;
    p.bikeTimer = 0;
    p.powerAnimType = 'avocado-launch';
    p.powerAnimTimer = 0.5;
    p.powerFovPunch = 4.5;

    const dir = p.lastMoveDir.lengthSq() > 0.05
      ? p.lastMoveDir.clone().normalize()
      : new THREE.Vector3(-Math.sin(p.yaw), 0, -Math.cos(p.yaw)).normalize();

    const boulderMesh = new THREE.Mesh(
      new THREE.DodecahedronGeometry(0.66, 1),
      new THREE.MeshStandardMaterial({ color: 0x6b3e1d, flatShading: true, roughness: 0.45 })
    );
    boulderMesh.castShadow = true;
    const startPos = p.pos.clone().addScaledVector(dir, 1.3);
    startPos.y = p.feetY + 0.66;
    boulderMesh.position.copy(startPos);
    this.scene.add(boulderMesh);

    this.boulders.push({
      mesh: boulderMesh,
      pos: startPos,
      dir,
      speed: 22,
      velY: Math.max(0, p.velY * 0.5) + 1.2,
      life: 4.2,
      fromPlayer: true,
      hitIds: new Set()
    });
    sfx.boulderRoll();
    if (this.multiplayer) {
      mpClient.sendPower({
        kind: 'avocado_boulder',
        pos: { x: startPos.x, y: startPos.y, z: startPos.z },
        dir: { x: dir.x, y: 0, z: dir.z }
      });
    }
    this.hud.showBanner(manual ? '🪨 SEED BOULDER LAUNCHED!' : '🪨 Seed Boulder rolling forward!');
  }

  dropPeelTrap(x, z, owner) {
    const ownedPeels = this.peelTraps.filter((t) => t.owner === owner);
    if (ownedPeels.length >= 3) {
      const oldest = ownedPeels[0];
      const idx = this.peelTraps.indexOf(oldest);
      if (idx !== -1) {
        this.scene.remove(oldest.mesh);
        this.peelTraps.splice(idx, 1);
      }
    }

    const peel = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0xffe135, flatShading: true, roughness: 0.35 });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const petal = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.68), mat);
      petal.position.set(Math.cos(a) * 0.24, 0.05, Math.sin(a) * 0.24);
      petal.rotation.y = -a;
      petal.rotation.x = 0.25;
      peel.add(petal);
    }
    peel.position.set(x, 0.02, z);
    this.scene.add(peel);

    this.peelTraps.push({
      mesh: peel,
      pos: new THREE.Vector3(x, 0.05, z),
      owner,
      armDelay: 0.55,
      life: 18
    });
  }

  spawnSplatterDecal(pos, color, scale = 0.85) {
    if (this.splatDecals.length >= 55) {
      const old = this.splatDecals.shift();
      this.scene.remove(old.mesh);
    }

    const group = new THREE.Group();
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.86,
      depthWrite: false
    });
    const main = new THREE.Mesh(new THREE.CircleGeometry(scale * 0.55, 7), mat);
    main.rotation.x = -Math.PI / 2;
    group.add(main);

    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + Math.random() * 0.9;
      const blob = new THREE.Mesh(new THREE.CircleGeometry(scale * (0.18 + Math.random() * 0.16), 6), mat);
      blob.rotation.x = -Math.PI / 2;
      blob.position.set(Math.cos(a) * scale * 0.55, 0.002, Math.sin(a) * scale * 0.55);
      group.add(blob);
    }

    group.position.set(pos.x, 0.028 + (this.splatDecals.length % 5) * 0.001, pos.z);
    group.rotation.y = Math.random() * Math.PI * 2;
    this.scene.add(group);
    this.splatDecals.push({ mesh: group, mat, life: 14.0 });
  }

  spawnRingWave(x, y, z, color, maxRadius) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.4, 0.75, 24),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(x, y, z);
    this.scene.add(ring);
    this.particles.push({
      mesh: ring,
      vel: new THREE.Vector3(0, 0, 0),
      life: 0.45,
      maxLife: 0.45,
      expandTo: maxRadius
    });
  }

  spawnTracer(start, dir, color, length = 36) {
    const end = start.clone().addScaledVector(dir, length);
    const actualLen = start.distanceTo(end);
    const geo = new THREE.CylinderGeometry(0.014, 0.014, actualLen, 4);
    geo.rotateX(Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(start).lerp(end, 0.5);
    mesh.lookAt(end);
    this.scene.add(mesh);
    this.tracers.push({ mesh, mat, life: 0.055 });
  }

  spawnParticles(origin, color, count = 8, speed = 5, radius = 0.09) {
    const geo = new THREE.IcosahedronGeometry(radius, 0);
    const mat = new THREE.MeshBasicMaterial({ color });
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(origin);
      this.scene.add(mesh);
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * speed,
        Math.random() * speed * 0.75 + 1.2,
        (Math.random() - 0.5) * speed
      );
      this.particles.push({ mesh, vel, life: 0.45 + Math.random() * 0.25, maxLife: 0.6 });
    }
  }

  spawnProjectile(origin, dir, speed, damage, color, owner, radius = 0.13, hasFalloff = false, opts = {}) {
    const kind = opts.kind || 'standard';
    let geo;
    if (kind === 'watermelon') {
      geo = new THREE.SphereGeometry(radius, 12, 10);
    } else if (kind === 'boomerang') {
      geo = new THREE.TorusGeometry(radius, radius * 0.34, 6, 12, Math.PI * 1.15);
    } else {
      geo = new THREE.IcosahedronGeometry(radius, 0);
    }
    const mesh = new THREE.Mesh(
      geo,
      new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: kind === 'aril' || opts.isCritSqueeze ? 0.9 : 0.45,
        roughness: 0.32
      })
    );
    mesh.position.copy(origin);
    this.scene.add(mesh);
    this.projectiles.push({
      mesh,
      origin: origin.clone(),
      pos: origin.clone(),
      vel: dir.clone().multiplyScalar(speed),
      damage,
      color,
      owner,
      hasFalloff,
      kind,
      gravity: opts.gravity ?? 0,
      bounces: opts.bounces ?? 0,
      maxLife: opts.life ?? 2.2,
      life: opts.life ?? 2.2,
      elapsed: 0,
      sourceLabel: opts.sourceLabel || '',
      isCritSqueeze: Boolean(opts.isCritSqueeze),
      droppedPeel: false,
      hitBots: new Set(),
      outboundDir: dir.clone(),
      returnLeg: false
    });
  }

  shootPlayerWeapon() {
    const p = this.player;
    if (p.weaponSlot !== 'primary') return;
    if (this.fruit.id === 'apple' && p.invulnTimer > 0) return;
    if (p.reloading || p.fireTimer > 0) return;
    if (p.ammo <= 0) {
      this.startReload();
      return;
    }

    p.inspectTimer = 0;
    p.ammo -= 1;
    let rate = this.activeWeapon.fireRate;
    if (this.fruit.id === 'tomato' && p.tomatoMode === 'power') {
      rate *= 0.8;
    }
    p.fireTimer = rate;
    p.recoil = 0.12;
    p.flashTimer = 0.045;
    this.muzzleLight.intensity = 2.8;

    const beatAlign = sfx.getBeatAlignment();
    const isCritSqueeze = beatAlign >= 0.45;
    if (isCritSqueeze) {
      p.juiceMeter = Math.min(1, p.juiceMeter + 0.12);
      sfx.triggerCombatIntensity();
      this.hud.flashCritSqueeze();
    }

    const crouchFactor = p.crouching ? 0.55 : 1.0;
    const airFactor = !p.onGround ? 1.45 : 1.0;
    const adsFactor = 1 - p.adsBlend * 0.86;
    const spreadRad = ((p.spraySpread * 0.011) + (p.isMoving ? 0.007 : 0.001)) * crouchFactor * airFactor * adsFactor;
    p.spraySpread = Math.min(4.5, p.spraySpread + 0.85 * (1 - p.adsBlend * 0.4));
    p.recoilPitch = Math.min(0.11, p.recoilPitch + (this.activeWeapon.recoilKick || 0.019) * crouchFactor * (1 - p.adsBlend * 0.35));

    sfx.shoot(this.activeWeapon.id, isCritSqueeze);

    const aimPitch = p.pitch + p.recoilPitch;
    const dir = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(aimPitch, p.yaw, 0, 'YXZ'));
    dir.x += (Math.random() - 0.5) * spreadRad;
    dir.y += (Math.random() - 0.5) * spreadRad;
    dir.z += (Math.random() - 0.5) * spreadRad;
    dir.normalize();

    const right = new THREE.Vector3(1, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw);
    const hipOffset = 0.23 * (1 - p.adsBlend);
    const origin = p.pos.clone().addScaledVector(dir, 0.72).addScaledVector(right, hipOffset);
    origin.y -= 0.11 * (1 - p.adsBlend * 0.7);

    let dmg = this.activeWeapon.damage;
    if (this.fruit.id === 'tomato') {
      dmg = p.tomatoMode === 'power' ? Math.round(dmg * 1.25) : Math.round(dmg * 0.82);
    }
    if (isCritSqueeze) {
      dmg = Math.round(dmg * 1.35);
    }

    const wid = this.activeWeapon.id;
    const projColor =
      wid === 'watermelon'
        ? 0x22c55e
        : wid === 'boomerang'
          ? 0xffe135
          : wid === 'citrus'
            ? 0xa3e635
            : wid === 'puree'
              ? 0xf59e0b
              : this.fruit.juiceColor;

    const projOpts = {
      kind: wid,
      isCritSqueeze,
      sourceLabel: isCritSqueeze ? '⚡ Critical Squeeze' : this.activeWeapon.short,
      gravity: wid === 'watermelon' ? 9.5 : wid === 'citrus' ? 4.2 : wid === 'puree' ? 5.2 : 0,
      bounces: wid === 'watermelon' ? 2 : 0,
      life: wid === 'boomerang' ? 1.85 : 2.1
    };
    const radius = wid === 'watermelon' ? 0.28 : wid === 'boomerang' ? 0.26 : wid === 'puree' || wid === 'citrus' ? 0.16 : 0.13;

    this.spawnProjectile(origin, dir, this.activeWeapon.projectileSpeed, dmg, projColor, 'player', radius, false, projOpts);
    this.spawnTracer(origin, dir, isCritSqueeze ? 0xfacc15 : 0xfff3a1);

    if (this.multiplayer) {
      mpClient.sendShoot({
        arsenalId: wid,
        origin: { x: origin.x, y: origin.y, z: origin.z },
        dir: { x: dir.x, y: dir.y, z: dir.z },
        speed: this.activeWeapon.projectileSpeed,
        color: projColor,
        kind: wid,
        gravity: projOpts.gravity,
        bounces: projOpts.bounces,
        life: projOpts.life,
        radius,
        isCritSqueeze
      });
    }

    if (p.ammo === 0 && this.controls.autoReload !== false) {
      this.startReload();
    }
  }

  spawnSmoothiePickup(pos, juiceColor) {
    if (this.smoothiePickups.length >= 8) {
      const oldest = this.smoothiePickups.shift();
      this.scene.remove(oldest.mesh);
    }
    const cup = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.18, 0.48, 12),
      new THREE.MeshStandardMaterial({ color: juiceColor, emissive: juiceColor, emissiveIntensity: 0.45, roughness: 0.2 })
    );
    body.position.y = 0.24;
    const lid = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25 })
    );
    lid.position.y = 0.48;
    const straw = new THREE.Mesh(
      new THREE.CylinderGeometry(0.025, 0.025, 0.34, 8),
      new THREE.MeshStandardMaterial({ color: 0x38e8ff })
    );
    straw.position.set(0.06, 0.65, 0);
    straw.rotation.z = -0.25;
    cup.add(body, lid, straw);
    cup.position.set(pos.x, 0.35, pos.z);
    this.scene.add(cup);
    this.smoothiePickups.push({ mesh: cup, pos: cup.position.clone(), juiceColor, life: 16 });
  }

  spawnJuiceOrbs(pos, juiceColor, count = 2) {
    const cssColor = '#' + new THREE.Color(juiceColor).getHexString();
    for (let i = 0; i < count; i++) {
      const orbMesh = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.28, 1),
        new THREE.MeshStandardMaterial({
          color: juiceColor,
          emissive: juiceColor,
          emissiveIntensity: 0.9,
          roughness: 0.15
        })
      );
      const offsetAngle = (i / Math.max(1, count)) * Math.PI * 2 + Math.random();
      const ox = THREE.MathUtils.clamp(pos.x + Math.cos(offsetAngle) * 0.9, this.map.bounds.minX + 1, this.map.bounds.maxX - 1);
      const oz = THREE.MathUtils.clamp(pos.z + Math.sin(offsetAngle) * 0.9, this.map.bounds.minZ + 1, this.map.bounds.maxZ - 1);
      orbMesh.position.set(ox, 0.55, oz);
      this.scene.add(orbMesh);
      this.juiceOrbs.push({ mesh: orbMesh, x: ox, z: oz, cssColor, juiceColor, life: 26 });
    }
  }

  damageBot(bot, amount, sourceLabel = '', isHeadshot = false, hitOrigin = null, hitPos = null) {
    if (!bot.alive) return;
    if (bot.invulnTimer > 0) {
      this.spawnParticles(bot.pos.clone().setY(1.4), 0xffffff, 5, 4, 0.06);
      return;
    }

    bot.lastHitByPlayer = 4.5;
    let finalDmg = isHeadshot ? Math.round(amount * 1.6) : amount;
    if (bot.megaGrapesTimer > 0) {
      finalDmg *= 0.45;
      bot.grapeArmorPips = Math.max(0, bot.grapeArmorPips - 1);
      this.spawnParticles(bot.pos.clone().setY(1.2), 0x8b5cf6, 4, 5, 0.16);
      this.spawnSplatterDecal(bot.pos, 0x8b5cf6, 0.65);
    }

    bot.hp -= finalDmg;
    this.hud.flashHitmarker(isHeadshot);
    if (isHeadshot) {
      sfx.headshot();
      this.player.headshots += 1;
      this.hud.showBanner(`🎯 HEADSHOT! ${finalDmg} CRIT`, 1100);
    } else {
      sfx.hit();
    }

    const killed = bot.hp <= 0;
    if (killed) {
      bot.hp = 0;
      bot.alive = false;
      bot.respawnTimer = 3.5;

      this.player.kills += 1;
      this.player.killStreak += 1;
      this.player.juiceMeter = Math.min(1, this.player.juiceMeter + 0.22);
      sfx.setJuiceIntensity(this.player.juiceMeter);
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + 15);
      sfx.juiceKill(this.player.killStreak);
      this.spawnParticles(bot.pos.clone().setY(1.4), bot.fruit.juiceColor, 22, 8.5);
      this.spawnSplatterDecal(bot.pos, bot.fruit.juiceColor, 1.9);

      if (isHeadshot || sourceLabel) {
        this.spawnSmoothiePickup(bot.pos, bot.fruit.juiceColor);
      }
      if (this.gameMode === 'smoothie') {
        this.spawnJuiceOrbs(bot.pos, bot.fruit.juiceColor, 2);
      }

      const tag = isHeadshot ? '🎯 HEADSHOT' : sourceLabel;
      this.hud.pushFeed(
        `${this.fruit.emoji} ${this.fruit.name} ▸ ${bot.fruit.emoji} ${bot.fruit.name}${tag ? ` [${tag}]` : ''}`
      );
    }

    // Trigger exaggerated slow-mo closeup bullet-cam on headshot!
    if (isHeadshot && hitOrigin && this.controls.bulletCamEnabled !== false && !this.bulletCam && this.bulletCamCooldown <= 0) {
      this.startBulletCam(bot, hitOrigin, hitPos || bot.pos.clone().setY(1.74), killed);
    } else if (killed) {
      bot.group.visible = false;
    }
  }

  startBulletCam(bot, originPos, impactPos, killedBot) {
    const dir = new THREE.Vector3().subVectors(impactPos, originPos);
    const totalDist = Math.max(0.5, dir.length());
    dir.normalize();

    const startDist = Math.min(2.6, Math.max(0.9, totalDist * 0.72));
    const startPos = impactPos.clone().addScaledVector(dir, -startDist);
    const sideVec = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
    if (sideVec.lengthSq() < 0.01) sideVec.set(1, 0, 0);

    // High-detail glowing slow-mo hero bullet + spinning shockwave rings
    const bulletGroup = new THREE.Group();
    const casing = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.036, 0.14, 14),
      new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.9, roughness: 0.18 })
    );
    casing.rotation.x = Math.PI / 2;
    const tip = new THREE.Mesh(
      new THREE.ConeGeometry(0.032, 0.09, 14),
      new THREE.MeshStandardMaterial({ color: 0xffde1a, emissive: 0xff7a00, emissiveIntensity: 1.5, metalness: 0.7, roughness: 0.2 })
    );
    tip.rotation.x = Math.PI / 2;
    tip.position.z = 0.115;

    const ringMat = new THREE.MeshBasicMaterial({ color: 0xfff3a1, transparent: true, opacity: 0.65, side: THREE.DoubleSide });
    const ring1 = new THREE.Mesh(new THREE.RingGeometry(0.06, 0.09, 20), ringMat);
    ring1.position.z = -0.02;
    const ring2 = new THREE.Mesh(new THREE.RingGeometry(0.09, 0.125, 20), ringMat);
    ring2.position.z = -0.14;

    bulletGroup.add(casing, tip, ring1, ring2);
    bulletGroup.position.copy(startPos);
    bulletGroup.lookAt(impactPos);
    this.scene.add(bulletGroup);

    if (this.viewmodel) this.viewmodel.visible = false;
    this.hud.setBulletCamActive(true);
    this.camera.fov = 52;
    this.camera.updateProjectionMatrix();
    sfx.bulletCamStart();

    this.bulletCam = {
      bot,
      killedBot,
      startPos,
      impactPos: impactPos.clone(),
      dir,
      sideVec,
      bulletGroup,
      duration: 1.25,
      elapsed: 0,
      impacted: false
    };
    this.bulletCamCooldown = 1.8;
  }

  updateBulletCam(dt) {
    const bc = this.bulletCam;
    if (!bc) return;

    bc.elapsed += dt;
    const flightDuration = 0.78;
    const t = THREE.MathUtils.clamp(bc.elapsed / flightDuration, 0, 1);
    const easedT = 1 - Math.pow(1 - t, 1.4);

    if (!bc.impacted) {
      const bulletPos = new THREE.Vector3().lerpVectors(bc.startPos, bc.impactPos, easedT);
      bc.bulletGroup.position.copy(bulletPos);
      bc.bulletGroup.lookAt(bc.impactPos);
      bc.bulletGroup.rotateZ(bc.elapsed * 26);

      // Closeup side-angle tracking alongside the spinning bullet!
      const camOffset = bc.dir.clone().multiplyScalar(-0.62)
        .addScaledVector(bc.sideVec, 0.36)
        .add(new THREE.Vector3(0, 0.12, 0));
      this.camera.position.copy(bulletPos).add(camOffset);
      const lookPoint = new THREE.Vector3().lerpVectors(bulletPos, bc.impactPos, 0.65);
      this.camera.lookAt(lookPoint);

      if (t >= 1) {
        bc.impacted = true;
        bc.bulletGroup.visible = false;
        sfx.bulletCamImpact();
        this.spawnParticles(bc.impactPos, bc.bot.fruit.juiceColor, 26, 7.5, 0.11);
        this.spawnParticles(bc.impactPos, 0xfff3a1, 12, 6.0, 0.07);
        this.spawnRingWave(bc.impactPos.x, bc.impactPos.y, bc.impactPos.z, 0xffde1a, 2.5);
        if (bc.bot.model) {
          bc.bot.model.rotation.x = -0.35;
        }
      }
    } else {
      // Linger in slow-mo closeup on the exploding fruit head!
      const afterT = (bc.elapsed - flightDuration) / (bc.duration - flightDuration);
      const orbitOffset = bc.dir.clone().multiplyScalar(-1.05 - afterT * 0.35)
        .addScaledVector(bc.sideVec, 0.72 + afterT * 0.25)
        .add(new THREE.Vector3(0, 0.18, 0));
      this.camera.position.copy(bc.impactPos).add(orbitOffset);
      this.camera.lookAt(bc.impactPos);
    }

    if (bc.elapsed >= bc.duration) {
      this.endBulletCam();
    }
  }

  endBulletCam() {
    const bc = this.bulletCam;
    if (!bc) return;
    this.scene.remove(bc.bulletGroup);
    if (bc.bot.model) bc.bot.model.rotation.x = 0;
    if (bc.killedBot) bc.bot.group.visible = false;
    this.bulletCam = null;
    this.hud.setBulletCamActive(false);
    if (this.viewmodel) this.viewmodel.visible = true;
    this.camera.fov = this.controls.fov || 75;
    this.camera.updateProjectionMatrix();
  }

  damagePlayer(amount, attackerFruit, opts = {}) {
    const p = this.player;
    // Player is immune to damage while the headshot bullet-cam plays!
    if (this.bulletCam || p.invulnTimer > 0) {
      if (p.invulnTimer > 0) {
        this.spawnParticles(p.pos.clone().setY(1.3), 0xffffff, 4, 3, 0.06);
      }
      return;
    }
    if (opts.orangeCitrus) {
      p.orangeDropletTimer = 2.6;
    }
    let dmg = amount;
    if (p.megaGrapesTimer > 0) {
      dmg *= 0.45;
      p.grapeArmorPips = Math.max(0, p.grapeArmorPips - 1);
      this.spawnParticles(p.pos.clone().setY(1.0), 0x8b5cf6, 4, 5, 0.15);
    }
    p.hp -= dmg;
    this.hud.flashDamageArc();

    if (p.hp <= 0) {
      p.hp = p.maxHp;
      p.ammo = p.magSize;
      p.killStreak = 0;
      p.deaths += 1;
      p.velX = 0;
      p.velZ = 0;
      p.bhopChain = 0;
      p.pos.copy(this.map.playerSpawn);
      p.feetY = 0;
      p.velY = 0;
      p.yaw = 0;
      p.bikeActive = false;
      p.boulderPendingCooldown = false;
      if (this.gameMode === 'smoothie') p.carriedOrbs = 0;
      if (this.multiplayer) mpClient.sendSelfRespawn(true);
      this.spawnSplatterDecal(p.pos, this.fruit.juiceColor, 1.6);
      this.hud.pushFeed(`${attackerFruit.emoji} ${attackerFruit.name} ▸ ${this.fruit.emoji} YOU`);
      this.hud.showBanner('🧃 SPLATTED! Respawned in Produce Aisle 1!', 2200);
    }
  }

  update(dt, elapsed) {
    if (!this.active) return;

    this.map.updateEffects(elapsed);
    this.bulletCamCooldown = Math.max(0, this.bulletCamCooldown - dt);

    if (this.multiplayer) {
      const netDt = this.bulletCam ? dt * 0.12 : dt;
      this.updateRemotePlayers(netDt, elapsed);
      this.netSendTimer -= dt;
      if (this.netSendTimer <= 0 && this.player && mpClient.inRoom()) {
        this.netSendTimer = 0.05;
        const p = this.player;
        mpClient.sendState({
          fruitId: this.fruit.id,
          arsenalId: this.activeWeapon.id,
          x: p.pos.x,
          y: p.pos.y,
          feetY: p.feetY,
          z: p.pos.z,
          yaw: p.yaw,
          pitch: p.pitch,
          weaponSlot: p.weaponSlot,
          crouching: p.crouching,
          sprinting: p.sprinting,
          sliding: p.slideTimer > 0,
          isMoving: p.isMoving,
          bikeActive: p.bikeActive,
          invuln: p.invulnTimer > 0,
          megaGrapes: p.megaGrapesTimer > 0,
          grapeArmorPips: p.grapeArmorPips,
          tomatoMode: p.tomatoMode,
          hp: p.hp,
          alive: true,
          carriedOrbs: p.carriedOrbs
        });
      }
    }

    if (this.isLocked) {
      if (this.bulletCam) {
        const slowDt = dt * 0.12;
        this.updateBots(slowDt, elapsed);
        this.updateProjectiles(slowDt);
        this.updateTrapsAndBoulders(slowDt);
        this.updateParticlesAndDecals(slowDt);
        this.updateBulletCam(dt);
      } else {
        this.updatePlayer(dt, elapsed);
        this.updateBots(dt, elapsed);
        this.updateProjectiles(dt);
        this.updateTrapsAndBoulders(dt);
        this.updateParticlesAndDecals(dt);
        this.syncCamera(dt, elapsed);
      }
    } else if (!this.bulletCam) {
      this.syncCamera(dt, elapsed);
    }

    this.updateHUD();
  }

  updatePlayer(dt, elapsed) {
    const p = this.player;
    const c = this.controls;
    if (!p.boulderPendingCooldown) {
      p.cooldown = Math.max(0, p.cooldown - dt);
    }
    p.fireTimer = Math.max(0, p.fireTimer - dt);
    p.meleeCooldown = Math.max(0, p.meleeCooldown - dt);
    p.meleeSwingTimer = Math.max(0, p.meleeSwingTimer - dt);
    p.meleeDrawTimer = Math.max(0, p.meleeDrawTimer - dt);
    p.powerAnimTimer = Math.max(0, p.powerAnimTimer - dt);
    p.powerFovPunch = THREE.MathUtils.lerp(p.powerFovPunch, 0, Math.min(1, dt * 8));
    p.grenadeCooldown = Math.max(0, p.grenadeCooldown - dt);
    p.mangoSyrupTimer = Math.max(0, p.mangoSyrupTimer - dt);
    p.orangeDropletTimer = Math.max(0, p.orangeDropletTimer - dt);
    p.juiceMeter = Math.max(0, p.juiceMeter - dt * 0.025);
    sfx.setJuiceIntensity(p.juiceMeter);
    p.speedBoostTimer = Math.max(0, p.speedBoostTimer - dt);
    p.slipTimer = Math.max(0, p.slipTimer - dt);
    p.invulnTimer = Math.max(0, p.invulnTimer - dt);
    p.megaGrapesTimer = Math.max(0, p.megaGrapesTimer - dt);
    p.blindTimer = Math.max(0, p.blindTimer - dt);
    p.flashTimer = Math.max(0, p.flashTimer - dt);
    p.inspectTimer = Math.max(0, p.inspectTimer - dt);
    p.jumpBufferTimer = Math.max(0, p.jumpBufferTimer - dt);
    p.slideTimer = Math.max(0, p.slideTimer - dt);
    p.spraySpread = Math.max(0, p.spraySpread - dt * 6.5);
    p.recoilPitch = Math.max(0, p.recoilPitch - dt * 0.14);
    if (p.flashTimer <= 0) this.muzzleLight.intensity = 0;

    // Detect slippery spilled milk puddles & floor juice splatters
    p.onSlipFloor = false;
    if (p.feetY <= 0.25) {
      for (const mp of this.map.milkPuddles) {
        if (Math.hypot(p.pos.x - mp.x, p.pos.z - mp.z) < mp.radius) {
          p.onSlipFloor = true;
          break;
        }
      }
      if (!p.onSlipFloor) {
        for (let d = 0; d < this.splatDecals.length; d++) {
          const dp = this.splatDecals[d].mesh.position;
          if (Math.hypot(p.pos.x - dp.x, p.pos.z - dp.z) < 1.35) {
            p.onSlipFloor = true;
            break;
          }
        }
      }
    }

    if (p.mangoSyrupTimer > 0 && p.syrupPullPos) {
      const targetYaw = Math.atan2(-(p.syrupPullPos.x - p.pos.x), -(p.syrupPullPos.z - p.pos.z));
      let diff = targetYaw - p.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      p.yaw += Math.sign(diff) * Math.min(Math.abs(diff), 1.3 * dt);
      const pullDir = new THREE.Vector3(p.syrupPullPos.x - p.pos.x, 0, p.syrupPullPos.z - p.pos.z);
      if (pullDir.lengthSq() > 0.2) {
        pullDir.normalize();
        p.pos.addScaledVector(pullDir, 1.35 * dt);
      }
    }

    if (p.dotTimer > 0) {
      p.dotTimer -= dt;
      p.dotTickTimer -= dt;
      if (p.dotTickTimer <= 0) {
        p.dotTickTimer = 0.5;
        this.damagePlayer(5, FRUITS[7]);
      }
    }

    if (p.mangoAuraTimer > 0) {
      p.mangoAuraTimer -= dt;
      this.mangoAuraMesh.visible = true;
      this.mangoAuraMesh.position.set(p.pos.x, 0.06, p.pos.z);
      this.mangoAuraMesh.rotation.z = elapsed * 1.4;
      for (const bot of this.bots) {
        if (!bot.alive) continue;
        if (Math.hypot(bot.pos.x - p.pos.x, bot.pos.z - p.pos.z) <= 7.0) {
          bot.seducedTimer = Math.max(bot.seducedTimer, 0.35);
          const pull = new THREE.Vector3(p.pos.x - bot.pos.x, 0, p.pos.z - bot.pos.z).normalize();
          bot.pos.addScaledVector(pull, 1.4 * dt);
        }
      }
    } else if (this.mangoAuraMesh) {
      this.mangoAuraMesh.visible = false;
    }

    if (p.bikeActive) {
      p.bikeTimer -= dt;
      if (p.bikeTimer <= 0) {
        this.dismountAvocadoBike(false);
      }
    }

    if (p.reloading) {
      p.reloadTimer -= dt;
      if (p.reloadTimer <= 0) {
        p.reloading = false;
        p.ammo = p.magSize;
      }
    }

    if (this.mouseDown && p.weaponSlot === 'primary') {
      this.shootPlayerWeapon();
    }

    // ---- KRUNKER.IO MOVEMENT: SPRINT + CROUCH/SLIDE + BUNNY HOP ----
    const crouchHeld = this.keys.has(c.crouch);
    const sprintHeld = this.keys.has(c.sprint);
    const spaceHeld = this.keys.has(c.jump);

    p.crouching = crouchHeld || p.slideTimer > 0;
    p.sprinting = sprintHeld && !p.crouching;

    const targetEyeHeight = p.crouching ? 1.04 : 1.72;
    p.eyeHeight = THREE.MathUtils.lerp(p.eyeHeight, targetEyeHeight, Math.min(1, dt * 15));

    let baseSpeed = this.fruit.moveSpeed;
    if (p.weaponSlot === 'melee') baseSpeed *= 1.14; // CS2 / Valorant knife-out speed boost!
    if (p.sprinting) baseSpeed *= 1.34;
    else if (p.crouching && p.slideTimer <= 0) baseSpeed *= 0.62;
    if (p.onSlipFloor && (p.crouching || p.slideTimer > 0)) baseSpeed *= 1.24;
    if (p.mangoSyrupTimer > 0) baseSpeed *= 0.66;
    if (p.speedBoostTimer > 0) baseSpeed *= 1.55;
    if (p.bikeActive) baseSpeed *= 1.55;
    if (p.megaGrapesTimer > 0) baseSpeed *= 0.78;
    if (this.fruit.id === 'tomato' && p.tomatoMode === 'stealth') baseSpeed *= 1.15;

    if (p.slipTimer > 0) {
      p.velX = p.slipDir.x * 13.5;
      p.velZ = p.slipDir.z * 13.5;
      p.cameraRoll = Math.sin(elapsed * 22) * 0.16;
      p.isMoving = false;
    } else {
      const targetRoll = p.slideTimer > 0 ? -0.055 : 0;
      p.cameraRoll = THREE.MathUtils.lerp(p.cameraRoll, targetRoll, Math.min(1, dt * 12));

      let moveF = 0;
      let moveR = 0;
      if (this.keys.has(c.moveForward)) moveF += 1;
      if (this.keys.has(c.moveBackward)) moveF -= 1;
      if (this.keys.has(c.moveRight)) moveR += 1;
      if (this.keys.has(c.moveLeft)) moveR -= 1;

      const forward = new THREE.Vector3(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
      const right = new THREE.Vector3(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
      const wish = new THREE.Vector3()
        .addScaledVector(forward, moveF)
        .addScaledVector(right, moveR);

      p.isMoving = wish.lengthSq() > 0;
      if (p.isMoving) {
        wish.normalize();
        p.lastMoveDir.copy(wish);
      }

      if (p.onGround) {
        p.groundedTime += dt;
        const willBhopNow = (p.jumpBufferTimer > 0 || spaceHeld) && !p.bikeActive;

        if (willBhopNow) {
          p.jumpBufferTimer = 0;
          p.slideTimer = 0;
          p.velY = 7.9;
          p.onGround = false;
          p.groundedTime = 0;

          const curSpeed = Math.hypot(p.velX, p.velZ);
          if (curSpeed > baseSpeed * 0.72 && p.isMoving) {
            p.bhopChain += 1;
            const bonus = Math.min(this.fruit.moveSpeed * 1.95, curSpeed + 1.45);
            const blendDirX = p.velX * 0.6 + wish.x * curSpeed * 0.4;
            const blendDirZ = p.velZ * 0.6 + wish.z * curSpeed * 0.4;
            const bLen = Math.hypot(blendDirX, blendDirZ) || 1;
            p.velX = (blendDirX / bLen) * bonus;
            p.velZ = (blendDirZ / bLen) * bonus;
          } else {
            p.bhopChain = 1;
          }
          sfx.footstep(1.3);
        } else {
          if (p.groundedTime > 0.14 && p.slideTimer <= 0) {
            p.bhopChain = 0;
          }

          const friction = p.onSlipFloor ? 0.85 : p.slideTimer > 0 ? 1.5 : 10.5;
          const speed = Math.hypot(p.velX, p.velZ);
          if (speed > 0.001) {
            const drop = speed * friction * dt;
            const newSpeed = Math.max(0, speed - drop);
            p.velX *= newSpeed / speed;
            p.velZ *= newSpeed / speed;
          }

          if (p.isMoving && p.slideTimer <= 0) {
            const curProj = p.velX * wish.x + p.velZ * wish.z;
            const addSpeed = baseSpeed - curProj;
            if (addSpeed > 0) {
              const accel = Math.min(addSpeed, baseSpeed * 11 * dt);
              p.velX += wish.x * accel;
              p.velZ += wish.z * accel;
            }
          }

          if (p.isMoving && p.slideTimer <= 0 && !p.bikeActive && !(this.fruit.id === 'tomato' && p.tomatoMode === 'stealth')) {
            p.stepTimer -= dt;
            if (p.stepTimer <= 0) {
              p.stepTimer = p.sprinting ? 0.27 : 0.36;
              const heavyTomato = this.fruit.id === 'tomato' && p.tomatoMode === 'power';
              sfx.footstep(p.sprinting ? 1.15 : 1.0, heavyTomato);
            }
          }
        }
      } else {
        p.groundedTime = 0;
        if (p.isMoving) {
          const maxAirWish = baseSpeed * 0.55;
          const curProj = p.velX * wish.x + p.velZ * wish.z;
          const addSpeed = maxAirWish - curProj;
          if (addSpeed > 0) {
            const airAccel = Math.min(addSpeed, 24 * dt);
            p.velX += wish.x * airAccel;
            p.velZ += wish.z * airAccel;
          }
        }
      }
    }

    const maxCap = this.fruit.moveSpeed * 2.05;
    const totalHoriz = Math.hypot(p.velX, p.velZ);
    if (totalHoriz > maxCap) {
      p.velX *= maxCap / totalHoriz;
      p.velZ *= maxCap / totalHoriz;
    }

    const prevX = p.pos.x;
    const prevZ = p.pos.z;
    p.pos.x += p.velX * dt;
    p.pos.z += p.velZ * dt;

    const floorH = getFloorSupportHeight(p.pos.x, p.pos.z, p.feetY, this.map.colliders);
    p.velY -= 21 * dt;
    p.feetY += p.velY * dt;
    if (p.feetY <= floorH) {
      p.feetY = floorH;
      p.velY = 0;
      p.onGround = true;
    } else if (p.feetY > floorH + 0.02) {
      p.onGround = false;
    }

    p.pos.x = THREE.MathUtils.clamp(p.pos.x, this.map.bounds.minX, this.map.bounds.maxX);
    p.pos.z = THREE.MathUtils.clamp(p.pos.z, this.map.bounds.minZ, this.map.bounds.maxZ);
    resolveCircleAABB(p.pos, p.feetY, 0.55, this.map.colliders);

    if (Math.abs(p.pos.x - prevX) < Math.abs(p.velX * dt) * 0.25) p.velX *= 0.25;
    if (Math.abs(p.pos.z - prevZ) < Math.abs(p.velZ * dt) * 0.25) p.velZ *= 0.25;

    // Toaster Jump Pads -> launch up onto Wooden Cutting-Board Bridges!
    for (const pad of this.map.jumpPads) {
      if (p.feetY < 0.85 && p.velY < 8.5 && Math.hypot(p.pos.x - pad.x, p.pos.z - pad.z) < pad.radius) {
        p.velY = pad.boostY;
        p.feetY += 0.28;
        p.onGround = false;
        sfx.toasterBounce();
        this.spawnParticles(new THREE.Vector3(pad.x, 1.25, pad.z), 0xfbbf24, 10, 5.5, 0.09);
        this.hud.showBanner('🍞 TOASTER LAUNCH! High-ground cutting board!', 1300);
        break;
      }
    }

    // Central Spinning Blender Pit hazard + Smoothie King deposit rim
    const pit = this.map.blenderPit;
    const distToBlender = Math.hypot(p.pos.x - pit.x, p.pos.z - pit.z);
    if (distToBlender < pit.hazardRadius && p.feetY < 0.55) {
      const outDir = new THREE.Vector3(p.pos.x - pit.x, 0, p.pos.z - pit.z);
      if (outDir.lengthSq() < 0.01) outDir.set(1, 0, 0);
      outDir.normalize();
      p.velY = 12.2;
      p.velX = outDir.x * 15;
      p.velZ = outDir.z * 15;
      p.feetY += 0.35;
      p.onGround = false;
      sfx.blenderShred();
      this.spawnParticles(new THREE.Vector3(pit.x, 0.9, pit.z), this.fruit.juiceColor, 20, 8, 0.14);
      this.damagePlayer(55, FRUITS[0]);
      this.hud.showBanner('🌀 BLENDER PIT SHRED! Watch your step!', 1600);
    } else if (this.gameMode === 'smoothie' && p.carriedOrbs > 0 && distToBlender <= pit.depositRadius) {
      const banked = p.carriedOrbs;
      const pts = banked * 100;
      p.smoothieScore += pts;
      p.carriedOrbs = 0;
      p.juiceMeter = Math.min(1, p.juiceMeter + 0.32);
      if (this.multiplayer) mpClient.sendBankOrbs(banked);
      sfx.juiceKill(2);
      sfx.setJuiceIntensity(p.juiceMeter);
      this.spawnRingWave(pit.x, 0.45, pit.z, 0x38e8ff, 4.6);
      this.hud.pushFeed(`🥤 BLENDED x${banked} JUICE ORB${banked > 1 ? 'S' : ''} (+${pts} PTS)`);
      this.hud.showBanner(`🥤 SMOOTHIE SCORED! +${pts} PTS!`, 1800);
    }

    p.pos.y = p.feetY + p.eyeHeight;

    const wantsScope =
      p.weaponSlot === 'primary' &&
      !p.reloading &&
      !p.bikeActive &&
      !(this.fruit.id === 'apple' && p.invulnTimer > 0) &&
      (this.scopeHeld || p.scopeToggled);
    p.adsBlend = THREE.MathUtils.lerp(p.adsBlend || 0, wantsScope ? 1 : 0, Math.min(1, dt * 16));

    const baseFov = this.controls.fov || 75;
    const speedNorm = Math.max(0, (Math.hypot(p.velX, p.velZ) - this.fruit.moveSpeed) / this.fruit.moveSpeed);
    const hipFov = baseFov + Math.min(11, speedNorm * 10) + p.powerFovPunch;
    const scopeFov = this.activeWeapon?.scopeFov || 36;
    const targetFov = THREE.MathUtils.lerp(hipFov, scopeFov, p.adsBlend);
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, Math.min(1, dt * 14));
      this.camera.updateProjectionMatrix();
    }
  }

  updateBots(dt, elapsed) {
    const p = this.player;
    const playerEye = p.pos.clone();
    const playerIsStealth = this.fruit.id === 'tomato' && p.tomatoMode === 'stealth';

    for (const bot of this.bots) {
      if (!bot.alive) {
        bot.respawnTimer -= dt;
        if (bot.respawnTimer <= 0) {
          const spawn = this.map.botSpawnPoints[Math.floor(Math.random() * this.map.botSpawnPoints.length)];
          bot.pos.set(spawn.x, 0, spawn.z);
          bot.hp = bot.maxHp;
          bot.alive = true;
          bot.slipTimer = 0;
          bot.seducedTimer = 0;
          bot.blindTimer = 0;
          bot.dotTimer = 0;
          bot.grapeArmorPips = 8;
          bot.group.visible = true;
        }
        continue;
      }

      bot.slipTimer = Math.max(0, bot.slipTimer - dt);
      bot.seducedTimer = Math.max(0, bot.seducedTimer - dt);
      bot.blindTimer = Math.max(0, bot.blindTimer - dt);
      bot.invulnTimer = Math.max(0, bot.invulnTimer - dt);
      bot.megaGrapesTimer = Math.max(0, bot.megaGrapesTimer - dt);
      bot.powerAnimTimer = Math.max(0, bot.powerAnimTimer - dt);
      bot.lastHitByPlayer = Math.max(0, (bot.lastHitByPlayer || 0) - dt);
      bot.speedBoostTimer = Math.max(0, (bot.speedBoostTimer || 0) - dt);

      // Blender Pit Hazard: knock or bait bots into center blades for an instant blend!
      const bPit = this.map.blenderPit;
      if (Math.hypot(bot.pos.x - bPit.x, bot.pos.z - bPit.z) < bPit.hazardRadius) {
        sfx.blenderShred();
        this.spawnParticles(new THREE.Vector3(bPit.x, 1.1, bPit.z), bot.fruit.juiceColor, 22, 8.5, 0.14);
        this.damageBot(bot, 999, '🌀 Blender Pit');
        continue;
      }

      if (bot.dotTimer > 0) {
        bot.dotTimer -= dt;
        bot.dotTickTimer -= dt;
        if (bot.dotTickTimer <= 0) {
          bot.dotTickTimer = 0.5;
          this.damageBot(bot, 5, 'Citrus Peel');
          if (!bot.alive) continue;
        }
      }

      const toPlayer = new THREE.Vector3().subVectors(p.pos, bot.pos);
      toPlayer.y = 0;
      const dist = toPlayer.length();
      const detectRange = playerIsStealth ? 7.0 : 26;

      const botEye = bot.pos.clone().setY(1.65);
      const seesPlayer = dist < detectRange && hasLineOfSight(botEye, playerEye, this.map.colliders);

      const diff = this.controls.botDifficulty || 'normal';
      const diffSpeedMult = diff === 'chill' ? 0.78 : diff === 'cracked' ? 1.3 : 1.0;
      const diffRateMult = diff === 'chill' ? 1.3 : diff === 'cracked' ? 0.68 : 1.0;
      const diffDmg = diff === 'chill' ? 7 : diff === 'cracked' ? 13 : 10;

      let speed = bot.fruit.moveSpeed * 0.58 * diffSpeedMult;
      if (bot.speedBoostTimer > 0) speed *= 1.45;
      if (bot.seducedTimer > 0) speed *= 0.45;
      if (bot.megaGrapesTimer > 0) speed *= 0.78;

      if (bot.slipTimer <= 0 && Math.random() < 0.015) {
        for (const mp of this.map.milkPuddles) {
          if (Math.hypot(bot.pos.x - mp.x, bot.pos.z - mp.z) < mp.radius) {
            bot.slipTimer = 0.7;
            bot.slipDir.set(Math.sin(bot.yaw), 0, Math.cos(bot.yaw)).normalize();
            break;
          }
        }
      }

      if (bot.slipTimer > 0) {
        bot.pos.addScaledVector(bot.slipDir, 10.5 * dt);
        bot.model.rotation.y += dt * 16;
        bot.model.rotation.z = Math.sin(elapsed * 20) * 0.35;
      } else {
        bot.model.rotation.z = THREE.MathUtils.lerp(bot.model.rotation.z, 0, Math.min(1, dt * 10));

        if (seesPlayer) {
          const targetYaw = Math.atan2(toPlayer.x, toPlayer.z);
          bot.yaw = targetYaw;
          bot.model.rotation.y = targetYaw;

          const dir = toPlayer.clone().normalize();
          const strafe = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(Math.sin(elapsed * 1.8 + bot.id));
          const moveVec = dist > 9 ? dir.addScaledVector(strafe, 0.5) : strafe;
          moveVec.normalize();
          bot.pos.addScaledVector(moveVec, speed * dt);

          bot.fireTimer -= dt;
          if (bot.fireTimer <= 0 && !(bot.fruit.id === 'apple' && bot.invulnTimer > 0)) {
            bot.fireTimer = (0.85 + Math.random() * 0.7) * diffRateMult;
            const aim = new THREE.Vector3().subVectors(playerEye, botEye).normalize();
            const inaccuracy = bot.blindTimer > 0 ? 0.38 : diff === 'cracked' ? 0.045 : 0.08;
            aim.x += (Math.random() - 0.5) * inaccuracy;
            aim.y += (Math.random() - 0.5) * (inaccuracy * 0.6);
            aim.z += (Math.random() - 0.5) * inaccuracy;
            aim.normalize();
            this.spawnProjectile(botEye, aim, 120, diffDmg, bot.fruit.juiceColor, `bot-${bot.id}`);
            sfx.botShoot(dist);
          }

          bot.powerTimer -= dt;
          if (bot.powerTimer <= 0) {
            bot.powerTimer = 7 + Math.random() * 6;
            bot.powerAnimTimer = 0.65;
            if (bot.fruit.id === 'apple') {
              bot.invulnTimer = 2.0;
              sfx.iphoneFlex();
            }
            if (bot.fruit.id === 'grapes') {
              bot.megaGrapesTimer = 4.0;
              bot.grapeArmorPips = 8;
            }
            if (bot.fruit.id === 'banana') this.dropPeelTrap(bot.pos.x, bot.pos.z, `bot-${bot.id}`);
            if (bot.fruit.id === 'tomato') bot.tomatoMode = bot.tomatoMode === 'power' ? 'stealth' : 'power';
            if (bot.fruit.id === 'mango' && dist < 8.5) {
              p.mangoSyrupTimer = 2.2;
              p.syrupPullPos = bot.pos.clone();
              sfx.power();
              this.hud.showBanner('🥭 MANGO SYRUP DRAG! Aim pulled!', 1200);
            }
            if (bot.fruit.id === 'orange' && dist < 9.5) {
              p.blindTimer = 2.0;
              p.orangeDropletTimer = 2.6;
              p.dotTimer = 2.5;
              p.dotTickTimer = 0.5;
              sfx.citrusSpritz();
            }
          }
        } else {
          bot.wanderTimer -= dt;
          if (bot.wanderTimer <= 0) {
            bot.wanderTimer = 1.5 + Math.random() * 2;
            bot.wanderDir.set(Math.random() - 0.5, 0, Math.random() - 0.5).normalize();
          }
          const prevX = bot.pos.x;
          const prevZ = bot.pos.z;
          bot.pos.addScaledVector(bot.wanderDir, speed * dt);
          bot.yaw = Math.atan2(bot.wanderDir.x, bot.wanderDir.z);
          bot.model.rotation.y = bot.yaw;
          resolveCircleAABB(bot.pos, 0, 0.55, this.map.colliders);
          if (Math.hypot(bot.pos.x - prevX, bot.pos.z - prevZ) < 0.005) {
            bot.wanderTimer = 0;
          }
        }
      }

      bot.pos.x = THREE.MathUtils.clamp(bot.pos.x, this.map.bounds.minX, this.map.bounds.maxX);
      bot.pos.z = THREE.MathUtils.clamp(bot.pos.z, this.map.bounds.minZ, this.map.bounds.maxZ);
      resolveCircleAABB(bot.pos, 0, 0.55, this.map.colliders);

      bot.group.position.set(bot.pos.x, 0, bot.pos.z);

      const hpRatio = Math.max(0.01, bot.hp / bot.maxHp);
      bot.hpFill.scale.x = hpRatio;
      bot.hpFill.position.x = -(1 - hpRatio) * 0.52;
      bot.hpBg.lookAt(this.camera.position);
      bot.hpFill.lookAt(this.camera.position);

      animateFruitCharacter(bot.model, elapsed + bot.id, {
        isMoving: true,
        shieldActive: bot.invulnTimer > 0,
        powerCasting: bot.powerAnimTimer > 0,
        megaGrapes: bot.megaGrapesTimer > 0,
        grapeArmorVisibleCount: bot.grapeArmorPips,
        tomatoMode: bot.tomatoMode
      });
    }
  }

  shatterWatermelon(pos, origin, isCritSqueeze) {
    sfx.watermelonShatter();
    this.spawnParticles(pos, 0x22c55e, 10, 6.5, 0.13);
    this.spawnParticles(pos, 0xef4444, 12, 7.5, 0.11);
    this.spawnSplatterDecal(pos, 0xef4444, 1.15);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + Math.random() * 0.3;
      const dir = new THREE.Vector3(Math.cos(a), 0.18 + Math.random() * 0.25, Math.sin(a)).normalize();
      this.spawnProjectile(
        pos.clone().addScaledVector(dir, 0.3),
        dir,
        135,
        isCritSqueeze ? 19 : 14,
        0x111827,
        'player',
        0.09,
        true,
        { kind: 'shrapnel', sourceLabel: 'Melon Shrapnel', life: 0.55 }
      );
    }
  }

  spawnPureeMine(pos) {
    if (this.pureeMines.length >= 6) {
      const oldest = this.pureeMines.shift();
      this.scene.remove(oldest.mesh);
    }
    const mineMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.24, 10, 8),
      new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xd97706,
        emissiveIntensity: 0.75,
        roughness: 0.25
      })
    );
    const minePos = pos.clone();
    minePos.y = Math.max(0.16, minePos.y);
    mineMesh.position.copy(minePos);
    this.scene.add(mineMesh);
    this.pureeMines.push({ mesh: mineMesh, pos: minePos, life: 16.0 });
  }

  updateProjectiles(dt) {
    const p = this.player;
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const proj = this.projectiles[i];
      proj.life -= dt;
      proj.elapsed = (proj.elapsed || 0) + dt;

      if (proj.gravity) {
        proj.vel.y -= proj.gravity * dt;
      }

      if (proj.kind === 'boomerang') {
        proj.mesh.rotation.z += dt * 22;
        if (!proj.droppedPeel && proj.elapsed >= 0.44) {
          proj.droppedPeel = true;
          proj.returnLeg = true;
          proj.hitBots.clear();
          this.dropPeelTrap(proj.pos.x, proj.pos.z, 'player');
        }
        if (proj.returnLeg) {
          const toPlayer = new THREE.Vector3().subVectors(p.pos, proj.pos);
          if (toPlayer.length() < 1.35) {
            p.ammo = Math.min(p.magSize, p.ammo + 1);
            sfx.clickCycle();
            this.scene.remove(proj.mesh);
            this.projectiles.splice(i, 1);
            continue;
          }
          toPlayer.normalize();
          proj.vel.lerp(toPlayer.multiplyScalar(38), Math.min(1, dt * 8.5));
        }
      } else if (proj.kind === 'watermelon') {
        proj.mesh.rotation.x += dt * 11;
        proj.mesh.rotation.z += dt * 7;
      }

      const prevPos = proj.pos.clone();
      proj.pos.addScaledVector(proj.vel, dt);
      proj.mesh.position.copy(proj.pos);

      let remove = proj.life <= 0 || proj.pos.y > 10.5;
      let hitSurface = false;
      let maxHitT = 1.0;

      if (proj.pos.y <= 0.14) {
        if (proj.bounces > 0) {
          proj.bounces -= 1;
          proj.pos.y = 0.16;
          proj.vel.y = Math.abs(proj.vel.y) * 0.58 + 2.5;
          proj.vel.x *= 0.85;
          proj.vel.z *= 0.85;
        } else {
          hitSurface = true;
          remove = true;
        }
      }

      // Swept segment wall/collider test so supersonic bullets never tunnel through thin shelves or heads!
      const stepDist = prevPos.distanceTo(proj.pos);
      const segSteps = Math.max(1, Math.ceil(stepDist / 0.75));
      if (!remove) {
        for (let s = 1; s <= segSteps; s++) {
          const st = s / segSteps;
          const sx = THREE.MathUtils.lerp(prevPos.x, proj.pos.x, st);
          const sy = THREE.MathUtils.lerp(prevPos.y, proj.pos.y, st);
          const sz = THREE.MathUtils.lerp(prevPos.z, proj.pos.z, st);
          if (pointInsideColliders(sx, sy, sz, this.map.colliders)) {
            if (proj.bounces > 0 && proj.kind === 'aril') {
              proj.bounces -= 1;
              proj.vel.x *= -0.75;
              proj.vel.z *= -0.75;
              proj.pos.set(sx, sy, sz).addScaledVector(proj.vel, dt * 1.5);
            } else {
              proj.pos.set(sx, sy, sz);
              maxHitT = st;
              hitSurface = true;
              remove = true;
            }
            break;
          }
        }
      }

      if (!remove && proj.owner === 'player') {
        for (let t = this.peelTraps.length - 1; t >= 0; t--) {
          const trap = this.peelTraps[t];
          if (proj.kind !== 'boomerang' && distSqPointToSegment(trap.pos, prevPos, proj.pos).distSq < 0.72) {
            this.spawnParticles(trap.pos.clone().setY(0.25), 0xffe135, 8, 4.5);
            this.scene.remove(trap.mesh);
            this.peelTraps.splice(t, 1);
            remove = true;
            hitSurface = false;
            break;
          }
        }
      }

      if (proj.owner === 'player') {
        let bestTarget = null;
        let bestTargetT = maxHitT;
        let bestHitPos = null;
        let bestHeadshot = false;

        for (const target of this.getCombatTargets()) {
          if (proj.hitBots.has(target.id)) continue;
          const feetY = target.isRemote ? target.group.position.y : 0;
          const crouchOffset = target.isRemote && target.crouching ? 0.48 : 0;
          const headCenter = new THREE.Vector3(target.pos.x, feetY + 1.74 - crouchOffset, target.pos.z);
          const headCheck = distSqPointToSegment(headCenter, prevPos, proj.pos);
          if (headCheck.t <= bestTargetT && headCheck.distSq < 0.27) {
            bestTarget = target;
            bestTargetT = headCheck.t;
            bestHitPos = headCheck.closest;
            bestHeadshot = true;
            continue;
          }
          const torsoCenter = new THREE.Vector3(target.pos.x, feetY + 1.05 - crouchOffset * 0.5, target.pos.z);
          const torsoCheck = distSqPointToSegment(torsoCenter, prevPos, proj.pos);
          const hitRadius = target.megaGrapesTimer > 0 ? 0.96 : 0.68;
          if (
            torsoCheck.t <= bestTargetT &&
            torsoCheck.distSq < hitRadius * hitRadius &&
            torsoCheck.closest.y >= feetY + 0.08 &&
            torsoCheck.closest.y <= feetY + 2.25
          ) {
            bestTarget = target;
            bestTargetT = torsoCheck.t;
            bestHitPos = torsoCheck.closest;
            bestHeadshot = torsoCheck.closest.y >= feetY + 1.48 - crouchOffset;
          }
        }

        if (bestTarget) {
          let dmg = proj.damage;
          if (proj.hasFalloff) {
            const travel = bestHitPos.distanceTo(proj.origin);
            const t = THREE.MathUtils.clamp((travel - 6) / 12, 0, 1);
            dmg = Math.round(THREE.MathUtils.lerp(proj.damage, 5, t));
          }
          if (!bestTarget.isRemote) {
            if (proj.kind === 'citrus') {
              bestTarget.blindTimer = Math.max(bestTarget.blindTimer, 2.2);
              bestTarget.dotTimer = Math.max(bestTarget.dotTimer, 2.5);
              bestTarget.dotTickTimer = 0.45;
            } else if (proj.kind === 'puree') {
              bestTarget.seducedTimer = Math.max(bestTarget.seducedTimer, 2.5);
            }
          }
          if (proj.kind === 'watermelon') {
            this.shatterWatermelon(bestHitPos, proj.origin, proj.isCritSqueeze);
          }

          this.spawnParticles(bestHitPos, bestHeadshot ? 0xfff3a1 : bestTarget.fruit.juiceColor, bestHeadshot ? 12 : 7, 5.5);
          this.spawnSplatterDecal(bestTarget.pos, bestTarget.fruit.juiceColor, 0.72);
          this.applyTargetHit(bestTarget, dmg, proj.sourceLabel, bestHeadshot, proj.origin, bestHitPos);

          hitSurface = false;
          if (proj.kind === 'boomerang') {
            proj.hitBots.add(bestTarget.id);
          } else {
            remove = true;
          }
        }
      } else if (proj.owner.startsWith('bot-')) {
        const playerCenter = new THREE.Vector3(p.pos.x, p.feetY + 1.15, p.pos.z);
        const pCheck = distSqPointToSegment(playerCenter, prevPos, proj.pos);
        const playerRadius = this.player.megaGrapesTimer > 0 ? 0.96 : 0.65;
        if (
          pCheck.t <= maxHitT &&
          pCheck.distSq < playerRadius * playerRadius &&
          pCheck.closest.y >= this.player.feetY &&
          pCheck.closest.y <= this.player.pos.y + 0.3
        ) {
          const idx = Number(proj.owner.split('-')[1]);
          const botFruit = this.bots[idx]?.fruit || FRUITS[0];
          this.damagePlayer(proj.damage, botFruit, { orangeCitrus: botFruit.id === 'orange' });
          hitSurface = false;
          remove = true;
        }
      }

      if (hitSurface && remove) {
        if (proj.kind === 'watermelon') {
          this.shatterWatermelon(proj.pos, proj.origin, proj.isCritSqueeze);
        } else if (proj.kind === 'puree') {
          this.spawnPureeMine(proj.pos);
          this.spawnSplatterDecal(proj.pos, 0xf59e0b, 0.72);
        } else {
          this.spawnParticles(proj.pos, proj.color, 5, 4);
          this.spawnSplatterDecal(proj.pos, proj.color, 0.48);
        }
      }
    }
  }

  updateTrapsAndBoulders(dt) {
    const p = this.player;

    for (let i = this.peelTraps.length - 1; i >= 0; i--) {
      const trap = this.peelTraps[i];
      trap.life -= dt;
      trap.armDelay = Math.max(0, trap.armDelay - dt);
      let consumed = trap.life <= 0;

      if (!consumed && trap.armDelay <= 0 && p.feetY <= 0.45) {
        const pDist = Math.hypot(p.pos.x - trap.pos.x, p.pos.z - trap.pos.z);
        if (pDist < 1.1) {
          if (this.fruit.id === 'banana' && trap.owner === 'player') {
            p.speedBoostTimer = 3.2;
            sfx.slip();
            this.hud.showBanner('🍌 BANANA PEEL BOOST! Own peel speed surge!', 1800);
          } else if (trap.owner !== 'player') {
            p.slipTimer = 1.5;
            p.slipDir.set(-Math.sin(p.yaw), 0, -Math.cos(p.yaw)).normalize();
            sfx.slip();
            this.hud.showBanner('🍌 SLIPPED ON A PEEL!', 1500);
          }
          consumed = true;
        }
      }

      if (!consumed && trap.armDelay <= 0) {
        for (const bot of this.bots) {
          if (!bot.alive) continue;
          const bDist = Math.hypot(bot.pos.x - trap.pos.x, bot.pos.z - trap.pos.z);
          if (bDist < 1.15) {
            if (bot.fruit.id === 'banana' && trap.owner === `bot-${bot.id}`) {
              bot.speedBoostTimer = 2.6;
              sfx.slip();
              consumed = true;
              break;
            } else if (trap.owner !== `bot-${bot.id}`) {
              bot.slipTimer = 1.5;
              bot.slipDir.set(Math.sin(bot.yaw), 0, Math.cos(bot.yaw)).normalize();
              sfx.slip();
              consumed = true;
              break;
            }
          }
        }
      }

      if (consumed) {
        this.scene.remove(trap.mesh);
        this.peelTraps.splice(i, 1);
      }
    }

    // Grenades -> bounce & cluster into 16 bouncy glowing arils!
    for (let i = this.grenades.length - 1; i >= 0; i--) {
      const g = this.grenades[i];
      g.fuse -= dt;
      g.vel.y -= 18 * dt;
      g.pos.addScaledVector(g.vel, dt);
      g.mesh.position.copy(g.pos);
      g.mesh.rotation.x += dt * 9;
      g.mesh.rotation.z += dt * 6;

      if (g.pos.y <= 0.24) {
        g.pos.y = 0.24;
        g.vel.y = Math.abs(g.vel.y) * 0.55;
        g.vel.x *= 0.8;
        g.vel.z *= 0.8;
      }

      let nearBot = false;
      for (const target of this.getCombatTargets()) {
        if (Math.hypot(target.pos.x - g.pos.x, target.pos.z - g.pos.z) < 1.3 && g.pos.y < 2.2) {
          nearBot = true;
          break;
        }
      }

      if (g.fuse <= 0 || nearBot) {
        sfx.grenadeCluster();
        this.spawnRingWave(g.pos.x, 0.35, g.pos.z, 0xe11d48, 5.2);
        this.spawnParticles(g.pos, 0xe11d48, 18, 8.5, 0.14);
        this.spawnSplatterDecal(g.pos, 0xe11d48, 1.4);
        const ownerTag = g.fromPeerId ? `peer-${g.fromPeerId}` : 'player';
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2 + Math.random() * 0.35;
          const arilDir = new THREE.Vector3(Math.cos(a), 0.35 + Math.random() * 0.4, Math.sin(a)).normalize();
          this.spawnProjectile(
            g.pos.clone().setY(Math.max(0.45, g.pos.y)),
            arilDir,
            16 + Math.random() * 8,
            ownerTag === 'player' ? 22 : 0,
            0xff1e56,
            ownerTag,
            0.13,
            false,
            { kind: 'aril', gravity: 15, bounces: 2, life: 1.55, sourceLabel: '💣 Aril Cluster' }
          );
        }
        this.scene.remove(g.mesh);
        this.grenades.splice(i, 1);
      }
    }

    // Sticky Puree Proximity Mines
    for (let i = this.pureeMines.length - 1; i >= 0; i--) {
      const m = this.pureeMines[i];
      m.life -= dt;
      m.mesh.scale.setScalar(1 + Math.sin(m.life * 8) * 0.14);
      let exploded = m.life <= 0;
      for (const target of this.getCombatTargets()) {
        if (Math.hypot(target.pos.x - m.pos.x, target.pos.z - m.pos.z) < 2.2) {
          if (!target.isRemote) target.seducedTimer = Math.max(target.seducedTimer, 2.8);
          this.applyTargetHit(target, 32, '🍯 Sticky Mine');
          this.spawnParticles(m.pos, 0xf59e0b, 14, 6.5, 0.13);
          this.spawnSplatterDecal(m.pos, 0xf59e0b, 1.25);
          sfx.hit();
          exploded = true;
          break;
        }
      }
      if (exploded) {
        this.scene.remove(m.mesh);
        this.pureeMines.splice(i, 1);
      }
    }

    // Avocado Pit-Boulders -> roll off bridges & detonate on impact!
    for (let i = this.boulders.length - 1; i >= 0; i--) {
      const b = this.boulders[i];
      b.life -= dt;
      b.velY = (b.velY ?? 0) - 18 * dt;
      b.pos.addScaledVector(b.dir, b.speed * dt);
      b.pos.y += b.velY * dt;
      const bFloor = getFloorSupportHeight(b.pos.x, b.pos.z, b.pos.y - 0.66, this.map.colliders);
      if (b.pos.y - 0.66 <= bFloor) {
        b.pos.y = bFloor + 0.66;
        b.velY = Math.max(0, -b.velY * 0.35);
      }
      b.mesh.position.copy(b.pos);
      b.mesh.rotation.x += dt * 11;

      let stop =
        b.life <= 0 ||
        b.pos.x < this.map.bounds.minX ||
        b.pos.x > this.map.bounds.maxX ||
        b.pos.z < this.map.bounds.minZ ||
        b.pos.z > this.map.bounds.maxZ;

      if (!stop) {
        for (const box of this.map.colliders) {
          if (box.maxY > 3.5 && b.pos.y < box.maxY && circleIntersectsAABB(b.pos.x, b.pos.z, 0.66, box)) {
            stop = true;
            break;
          }
          if ((box.minY ?? 0) <= b.pos.y && b.pos.y - 0.66 < box.maxY - 0.25 && circleIntersectsAABB(b.pos.x, b.pos.z, 0.66, box)) {
            stop = true;
            break;
          }
        }
      }

      if (!stop && b.fromPlayer) {
        for (const target of this.getCombatTargets()) {
          if (b.hitIds.has(target.id)) continue;
          if (Math.hypot(target.pos.x - b.pos.x, target.pos.z - b.pos.z) < 1.35) {
            b.hitIds.add(target.id);
            if (!target.isRemote) target.pos.addScaledVector(b.dir, 3.2);
            this.applyTargetHit(target, 60, '🪨 Seed Boulder');
            stop = true;
            break;
          }
        }
      }

      if (stop) {
        // Detonate boulder into shockwave knocking nearby rivals away (great for knocking into Blender!)
        sfx.watermelonShatter();
        this.spawnRingWave(b.pos.x, Math.max(0.25, b.pos.y - 0.4), b.pos.z, 0x6ec72d, 3.6);
        this.spawnParticles(b.pos, 0x6b3e1d, 16, 7.5, 0.14);
        if (b.fromPlayer) {
          for (const target of this.getCombatTargets()) {
            if (b.hitIds.has(target.id)) continue;
            if (Math.hypot(target.pos.x - b.pos.x, target.pos.z - b.pos.z) < 3.4) {
              if (!target.isRemote) {
                const away = new THREE.Vector3(target.pos.x - b.pos.x, 0, target.pos.z - b.pos.z).normalize();
                target.pos.addScaledVector(away, 2.8);
              }
              this.applyTargetHit(target, 35, '🪨 Boulder Blast');
            }
          }
        }
        this.scene.remove(b.mesh);
        this.boulders.splice(i, 1);
        if (b.fromPlayer && p.boulderPendingCooldown) {
          p.boulderPendingCooldown = false;
          p.cooldown = this.fruit.powerCooldown;
        }
      }
    }

    // Smoothie Pickups (heal +25 HP & speed burst)
    for (let i = this.smoothiePickups.length - 1; i >= 0; i--) {
      const sp = this.smoothiePickups[i];
      sp.life -= dt;
      sp.mesh.rotation.y += dt * 2.8;
      sp.mesh.position.y = 0.35 + Math.sin(sp.life * 4.5) * 0.1;
      let remove = sp.life <= 0;
      if (!remove && Math.hypot(p.pos.x - sp.pos.x, p.pos.z - sp.pos.z) < 1.65) {
        p.hp = Math.min(p.maxHp, p.hp + 25);
        p.speedBoostTimer = Math.max(p.speedBoostTimer, 2.5);
        sfx.smoothiePickup();
        this.hud.showBanner('🥤 SMOOTHIE PICKUP! +25 HP & Speed Boost!', 1400);
        remove = true;
      }
      if (remove) {
        this.scene.remove(sp.mesh);
        this.smoothiePickups.splice(i, 1);
      }
    }

    // Smoothie King Juice Orbs -> collect & carry to Blender Pit!
    for (let i = this.juiceOrbs.length - 1; i >= 0; i--) {
      const orb = this.juiceOrbs[i];
      orb.life -= dt;
      orb.mesh.rotation.y += dt * 3.5;
      orb.mesh.position.y = 0.55 + Math.sin(orb.life * 5.0) * 0.14;
      let remove = orb.life <= 0;
      if (!remove && Math.hypot(p.pos.x - orb.x, p.pos.z - orb.z) < 1.8) {
        p.carriedOrbs += 1;
        sfx.smoothiePickup();
        this.hud.showBanner(`🧃 JUICE ORB (${p.carriedOrbs}) -> Take to Central Blender!`, 1500);
        remove = true;
      }
      if (remove) {
        this.scene.remove(orb.mesh);
        this.juiceOrbs.splice(i, 1);
      }
    }
  }

  updateParticlesAndDecals(dt) {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= dt;
      tr.mat.opacity = Math.max(0, (tr.life / 0.065) * 0.85);
      if (tr.life <= 0) {
        this.scene.remove(tr.mesh);
        this.tracers.splice(i, 1);
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.expandTo) {
        const progress = 1 - Math.max(0, pt.life / pt.maxLife);
        const s = 1 + progress * pt.expandTo;
        pt.mesh.scale.setScalar(s);
        pt.mesh.material.opacity = Math.max(0, 1 - progress);
      } else {
        pt.vel.y -= 14 * dt;
        pt.mesh.position.addScaledVector(pt.vel, dt);
      }
      if (pt.life <= 0) {
        this.scene.remove(pt.mesh);
        this.particles.splice(i, 1);
      }
    }

    for (let i = this.splatDecals.length - 1; i >= 0; i--) {
      const sd = this.splatDecals[i];
      sd.life -= dt;
      if (sd.life < 2.0) {
        sd.mat.opacity = Math.max(0, (sd.life / 2.0) * 0.86);
      }
      if (sd.life <= 0) {
        this.scene.remove(sd.mesh);
        this.splatDecals.splice(i, 1);
      }
    }
  }

  syncCamera(dt, elapsed = 0) {
    const p = this.player;
    this.camera.position.copy(p.pos);
    this.camera.rotation.set(p.pitch + p.recoilPitch, p.yaw, p.cameraRoll, 'YXZ');

    if (this.viewmodel) {
      p.recoil = Math.max(0, p.recoil - dt * 0.95);
      const bob = this.isLocked && p.isMoving && p.onGround && p.slideTimer <= 0
        ? Math.sin(elapsed * (p.sprinting ? 14 : 11)) * 0.014
        : 0;
      this.viewmodel.position.set(0, bob, p.recoil);

      const {
        gunPivot,
        meleePivot,
        meleeMesh,
        powerHandPivot,
        powerOrb,
        leftPhone,
        bikeBars,
        gun,
        muzzleFlash
      } = this.viewmodel.userData;

      const isMelee = p.weaponSlot === 'melee';
      if (gunPivot) {
        gunPivot.visible =
          !isMelee &&
          !p.bikeActive &&
          !(this.fruit.id === 'apple' && p.invulnTimer > 0) &&
          (p.adsBlend || 0) <= 0.72;
      }
      if (meleePivot) meleePivot.visible = isMelee && !p.bikeActive;

      if (muzzleFlash) {
        muzzleFlash.visible = p.flashTimer > 0;
        if (muzzleFlash.visible) {
          muzzleFlash.rotation.z += dt * 40;
        }
      }

      if (gunPivot && gunPivot.visible) {
        if (p.reloading) {
          const t = Math.sin((p.reloadTimer / 1.15) * Math.PI);
          gunPivot.position.set(0.29, -0.24 - t * 0.14, -0.45);
          gunPivot.rotation.set(-t * 0.45, t * 0.4, t * 0.55);
        } else if (p.inspectTimer > 0) {
          const prog = 1 - p.inspectTimer / 2.1;
          const ease = Math.sin(prog * Math.PI);
          gunPivot.position.set(0.29 - ease * 0.14, -0.24 + ease * 0.07, -0.45 + ease * 0.05);
          gunPivot.rotation.set(ease * 0.28, ease * 0.85, ease * 0.42);
        } else {
          const ads = p.adsBlend || 0;
          gunPivot.position.set(
            THREE.MathUtils.lerp(0.29, 0.0, ads),
            THREE.MathUtils.lerp(-0.24, -0.145, ads),
            THREE.MathUtils.lerp(-0.45, -0.32, ads)
          );
          gunPivot.rotation.set(p.recoil * (1.4 - ads * 0.6), 0, p.crouching ? 0.08 * (1 - ads) : 0);
        }
      }

      if (meleePivot && meleePivot.visible) {
        if (p.meleeDrawTimer > 0) {
          const t = p.meleeDrawTimer / 0.36;
          meleePivot.position.set(0.28, -0.26 - t * 0.18, -0.44);
          meleePivot.rotation.set(0, 0, t * Math.PI * 2);
        } else if (p.meleeSwingTimer > 0) {
          const dur = p.meleeHeavySwing ? 0.36 : 0.24;
          const prog = 1 - p.meleeSwingTimer / dur;
          const swing = Math.sin(prog * Math.PI);
          if (p.meleeHeavySwing) {
            meleePivot.position.set(0.28 - swing * 0.16, -0.26 + swing * 0.08, -0.44 - swing * 0.28);
            meleePivot.rotation.set(-swing * 0.9, swing * 0.3, 0);
          } else {
            meleePivot.position.set(0.28 - swing * 0.34, -0.26 + swing * 0.05, -0.44 - swing * 0.16);
            meleePivot.rotation.set(-swing * 0.45, swing * 1.25, swing * 0.9);
          }
        } else if (p.inspectTimer > 0) {
          const prog = 1 - p.inspectTimer / 2.1;
          const ease = Math.sin(prog * Math.PI);
          meleePivot.position.set(0.22, -0.2, -0.4);
          meleePivot.rotation.set(ease * 0.4, ease * 0.6, 0);
          if (meleeMesh) meleeMesh.rotation.z = 0.25 + prog * Math.PI * 4;
        } else {
          meleePivot.position.set(0.28, -0.26, -0.44);
          meleePivot.rotation.set(0, 0, p.crouching ? 0.08 : 0);
          if (meleeMesh) meleeMesh.rotation.set(-0.42, -0.25, 0.25);
        }
      }

      // First-Person Power Activation Hand Animations!
      if (powerHandPivot) {
        if (p.powerAnimTimer > 0 && p.powerAnimType !== 'apple' && p.powerAnimType !== 'avocado') {
          powerHandPivot.visible = true;
          const t = Math.min(1, p.powerAnimTimer / 0.65);
          const arc = Math.sin(t * Math.PI);
          if (p.powerAnimType === 'banana') {
            // Downward peel toss motion
            powerHandPivot.position.set(-0.26, -0.22 - (1 - t) * 0.24, -0.38 - arc * 0.24);
            powerHandPivot.rotation.set(-arc * 0.9, 0.2, 0.2);
          } else if (p.powerAnimType === 'mango' || p.powerAnimType === 'orange') {
            // Wide sweeping charm / citrus spray hand thrust
            powerHandPivot.position.set(-0.34 + arc * 0.22, -0.22 + arc * 0.06, -0.44 - arc * 0.22);
            powerHandPivot.rotation.set(0.2, -arc * 0.9, arc * 0.4);
          } else if (p.powerAnimType === 'tomato' || p.powerAnimType === 'grapes') {
            // Crisp snap / flex pulse
            powerHandPivot.position.set(-0.28, -0.22 + arc * 0.08, -0.42 - arc * 0.14);
            powerHandPivot.rotation.set(arc * 0.5, 0, arc * 1.4);
          } else {
            // Pomegranate / Avocado Boulder shove
            powerHandPivot.position.set(-0.24, -0.24, -0.44 - arc * 0.28);
            powerHandPivot.rotation.set(-arc * 0.6, 0, 0);
          }
          if (powerOrb) {
            powerOrb.rotation.y += dt * 14;
            powerOrb.scale.setScalar(0.8 + arc * 0.7);
          }
        } else {
          powerHandPivot.visible = false;
        }
      }

      if (leftPhone) {
        const flexing = p.invulnTimer > 0;
        leftPhone.position.set(flexing ? -0.14 : -0.34, flexing ? -0.06 : -0.32, flexing ? -0.36 : -0.44);
        leftPhone.rotation.set(flexing ? 0.06 : -0.15, flexing ? 0.1 : 0.3, flexing ? -0.08 : -0.1);
        leftPhone.scale.setScalar(flexing ? 1.55 : 1.0);
        if (gun) gun.visible = !flexing && !isMelee && !p.bikeActive;
      }
      if (bikeBars) {
        bikeBars.visible = p.bikeActive;
      }
    }
  }

  updateHUD() {
    const p = this.player;
    let activeLabel = null;
    let tintColor = null;
    let appleFlex = false;
    let abilityStatusText = null;

    if (p.invulnTimer > 0) {
      activeLabel = 'iPHONE FLEX';
      tintColor = 'rgba(255, 255, 255, 0.55)';
      appleFlex = true;
    } else if (p.bikeActive) {
      activeLabel = 'PIT-BIKE';
      tintColor = 'rgba(110, 199, 45, 0.45)';
      abilityStatusText = 'PRESS POWER / JUMP';
    } else if (p.boulderPendingCooldown) {
      activeLabel = 'BOULDER ROLLING';
      abilityStatusText = 'BOULDER OUT';
    } else if (p.megaGrapesTimer > 0) {
      activeLabel = `MEGA CLUSTER (${p.grapeArmorPips})`;
      tintColor = 'rgba(139, 92, 246, 0.55)';
    } else if (p.mangoAuraTimer > 0) {
      activeLabel = 'SWEET AURA';
      tintColor = 'rgba(255, 155, 38, 0.42)';
    } else if (p.speedBoostTimer > 0) {
      activeLabel = 'PEEL BOOST';
      tintColor = 'rgba(255, 225, 53, 0.45)';
    } else if (this.fruit.id === 'tomato') {
      activeLabel = p.tomatoMode === 'power' ? 'POWER (+25%)' : 'STEALTH';
      tintColor = p.tomatoMode === 'power' ? 'rgba(240, 46, 46, 0.32)' : 'rgba(74, 222, 128, 0.34)';
    }

    if (this.fruit.id === 'banana' && !abilityStatusText && p.cooldown <= 0.05) {
      const activeCount = this.peelTraps.filter((t) => t.owner === 'player').length;
      abilityStatusText = activeCount > 0 ? `READY (${activeCount}/3)` : null;
    }

    const crouchSpread = p.crouching ? 0.55 : 1.0;
    const crossGap = p.weaponSlot === 'melee'
      ? 3.5
      : (5 + p.spraySpread * 3.2 + (p.isMoving ? 4.5 : 0)) * crouchSpread;
    this.hud.setCrosshairSpread(crossGap);

    const horizSpeed = Math.hypot(p.velX, p.velZ);
    this.hud.updateBeatRing(sfx.getBeatPulseValue(), sfx.getBeatAlignment() >= 0.45);
    const scoped = (p.adsBlend || 0) > 0.6;
    const scopeMag = (75 / (this.activeWeapon?.scopeFov || 36)).toFixed(1);

    this.hud.updateVitals({
      hp: p.hp,
      maxHp: p.maxHp,
      ammo: p.ammo,
      magSize: p.magSize,
      reloading: p.reloading,
      weaponSlot: p.weaponSlot,
      kills: p.kills,
      smoothieScore: p.smoothieScore,
      carriedOrbs: p.carriedOrbs,
      gameMode: this.gameMode,
      multiplayer: this.multiplayer,
      pingMs: mpClient.pingMs,
      rivalCount: this.bots.length + this.remotePlayers.size,
      juiceMeter: p.juiceMeter,
      grenadeCooldown: p.grenadeCooldown,
      mangoSyrup: p.mangoSyrupTimer > 0,
      orangeDroplets: p.orangeDropletTimer > 0,
      scoped,
      scopeZoomLabel: `${scopeMag}x OPTIC`,
      headshots: p.headshots,
      killStreak: p.killStreak,
      aisle: this.map.getAisleName(p.pos.x, p.pos.z),
      cooldownRemaining: p.cooldown,
      cooldownTotal: this.fruit.powerCooldown,
      activeLabel,
      blinded: p.blindTimer > 0,
      tintColor,
      appleFlex,
      abilityStatusText,
      sprinting: p.sprinting,
      crouching: p.crouching,
      sliding: p.slideTimer > 0 || p.onSlipFloor,
      bhopChain: p.bhopChain,
      horizSpeed
    });

    this.hud.drawMinimap(p.pos, p.yaw, this.bots, this.map.bounds, this.juiceOrbs, Array.from(this.remotePlayers.values()));
  }

  resize(width, height) {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }
}
