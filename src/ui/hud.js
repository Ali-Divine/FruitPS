import { formatKeyCode } from '../data/controls.js';

export class GameHUD {
  constructor() {
    this.elHud = document.getElementById('game-hud');
    this.elKills = document.getElementById('hud-kills');
    this.elStreak = document.getElementById('hud-streak');
    this.elHeadshots = document.getElementById('hud-hs');
    this.elPortrait = document.getElementById('hud-portrait');
    this.elAisle = document.getElementById('hud-aisle');
    this.elKillFeed = document.getElementById('kill-feed');
    this.elModePill = document.getElementById('hud-mode-pill');
    this.elHpFill = document.getElementById('hp-bar-fill');
    this.elHpText = document.getElementById('hp-text');
    this.elPowerName = document.getElementById('hud-power-name');
    this.elPowerState = document.getElementById('hud-power-state');
    this.elPowerFill = document.getElementById('hud-power-fill');
    this.elAmmo = document.getElementById('hud-ammo');
    this.elMag = document.getElementById('hud-mag');
    this.elReloadHint = document.getElementById('hud-reload-hint');
    this.elSlotPrimary = document.getElementById('slot-pill-1');
    this.elSlotMelee = document.getElementById('slot-pill-2');
    this.elCrosshair = document.getElementById('crosshair-wrap');
    this.elHitmarker = document.getElementById('hitmarker');
    this.elDamageArc = document.getElementById('damage-arc');
    this.elChipSprint = document.getElementById('chip-sprint');
    this.elChipCrouch = document.getElementById('chip-crouch');
    this.elChipBhop = document.getElementById('chip-bhop');
    this.elStanceLabel = document.getElementById('hud-stance-label');
    this.elSpeedVal = document.getElementById('hud-speed-val');
    this.elBlind = document.getElementById('blind-overlay');
    this.elOrangeDroplets = document.getElementById('orange-droplets');
    this.elSyrupOverlay = document.getElementById('syrup-overlay');
    this.elTint = document.getElementById('power-tint-overlay');
    this.elScope = document.getElementById('scope-overlay');
    this.elScopeMeta = document.getElementById('scope-meta-label');
    this.elChipScope = document.getElementById('chip-scope');
    this.elModeBadge = document.getElementById('hud-mode-badge');
    this.elOrbs = document.getElementById('hud-orbs');
    this.elPing = document.getElementById('hud-ping');
    this.elRivalsCount = document.getElementById('hud-rivals-count');
    this.elRivalsIcon = document.getElementById('hud-rivals-icon');
    this.elScoreboard = document.getElementById('scoreboard-overlay');
    this.elSbMode = document.getElementById('sb-mode-label');
    this.elSbRoom = document.getElementById('sb-room-code');
    this.elSbRows = document.getElementById('sb-rows');
    this.elBeatRing = document.getElementById('beat-ring');
    this.elCritBadge = document.getElementById('crit-squeeze-badge');
    this.elJuiceFill = document.getElementById('hud-juice-fill');
    this.elChipGrenade = document.getElementById('chip-grenade');
    this.elGrenadeState = document.getElementById('hud-grenade-state');
    this.elBanner = document.getElementById('status-banner');
    this.elPause = document.getElementById('pause-overlay');
    this.elPauseTitle = document.getElementById('pause-title');
    this.elPauseRole = document.getElementById('pause-agent-role');
    this.elPauseName = document.getElementById('pause-agent-name');
    this.elPauseLoadout = document.getElementById('pause-agent-loadout');
    this.elPauseCharImg = document.getElementById('pause-char-img');
    this.elBulletCam = document.getElementById('bulletcam-overlay');
    this.elMinimap = document.getElementById('minimap-canvas');
    this.minimapCtx = this.elMinimap.getContext('2d');

    this._hitTimer = null;
    this._dmgTimer = null;
    this._bannerTimer = null;
    this._critTimer = null;
    this.currentWeaponShort = 'BLASTER';
    this.currentMeleeShort = 'KNIFE';
    this.reloadKeyLabel = 'R';
  }

  setVisible(visible) {
    this.elHud.classList.toggle('hidden', !visible);
  }

  setPauseVisible(visible, title = 'GAME MENU') {
    this.elPauseTitle.textContent = title;
    this.elPause.classList.toggle('hidden', !visible);
  }

  setBulletCamActive(active) {
    if (this.elBulletCam) {
      this.elBulletCam.classList.toggle('hidden', !active);
    }
  }

  setCharacterPortrait(dataUrl) {
    if (this.elPauseCharImg && dataUrl) {
      this.elPauseCharImg.src = dataUrl;
    }
  }

  updateKeybindBadges(controls) {
    this.reloadKeyLabel = formatKeyCode(controls.reload);
    document.querySelectorAll('[data-bind]').forEach((el) => {
      const key = el.getAttribute('data-bind');
      if (controls[key]) {
        el.textContent = formatKeyCode(controls[key]);
      }
    });
  }

  setCrosshairColor(hexColor) {
    if (!this.elCrosshair || !hexColor) return;
    const dot = this.elCrosshair.querySelector('.crosshair-dot');
    if (dot) dot.style.background = hexColor;
  }

  initFruit(fruit, opts = {}) {
    const weaponName = opts.weaponName || fruit.weaponName;
    const magSize = opts.magSize || fruit.magSize;
    const gameMode = opts.gameMode || 'ffa';

    this.elPortrait.textContent = fruit.emoji;
    this.elPowerName.textContent = fruit.powerName;
    this.elMag.textContent = magSize;
    this.elKills.textContent = '0';
    this.elStreak.textContent = 'STREAK 0';
    this.elHeadshots.textContent = '🎯 0 HS';
    this.elKillFeed.innerHTML = '';
    this.currentWeaponShort = weaponName.toUpperCase();
    this.currentMeleeShort = (fruit.meleeName || 'DURIAN FLAIL').toUpperCase();
    if (this.elModeBadge) {
      this.elModeBadge.textContent = gameMode === 'smoothie' ? 'SMOOTHIE KING' : 'FFA';
    }
    if (this.elOrbs) {
      this.elOrbs.classList.toggle('hidden', gameMode !== 'smoothie');
      this.elOrbs.textContent = '🧃 0 ORBS';
    }
    if (this.elPing) {
      this.elPing.classList.toggle('hidden', !opts.multiplayer);
    }
    if (this.elRivalsIcon) {
      this.elRivalsIcon.textContent = opts.multiplayer ? '🌐' : '🤖';
    }
    this.setScoreboardVisible(false);
    if (this.elPauseRole) this.elPauseRole.textContent = fruit.role;
    if (this.elPauseName) this.elPauseName.textContent = `${fruit.emoji} ${fruit.name}`;
    if (this.elPauseLoadout) this.elPauseLoadout.textContent = `${weaponName} • ${fruit.meleeName}`;
    this.elBlind.classList.add('hidden');
    this.elOrangeDroplets?.classList.add('hidden');
    this.elSyrupOverlay?.classList.add('hidden');
    this.elScope?.classList.add('hidden');
    this.elCritBadge?.classList.add('hidden');
    if (this.elJuiceFill) this.elJuiceFill.style.width = '0%';
    this.elTint.classList.add('hidden');
    this.elModePill.classList.add('hidden');
    this.setBulletCamActive(false);
  }

  updateVitals({
    hp,
    maxHp,
    ammo,
    magSize,
    reloading,
    weaponSlot,
    kills,
    smoothieScore = 0,
    carriedOrbs = 0,
    gameMode = 'ffa',
    multiplayer = false,
    pingMs = 0,
    rivalCount = 6,
    juiceMeter = 0,
    grenadeCooldown = 0,
    mangoSyrup = false,
    orangeDroplets = false,
    scoped = false,
    scopeZoomLabel = '2.4x OPTIC',
    headshots,
    killStreak,
    aisle,
    cooldownRemaining,
    cooldownTotal,
    activeLabel,
    blinded,
    tintColor,
    appleFlex,
    abilityStatusText,
    sprinting,
    crouching,
    sliding,
    bhopChain,
    horizSpeed
  }) {
    const hpPct = Math.max(0, Math.min(100, (hp / maxHp) * 100));
    this.elHpFill.style.width = `${hpPct}%`;
    this.elHpFill.style.background =
      hpPct > 50
        ? 'linear-gradient(90deg, #22c55e, #84cc16)'
        : hpPct > 25
          ? 'linear-gradient(90deg, #f59e0b, #fbbf24)'
          : 'linear-gradient(90deg, #ef4444, #f87171)';
    this.elHpText.textContent = `${Math.ceil(hp)}`;

    const isMelee = weaponSlot === 'melee';
    this.elSlotPrimary?.classList.toggle('active', !isMelee);
    this.elSlotMelee?.classList.toggle('active', isMelee);

    if (isMelee) {
      this.elAmmo.textContent = '⚔';
      this.elMag.textContent = '∞';
      this.elReloadHint.textContent = `${this.currentMeleeShort} • LMB SLASH / RMB STAB`;
    } else {
      this.elAmmo.textContent = reloading ? '...' : ammo;
      this.elMag.textContent = magSize;
      this.elReloadHint.textContent = reloading
        ? 'RELOADING...'
        : `${this.currentWeaponShort} • ${this.reloadKeyLabel} RELOAD`;
    }

    this.elKills.textContent = gameMode === 'smoothie' ? String(smoothieScore) : String(kills);
    this.elHeadshots.textContent = `🎯 ${headshots} HS`;
    this.elStreak.textContent = bhopChain > 1 ? `BHOP x${bhopChain}` : `STREAK ${killStreak}`;
    this.elAisle.textContent = aisle;

    if (this.elOrbs && gameMode === 'smoothie') {
      this.elOrbs.textContent = carriedOrbs > 0 ? `🧃 ${carriedOrbs} -> BLENDER` : '🧃 0 ORBS';
    }
    if (this.elPing && multiplayer) {
      this.elPing.classList.remove('hidden');
      this.elPing.textContent = `🌐 ${pingMs}ms`;
    }
    if (this.elRivalsCount) {
      this.elRivalsCount.textContent = String(rivalCount);
    }
    if (this.elJuiceFill) {
      this.elJuiceFill.style.width = `${Math.round(Math.max(0, Math.min(1, juiceMeter)) * 100)}%`;
    }
    if (this.elGrenadeState && this.elChipGrenade) {
      const gReady = grenadeCooldown <= 0.05;
      this.elChipGrenade.classList.toggle('active', gReady);
      this.elGrenadeState.textContent = gReady ? 'ARILS' : `${grenadeCooldown.toFixed(1)}s`;
    }

    this.elChipSprint.classList.toggle('active', Boolean(sprinting));
    this.elChipCrouch.classList.toggle('active', Boolean(crouching || sliding));
    this.elChipScope?.classList.toggle('active', Boolean(scoped));
    this.elStanceLabel.textContent = sliding ? 'SLIDE!' : crouching ? 'CROUCH' : 'CROUCH';
    this.elChipBhop.classList.toggle('active', bhopChain >= 1);
    this.elSpeedVal.textContent = `${horizSpeed.toFixed(1)} m/s`;

    if (abilityStatusText) {
      this.elPowerState.textContent = abilityStatusText;
      this.elPowerState.style.color = '#86efac';
      this.elPowerFill.style.width = '100%';
      this.elPowerFill.style.background = '#4ade80';
    } else if (cooldownRemaining <= 0.05) {
      this.elPowerState.textContent = 'READY';
      this.elPowerState.style.color = '#38e8ff';
      this.elPowerFill.style.width = '100%';
      this.elPowerFill.style.background = '#38e8ff';
    } else {
      this.elPowerState.textContent = `${cooldownRemaining.toFixed(1)}s`;
      this.elPowerState.style.color = '#ffde1a';
      const pct = Math.max(0, Math.min(100, (1 - cooldownRemaining / cooldownTotal) * 100));
      this.elPowerFill.style.width = `${pct}%`;
      this.elPowerFill.style.background = '#ffde1a';
    }

    if (activeLabel) {
      this.elModePill.textContent = activeLabel;
      this.elModePill.classList.remove('hidden');
    } else {
      this.elModePill.classList.add('hidden');
    }

    this.elBlind.classList.toggle('hidden', !blinded);
    this.elOrangeDroplets?.classList.toggle('hidden', !orangeDroplets);
    this.elSyrupOverlay?.classList.toggle('hidden', !mangoSyrup);
    if (this.elScope) {
      this.elScope.classList.toggle('hidden', !scoped);
      if (this.elScopeMeta && scopeZoomLabel) {
        this.elScopeMeta.textContent = `${scopeZoomLabel} • PINPOINT`;
      }
    }
    if (this.elCrosshair) {
      this.elCrosshair.style.opacity = scoped ? '0' : '1';
    }
    this.elTint.classList.toggle('apple-flex-border', Boolean(appleFlex));
    if (tintColor) {
      if (!appleFlex) {
        this.elTint.style.boxShadow = `inset 0 0 120px ${tintColor}`;
      } else {
        this.elTint.style.boxShadow = '';
      }
      this.elTint.classList.remove('hidden');
    } else {
      this.elTint.classList.add('hidden');
    }
  }

  updateBeatRing(pulse, onBeat) {
    if (!this.elBeatRing) return;
    const scale = 0.88 + pulse * 0.44;
    this.elBeatRing.style.transform = `translate(-50%, -50%) scale(${scale.toFixed(3)})`;
    this.elBeatRing.classList.toggle('on-beat', Boolean(onBeat));
  }

  flashCritSqueeze() {
    if (!this.elCritBadge) return;
    this.elCritBadge.classList.remove('hidden');
    clearTimeout(this._critTimer);
    this._critTimer = setTimeout(() => {
      this.elCritBadge.classList.add('hidden');
    }, 520);
  }

  flashHitmarker(isHeadshot = false) {
    this.elHitmarker.classList.toggle('crit', isHeadshot);
    this.elHitmarker.classList.add('show');
    clearTimeout(this._hitTimer);
    this._hitTimer = setTimeout(() => {
      this.elHitmarker.classList.remove('show');
      this.elHitmarker.classList.remove('crit');
    }, isHeadshot ? 190 : 110);
  }

  flashDamageArc() {
    if (!this.elDamageArc) return;
    this.elDamageArc.classList.add('show');
    clearTimeout(this._dmgTimer);
    this._dmgTimer = setTimeout(() => {
      this.elDamageArc.classList.remove('show');
    }, 340);
  }

  setCrosshairSpread(spreadPx) {
    if (this.elCrosshair) {
      this.elCrosshair.style.setProperty('--cross-gap', `${spreadPx.toFixed(1)}px`);
    }
  }

  showBanner(text, duration = 2200) {
    this.elBanner.textContent = text;
    this.elBanner.classList.remove('hidden');
    clearTimeout(this._bannerTimer);
    this._bannerTimer = setTimeout(() => {
      this.elBanner.classList.add('hidden');
    }, duration);
  }

  pushFeed(text) {
    const item = document.createElement('div');
    item.className = 'kill-feed-item';
    item.textContent = text;
    this.elKillFeed.prepend(item);
    while (this.elKillFeed.children.length > 4) {
      this.elKillFeed.lastElementChild.remove();
    }
    setTimeout(() => {
      item.remove();
    }, 3800);
  }

  setScoreboardVisible(visible) {
    this.elScoreboard?.classList.toggle('hidden', !visible);
  }

  renderScoreboard({ roomCode = 'SOLO', gameMode = 'ffa', rows = [] } = {}) {
    if (!this.elSbRows) return;
    if (this.elSbRoom) this.elSbRoom.textContent = roomCode ? `ROOM ${roomCode}` : 'SOLO';
    if (this.elSbMode) {
      this.elSbMode.textContent = gameMode === 'smoothie' ? 'SMOOTHIE KING • FIRST TO BLEND' : 'FREE-FOR-ALL ARENA';
    }
    this.elSbRows.innerHTML = '';
    const sorted = [...rows].sort((a, b) => (b.score - a.score) || (b.kills - a.kills));
    for (const r of sorted) {
      const div = document.createElement('div');
      div.className = `sb-row${r.isMe ? ' is-me' : ''}`;
      const cells = [
        `${r.emoji} ${r.name}${r.isBot ? ' [BOT]' : ''}`,
        String(r.kills),
        String(r.deaths),
        String(r.score),
        r.isBot ? 'AI' : `${r.ping ?? 0}ms`
      ];
      cells.forEach((txt) => {
        const sp = document.createElement('span');
        sp.textContent = txt;
        div.appendChild(sp);
      });
      this.elSbRows.appendChild(div);
    }
  }

  drawMinimap(playerPos, playerYaw, bots, bounds, juiceOrbs = [], remotePlayers = []) {
    const ctx = this.minimapCtx;
    const w = this.elMinimap.width;
    const h = this.elMinimap.height;
    ctx.clearRect(0, 0, w, h);

    ctx.save();
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, w / 2 - 2, 0, Math.PI * 2);
    ctx.clip();

    const toX = (wx) => ((wx - bounds.minX) / (bounds.maxX - bounds.minX)) * (w - 18) + 9;
    const toY = (wz) => ((wz - bounds.minZ) / (bounds.maxZ - bounds.minZ)) * (h - 18) + 9;

    ctx.fillStyle = 'rgba(34, 197, 94, 0.24)';
    ctx.fillRect(9, toY(18.5), w - 18, toY(bounds.maxZ) - toY(18.5));

    // Central Blender Pit ring
    ctx.strokeStyle = 'rgba(56, 232, 255, 0.85)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(toX(0), toY(0), 7, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = 'rgba(148, 163, 184, 0.45)';
    for (const ax of [-18, -6, 6, 18]) {
      ctx.fillRect(toX(ax - 1.2), toY(3.9), toX(ax + 1.2) - toX(ax - 1.2), toY(13.1) - toY(3.9));
      ctx.fillRect(toX(ax - 1.2), toY(-13.1), toX(ax + 1.2) - toX(ax - 1.2), toY(-3.9) - toY(-13.1));
    }

    for (const orb of juiceOrbs) {
      ctx.fillStyle = orb.cssColor || '#facc15';
      ctx.beginPath();
      ctx.arc(toX(orb.x), toY(orb.z), 3, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const rp of remotePlayers) {
      if (!rp.alive) continue;
      if (rp.fruit.id === 'tomato' && rp.tomatoMode === 'stealth') continue;
      ctx.fillStyle = '#ff4655';
      ctx.beginPath();
      ctx.arc(toX(rp.pos.x), toY(rp.pos.z), 4.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    for (const bot of bots) {
      if (!bot.alive) continue;
      if (bot.fruit.id === 'tomato' && bot.tomatoMode === 'stealth') continue;
      ctx.fillStyle = bot.fruit.color;
      ctx.beginPath();
      ctx.arc(toX(bot.pos.x), toY(bot.pos.z), 4, 0, Math.PI * 2);
      ctx.fill();
    }

    const px = toX(playerPos.x);
    const py = toY(playerPos.z);
    ctx.translate(px, py);
    ctx.rotate(-playerYaw);
    ctx.fillStyle = '#38e8ff';
    ctx.beginPath();
    ctx.moveTo(0, -6.5);
    ctx.lineTo(5, 5);
    ctx.lineTo(0, 2);
    ctx.lineTo(-5, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
