import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const ONLINE_ORIGIN = process.env.ONLINE_ORIGIN || null;

const rooms = new Map();
const players = new Map();
let nextPlayerId = 1;

function json(res, status, payload, headers = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...headers
  });
  res.end(body);
}

function sendFile(res, filePath, contentType) {
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': 'no-store'
    });
    res.end(data);
  });
}

function contentTypeFor(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.html') return 'text/html; charset=utf-8';
  if (ext === '.js') return 'application/javascript; charset=utf-8';
  if (ext === '.css') return 'text/css; charset=utf-8';
  if (ext === '.json') return 'application/json; charset=utf-8';
  if (ext === '.png') return 'image/png';
  if (ext === '.svg') return 'image/svg+xml';
  return 'application/octet-stream';
}

function safeResolve(urlPath) {
  const cleaned = decodeURIComponent((urlPath || '/').split('?')[0]).replace(/^\/+/, '');
  const target = path.resolve(rootDir, cleaned || 'index.html');
  if (!target.startsWith(rootDir)) return null;
  return target;
}

function createRoom(options = {}) {
  const roomId = Math.random().toString(36).slice(2, 8).toUpperCase();
  const room = {
    id: roomId,
    mode: options.mode || 'custom',
    ownerId: null,
    maxPlayers: clampInt(options.maxPlayers ?? 2, 2, 4),
    minCols: clampInt(options.minCols ?? 6, 3, 10),
    minRows: clampInt(options.minRows ?? 5, 3, 10),
    maxCols: clampInt(options.maxCols ?? 10, 3, 10),
    maxRows: clampInt(options.maxRows ?? 8, 3, 10),
    seed: Number.isFinite(options.seed) ? options.seed : randomSeed(),
    state: 'lobby',
    players: [],
    startedAt: null
  };
  normalizeRoom(room);
  rooms.set(roomId, room);
  return room;
}

function normalizeRoom(room) {
  if (room.minCols > room.maxCols) room.maxCols = room.minCols;
  if (room.minRows > room.maxRows) room.maxRows = room.minRows;
  room.maxPlayers = clampInt(room.maxPlayers, 2, 4);
  room.minCols = clampInt(room.minCols, 3, 10);
  room.minRows = clampInt(room.minRows, 3, 10);
  room.maxCols = clampInt(room.maxCols, room.minCols, 10);
  room.maxRows = clampInt(room.maxRows, room.minRows, 10);
}

function clampInt(value, min, max) {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function randomSeed() {
  return Math.floor(Math.random() * 0x7fffffff);
}

function publicRoom(room) {
  return {
    id: room.id,
    mode: room.mode,
    ownerId: room.ownerId,
    maxPlayers: room.maxPlayers,
    playerCount: room.players.length,
    minCols: room.minCols,
    minRows: room.minRows,
    maxCols: room.maxCols,
    maxRows: room.maxRows,
    seed: room.seed,
    state: room.state
  };
}

function publicRoomState(room) {
  return {
    room: publicRoom(room),
    players: room.players.map(publicPlayer)
  };
}

function publicPlayer(player) {
  return {
    id: player.id,
    name: player.name,
    roomId: player.roomId,
    ready: player.ready
  };
}

function playerToRoom(player) {
  if (!player || !player.roomId) return null;
  return rooms.get(player.roomId) || null;
}

function broadcast(room, payload) {
  for (const player of room.players) {
    if (player.ws && player.ws.readyState === 1) {
      player.ws.send(JSON.stringify(payload));
    }
  }
}

function sendRoomState(room) {
  broadcast(room, {
    type: 'room_state',
    ...publicRoomState(room)
  });
}

function removePlayer(playerId, reason = 'left') {
  const player = players.get(playerId);
  if (!player) return;
  const room = playerToRoom(player);
  players.delete(playerId);

  if (room) {
    room.players = room.players.filter((p) => p.id !== playerId);
    if (room.ownerId === playerId) {
      room.ownerId = room.players.length ? room.players[0].id : null;
    }
    if (room.players.length === 0) {
      rooms.delete(room.id);
    } else {
      broadcast(room, { type: 'player_left', playerId, reason });
      sendRoomState(room);
    }
  }
}

function attachPlayer(ws, name) {
  const id = String(nextPlayerId++);
  const player = {
    id,
    name: name || `玩家${id}`,
    ws,
    roomId: null,
    ready: false
  };
  players.set(id, player);
  return player;
}

function joinRoom(player, room) {
  if (room.state === 'playing') {
    return { ok: false, error: 'room_started' };
  }
  if (room.players.length >= room.maxPlayers) {
    return { ok: false, error: 'room_full' };
  }
  if (!room.players.find((p) => p.id === player.id)) {
    room.players.push(player);
  }
  player.roomId = room.id;
  player.ready = false;
  if (!room.ownerId) room.ownerId = player.id;
  if (room.players.length >= room.maxPlayers) {
    startRoom(room);
  } else {
    sendRoomState(room);
  }
  return { ok: true };
}

function createOrJoinRandomRoom(player) {
  let room = [...rooms.values()].find((r) => r.mode === 'random' && r.state === 'lobby' && r.players.length < r.maxPlayers);
  if (!room) {
    room = createRoom({ mode: 'random', maxPlayers: 2 });
  }
  return joinRoom(player, room);
}

function startRoom(room) {
  if (!room || room.state !== 'lobby') return false;
  if (room.players.length < 2) return false;
  room.state = 'playing';
  room.startedAt = Date.now();
  broadcast(room, {
    type: 'room_start',
    room: publicRoom(room)
  });
  sendRoomState(room);
  return true;
}

function sendSnapshot(room, snapshot, ownerId) {
  if (!room || room.state !== 'playing' || !snapshot) return false;
  broadcast(room, {
    type: 'snapshot',
    roomId: room.id,
    ownerId: ownerId != null ? String(ownerId) : null,
    snapshot
  });
  return true;
}

function handleMessage(ws, raw) {
  let msg;
  try {
    msg = JSON.parse(raw);
  } catch {
    return;
  }

  const player = ws._player;
  if (!player) return;

  switch (msg.type) {
    case 'hello': {
      player.name = typeof msg.name === 'string' && msg.name.trim() ? msg.name.trim() : player.name;
      ws.send(JSON.stringify({
        type: 'hello',
        playerId: player.id,
        rooms: [...rooms.values()].map(publicRoom)
      }));
      break;
    }
    case 'create_room': {
      const room = createRoom({
        mode: 'custom',
        maxPlayers: msg.maxPlayers,
        minCols: msg.minCols,
        minRows: msg.minRows,
        maxCols: msg.maxCols,
        maxRows: msg.maxRows,
        seed: msg.seed
      });
      const result = joinRoom(player, room);
      if (!result.ok) {
        ws.send(JSON.stringify({ type: 'error', error: result.error || 'room_create_failed' }));
      }
      break;
    }
    case 'snapshot': {
      const room = playerToRoom(player);
      if (!room || room.ownerId !== player.id || room.state !== 'playing') break;
      if (msg.roomId && String(msg.roomId) !== String(room.id)) break;
      sendSnapshot(room, msg.snapshot, player.id);
      break;
    }
    case 'join_room': {
      const room = rooms.get(String(msg.roomId || '').toUpperCase());
      if (!room) {
        ws.send(JSON.stringify({ type: 'error', error: 'room_not_found' }));
        break;
      }
      const result = joinRoom(player, room);
      if (!result.ok) {
        ws.send(JSON.stringify({ type: 'error', error: result.error || 'room_join_failed' }));
      }
      break;
    }
    case 'join_random': {
      const result = createOrJoinRandomRoom(player);
      if (!result.ok) {
        ws.send(JSON.stringify({ type: 'error', error: result.error || 'room_join_failed' }));
      }
      break;
    }
    case 'set_room_options': {
      const room = playerToRoom(player);
      if (!room || room.ownerId !== player.id || room.state !== 'lobby') break;
      room.maxPlayers = clampInt(msg.maxPlayers ?? room.maxPlayers, 2, 4);
      room.minCols = clampInt(msg.minCols ?? room.minCols, 3, 10);
      room.minRows = clampInt(msg.minRows ?? room.minRows, 3, 10);
      room.maxCols = clampInt(msg.maxCols ?? room.maxCols, room.minCols, 10);
      room.maxRows = clampInt(msg.maxRows ?? room.maxRows, room.minRows, 10);
      normalizeRoom(room);
      sendRoomState(room);
      break;
    }
    case 'toggle_ready': {
      const room = playerToRoom(player);
      if (!room || room.state !== 'lobby') break;
      player.ready = !!msg.ready;
      sendRoomState(room);
      if (room.players.length >= 2 && room.players.every((p) => p.ready)) {
        startRoom(room);
      }
      break;
    }
    case 'start_room': {
      const room = playerToRoom(player);
      if (!room || room.ownerId !== player.id) break;
      startRoom(room);
      break;
    }
    case 'leave_room': {
      removePlayer(player.id, 'left');
      break;
    }
    case 'input': {
      const room = playerToRoom(player);
      if (!room || room.state !== 'playing') break;
      broadcast(room, {
        type: 'input',
        playerId: player.id,
        frame: msg.frame || 0,
        input: msg.input || {}
      });
      break;
    }
    case 'set_room_seed': {
      const room = playerToRoom(player);
      if (!room || room.ownerId !== player.id || room.state !== 'lobby') break;
      room.seed = Number.isFinite(msg.seed) ? msg.seed : room.seed;
      sendRoomState(room);
      break;
    }
    default:
      break;
  }
}

const server = http.createServer((req, res) => {
  const urlPath = req.url || '/';
  if (urlPath === '/api/health') {
    json(res, 200, { ok: true, rooms: rooms.size, players: players.size });
    return;
  }
  if (urlPath === '/api/rooms') {
    json(res, 200, { rooms: [...rooms.values()].map(publicRoom) });
    return;
  }

  const target = safeResolve(urlPath);
  if (!target) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  let filePath = target;
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(rootDir, 'index.html');
  }
  sendFile(res, filePath, contentTypeFor(filePath));
});

const wss = new WebSocketServer({ server });

wss.on('connection', (ws, req) => {
  if (ONLINE_ORIGIN && req.headers.origin && req.headers.origin !== ONLINE_ORIGIN) {
    ws.close(1008, 'origin_not_allowed');
    return;
  }

  const player = attachPlayer(ws);
  ws._player = player;

  ws.send(JSON.stringify({
    type: 'welcome',
    playerId: player.id,
    serverTime: Date.now()
  }));

  ws.on('message', (data) => handleMessage(ws, data.toString()));
  ws.on('close', () => removePlayer(player.id, 'disconnect'));
  ws.on('error', () => removePlayer(player.id, 'error'));
});

server.listen(PORT, HOST, () => {
  console.log(`[server] listening on http://${HOST}:${PORT}`);
});
