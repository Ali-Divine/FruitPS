import crypto from 'node:crypto';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

function encodeWsFrame(opcode, payloadBuf) {
  const len = payloadBuf.length;
  let header;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payloadBuf]);
}

function sendJson(client, obj) {
  if (!client || client.closed || client.socket.destroyed || !client.socket.writable) return;
  try {
    const buf = Buffer.from(JSON.stringify(obj), 'utf8');
    client.socket.write(encodeWsFrame(0x1, buf));
  } catch {
    // Ignore transient closed socket writes
  }
}

function sanitizeRoomCode(raw) {
  const cleaned = String(raw || 'MART').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  return cleaned || 'MART';
}

function sanitizeName(raw, fallbackFruit) {
  const s = String(raw || '').trim().slice(0, 18);
  return s || fallbackFruit || 'FruitPlayer';
}

const SPAWN_POSITIONS = [
  { x: 0, z: 29.5, yaw: 0 },
  { x: -12, z: -28, yaw: Math.PI },
  { x: 12, z: -28, yaw: Math.PI },
  { x: -24, z: 6, yaw: -Math.PI / 2 },
  { x: 24, z: 6, yaw: Math.PI / 2 },
  { x: -24, z: -12, yaw: -Math.PI / 2 },
  { x: 24, z: -12, yaw: Math.PI / 2 },
  { x: 0, z: 16, yaw: 0 }
];

export function attachMultiplayerRelay(httpServer, { path = '/fruitps-ws' } = {}) {
  if (!httpServer || httpServer.__fruitpsRelayAttached) return null;
  httpServer.__fruitpsRelayAttached = true;

  const rooms = new Map();
  let nextPlayerNum = 1;

  function getOrCreateRoom(code, creatorDefaults = {}) {
    const roomCode = sanitizeRoomCode(code);
    let room = rooms.get(roomCode);
    if (!room) {
      room = {
        code: roomCode,
        hostId: null,
        gameMode: creatorDefaults.gameMode === 'smoothie' ? 'smoothie' : 'ffa',
        botsFill: Boolean(creatorDefaults.botsFill),
        started: false,
        peers: new Map()
      };
      rooms.set(roomCode, room);
    }
    return room;
  }

  function serializePlayer(p) {
    return {
      id: p.id,
      name: p.name,
      fruitId: p.fruitId,
      arsenalId: p.arsenalId,
      inMatch: p.inMatch,
      kills: p.kills,
      deaths: p.deaths,
      score: p.score,
      hp: p.hp,
      maxHp: p.maxHp,
      alive: p.alive,
      ping: p.ping
    };
  }

  function broadcastRoom(room, payload, excludeId = null) {
    for (const peer of room.peers.values()) {
      if (peer.id !== excludeId) {
        sendJson(peer, payload);
      }
    }
  }

  function broadcastRoster(room) {
    const list = Array.from(room.peers.values()).map(serializePlayer);
    broadcastRoom(room, {
      type: 'room_update',
      roomCode: room.code,
      hostId: room.hostId,
      gameMode: room.gameMode,
      botsFill: room.botsFill,
      started: room.started,
      players: list
    });
  }

  function removePeerFromRoom(client) {
    const room = client.room;
    if (!room) return;
    room.peers.delete(client.id);
    client.room = null;

    if (room.peers.size === 0) {
      rooms.delete(room.code);
      return;
    }

    if (room.hostId === client.id) {
      const nextHost = room.peers.values().next().value;
      room.hostId = nextHost ? nextHost.id : null;
    }
    broadcastRoom(room, { type: 'peer_left', id: client.id, name: client.name });
    broadcastRoster(room);
  }

  function handleMessage(client, msg) {
    if (!msg || typeof msg.type !== 'string') return;

    switch (msg.type) {
      case 'ping': {
        client.ping = Math.max(0, Math.min(999, Number(msg.rtt) || client.ping || 0));
        sendJson(client, { type: 'pong', t: msg.t });
        break;
      }

      case 'join_room': {
        if (client.room) removePeerFromRoom(client);
        const room = getOrCreateRoom(msg.roomCode, {
          gameMode: msg.gameMode,
          botsFill: msg.botsFill
        });

        client.name = sanitizeName(msg.name, `Fruit#${nextPlayerNum}`);
        client.fruitId = String(msg.fruitId || 'banana');
        client.arsenalId = String(msg.arsenalId || 'rifle');
        client.inMatch = Boolean(msg.inMatch);
        client.kills = 0;
        client.deaths = 0;
        client.score = 0;
        client.maxHp = Math.max(50, Number(msg.maxHp) || 100);
        client.hp = client.maxHp;
        client.alive = true;
        client.invulnUntil = 0;
        client.megaGrapesUntil = 0;
        client.spawnCursor = room.peers.size;

        if (!room.hostId) {
          room.hostId = client.id;
          if (msg.gameMode) room.gameMode = msg.gameMode === 'smoothie' ? 'smoothie' : 'ffa';
          if (typeof msg.botsFill === 'boolean') room.botsFill = msg.botsFill;
        }

        room.peers.set(client.id, client);
        client.room = room;

        const spawn = SPAWN_POSITIONS[client.spawnCursor % SPAWN_POSITIONS.length];
        sendJson(client, {
          type: 'joined',
          playerId: client.id,
          roomCode: room.code,
          hostId: room.hostId,
          gameMode: room.gameMode,
          botsFill: room.botsFill,
          started: room.started,
          spawn,
          players: Array.from(room.peers.values()).map(serializePlayer)
        });
        broadcastRoster(room);
        break;
      }

      case 'leave_room': {
        removePeerFromRoom(client);
        sendJson(client, { type: 'left_room' });
        break;
      }

      case 'lobby_update': {
        const room = client.room;
        if (!room) break;
        if (msg.name) client.name = sanitizeName(msg.name, client.name);
        if (msg.fruitId) client.fruitId = String(msg.fruitId);
        if (msg.arsenalId) client.arsenalId = String(msg.arsenalId);
        if (msg.maxHp) {
          client.maxHp = Math.max(50, Number(msg.maxHp) || 100);
          client.hp = client.maxHp;
        }
        if (typeof msg.inMatch === 'boolean') {
          client.inMatch = msg.inMatch;
          if (client.inMatch) {
            client.hp = client.maxHp;
            client.alive = true;
          }
        }
        if (room.hostId === client.id) {
          if (msg.gameMode) room.gameMode = msg.gameMode === 'smoothie' ? 'smoothie' : 'ffa';
          if (typeof msg.botsFill === 'boolean') room.botsFill = msg.botsFill;
        }
        broadcastRoster(room);
        break;
      }

      case 'start_match': {
        const room = client.room;
        if (!room) break;
        if (room.hostId === client.id) {
          if (msg.gameMode) room.gameMode = msg.gameMode === 'smoothie' ? 'smoothie' : 'ffa';
          if (typeof msg.botsFill === 'boolean') room.botsFill = msg.botsFill;
          room.started = true;
          broadcastRoom(room, {
            type: 'match_started',
            gameMode: room.gameMode,
            botsFill: room.botsFill
          });
        }
        client.inMatch = true;
        client.hp = client.maxHp;
        client.alive = true;
        broadcastRoster(room);
        break;
      }

      case 'state': {
        const room = client.room;
        if (!room || !client.inMatch) break;
        const now = Date.now();
        if (msg.invuln) client.invulnUntil = now + 220;
        if (msg.megaGrapes) client.megaGrapesUntil = now + 220;
        if (typeof msg.hp === 'number') client.hp = msg.hp;
        if (typeof msg.alive === 'boolean') client.alive = msg.alive;

        broadcastRoom(
          room,
          {
            type: 'peer_state',
            id: client.id,
            name: client.name,
            fruitId: msg.fruitId || client.fruitId,
            arsenalId: msg.arsenalId || client.arsenalId,
            x: msg.x,
            y: msg.y,
            feetY: msg.feetY,
            z: msg.z,
            yaw: msg.yaw,
            pitch: msg.pitch,
            weaponSlot: msg.weaponSlot,
            crouching: Boolean(msg.crouching),
            sprinting: Boolean(msg.sprinting),
            sliding: Boolean(msg.sliding),
            isMoving: Boolean(msg.isMoving),
            bikeActive: Boolean(msg.bikeActive),
            invuln: Boolean(msg.invuln),
            megaGrapes: Boolean(msg.megaGrapes),
            grapeArmorPips: msg.grapeArmorPips ?? 8,
            tomatoMode: msg.tomatoMode || 'power',
            hp: client.hp,
            maxHp: client.maxHp,
            alive: client.alive,
            carriedOrbs: msg.carriedOrbs || 0
          },
          client.id
        );
        break;
      }

      case 'shoot': {
        const room = client.room;
        if (!room) break;
        broadcastRoom(
          room,
          {
            type: 'peer_shoot',
            id: client.id,
            arsenalId: msg.arsenalId,
            origin: msg.origin,
            dir: msg.dir,
            speed: msg.speed,
            color: msg.color,
            kind: msg.kind,
            gravity: msg.gravity || 0,
            bounces: msg.bounces || 0,
            life: msg.life || 2.0,
            radius: msg.radius || 0.13,
            isCritSqueeze: Boolean(msg.isCritSqueeze)
          },
          client.id
        );
        break;
      }

      case 'power': {
        const room = client.room;
        if (!room) break;
        const now = Date.now();
        if (msg.kind === 'apple') client.invulnUntil = now + 2000;
        if (msg.kind === 'grapes') client.megaGrapesUntil = now + 4000;
        broadcastRoom(
          room,
          {
            type: 'peer_power',
            id: client.id,
            fruitId: client.fruitId,
            kind: msg.kind,
            pos: msg.pos,
            dir: msg.dir,
            vel: msg.vel,
            extra: msg.extra
          },
          client.id
        );
        break;
      }

      case 'hit': {
        const room = client.room;
        if (!room) break;
        const target = room.peers.get(msg.targetId);
        if (!target || !target.alive || !target.inMatch) break;

        const now = Date.now();
        if (target.invulnUntil > now) {
          sendJson(client, { type: 'hit_blocked', targetId: target.id });
          break;
        }

        let dmg = Math.max(1, Math.min(250, Number(msg.damage) || 15));
        if (msg.isHeadshot) dmg = Math.round(dmg * 1.6);
        if (target.megaGrapesUntil > now) dmg = Math.round(dmg * 0.45);

        target.hp -= dmg;
        let killed = false;
        if (target.hp <= 0) {
          target.hp = 0;
          target.alive = false;
          killed = true;
          target.deaths += 1;
          client.kills += 1;
          if (room.gameMode !== 'smoothie') {
            client.score += 1;
          }
          client.hp = Math.min(client.maxHp, client.hp + 15);
          target.respawnTimer && clearTimeout(target.respawnTimer);
          const spawnIdx = Math.floor(Math.random() * SPAWN_POSITIONS.length);
          target.respawnTimer = setTimeout(() => {
            if (target.closed || target.room !== room) return;
            target.hp = target.maxHp;
            target.alive = true;
            const sp = SPAWN_POSITIONS[spawnIdx];
            broadcastRoom(room, {
              type: 'peer_respawn',
              id: target.id,
              hp: target.hp,
              spawn: sp
            });
            broadcastRoster(room);
          }, 3000);
        }

        broadcastRoom(room, {
          type: 'damaged',
          targetId: target.id,
          attackerId: client.id,
          attackerName: client.name,
          attackerFruitId: client.fruitId,
          targetName: target.name,
          targetFruitId: target.fruitId,
          damage: dmg,
          newHp: target.hp,
          isHeadshot: Boolean(msg.isHeadshot),
          sourceLabel: msg.sourceLabel || '',
          orangeCitrus: Boolean(msg.orangeCitrus),
          killed
        });

        if (killed) {
          broadcastRoster(room);
        }
        break;
      }

      case 'bank_orbs': {
        const room = client.room;
        if (!room || room.gameMode !== 'smoothie') break;
        const count = Math.max(1, Math.min(20, Number(msg.count) || 1));
        const pts = count * 100;
        client.score += pts;
        broadcastRoom(room, {
          type: 'orbs_banked',
          id: client.id,
          name: client.name,
          fruitId: client.fruitId,
          count,
          pts
        });
        broadcastRoster(room);
        break;
      }

      case 'self_respawn': {
        const room = client.room;
        if (!room) break;
        client.hp = client.maxHp;
        client.alive = true;
        if (msg.killedByEnvironment) {
          client.deaths += 1;
        }
        broadcastRoster(room);
        break;
      }
    }
  }

  httpServer.on('upgrade', (req, socket) => {
    let url;
    try {
      url = new URL(req.url || '/', 'http://localhost');
    } catch {
      return;
    }
    if (!url.pathname.endsWith(path)) return;

    const key = req.headers['sec-websocket-key'];
    if (!key) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }

    const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n` +
      '\r\n'
    );
    socket.setNoDelay(true);

    const client = {
      id: `p${nextPlayerNum++}`,
      socket,
      room: null,
      name: `FruitPlayer`,
      fruitId: 'banana',
      arsenalId: 'rifle',
      inMatch: false,
      kills: 0,
      deaths: 0,
      score: 0,
      hp: 100,
      maxHp: 100,
      alive: true,
      ping: 0,
      closed: false,
      invulnUntil: 0,
      megaGrapesUntil: 0
    };

    let recvBuf = Buffer.alloc(0);
    let fragOpcode = 0;
    let fragChunks = [];

    const cleanup = () => {
      if (client.closed) return;
      client.closed = true;
      clearTimeout(client.respawnTimer);
      removePeerFromRoom(client);
    };

    socket.on('data', (chunk) => {
      recvBuf = Buffer.concat([recvBuf, chunk]);

      while (recvBuf.length >= 2) {
        const b0 = recvBuf[0];
        const b1 = recvBuf[1];
        const fin = (b0 & 0x80) !== 0;
        const opcode = b0 & 0x0f;
        const masked = (b1 & 0x80) !== 0;
        let payloadLen = b1 & 0x7f;
        let offset = 2;

        if (payloadLen === 126) {
          if (recvBuf.length < 4) return;
          payloadLen = recvBuf.readUInt16BE(2);
          offset = 4;
        } else if (payloadLen === 127) {
          if (recvBuf.length < 10) return;
          payloadLen = Number(recvBuf.readBigUInt64BE(2));
          offset = 10;
        }

        const totalLen = offset + (masked ? 4 : 0) + payloadLen;
        if (recvBuf.length < totalLen) return;

        let payload = Buffer.allocUnsafe(payloadLen);
        if (masked) {
          const mask = recvBuf.subarray(offset, offset + 4);
          const bodyStart = offset + 4;
          for (let i = 0; i < payloadLen; i++) {
            payload[i] = recvBuf[bodyStart + i] ^ mask[i & 3];
          }
        } else {
          recvBuf.copy(payload, 0, offset, offset + payloadLen);
        }

        recvBuf = recvBuf.subarray(totalLen);

        if (opcode === 0x8) {
          // Close frame
          try {
            socket.write(encodeWsFrame(0x8, Buffer.alloc(0)));
          } catch {}
          socket.end();
          cleanup();
          return;
        }
        if (opcode === 0x9) {
          // Ping -> Pong
          try {
            socket.write(encodeWsFrame(0xA, payload));
          } catch {}
          continue;
        }
        if (opcode === 0xA) continue; // Pong

        if (opcode === 0x0) {
          fragChunks.push(payload);
        } else {
          fragOpcode = opcode;
          fragChunks = [payload];
        }

        if (fin && fragOpcode === 0x1) {
          const text = Buffer.concat(fragChunks).toString('utf8');
          fragChunks = [];
          try {
            handleMessage(client, JSON.parse(text));
          } catch {
            // Ignore malformed JSON frames
          }
        }
      }
    });

    socket.on('close', cleanup);
    socket.on('end', cleanup);
    socket.on('error', cleanup);
  });

  return { rooms };
}
