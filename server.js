import http from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isWord, scoreMove, validateAndApplyMove, createBag, tilePoints, endGame, gameOver } from './src/game.js';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');
const DATA_FILE = path.join(DATA_DIR, 'rooms.json');
const PORT = Number(process.env.PORT || 4173);
const TURN_DURATION_MS = 120_000;
const rooms = new Map();
const streams = new Map();

async function loadRooms() {
  try {
    const saved = JSON.parse(await readFile(DATA_FILE, 'utf8'));
    for (const [code, room] of Object.entries(saved)) {
      room.players.forEach((player) => { player.connected = false; });
      if (room.status === 'playing' && !room.turnDeadline) room.turnDeadline = Date.now() + TURN_DURATION_MS;
      rooms.set(code, room);
    }
  } catch (error) {
    if (error.code !== 'ENOENT') console.error('Failed to load sessions:', error.message);
  }
}

let saveQueue = Promise.resolve();
function persist() {
  saveQueue = saveQueue.then(async () => {
    await mkdir(DATA_DIR, { recursive: true });
    await writeFile(DATA_FILE, JSON.stringify(Object.fromEntries(rooms), null, 2), 'utf8');
  }).catch((error) => console.error('Failed to save sessions:', error.message));
  return saveQueue;
}

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) {
        reject(new Error('Request body is too large.'));
        req.destroy();
      }
    });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); }
      catch { reject(new Error('Invalid request data.')); }
    });
    req.on('error', reject);
  });
}

function getSession(req, url) {
  return req.headers['x-session-token'] || url.searchParams.get('token') || '';
}

function requirePlayer(room, token) {
  const player = room.players.find((entry) => entry.token === token);
  if (!player) throw Object.assign(new Error('Player session not found. Join the room again.'), { status: 401 });
  return player;
}

function publicState(room, token) {
  const self = room.players.find((player) => player.token === token);
  return {
    code: room.code,
    status: room.status,
    hostId: room.hostId,
    selfId: self?.id,
    dictionary: 'English (MVP)',
    serverNow: Date.now(),
    players: room.players.map((player) => ({
      id: player.id,
      name: player.name,
      score: player.score,
      connected: Boolean(player.connected),
      rackCount: player.rack.length,
    })),
    board: room.board,
    currentPlayerId: room.currentPlayerId,
    rack: self?.rack || [],
    bagCount: room.bag.length,
    turnDeadline: room.turnDeadline || null,
    turnDurationMs: TURN_DURATION_MS,
    consecutivePasses: room.consecutivePasses,
    lastMove: room.lastMove,
    winnerId: room.winnerId,
    error: room.error || '',
  };
}

function broadcast(room) {
  const clients = streams.get(room.code);
  if (!clients) return;
  for (const client of [...clients]) {
    if (client.res.destroyed || client.res.writableEnded) {
      clients.delete(client);
      continue;
    }
    const payload = JSON.stringify({ type: 'state', state: publicState(room, client.token) });
    client.res.write(`data: ${payload}\n\n`);
  }
}

function broadcastClosed(room) {
  room.closed = true;
  for (const client of streams.get(room.code) || []) {
    if (!client.res.destroyed && !client.res.writableEnded) client.res.write(`data: ${JSON.stringify({ type: 'room_closed', code: room.code })}\n\n`);
  }
}

function addStream(room, token, res) {
  if (!streams.has(room.code)) streams.set(room.code, new Set());
  const clients = streams.get(room.code);
  const client = { token, res };
  clients.add(client);
  const player = room.players.find((entry) => entry.token === token);
  if (player) {
    player.connected = true;
    broadcast(room);
    persist();
  }
  res.write(`data: ${JSON.stringify({ type: 'state', state: publicState(room, token) })}\n\n`);
  const heartbeat = setInterval(() => {
    if (!res.destroyed && !res.writableEnded) res.write(': keep-alive\n\n');
  }, 20_000);
  res.on('close', () => {
    clearInterval(heartbeat);
    clients.delete(client);
    const stillConnected = [...clients].some((entry) => entry.token === token);
    if (!room.closed && !stillConnected && player) {
      player.connected = false;
      broadcast(room);
      persist();
    }
  });
}

function createRoom(name) {
  let code;
  do { code = randomBytes(3).toString('hex').slice(0, 6).toUpperCase(); } while (rooms.has(code));
  const token = randomUUID();
  const host = { id: randomUUID(), token, name, score: 0, rack: [], connected: false };
  const room = {
    code, status: 'lobby', hostId: host.id, players: [host], board: Array.from({ length: 15 }, () => Array(15).fill(null)),
    bag: [], currentPlayerId: null, consecutivePasses: 0, lastMove: null, winnerId: null, processedActions: [],
  };
  rooms.set(code, room);
  return { room, player: host };
}

function drawTiles(room, count) {
  return room.bag.splice(0, Math.min(count, room.bag.length));
}

function startGame(room, player) {
  if (player.id !== room.hostId) throw Object.assign(new Error('Only the host can start the game.'), { status: 403 });
  if (room.status !== 'lobby') throw new Error('The game has already started.');
  if (room.players.length < 2) throw new Error('At least 2 players are needed to start.');
  room.bag = createBag();
  room.players.forEach((entry) => { entry.score = 0; entry.rack = drawTiles(room, 7); });
  room.board = Array.from({ length: 15 }, () => Array(15).fill(null));
  room.currentPlayerId = room.players[Math.floor(Math.random() * room.players.length)].id;
  room.turnDeadline = Date.now() + TURN_DURATION_MS;
  room.consecutivePasses = 0;
  room.winnerId = null;
  room.lastMove = { message: 'The game has started. Good luck!', by: '' };
  room.status = 'playing';
}

function finishTurn(room, player) {
  const index = room.players.findIndex((entry) => entry.id === player.id);
  room.currentPlayerId = room.players[(index + 1) % room.players.length].id;
  room.turnDeadline = Date.now() + TURN_DURATION_MS;
}

function expireTurn(room) {
  if (room.status !== 'playing' || !room.turnDeadline || Date.now() < room.turnDeadline) return false;
  const player = room.players.find((entry) => entry.id === room.currentPlayerId);
  if (!player) return false;
  room.consecutivePasses += 1;
  room.lastMove = { by: player.name, message: `${player.name} ran out of time — turn skipped` };
  finishTurn(room, player);
  if (gameOver(room)) endGame(room);
  return true;
}

function applyAction(room, player, body) {
  if (room.status !== 'playing') throw new Error('The game has not started or is already over.');
  if (room.currentPlayerId !== player.id) throw Object.assign(new Error('Wait for your turn.'), { status: 403 });
  const { type, placements = [], indices = [] } = body;
  if (type === 'move') {
    const result = validateAndApplyMove({ board: room.board, placements, rack: player.rack, isWord, scoreMove });
    const used = new Set(result.usedRackIndices);
    player.rack = player.rack.filter((_, index) => !used.has(index));
    player.rack.push(...drawTiles(room, 7 - player.rack.length));
    player.score += result.score;
    room.consecutivePasses = 0;
    room.lastMove = { by: player.name, message: `${player.name} played ${result.words.join(', ')} (+${result.score})` };
    finishTurn(room, player);
    if (room.bag.length === 0 && player.rack.length === 0) {
      endGame(room, true);
    } else if (gameOver(room)) {
      endGame(room);
    }
    return result;
  }
  if (type === 'exchange') {
    if (!Array.isArray(indices) || indices.length === 0 || indices.some((i) => !Number.isInteger(i) || i < 0 || i >= player.rack.length) || new Set(indices).size !== indices.length) {
      throw new Error('Select tiles to exchange.');
    }
    if (room.bag.length < 7) throw new Error('You can exchange tiles only when at least 7 remain in the bag.');
    const exchange = indices.map((i) => player.rack[i]);
    player.rack = player.rack.filter((_, i) => !indices.includes(i));
    player.rack.push(...drawTiles(room, exchange.length));
    room.bag.push(...exchange);
    for (let i = room.bag.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [room.bag[i], room.bag[j]] = [room.bag[j], room.bag[i]];
    }
    room.consecutivePasses = 0;
    room.lastMove = { by: player.name, message: `${player.name} exchanged ${indices.length} tile(s)` };
    finishTurn(room, player);
    return { exchanged: indices.length };
  }
  if (type === 'pass') {
    room.consecutivePasses += 1;
    room.lastMove = { by: player.name, message: `${player.name} passed their turn` };
    finishTurn(room, player);
    if (gameOver(room)) endGame(room);
    return { passed: true };
  }
  throw new Error('Unknown action.');
}

async function handleApi(req, res, url) {
  const method = req.method;
  const parts = url.pathname.split('/').filter(Boolean);
  if (method === 'POST' && url.pathname === '/api/rooms') {
    const body = await readBody(req);
    const name = String(body.name || '').trim().slice(0, 20);
    if (!name) return json(res, 400, { error: 'Enter a player name.' });
    const { room, player } = createRoom(name);
    await persist();
    return json(res, 201, { code: room.code, token: player.token });
  }
  if (method === 'POST' && parts[0] === 'api' && parts[1] === 'rooms' && parts[3] === 'join') {
    const code = parts[2].toUpperCase();
    const room = rooms.get(code);
    if (!room) return json(res, 404, { error: 'Room not found.' });
    if (room.status !== 'lobby') return json(res, 409, { error: 'The game has already started.' });
    if (room.players.length >= 4) return json(res, 409, { error: 'This room is full.' });
    const body = await readBody(req);
    const name = String(body.name || '').trim().slice(0, 20);
    if (!name) return json(res, 400, { error: 'Enter a player name.' });
    if (room.players.some((player) => player.name.toLowerCase() === name.toLowerCase())) return json(res, 409, { error: 'That name is already taken in this room.' });
    const player = { id: randomUUID(), token: randomUUID(), name, score: 0, rack: [], connected: false };
    room.players.push(player);
    await persist();
    broadcast(room);
    return json(res, 201, { code, token: player.token });
  }
  if (parts[0] === 'api' && parts[1] === 'rooms' && parts[2]) {
    const room = rooms.get(parts[2].toUpperCase());
    if (!room) return json(res, 404, { error: 'Room not found.' });
    const token = getSession(req, url);
    let player;
    try { player = requirePlayer(room, token); }
    catch (error) { return json(res, error.status || 401, { error: error.message }); }
    if (method === 'GET' && parts.length === 3) return json(res, 200, publicState(room, token));
    if (method === 'POST' && parts[3] === 'start') {
      try { startGame(room, player); }
      catch (error) { return json(res, error.status || 400, { error: error.message }); }
      await persist();
      broadcast(room);
      return json(res, 200, publicState(room, token));
    }
    if (method === 'POST' && parts[3] === 'close') {
      if (player.id !== room.hostId) return json(res, 403, { error: 'Only the host can close the room.' });
      broadcastClosed(room);
      rooms.delete(room.code);
      await persist();
      setTimeout(() => {
        for (const client of streams.get(room.code) || []) client.res.end();
        streams.delete(room.code);
      }, 600).unref();
      return json(res, 200, { closed: true });
    }
    if (method === 'POST' && parts[3] === 'action') {
      const body = await readBody(req);
      const actionId = String(body.actionId || '');
      if (!actionId || actionId.length > 100) return json(res, 400, { error: 'Invalid action ID.' });
      if (room.processedActions.includes(actionId)) return json(res, 200, { state: publicState(room, token), duplicate: true });
      if (expireTurn(room)) {
        await persist();
        broadcast(room);
        return json(res, 409, { error: 'Your turn timed out. The turn has moved on.' });
      }
      try {
        const result = applyAction(room, player, body);
        room.processedActions.push(actionId);
        room.processedActions = room.processedActions.slice(-200);
        await persist();
        broadcast(room);
        return json(res, 200, { result, state: publicState(room, token) });
      } catch (error) {
        return json(res, error.status || 400, { error: error.message });
      }
    }
  }
  return json(res, 404, { error: 'Route not found.' });
}

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8' };
async function serveStatic(req, res, url) {
  const requested = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
  const file = path.resolve(PUBLIC, `.${requested}`);
  if (!file.startsWith(`${PUBLIC}${path.sep}`)) return json(res, 403, { error: 'Access denied.' });
  try {
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(data);
  } catch {
    json(res, 404, { error: 'File not found.' });
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (url.pathname.startsWith('/api/')) {
    try { await handleApi(req, res, url); }
    catch (error) { if (!res.headersSent) json(res, 400, { error: error.message || 'Something went wrong.' }); }
    return;
  }
  if (req.method === 'GET' && url.pathname === '/events') {
    const room = rooms.get(String(url.searchParams.get('code') || '').toUpperCase());
    const token = getSession(req, url);
    if (!room || !room.players.some((player) => player.token === token)) return json(res, 401, { error: 'Invalid room session.' });
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    addStream(room, token, res);
    return;
  }
  if (req.method === 'GET') return serveStatic(req, res, url);
  json(res, 405, { error: 'Method not allowed.' });
});

await loadRooms();
setInterval(async () => {
  const expired = [];
  for (const room of rooms.values()) if (expireTurn(room)) expired.push(room);
  if (expired.length) {
    await persist();
    expired.forEach(broadcast);
  }
}, 1000).unref();
server.listen(PORT, () => console.log(`Scrabble is ready at http://localhost:${PORT}`));

process.on('SIGINT', () => {
  server.close(async () => { await persist(); process.exit(0); });
});
