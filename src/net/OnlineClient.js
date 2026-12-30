import Peer from 'peerjs';

/**
 * Hybrid Online Multiplayer Client:
 *  - Mode 1 ('ws'): Uses local/dedicated Node.js WebSocket server (/ws) when available
 *                   (supports Create Room, Join Room, AND Quick Match!)
 *  - Mode 2 ('p2p'): Automatically uses WebRTC DataChannel via PeerJS when hosted on
 *                   static web / GitHub Pages (zero backend server needed — works globally
 *                   between any two smartphones via 6-char room code or invite link!)
 */

const PEER_PREFIX = 'realpool3d-room-';

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

export class OnlineClient {
  constructor(handlers = {}) {
    this.handlers = handlers;
    this.transport = null; // 'ws' | 'p2p'
    this.ws = null;
    this.peer = null;
    this.conn = null;
    this.connected = false;
    this.roomCode = null;
    this.gameType = '8ball';
    this.playerIndex = -1;
    this.localName = '球手';
    this.remoteName = '对手';
    this.rematchLocal = false;
    this.rematchRemote = false;
    this._lastAimSent = 0;
  }

  /**
   * Detect whether our Node.js WebSocket backend is alive on this host.
   * On GitHub Pages (*.github.io) or static hosting, skip straight to WebRTC P2P!
   */
  async _tryConnectWS() {
    if (window.location.hostname.endsWith('github.io') || window.location.protocol === 'file:') {
      return false;
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.transport = 'ws';
      return true;
    }
    return new Promise((resolve) => {
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${proto}//${window.location.host}/ws`;
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(ok);
      };

      let ws;
      try {
        ws = new WebSocket(url);
      } catch {
        return done(false);
      }

      const timer = setTimeout(() => {
        try { ws.close(); } catch {}
        done(false);
      }, 2200);

      ws.onopen = () => {
        this.ws = ws;
        this.transport = 'ws';
        this.connected = true;
        this.handlers.onConnectionChange?.(true);
        done(true);
      };

      ws.onerror = () => {
        done(false);
      };

      ws.onclose = () => {
        if (this.transport === 'ws') {
          this.connected = false;
          this.handlers.onConnectionChange?.(false);
        }
        done(false);
      };

      ws.onmessage = (ev) => {
        let msg;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (msg.type === 'room_created') this.roomCode = msg.roomCode;
        if (msg.type === 'match_start') {
          this.roomCode = msg.roomCode;
          this.playerIndex = msg.playerIndex;
        }
        this.handlers.onMessage?.(msg);
      };
    });
  }

  _cleanupP2P() {
    try { this.conn?.close(); } catch {}
    try { this.peer?.destroy(); } catch {}
    this.conn = null;
    this.peer = null;
    this.rematchLocal = false;
    this.rematchRemote = false;
  }

  _createPeer(id) {
    return new Promise((resolve, reject) => {
      this._cleanupP2P();
      const peer = new Peer(id, {
        debug: 0,
        config: {
          iceServers: [
            { urls: 'stun:stun.l.google.com:19302' },
            { urls: 'stun:stun1.l.google.com:19302' },
            { urls: 'stun:global.stun.twilio.com:3478' },
          ],
        },
      });
      const timer = setTimeout(() => {
        try { peer.destroy(); } catch {}
        reject(new Error('联机信令服务器连接超时，请检查网络'));
      }, 10000);

      peer.on('open', () => {
        clearTimeout(timer);
        this.peer = peer;
        this.transport = 'p2p';
        this.connected = true;
        resolve(peer);
      });

      peer.on('error', (err) => {
        clearTimeout(timer);
        const msg =
          err.type === 'peer-unavailable'
            ? '房间不存在或房主已离线，请检查房间号'
            : err.type === 'unavailable-id'
            ? '房间号冲突，请重试'
            : `P2P联机错误 (${err.type || 'network'})`;
        reject(new Error(msg));
      });
    });
  }

  _wireP2PConnection(conn, isHost) {
    this.conn = conn;

    conn.on('data', (msg) => {
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'p2p_hello' && isHost) {
        this.remoteName = String(msg.name || '玩家2').slice(0, 14);
        this.rematchLocal = false;
        this.rematchRemote = false;
        const firstTurn = Math.random() < 0.5 ? 0 : 1;
        const names = [this.localName, this.remoteName];

        // Tell guest to start
        conn.send({
          type: 'match_start',
          roomCode: this.roomCode,
          gameType: this.gameType,
          playerIndex: 1,
          players: names,
          firstTurn,
        });
        // Start host
        this.playerIndex = 0;
        this.handlers.onMessage?.({
          type: 'match_start',
          roomCode: this.roomCode,
          gameType: this.gameType,
          playerIndex: 0,
          players: names,
          firstTurn,
        });
        return;
      }

      if (msg.type === 'rematch_request') {
        this.rematchRemote = true;
        if (isHost && this.rematchLocal && this.rematchRemote) {
          this._hostRestartMatch();
        } else {
          this.handlers.onMessage?.({ type: 'rematch_offered' });
        }
        return;
      }

      if (msg.type === 'match_start') {
        this.roomCode = msg.roomCode;
        this.playerIndex = msg.playerIndex;
      }
      this.handlers.onMessage?.(msg);
    });

    conn.on('close', () => {
      if (this.transport === 'p2p' && this.roomCode) {
        this.roomCode = null;
        this.handlers.onMessage?.({ type: 'opponent_left' });
      }
    });
  }

  _hostRestartMatch() {
    this.rematchLocal = false;
    this.rematchRemote = false;
    const firstTurn = Math.random() < 0.5 ? 0 : 1;
    const names = [this.localName, this.remoteName];
    this.conn?.send({
      type: 'match_start',
      roomCode: this.roomCode,
      gameType: this.gameType,
      playerIndex: 1,
      players: names,
      firstTurn,
    });
    this.handlers.onMessage?.({
      type: 'match_start',
      roomCode: this.roomCode,
      gameType: this.gameType,
      playerIndex: 0,
      players: names,
      firstTurn,
    });
  }

  send(msg) {
    if (this.transport === 'ws') {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify(msg));
      }
    } else if (this.transport === 'p2p') {
      if (this.conn && this.conn.open) {
        this.conn.send(msg);
      }
    }
  }

  async createRoom(name, gameType = '8ball') {
    this.localName = String(name || '玩家1').slice(0, 14);
    this.gameType = gameType === '9ball' ? '9ball' : '8ball';
    const wsOk = await this._tryConnectWS();
    if (wsOk) {
      this.send({ type: 'create_room', name: this.localName, gameType: this.gameType });
      return;
    }

    // Fallback to global WebRTC P2P room (works on GitHub Pages!)
    const code = generateRoomCode();
    const peer = await this._createPeer(PEER_PREFIX + code);
    this.roomCode = code;
    this.playerIndex = 0;

    peer.on('connection', (conn) => {
      if (this.conn && this.conn.open) {
        conn.close();
        return;
      }
      this._wireP2PConnection(conn, true);
    });

    this.handlers.onMessage?.({ type: 'room_created', roomCode: code, gameType: this.gameType });
  }

  async joinRoom(roomCode, name) {
    this.localName = String(name || '玩家2').slice(0, 14);
    const code = String(roomCode || '').trim().toUpperCase();
    const wsOk = await this._tryConnectWS();
    if (wsOk) {
      this.send({ type: 'join_room', roomCode: code, name: this.localName });
      return;
    }

    // Global WebRTC P2P join
    const peer = await this._createPeer(undefined);
    this.roomCode = code;
    this.playerIndex = 1;

    await new Promise((resolve, reject) => {
      const conn = peer.connect(PEER_PREFIX + code, { reliable: true });
      const timer = setTimeout(() => {
        reject(new Error(`连接房间 ${code} 超时，请确认房主仍在等待`));
      }, 10000);

      peer.once('error', (err) => {
        clearTimeout(timer);
        reject(
          new Error(
            err.type === 'peer-unavailable'
              ? `房间 ${code} 不存在或已关闭`
              : `加入房间失败 (${err.type || 'network'})`
          )
        );
      });

      conn.on('open', () => {
        clearTimeout(timer);
        this._wireP2PConnection(conn, false);
        conn.send({ type: 'p2p_hello', name: this.localName });
        resolve();
      });

      conn.on('error', () => {
        clearTimeout(timer);
        reject(new Error('P2P数据通道建立失败'));
      });
    });
  }

  async quickMatch(name, gameType = '8ball') {
    this.localName = String(name || '球手').slice(0, 14);
    this.gameType = gameType === '9ball' ? '9ball' : '8ball';
    const wsOk = await this._tryConnectWS();
    if (wsOk) {
      this.send({ type: 'quick_match', name: this.localName, gameType: this.gameType });
      return;
    }
    throw new Error('当前为静态网页模式，请使用「创建房间」并分享链接/房间号给好友联机！');
  }

  cancelWait() {
    if (this.transport === 'ws') {
      this.send({ type: 'cancel_wait' });
    } else {
      this.roomCode = null;
      this._cleanupP2P();
    }
  }

  leaveRoom() {
    this.roomCode = null;
    this.gameType = '8ball';
    this.playerIndex = -1;
    if (this.transport === 'ws') {
      this.send({ type: 'leave_room' });
    } else {
      this._cleanupP2P();
    }
  }

  sendAimUpdate(payload) {
    const now = performance.now();
    if (now - this._lastAimSent < 55) return;
    this._lastAimSent = now;
    this.send({ type: 'aim_update', ...payload });
  }

  sendCuePlace(x, z, confirmed = false) {
    this.send({ type: 'cue_place', x, z, confirmed });
  }

  sendShot(payload) {
    this.send({ type: 'shoot', ...payload });
  }

  sendTurnSync(snapshot, ruleState) {
    this.send({ type: 'turn_sync', snapshot, ruleState });
  }

  sendChat(text) {
    this.send({ type: 'chat', text });
  }

  requestRematch() {
    if (this.transport === 'ws') {
      this.send({ type: 'rematch_request' });
    } else {
      this.rematchLocal = true;
      this.send({ type: 'rematch_request' });
      if (this.playerIndex === 0 && this.rematchLocal && this.rematchRemote) {
        this._hostRestartMatch();
      }
    }
  }
}
