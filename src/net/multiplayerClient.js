export class MultiplayerClient {
  constructor() {
    this.ws = null;
    this.status = 'offline'; // 'offline' | 'connecting' | 'connected'
    this.playerId = null;
    this.roomCode = '';
    this.hostId = null;
    this.gameMode = 'ffa';
    this.botsFill = false;
    this.started = false;
    this.players = [];
    this.pingMs = 0;
    this._pingTimer = null;
    this._listeners = new Map();
  }

  on(event, fn) {
    if (!this._listeners.has(event)) this._listeners.set(event, new Set());
    this._listeners.get(event).add(fn);
    return () => this.off(event, fn);
  }

  off(event, fn) {
    this._listeners.get(event)?.delete(fn);
  }

  emit(event, data) {
    const set = this._listeners.get(event);
    if (!set) return;
    for (const fn of set) {
      try {
        fn(data);
      } catch (err) {
        console.error(`Multiplayer listener error on ${event}:`, err);
      }
    }
  }

  isConnected() {
    return this.status === 'connected' && this.ws && this.ws.readyState === WebSocket.OPEN;
  }

  isHost() {
    return Boolean(this.playerId && this.hostId === this.playerId);
  }

  inRoom() {
    return this.isConnected() && Boolean(this.roomCode);
  }

  getDefaultWsUrl() {
    if (typeof window === 'undefined' || !window.location?.host) {
      return 'ws://localhost:5173/fruitps-ws';
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/fruitps-ws`;
  }

  connectAndJoin(joinOpts = {}) {
    const url = joinOpts.wsUrl || this.getDefaultWsUrl();

    const waitForJoined = (socketCheck = null) =>
      new Promise((res, rej) => {
        const timer = setTimeout(() => {
          this.off('joined', onJoined);
          rej(new Error('Timed out waiting for room join confirmation'));
        }, 5000);
        const onJoined = (msg) => {
          if (socketCheck && this.ws !== socketCheck) return;
          clearTimeout(timer);
          this.off('joined', onJoined);
          res(msg);
        };
        this.on('joined', onJoined);
      });

    if (this.isConnected()) {
      const p = waitForJoined(this.ws);
      this.send({ type: 'join_room', ...joinOpts });
      return p;
    }

    this.disconnect({ silent: true });
    this.status = 'connecting';
    this.emit('status', { status: this.status });

    return new Promise((resolve, reject) => {
      let settled = false;
      let socket;
      try {
        const WS = globalThis.WebSocket;
        if (!WS) throw new Error('WebSocket unsupported in this environment');
        socket = new WS(url);
      } catch (err) {
        this.status = 'offline';
        this.emit('status', { status: 'offline', error: err.message });
        reject(err);
        return;
      }

      this.ws = socket;
      const joinedWaiter = waitForJoined(socket);
      joinedWaiter.then(
        (joinedMsg) => {
          if (!settled) {
            settled = true;
            resolve(joinedMsg);
          }
        },
        (err) => {
          if (!settled) {
            settled = true;
            reject(err);
          }
        }
      );

      socket.addEventListener('open', () => {
        if (this.ws !== socket) return;
        this.status = 'connected';
        this.emit('status', { status: 'connected' });
        this._startHeartbeat();
        this.send({ type: 'join_room', ...joinOpts });
      });

      socket.addEventListener('message', (ev) => {
        if (this.ws !== socket) return;
        let msg;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        this._handleServerMessage(msg);
      });

      socket.addEventListener('close', () => {
        if (this.ws !== socket) return;
        this._stopHeartbeat();
        this.status = 'offline';
        this.playerId = null;
        this.roomCode = '';
        this.hostId = null;
        this.players = [];
        this.started = false;
        this.emit('status', { status: 'offline' });
        this.emit('roster', { players: [], hostId: null, roomCode: '' });
        this.emit('disconnected', {});
        if (!settled) {
          settled = true;
          reject(new Error('Connection closed before joining room'));
        }
      });

      socket.addEventListener('error', () => {
        if (!settled) {
          settled = true;
          reject(new Error('Could not reach FruitPS multiplayer server'));
        }
      });
    });
  }

  _startHeartbeat() {
    this._stopHeartbeat();
    this._pingTimer = setInterval(() => {
      if (this.isConnected()) {
        this.send({ type: 'ping', t: Date.now(), rtt: this.pingMs });
      }
    }, 2000);
  }

  _stopHeartbeat() {
    clearInterval(this._pingTimer);
    this._pingTimer = null;
  }

  _handleServerMessage(msg) {
    if (!msg || !msg.type) return;

    switch (msg.type) {
      case 'pong': {
        if (typeof msg.t === 'number') {
          this.pingMs = Math.max(1, Math.round(Date.now() - msg.t));
          this.emit('ping', this.pingMs);
        }
        break;
      }
      case 'joined': {
        this.playerId = msg.playerId;
        this.roomCode = msg.roomCode;
        this.hostId = msg.hostId;
        this.gameMode = msg.gameMode || 'ffa';
        this.botsFill = Boolean(msg.botsFill);
        this.started = Boolean(msg.started);
        this.players = msg.players || [];
        this.emit('joined', msg);
        this.emit('roster', {
          roomCode: this.roomCode,
          hostId: this.hostId,
          gameMode: this.gameMode,
          botsFill: this.botsFill,
          started: this.started,
          players: this.players
        });
        break;
      }
      case 'room_update': {
        this.hostId = msg.hostId;
        this.gameMode = msg.gameMode || this.gameMode;
        if (typeof msg.botsFill === 'boolean') this.botsFill = msg.botsFill;
        this.started = Boolean(msg.started);
        this.players = msg.players || [];
        this.emit('roster', msg);
        break;
      }
      case 'left_room': {
        this.roomCode = '';
        this.hostId = null;
        this.players = [];
        this.started = false;
        this.emit('roster', { roomCode: '', hostId: null, players: [] });
        break;
      }
      default: {
        this.emit(msg.type, msg);
        break;
      }
    }
  }

  send(obj) {
    if (!this.isConnected()) return false;
    try {
      this.ws.send(JSON.stringify(obj));
      return true;
    } catch {
      return false;
    }
  }

  leaveRoom() {
    if (this.inRoom()) {
      this.send({ type: 'leave_room' });
    }
    this.roomCode = '';
    this.hostId = null;
    this.players = [];
    this.started = false;
    this.emit('roster', { roomCode: '', hostId: null, players: [] });
  }

  disconnect({ silent = false } = {}) {
    this._stopHeartbeat();
    const prev = this.ws;
    this.ws = null;
    if (prev) {
      try { prev.close(); } catch {}
    }
    this.status = 'offline';
    this.playerId = null;
    this.roomCode = '';
    this.hostId = null;
    this.players = [];
    this.started = false;
    if (!silent) {
      this.emit('status', { status: 'offline' });
    }
  }

  sendLobbyUpdate(data) {
    this.send({ type: 'lobby_update', ...data });
  }

  sendStartMatch(data) {
    this.send({ type: 'start_match', ...data });
  }

  sendState(state) {
    this.send({ type: 'state', ...state });
  }

  sendShoot(shot) {
    this.send({ type: 'shoot', ...shot });
  }

  sendPower(power) {
    this.send({ type: 'power', ...power });
  }

  sendHit(hit) {
    this.send({ type: 'hit', ...hit });
  }

  sendBankOrbs(count) {
    this.send({ type: 'bank_orbs', count });
  }

  sendSelfRespawn(killedByEnvironment = false) {
    this.send({ type: 'self_respawn', killedByEnvironment });
  }
}

export const mpClient = new MultiplayerClient();
