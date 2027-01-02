import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { ARSENAL_WEAPONS } from '../data/fruits.js';
import { mpClient } from '../net/multiplayerClient.js';
import { createFruitCharacter, animateFruitCharacter, buildArsenalWeapon } from '../models/fruitModels.js';
import {
  getSupermarketTileMaps,
  createWaterCausticsPlane,
  FresnelFloorReflectorShader
} from '../graphics/proceduralMaterials.js';

function makeBannerTexture(mainText, subText) {
  const c = document.createElement('canvas');
  c.width = 768;
  c.height = 160;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#090f1c';
  ctx.fillRect(0, 0, 768, 160);
  ctx.strokeStyle = '#ff4655';
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 752, 144);
  ctx.fillStyle = '#38e8ff';
  ctx.font = 'bold 26px "Segoe UI", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(subText, 384, 52);
  ctx.fillStyle = '#ffffff';
  ctx.font = '900 52px "Segoe UI", Arial, sans-serif';
  ctx.fillText(mainText, 384, 118);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class LobbyView {
  constructor(container, fruits, onSelectIndex, onStartGame) {
    this.container = container;
    this.fruits = fruits;
    this.onSelectIndex = onSelectIndex;
    this.onStartGame = onStartGame;
    this.selectedIndex = 0;
    this.selectedArsenalId = fruits[0]?.arsenalId || 'rifle';
    this.selectedGameMode = 'ffa';
    this.isMultiplayer = false;
    this.previewMelee = false;

    this.scene = new THREE.Scene();
    this.lobbyFog = new THREE.FogExp2(0x0b1224, 0.03);
    this.scene.fog = this.lobbyFog;

    this.camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.1, 100);
    this.camera.position.set(0, 1.48, 5.15);
    this.camera.lookAt(0, 1.08, 0);

    // CS2 / Valorant Tactical Studio Lighting
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x111827, 0.9);
    this.scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
    keyLight.position.set(3.5, 6, 4.5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.radius = 3.5;
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38e8ff, 1.25);
    rimLight.position.set(-4.5, 3.2, -3.5);
    this.scene.add(rimLight);

    const warmFill = new THREE.PointLight(0xff7a33, 0.75, 14);
    warmFill.position.set(3.2, 1.8, -2.2);
    this.scene.add(warmFill);

    this.motes = [];
    this.envGroup = new THREE.Group();
    this.scene.add(this.envGroup);
    this.buildLobbyEnvironment();

    this.charMount = new THREE.Group();
    this.charMount.position.set(0, 0.14, 0);
    this.scene.add(this.charMount);

    this.charModels = this.fruits.map((f) =>
      createFruitCharacter(f.id, {
        includeBlaster: true,
        weaponType: f.weaponType,
        meleeStyle: f.meleeStyle
      })
    );
    this.activeChar = null;
    this.manualYaw = -0.24;
    this.isDragging = false;
    this.lastPointerX = 0;

    this.bindUI();
    this.selectFruit(0, false);
  }

  buildLobbyEnvironment() {
    const tileMaps = getSupermarketTileMaps();
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(24, 48),
      new THREE.MeshStandardMaterial({
        color: 0x161f30,
        normalMap: tileMaps.normalMap,
        normalScale: new THREE.Vector2(0.35, 0.35),
        roughnessMap: tileMaps.roughnessMap,
        aoMap: tileMaps.aoMap,
        roughness: 0.42,
        metalness: 0.28
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.2;
    floor.receiveShadow = true;
    this.envGroup.add(floor);

    const lobbyReflector = new Reflector(new THREE.CircleGeometry(15, 36), {
      clipBias: 0.003,
      textureWidth: 256,
      textureHeight: 256,
      color: 0x94a3b8,
      multisample: 0,
      shader: FresnelFloorReflectorShader
    });
    lobbyReflector.rotation.x = -Math.PI / 2;
    lobbyReflector.position.y = -0.192;
    lobbyReflector.material.transparent = true;
    lobbyReflector.material.depthWrite = false;
    lobbyReflector.material.uniforms.uOpacity.value = 0.32;
    lobbyReflector.visible = false;
    this.lobbyReflector = lobbyReflector;
    this.envGroup.add(lobbyReflector);

    this.lobbyCaustics = createWaterCausticsPlane(6.5, 6.5, 0x38e8ff);
    this.lobbyCaustics.position.set(0, -0.184, 0);
    this.envGroup.add(this.lobbyCaustics);

    // Sleek Tactical Hex/Steel Studio Pedestal
    const pedOuter = new THREE.Mesh(
      new THREE.CylinderGeometry(1.55, 1.72, 0.14, 8),
      new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.35, metalness: 0.55 })
    );
    pedOuter.position.y = -0.12;
    pedOuter.receiveShadow = true;
    this.envGroup.add(pedOuter);

    const pedBase = new THREE.Mesh(
      new THREE.CylinderGeometry(1.22, 1.38, 0.26, 8),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.3, metalness: 0.6 })
    );
    pedBase.position.y = 0.01;
    pedBase.receiveShadow = true;
    this.envGroup.add(pedBase);

    this.pedRing = new THREE.Mesh(
      new THREE.TorusGeometry(1.23, 0.036, 10, 48),
      new THREE.MeshStandardMaterial({
        color: 0x38e8ff,
        emissive: 0x38e8ff,
        emissiveIntensity: 1.4
      })
    );
    this.pedRing.rotation.x = Math.PI / 2;
    this.pedRing.position.y = 0.14;
    this.envGroup.add(this.pedRing);

    // CS2/Valorant Tactical Studio Gantry & Overhead Softboxes
    const archMat = new THREE.MeshStandardMaterial({ color: 0x111827, metalness: 0.7, roughness: 0.3 });
    const postL = new THREE.Mesh(new THREE.BoxGeometry(0.45, 5.4, 0.45), archMat);
    postL.position.set(-4.6, 2.4, -4.8);
    const postR = postL.clone();
    postR.position.x = 4.6;
    const beam = new THREE.Mesh(new THREE.BoxGeometry(9.8, 0.42, 0.45), archMat);
    beam.position.set(0, 5.0, -4.8);
    this.envGroup.add(postL, postR, beam);

    const bannerTex = makeBannerTexture('SUPERMARKET PROTOCOL', 'CS2 // VALORANT AGENT SELECT');
    const bannerMat = new THREE.MeshStandardMaterial({
      map: bannerTex,
      emissive: 0xffffff,
      emissiveMap: bannerTex,
      emissiveIntensity: 0.9,
      roughness: 0.3
    });
    const banner = new THREE.Mesh(new THREE.BoxGeometry(7.2, 1.32, 0.16), bannerMat);
    banner.position.set(0, 4.18, -4.7);
    this.envGroup.add(banner);

    // Tactical Supermarket Studio Racks
    const shelfMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.45, roughness: 0.55 });
    const propColors = [0xffde1a, 0xff3b4e, 0x38e8ff, 0x6ec72d];
    for (let i = -3; i <= 3; i++) {
      if (i === 0) continue;
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.4, 3.8, 0.8), shelfMat);
      const angle = i * 0.36;
      pillar.position.set(Math.sin(angle) * 8.4, 1.7, -Math.cos(angle) * 7.6);
      pillar.rotation.y = -angle;
      this.envGroup.add(pillar);

      const crate = new THREE.Mesh(
        new THREE.BoxGeometry(0.95, 0.65, 0.6),
        new THREE.MeshStandardMaterial({ color: propColors[Math.abs(i) % propColors.length], roughness: 0.4 })
      );
      crate.position.set(pillar.position.x * 0.92, 0.15, pillar.position.z + 0.7);
      this.envGroup.add(crate);
    }

    const moteGeo = new THREE.SphereGeometry(0.028, 8, 6);
    const moteMat = new THREE.MeshBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.45 });
    for (let i = 0; i < 20; i++) {
      const m = new THREE.Mesh(moteGeo, moteMat);
      const baseX = (Math.random() - 0.5) * 9;
      const baseY = 0.4 + Math.random() * 3.4;
      const baseZ = (Math.random() - 0.5) * 6 - 1.5;
      m.position.set(baseX, baseY, baseZ);
      this.envGroup.add(m);
      this.motes.push({ mesh: m, baseX, baseY, baseZ, speed: 0.6 + Math.random() * 0.8, phase: Math.random() * 6 });
    }
  }

  bindUI() {
    this.elLobby = document.getElementById('lobby-ui');
    this.elPrev = document.getElementById('prev-fruit-btn');
    this.elNext = document.getElementById('next-fruit-btn');
    this.elStart = document.getElementById('start-game-btn');
    this.elPips = document.getElementById('roster-pips');
    this.elRosterGrid = document.getElementById('roster-grid');
    this.elToggleLoadout = document.getElementById('toggle-loadout-btn');
    this.elArsenalChips = document.getElementById('arsenal-chips');
    this.elModeFfa = document.getElementById('mode-ffa-btn');
    this.elModeSmoothie = document.getElementById('mode-smoothie-btn');
    this.elMpTabSolo = document.getElementById('mp-tab-solo');
    this.elMpTabMulti = document.getElementById('mp-tab-multi');
    this.elMpRoomBox = document.getElementById('mp-room-box');
    this.elMpNameInput = document.getElementById('mp-name-input');
    this.elMpRoomInput = document.getElementById('mp-room-input');
    this.elMpHostBtn = document.getElementById('mp-host-btn');
    this.elMpJoinBtn = document.getElementById('mp-join-btn');
    this.elMpCopyBtn = document.getElementById('mp-copy-btn');
    this.elMpLeaveBtn = document.getElementById('mp-leave-btn');
    this.elMpBotsChk = document.getElementById('mp-bots-chk');
    this.elMpStatus = document.getElementById('mp-status-text');
    this.elMpPlayersList = document.getElementById('mp-players-list');

    this.elName = document.getElementById('fruit-name');
    this.elTag = document.getElementById('fruit-tag');
    this.elWeapon = document.getElementById('fruit-weapon');
    this.elMelee = document.getElementById('fruit-melee');
    this.elPowerTitle = document.getElementById('power-title');
    this.elPowerDesc = document.getElementById('power-desc');
    this.elStatHp = document.getElementById('stat-hp');
    this.elStatSpeed = document.getElementById('stat-speed');
    this.elStatFire = document.getElementById('stat-fire');

    this.elPips.innerHTML = '';
    this.elRosterGrid.innerHTML = '';
    this.pipEls = [];
    this.rosterCardEls = [];

    this.fruits.forEach((fruit, idx) => {
      const pip = document.createElement('button');
      pip.type = 'button';
      pip.className = 'roster-pip';
      pip.textContent = fruit.emoji;
      pip.title = fruit.name;
      pip.addEventListener('click', () => this.selectFruit(idx));
      this.elPips.appendChild(pip);
      this.pipEls.push(pip);

      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'roster-card-btn';
      card.innerHTML = `<span class="roster-card-emoji">${fruit.emoji}</span><span class="roster-card-name">${fruit.name}</span>`;
      card.addEventListener('click', () => this.selectFruit(idx));
      this.elRosterGrid.appendChild(card);
      this.rosterCardEls.push(card);
    });

    this.arsenalChipEls = [];
    if (this.elArsenalChips) {
      this.elArsenalChips.innerHTML = '';
      ARSENAL_WEAPONS.forEach((weapon) => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'arsenal-chip';
        chip.dataset.arsenalId = weapon.id;
        chip.textContent = weapon.short;
        chip.title = weapon.desc;
        chip.addEventListener('click', () => {
          this.selectedArsenalId = weapon.id;
          this.syncArsenalUI();
          this.pushLobbyNetUpdate();
          this.onSelectIndex(this.selectedIndex);
        });
        this.elArsenalChips.appendChild(chip);
        this.arsenalChipEls.push(chip);
      });
    }

    const setMode = (mode) => {
      this.selectedGameMode = mode;
      this.elModeFfa?.classList.toggle('active', mode === 'ffa');
      this.elModeSmoothie?.classList.toggle('active', mode === 'smoothie');
      this.pushLobbyNetUpdate();
      this.onSelectIndex(this.selectedIndex);
    };
    this.elModeFfa?.addEventListener('click', () => setMode('ffa'));
    this.elModeSmoothie?.addEventListener('click', () => setMode('smoothie'));

    // Multiplayer Lobby Controls
    try {
      const savedName = localStorage.getItem('fruitps_player_name');
      if (this.elMpNameInput) {
        this.elMpNameInput.value = savedName || `Player${Math.floor(10 + Math.random() * 89)}`;
      }
    } catch {}

    const setMpTab = (isMulti) => {
      this.isMultiplayer = isMulti;
      this.elMpTabSolo?.classList.toggle('active', !isMulti);
      this.elMpTabMulti?.classList.toggle('active', isMulti);
      this.elMpRoomBox?.classList.toggle('hidden', !isMulti);
      this.syncStartButtonLabel();
    };
    try {
      const urlRoom = new URLSearchParams(window.location.search)
        .get('room')
        ?.toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 6);
      if (urlRoom && this.elMpRoomInput) {
        this.elMpRoomInput.value = urlRoom;
        setMpTab(true);
        if (this.elMpStatus) {
          this.elMpStatus.textContent = `Invite link detected for room ${urlRoom} — click JOIN or DROP IN!`;
        }
      }
    } catch {}
    this.elMpTabSolo?.addEventListener('click', () => {
      setMpTab(false);
      this.onSelectIndex(this.selectedIndex);
    });
    this.elMpTabMulti?.addEventListener('click', () => {
      setMpTab(true);
      this.onSelectIndex(this.selectedIndex);
    });

    this.elMpNameInput?.addEventListener('change', () => {
      try { localStorage.setItem('fruitps_player_name', this.elMpNameInput.value.trim()); } catch {}
      this.pushLobbyNetUpdate();
    });
    this.elMpBotsChk?.addEventListener('change', () => {
      this.pushLobbyNetUpdate();
    });

    const joinWithCode = async (codeOverride = null, preferHost = false) => {
      const fruit = this.fruits[this.selectedIndex];
      const code = (codeOverride || this.elMpRoomInput?.value || 'MART').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'MART';
      if (this.elMpRoomInput) this.elMpRoomInput.value = code;
      const name = this.elMpNameInput?.value?.trim() || fruit.name;
      try { localStorage.setItem('fruitps_player_name', name); } catch {}
      if (this.elMpStatus) this.elMpStatus.textContent = `Connecting to room ${code}...`;
      try {
        const joined = await mpClient.connectAndJoin({
          name,
          fruitId: fruit.id,
          arsenalId: this.selectedArsenalId,
          maxHp: fruit.maxHp,
          roomCode: code,
          gameMode: this.selectedGameMode,
          botsFill: Boolean(this.elMpBotsChk?.checked),
          preferHost,
          inMatch: false
        });
        if (this.elMpRoomInput && joined?.roomCode) {
          this.elMpRoomInput.value = joined.roomCode;
        }
      } catch (err) {
        if (this.elMpStatus) {
          this.elMpStatus.textContent = `⚠️ ${err.message} — verify room code or network`;
        }
      }
    };

    this.elMpHostBtn?.addEventListener('click', () => {
      const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      let code = '';
      for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
      joinWithCode(code, true);
    });
    this.elMpJoinBtn?.addEventListener('click', () => joinWithCode(null, false));
    this.elMpCopyBtn?.addEventListener('click', async () => {
      const code = (mpClient.roomCode || this.elMpRoomInput?.value || 'MART')
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 6);
      if (!code) return;
      const url = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(code)}`;
      let copied = false;
      try {
        await navigator.clipboard?.writeText?.(url);
        copied = true;
      } catch {}
      if (!copied) {
        try {
          const tmp = document.createElement('input');
          tmp.value = url;
          document.body.appendChild(tmp);
          tmp.select();
          document.execCommand('copy');
          document.body.removeChild(tmp);
          copied = true;
        } catch {}
      }
      if (this.elMpCopyBtn) {
        this.elMpCopyBtn.textContent = copied ? 'COPIED!' : code;
        setTimeout(() => {
          if (this.elMpCopyBtn) this.elMpCopyBtn.textContent = 'INVITE';
        }, 1800);
      }
    });
    this.elMpLeaveBtn?.addEventListener('click', () => {
      mpClient.leaveRoom();
      this.renderMpRoster({ players: [], roomCode: '', hostId: null });
    });

    mpClient.on('roster', (data) => this.renderMpRoster(data));
    mpClient.on('match_started', (data) => {
      if (!this.isMultiplayer || this.elLobby.classList.contains('hidden')) return;
      this.onStartGame({
        fruit: this.fruits[this.selectedIndex],
        arsenalId: this.selectedArsenalId,
        gameMode: data.gameMode || this.selectedGameMode,
        multiplayer: true,
        botsFill: Boolean(data.botsFill),
        joinedSpawn: null
      });
    });

    this.elPrev.addEventListener('click', () => {
      this.selectFruit((this.selectedIndex - 1 + this.fruits.length) % this.fruits.length);
    });
    this.elNext.addEventListener('click', () => {
      this.selectFruit((this.selectedIndex + 1) % this.fruits.length);
    });
    this.elStart.addEventListener('click', async () => {
      if (!this.isMultiplayer) {
        if (mpClient.inRoom()) mpClient.leaveRoom();
        this.onStartGame({
          fruit: this.fruits[this.selectedIndex],
          arsenalId: this.selectedArsenalId,
          gameMode: this.selectedGameMode,
          multiplayer: false,
          botsFill: true
        });
        return;
      }

      if (!mpClient.inRoom()) {
        await joinWithCode(null);
        if (!mpClient.inRoom()) return;
      }

      const mode = mpClient.isHost() ? this.selectedGameMode : mpClient.gameMode || this.selectedGameMode;
      const botsFill = mpClient.isHost() ? Boolean(this.elMpBotsChk?.checked) : mpClient.botsFill;
      mpClient.sendStartMatch({ gameMode: mode, botsFill });
      this.onStartGame({
        fruit: this.fruits[this.selectedIndex],
        arsenalId: this.selectedArsenalId,
        gameMode: mode,
        multiplayer: true,
        botsFill
      });
    });

    this.elToggleLoadout?.addEventListener('click', () => {
      this.previewMelee = !this.previewMelee;
      this.syncWeaponPreview();
    });

    this.container.addEventListener('pointerdown', (e) => {
      if (this.elLobby.classList.contains('hidden')) return;
      this.isDragging = true;
      this.lastPointerX = e.clientX;
    });
    window.addEventListener('pointermove', (e) => {
      if (!this.isDragging) return;
      const dx = e.clientX - this.lastPointerX;
      this.lastPointerX = e.clientX;
      this.manualYaw += dx * 0.012;
    });
    window.addEventListener('pointerup', () => {
      this.isDragging = false;
    });
  }

  syncWeaponPreview() {
    if (this.elToggleLoadout) {
      this.elToggleLoadout.textContent = this.previewMelee ? '🗡️ SHOW GUN' : '🔫 SHOW MELEE';
    }
    if (this.activeChar?.userData) {
      const { blaster, meleePreview } = this.activeChar.userData;
      if (blaster) blaster.visible = !this.previewMelee;
      if (meleePreview) meleePreview.visible = this.previewMelee;
    }
  }

  syncArsenalUI() {
    const fruit = this.fruits[this.selectedIndex];
    const weapon = ARSENAL_WEAPONS.find((w) => w.id === this.selectedArsenalId) || ARSENAL_WEAPONS[0];

    this.arsenalChipEls?.forEach((chip) => {
      chip.classList.toggle('active', chip.dataset.arsenalId === weapon.id);
    });

    if (this.elWeapon) {
      this.elWeapon.textContent = `${weapon.name} • ${weapon.magSize} Mag`;
    }

    if (this.activeChar?.userData?.bodyGroup) {
      const { bodyGroup, blaster } = this.activeChar.userData;
      if (blaster) bodyGroup.remove(blaster);
      const nextBlaster = buildArsenalWeapon(weapon.id, fruit.juiceColor, fruit.weaponType);
      nextBlaster.position.set(0.2, 1.07, 0.35);
      nextBlaster.rotation.y = 0.06;
      nextBlaster.scale.setScalar(0.95);
      nextBlaster.visible = !this.previewMelee;
      bodyGroup.add(nextBlaster);
      this.activeChar.userData.blaster = nextBlaster;
    }
  }

  pushLobbyNetUpdate() {
    if (!this.isMultiplayer || !mpClient.inRoom()) return;
    const fruit = this.fruits[this.selectedIndex];
    mpClient.sendLobbyUpdate({
      name: this.elMpNameInput?.value?.trim() || fruit.name,
      fruitId: fruit.id,
      arsenalId: this.selectedArsenalId,
      maxHp: fruit.maxHp,
      gameMode: this.selectedGameMode,
      botsFill: Boolean(this.elMpBotsChk?.checked)
    });
  }

  syncStartButtonLabel() {
    const labelEl = this.elStart?.querySelector('.start-btn-text');
    if (!labelEl) return;
    if (!this.isMultiplayer) {
      labelEl.textContent = 'START GAME';
    } else if (mpClient.inRoom()) {
      labelEl.textContent = mpClient.isHost() ? 'START ROOM MATCH' : 'DROP INTO ARENA';
    } else {
      labelEl.textContent = 'JOIN & START';
    }
  }

  renderMpRoster({ roomCode, hostId, gameMode, botsFill, players = [] } = {}) {
    this.syncStartButtonLabel();
    const inRoom = Boolean(roomCode);
    if (inRoom && this.elMpRoomInput) {
      this.elMpRoomInput.value = roomCode;
    }
    this.elMpLeaveBtn?.classList.toggle('hidden', !inRoom);
    this.elMpCopyBtn?.classList.toggle('hidden', !inRoom);

    if (this.elMpStatus) {
      const modeTag = mpClient.getTransportLabel();
      this.elMpStatus.textContent = inRoom
        ? `🟢 ROOM ${roomCode} • ${modeTag} (${players.length} in squad)`
        : 'Create or join a room code to play together.';
    }
    if (inRoom && gameMode && !mpClient.isHost()) {
      this.selectedGameMode = gameMode;
      this.elModeFfa?.classList.toggle('active', gameMode === 'ffa');
      this.elModeSmoothie?.classList.toggle('active', gameMode === 'smoothie');
      if (this.elMpBotsChk && typeof botsFill === 'boolean') this.elMpBotsChk.checked = botsFill;
    }

    if (this.elMpPlayersList) {
      this.elMpPlayersList.innerHTML = '';
      players.forEach((pl) => {
        const fruitObj = this.fruits.find((f) => f.id === pl.fruitId) || this.fruits[0];
        const row = document.createElement('div');
        row.className = 'mp-player-chip';
        const isMe = pl.id === mpClient.playerId;
        const left = document.createElement('span');
        left.textContent = `${fruitObj.emoji} ${pl.name}${isMe ? ' (YOU)' : ''}`;
        const right = document.createElement('span');
        if (pl.id === hostId) {
          right.className = 'mp-host-tag';
          right.textContent = pl.inMatch ? 'IN MATCH' : 'HOST';
        } else {
          right.textContent = pl.inMatch ? 'IN GAME' : 'READY';
        }
        row.append(left, right);
        this.elMpPlayersList.appendChild(row);
      });
    }
  }

  selectFruit(index, notify = true) {
    this.selectedIndex = index;
    const fruit = this.fruits[index];
    this.selectedArsenalId = fruit.arsenalId || 'rifle';

    if (this.activeChar) {
      this.charMount.remove(this.activeChar);
    }
    this.activeChar = this.charModels[index];
    this.charMount.add(this.activeChar);
    this.charMount.scale.setScalar(0.84);

    this.syncWeaponPreview();
    this.syncArsenalUI();
    this.pushLobbyNetUpdate();

    document.documentElement.style.setProperty('--fruit-accent', fruit.color);
    this.pedRing.material.color.set(fruit.color);
    this.pedRing.material.emissive.set(fruit.color);

    this.elTag.textContent = fruit.role;
    this.elName.textContent = fruit.name;
    if (this.elMelee) this.elMelee.textContent = `Melee: ${fruit.meleeName}`;
    this.elPowerTitle.textContent = fruit.powerName;
    this.elPowerDesc.textContent = fruit.powerDesc;
    this.elStatHp.style.width = `${fruit.stats.hp}%`;
    this.elStatSpeed.style.width = `${fruit.stats.speed}%`;
    this.elStatFire.style.width = `${fruit.stats.firepower}%`;

    this.pipEls.forEach((p, idx) => p.classList.toggle('active', idx === index));
    this.rosterCardEls.forEach((c, idx) => c.classList.toggle('active', idx === index));

    if (notify) this.onSelectIndex(index);
  }

  /**
   * Captures a transparent PNG cutout of the currently selected character for the Escape Pause showcase!
   */
  capturePortrait(renderer) {
    if (!this.activeChar) return '';
    const prevYaw = this.activeChar.rotation.y;
    const prevScale = this.charMount.scale.clone();

    this.envGroup.visible = false;
    this.scene.fog = null;
    this.charMount.scale.set(1, 1, 1);
    this.activeChar.rotation.y = -0.32;

    const prevClearColor = new THREE.Color();
    renderer.getClearColor(prevClearColor);
    const prevAlpha = renderer.getClearAlpha();

    renderer.setRenderTarget(null);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(this.scene, this.camera);
    const dataUrl = renderer.domElement.toDataURL('image/png');

    renderer.setClearColor(prevClearColor, prevAlpha);
    this.envGroup.visible = true;
    this.scene.fog = this.lobbyFog;
    this.charMount.scale.copy(prevScale);
    this.activeChar.rotation.y = prevYaw;
    return dataUrl;
  }

  setGraphicsQuality({ reflections = false, caustics = true } = {}) {
    if (this.lobbyReflector) this.lobbyReflector.visible = Boolean(reflections);
    if (this.lobbyCaustics) this.lobbyCaustics.visible = Boolean(caustics);
  }

  setVisible(visible) {
    this.elLobby.classList.toggle('hidden', !visible);
  }

  resize(width, height) {
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  update(dt, elapsed) {
    if (!this.activeChar) return;
    if (this.lobbyCaustics) {
      this.lobbyCaustics.material.uniforms.uTime.value = elapsed;
    }
    for (const m of this.motes) {
      m.mesh.position.y = m.baseY + Math.sin(elapsed * m.speed + m.phase) * 0.25;
      m.mesh.position.x = m.baseX + Math.cos(elapsed * 0.4 + m.phase) * 0.15;
    }

    this.charMount.scale.lerp(new THREE.Vector3(1, 1, 1), Math.min(1, dt * 12));
    if (!this.isDragging) {
      this.manualYaw += dt * 0.32;
    }
    this.activeChar.rotation.y = this.manualYaw;

    animateFruitCharacter(this.activeChar, elapsed, {
      isMoving: false,
      shieldActive: this.fruits[this.selectedIndex].id === 'apple' && Math.sin(elapsed * 1.4) > 0.65,
      tomatoMode: Math.sin(elapsed * 1.2) > 0 ? 'power' : 'stealth'
    });
  }
}
