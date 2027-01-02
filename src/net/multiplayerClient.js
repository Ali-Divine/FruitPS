import { createRoomManager, sanitizeRoomCode } from './roomEngine.js';

const PEER_HOST_PREFIX = 'fruitps-v1-room-';
const P2P_ICE_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:global.stun.twilio.com:3478' }
  ]
};

export class MultiplayerClient {
  constructor() {
    this.ws = null;
    this.peer = null;
    this.p2pConn = null;
    this._p2pManager = null;
    this._hostClient = null;
    this._p2pGuestClients = new Set();

    this.transport = 'none'; // 'none' | 'ws' | 'p2p-host' | 'p2p-guest'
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
    if (this.status !== 'connected') return false;
    if (this.transport === 'ws') return Boolean(this.ws && this.ws.readyState === WebSocket.OPEN);
    if (this.transport === 'p2p-host') return Boolean(this.peer && !this.peer.destroyed && this._p2pManager);
    if (this.transport === 'p2p-guest') return Boolean(this.p2pConn && this.p2pConn.open);
    return false;
  }

  isHost() {
    return Boolean(this.playerId && this.hostId === this.playerId);
  }

  inRoom() {
    return this.isConnected() && Boolean(this.roomCode);
  }

  getTransportLabel() {
    if (this.transport === 'p2p-host') return 'P2P Host';
    if (this.transport === 'p2p-guest') return 'P2P';
    if (this.transport === 'ws') return 'Relay';
    return 'Offline';
  }

  getDefaultWsUrl() {
    if (typeof window === 'undefined' || !window.location?.host) {
      return 'ws://localhost:5173/fruitps-ws';
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/fruitps-ws`;
  }

  shouldPreferP2P(joinOpts = {}) {
    if (joinOpts.wsUrl) return false;
    if (joinOpts.forceP2P) return true;
    if (typeof window === 'undefined' || !window.location?.hostname) return false;
    const h = window.location.hostname;
    return /(\.vercel\.app|\.github\.io|\.netlify\.app|\.pages\.dev|\.surge\.sh)$/i.test(h);
  }

  async connectAndJoin(joinOpts = {}) {
    // If already connected via same transport, just switch/rejoin room cleanly
    if (this.transport === 'ws' && this.isConnected()) {
      const waiter = this._waitForJoined();
      this.send({ type: 'join_room', ...joinOpts });
      return waiter;
    }

    if (this.shouldPreferP2P(joinOpts)) {
      return this.connectViaP2P(joinOpts);
    }

    // Try local/node WebSocket first (with short timeout), then fall back seamlessly to WebRTC P2P!
    try {
      return await this.connectViaWebSocket(joinOpts, { timeoutMs: joinOpts.wsUrl ? 5000 : 1200 });
    } catch (wsErr) {
      if (joinOpts.wsUrl) throw wsErr;
      return this.connectViaP2P(joinOpts);
    }
  }

  _waitForJoined(timeoutMs = 6000) {
    return new Promise((res, rej) => {
      const timer = setTimeout(() => {
        this.off('joined', onJoined);
        rej(new Error('Timed out waiting for room join confirmation'));
      }, timeoutMs);
      const onJoined = (msg) => {
        clearTimeout(timer);
        this.off('joined', onJoined);
        res(msg);
      };
      this.on('joined', onJoined);
    });
  }

  connectViaWebSocket(joinOpts = {}, { timeoutMs = 4500 } = {}) {
    const url = joinOpts.wsUrl || this.getDefaultWsUrl();

    this.disconnect({ silent: true });
    this.status = 'connecting';
    this.transport = 'ws';
    this.emit('status', { status: this.status });

    return new Promise((resolve, reject) => {
      let settled = false;
      let socket;
      const failTimer = setTimeout(() => {
        if (!settled) {
          settled = true;
          this.disconnect({ silent: true });
          reject(new Error('WebSocket server unreachable'));
        }
      }, timeoutMs);

      try {
        const WS = globalThis.WebSocket;
        if (!WS) throw new Error('WebSocket unsupported in this environment');
        socket = new WS(url);
      } catch (err) {
        clearTimeout(failTimer);
        this.status = 'offline';
        this.transport = 'none';
        this.emit('status', { status: 'offline', error: err.message });
        reject(err);
        return;
      }

      this.ws = socket;
      const joinedWaiter = this._waitForJoined(timeoutMs);
      joinedWaiter.then(
        (joinedMsg) => {
          clearTimeout(failTimer);
          if (!settled) {
            settled = true;
            resolve(joinedMsg);
          }
        },
        (err) => {
          clearTimeout(failTimer);
          if (!settled) {
            settled = true;
            reject(err);
          }
        }
      );

      socket.addEventListener('open', () => {
        if (this.ws !== socket) return;
        this.status = 'connected';
        this.transport = 'ws';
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
        clearTimeout(failTimer);
        this._resetState();
        this.emit('status', { status: 'offline' });
        this.emit('roster', { players: [], hostId: null, roomCode: '' });
        this.emit('disconnected', {});
        if (!settled) {
          settled = true;
          reject(new Error('WebSocket closed before joining room'));
        }
      });

      socket.addEventListener('error', () => {
        clearTimeout(failTimer);
        if (!settled) {
          settled = true;
          reject(new Error('Could not reach WebSocket server'));
        }
      });
    });
  }

  async connectViaP2P(joinOpts = {}) {
    this.disconnect({ silent: true });
    this.status = 'connecting';
    this.emit('status', { status: this.status });

    const mod = await import('peerjs');
    const PeerCtor = mod.Peer || mod.default?.Peer || mod.default;
    if (!PeerCtor) {
      this.status = 'offline';
      throw new Error('PeerJS WebRTC library failed to load');
    }

    const cleanCode = sanitizeRoomCode(joinOpts.roomCode);

    // Try hosting the room code first; if room already exists (unavailable-id), join as P2P guest!
    let code = cleanCode;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        return await this._startAsP2PHost(PeerCtor, { ...joinOpts, roomCode: code });
      } catch (err) {
        if (err?.code === 'TAKEN') {
          if (joinOpts.preferHost) {
            const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
            code = Array.from({ length: 4 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
            continue;
          }
          return this._connectAsP2PGuest(PeerCtor, { ...joinOpts, roomCode: code });
        }
        this._resetState();
        this.emit('status', { status: 'offline', error: err.message });
        throw err;
      }
    }
    throw new Error('Could not create unique room code');
  }

  _startAsP2PHost(PeerCtor, joinOpts) {
    const code = sanitizeRoomCode(joinOpts.roomCode);
    const hostPeerId = `${PEER_HOST_PREFIX}${code}`;

    return new Promise((resolve, reject) => {
      let settled = false;
      const peer = new PeerCtor(hostPeerId, { config: P2P_ICE_CONFIG, debug: 0 });
      this.peer = peer;

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          try { peer.destroy(); } catch {}
          reject(new Error('P2P signaling timeout'));
        }
      }, 8000);

      peer.on('open', () => {
        if (this.peer !== peer) return;
        clearTimeout(timer);

        const manager = createRoomManager();
        this._p2pManager = manager;
        this.transport = 'p2p-host';
        this.status = 'connected';
        this.pingMs = 0;

        this._hostClient = manager.createClient((obj) => {
          this._handleServerMessage(obj);
        });

        peer.on('connection', (conn) => {
          if (this.peer !== peer) return;
          const guestClient = manager.createClient((obj) => {
            if (conn.open) {
              try { conn.send(obj); } catch {}
            }
          });
          this._p2pGuestClients.add(guestClient);

          conn.on('data', (raw) => {
            if (this.peer !== peer) return;
            const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
            manager.handleMessage(guestClient, parsed);
          });

          const onDrop = () => {
            this._p2pGuestClients.delete(guestClient);
            manager.removeClient(guestClient);
          };
          conn.on('close', onDrop);
          conn.on('error', onDrop);
        });

        this.emit('status', { status: 'connected' });
        const waiter = this._waitForJoined(3000);
        waiter.then(
          (msg) => {
            if (!settled) {
              settled = true;
              resolve(msg);
            }
          },
          (err) => {
            if (!settled) {
              settled = true;
              reject(err);
            }
          }
        );
        manager.handleMessage(this._hostClient, { type: 'join_room', ...joinOpts, roomCode: code });
      });

      peer.on('error', (err) => {
        if (this.peer !== peer) return;
        clearTimeout(timer);
        if (err?.type === 'unavailable-id') {
          try { peer.destroy(); } catch {}
          if (this.peer === peer) this.peer = null;
          if (!settled) {
            settled = true;
            const taken = new Error('Room already hosted');
            taken.code = 'TAKEN';
            reject(taken);
          }
          return;
        }
        if (!settled) {
          settled = true;
          try { peer.destroy(); } catch {}
          reject(new Error(`P2P error: ${err?.type || err?.message || 'Signaling failed'}`));
        }
      });

      peer.on('disconnected', () => {
        if (this.peer !== peer) return;
        // Reconnect signaling silently if possible so new friends can still join
        try {
          if (!peer.destroyed) peer.reconnect();
        } catch {}
      });
    });
  }

  _connectAsP2PGuest(PeerCtor, joinOpts) {
    const code = sanitizeRoomCode(joinOpts.roomCode);
    const targetHostId = `${PEER_HOST_PREFIX}${code}`;

    return new Promise((resolve, reject) => {
      let settled = false;
      const peer = new PeerCtor(undefined, { config: P2P_ICE_CONFIG, debug: 0 });
      this.peer = peer;

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          this.disconnect({ silent: true });
          reject(new Error(`Could not connect to Room ${code} (check host tab is open)`));
        }
      }, 9000);

      peer.on('open', () => {
        if (this.peer !== peer) return;
        const conn = peer.connect(targetHostId, { reliable: true });
        this.p2pConn = conn;

        conn.on('open', () => {
          if (this.p2pConn !== conn) return;
          this.transport = 'p2p-guest';
          this.status = 'connected';
          this.emit('status', { status: 'connected' });
          this._startHeartbeat();

          const waiter = this._waitForJoined(5000);
          waiter.then(
            (msg) => {
              clearTimeout(timer);
              if (!settled) {
                settled = true;
                resolve(msg);
              }
            },
            (err) => {
              clearTimeout(timer);
              if (!settled) {
                settled = true;
                reject(err);
              }
            }
          );
          conn.send({ type: 'join_room', ...joinOpts, roomCode: code });
        });

        conn.on('data', (raw) => {
          if (this.p2pConn !== conn) return;
          const msg = typeof raw === 'string' ? JSON.parse(raw) : raw;
          this._handleServerMessage(msg);
        });

        conn.on('close', () => {
          if (this.p2pConn !== conn) return;
          clearTimeout(timer);
          this._resetState();
          this.emit('status', { status: 'offline' });
          this.emit('roster', { players: [], hostId: null, roomCode: '' });
          this.emit('disconnected', {});
          if (!settled) {
            settled = true;
            reject(new Error('Host closed the room'));
          }
        });

        conn.on('error', () => {
          clearTimeout(timer);
          if (!settled) {
            settled = true;
            reject(new Error('P2P connection error'));
          }
        });
      });

      peer.on('error', (err) => {
        if (this.peer !== peer) return;
        clearTimeout(timer);
        if (!settled) {
          settled = true;
          this.disconnect({ silent: true });
          const reason = err?.type === 'peer-unavailable'
            ? `Room ${code} host went offline`
            : `P2P error: ${err?.type || err?.message || 'failed'}`;
          reject(new Error(reason));
        }
      });
    });
  }

  _startHeartbeat() {
    this._stopHeartbeat();
    this._pingTimer = setInterval(() => {
      if (this.isConnected() && this.transport !== 'p2p-host') {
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
      if (this.transport === 'ws') {
        this.ws.send(JSON.stringify(obj));
        return true;
      }
      if (this.transport === 'p2p-host' && this._p2pManager && this._hostClient) {
        this._p2pManager.handleMessage(this._hostClient, obj);
        return true;
      }
      if (this.transport === 'p2p-guest' && this.p2pConn?.open) {
        this.p2pConn.send(obj);
        return true;
      }
    } catch {
      return false;
    }
    return false;
  }

  leaveRoom() {
    if (this.transport === 'p2p-host' || this.transport === 'p2p-guest') {
      this.disconnect();
      this.emit('roster', { roomCode: '', hostId: null, players: [] });
      return;
    }
    if (this.inRoom()) {
      this.send({ type: 'leave_room' });
    }
    this.roomCode = '';
    this.hostId = null;
    this.players = [];
    this.started = false;
    this.emit('roster', { roomCode: '', hostId: null, players: [] });
  }

  _resetState() {
    this._stopHeartbeat();
    this.ws = null;
    this.p2pConn = null;
    this.peer = null;
    if (this._p2pManager) {
      if (this._hostClient) this._p2pManager.removeClient(this._hostClient);
      for (const gc of this._p2pGuestClients) this._p2pManager.removeClient(gc);
    }
    this._p2pManager = null;
    this._hostClient = null;
    this._p2pGuestClients.clear();
    this.transport = 'none';
    this.status = 'offline';
    this.playerId = null;
    this.roomCode = '';
    this.hostId = null;
    this.players = [];
    this.started = false;
  }

  disconnect({ silent = false } = {}) {
    const prevWs = this.ws;
    const prevConn = this.p2pConn;
    const prevPeer = this.peer;
    this._resetState();

    if (prevWs) {
      try { prevWs.close(); } catch {}
    }
    if (prevConn) {
      try { prevConn.close(); } catch {}
    }
    if (prevPeer) {
      try { prevPeer.destroy(); } catch {}
    }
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
