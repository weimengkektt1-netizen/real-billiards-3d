import express from 'express';
import http from 'http';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

const PORT = Number(process.env.PORT || 3000);

const app = express();
app.use(express.static(DIST_DIR));

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    rooms: rooms.size,
    waitingQueue: quickQueue.length,
    uptime: Math.round(process.uptime()),
  });
});

// SPA fallback
app.get('*', (_req, res) => {
  res.sendFile(path.join(DIST_DIR, 'index.html'));
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

/**
 * Room state:
 * {
 *   code: string,
 *   players: [ { ws, name, index: 0 }, { ws, name, index: 1 } ],
 *   started: boolean,
 *   rematchVotes: Set<number>
 * }
 */
const rooms = new Map();
const quickQueue = []; // array of { ws, name }

function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return rooms.has(code) ? generateRoomCode() : code;
}

function send(ws, msg) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify(msg));
  }
}

function removeFromQueue(ws) {
  const idx = quickQueue.findIndex((q) => q.ws === ws);
  if (idx !== -1) quickQueue.splice(idx, 1);
}

function leaveRoom(ws) {
  removeFromQueue(ws);
  const code = ws._roomCode;
  if (!code) return;
  const room = rooms.get(code);
  ws._roomCode = null;
  if (!room) return;

  const remaining = room.players.filter((p) => p.ws !== ws);
  if (remaining.length === 0) {
    rooms.delete(code);
  } else {
    room.players = remaining;
    room.started = false;
    room.rematchVotes.clear();
    for (const p of remaining) {
      send(p.ws, { type: 'opponent_left' });
    }
    rooms.delete(code);
    for (const p of remaining) {
      p.ws._roomCode = null;
    }
  }
}

function startRoomMatch(room) {
  room.started = true;
  room.rematchVotes.clear();
  const names = [room.players[0].name, room.players[1].name];
  const breakPlayer = Math.random() < 0.5 ? 0 : 1;

  for (const p of room.players) {
    send(p.ws, {
      type: 'match_start',
      roomCode: room.code,
      gameType: room.gameType || '8ball',
      playerIndex: p.index,
      players: names,
      firstTurn: breakPlayer,
    });
  }
}

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws._roomCode = null;
  ws._playerIndex = -1;

  ws.on('pong', () => {
    ws.isAlive = true;
  });

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    switch (msg.type) {
      case 'create_room': {
        leaveRoom(ws);
        const code = generateRoomCode();
        const name = String(msg.name || '玩家1').slice(0, 14);
        const gameType = msg.gameType === '9ball' ? '9ball' : '8ball';
        const room = {
          code,
          gameType,
          players: [{ ws, name, index: 0 }],
          started: false,
          rematchVotes: new Set(),
        };
        rooms.set(code, room);
        ws._roomCode = code;
        ws._playerIndex = 0;
        send(ws, { type: 'room_created', roomCode: code, gameType });
        break;
      }

      case 'join_room': {
        leaveRoom(ws);
        const code = String(msg.roomCode || '').trim().toUpperCase();
        const room = rooms.get(code);
        if (!room) {
          send(ws, { type: 'error', message: `房间 ${code} 不存在或已关闭` });
          return;
        }
        if (room.players.length >= 2) {
          send(ws, { type: 'error', message: '该房间已满员' });
          return;
        }
        const name = String(msg.name || '玩家2').slice(0, 14);
        room.players.push({ ws, name, index: 1 });
        ws._roomCode = code;
        ws._playerIndex = 1;
        startRoomMatch(room);
        break;
      }

      case 'quick_match': {
        leaveRoom(ws);
        const name = String(msg.name || '球手').slice(0, 14);
        const gameType = msg.gameType === '9ball' ? '9ball' : '8ball';
        while (quickQueue.length > 0 && quickQueue[0].ws.readyState !== 1) {
          quickQueue.shift();
        }
        const oppIdx = quickQueue.findIndex((q) => q.gameType === gameType);
        if (oppIdx !== -1) {
          const [opp] = quickQueue.splice(oppIdx, 1);
          const code = generateRoomCode();
          const room = {
            code,
            gameType,
            players: [
              { ws: opp.ws, name: opp.name, index: 0 },
              { ws, name, index: 1 },
            ],
            started: false,
            rematchVotes: new Set(),
          };
          rooms.set(code, room);
          opp.ws._roomCode = code;
          opp.ws._playerIndex = 0;
          ws._roomCode = code;
          ws._playerIndex = 1;
          startRoomMatch(room);
        } else {
          quickQueue.push({ ws, name, gameType });
          send(ws, { type: 'queued', gameType });
        }
        break;
      }

      case 'cancel_wait': {
        leaveRoom(ws);
        break;
      }

      case 'aim_update':
      case 'cue_place':
      case 'shoot':
      case 'turn_sync':
      case 'chat': {
        const room = rooms.get(ws._roomCode);
        if (!room) return;
        for (const p of room.players) {
          if (p.ws !== ws) {
            send(p.ws, { ...msg, from: ws._playerIndex });
          }
        }
        break;
      }

      case 'rematch_request': {
        const room = rooms.get(ws._roomCode);
        if (!room || room.players.length < 2) return;
        room.rematchVotes.add(ws._playerIndex);
        if (room.rematchVotes.size >= 2) {
          startRoomMatch(room);
        } else {
          for (const p of room.players) {
            if (p.ws !== ws) {
              send(p.ws, { type: 'rematch_offered' });
            }
          }
        }
        break;
      }

      case 'leave_room': {
        leaveRoom(ws);
        break;
      }
    }
  });

  ws.on('close', () => {
    leaveRoom(ws);
  });
});

// Heartbeat to clean up dropped mobile connections
const heartbeat = setInterval(() => {
  wss.clients.forEach((ws) => {
    if (!ws.isAlive) return ws.terminate();
    ws.isAlive = false;
    ws.ping();
  });
}, 25000);

wss.on('close', () => clearInterval(heartbeat));

function getLanIps() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        ips.push(net.address);
      }
    }
  }
  return ips;
}

server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n🎱 RealPool 3D Server running!`);
  console.log(`   Local:   http://localhost:${PORT}`);
  for (const ip of getLanIps()) {
    console.log(`   Mobile:  http://${ip}:${PORT}  (同一Wi-Fi下手机扫码或浏览器打开即可联机)`);
  }
  console.log('');
});
