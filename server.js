const path = require('path');
const fs = require('fs');
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;
const MAX_HISTORY_PER_ROOM = 500;

// ---------- Persistence ----------
// Two backends are supported:
//
// 1) Upstash Redis (RECOMMENDED for real deployment)
//    Set these env vars (from your free Upstash database):
//      UPSTASH_REDIS_REST_URL
//      UPSTASH_REDIS_REST_TOKEN
//    Data lives in Upstash's cloud, so it survives Render restarts,
//    redeploys, and free-tier spin-downs.
//
// 2) Local JSON file (fallback — only used when the Upstash env vars are
//    NOT set). This is fine for testing on your own machine, but on Render's
//    free tier the disk is NOT persistent: every time the service spins down
//    from inactivity and wakes back up (or redeploys), this file is wiped
//    and history disappears. That local-file behavior is what was causing
//    both bugs you saw: new joiners getting empty history, and history
//    appearing to "auto-delete" after a while — it wasn't actually a timer,
//    it was the free instance restarting and losing its disk.

const REDIS_URL = process.env.UPSTASH_REDIS_REST_URL;
const REDIS_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN;
const USE_REDIS = !!(REDIS_URL && REDIS_TOKEN);

const DATA_FILE = path.join(__dirname, 'data', 'messages.json');

function ensureDataFile() {
  const dir = path.dirname(DATA_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(DATA_FILE)) fs.writeFileSync(DATA_FILE, JSON.stringify({}), 'utf8');
}

let fileDb = null; // in-memory cache used only by the local-file backend
function loadAllFromFile() {
  ensureDataFile();
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch (e) {
    return {};
  }
}
function saveAllToFile(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data), 'utf8');
}

async function redisCall(command) {
  const res = await fetch(REDIS_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${REDIS_TOKEN}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(command),
  });
  const json = await res.json();
  if (json.error) throw new Error(json.error);
  return json.result;
}

async function getRoomHistory(room) {
  if (USE_REDIS) {
    const raw = await redisCall(['GET', `room:${room}`]);
    return raw ? JSON.parse(raw) : [];
  }
  if (!fileDb) fileDb = loadAllFromFile();
  return fileDb[room] || [];
}

async function appendMessage(room, msg) {
  if (USE_REDIS) {
    const history = await getRoomHistory(room);
    history.push(msg);
    const trimmed = history.length > MAX_HISTORY_PER_ROOM
      ? history.slice(-MAX_HISTORY_PER_ROOM)
      : history;
    await redisCall(['SET', `room:${room}`, JSON.stringify(trimmed)]);
    return;
  }
  if (!fileDb) fileDb = loadAllFromFile();
  if (!fileDb[room]) fileDb[room] = [];
  fileDb[room].push(msg);
  if (fileDb[room].length > MAX_HISTORY_PER_ROOM) {
    fileDb[room] = fileDb[room].slice(-MAX_HISTORY_PER_ROOM);
  }
  saveAllToFile(fileDb);
}

// ---------- Static frontend ----------
app.use(express.static(path.join(__dirname, 'public')));

// ---------- Socket.io realtime ----------
io.on('connection', (socket) => {
  const joinedRooms = new Set();

  socket.on('join_room', async (room) => {
    if (!room || typeof room !== 'string') return;
    room = room.trim().toUpperCase().slice(0, 20);
    if (!room) return;
    socket.join(room);
    joinedRooms.add(room);
    try {
      const history = await getRoomHistory(room);
      socket.emit('room_history', { room, messages: history });
    } catch (e) {
      console.error('Failed to load history for room', room, e);
      socket.emit('room_history', { room, messages: [] });
    }
  });

  socket.on('leave_room', (room) => {
    if (!room) return;
    room = room.trim().toUpperCase();
    socket.leave(room);
    joinedRooms.delete(room);
  });

  socket.on('send_message', async (payload) => {
    if (!payload || typeof payload !== 'object') return;
    let { room, sender, text } = payload;
    if (!room || !sender || !text) return;
    room = String(room).trim().toUpperCase().slice(0, 20);
    sender = String(sender).trim().slice(0, 30);
    text = String(text).trim().slice(0, 1000);
    if (!room || !sender || !text) return;
    if (!joinedRooms.has(room)) return; // must have joined first

    const msg = {
      id: sender + '|' + Date.now() + '|' + Math.random().toString(36).slice(2, 8),
      sender,
      text,
      ts: Date.now(),
    };
    try {
      await appendMessage(room, msg);
      io.to(room).emit('new_message', { room, message: msg });
    } catch (e) {
      console.error('Failed to save message for room', room, e);
    }
  });

  socket.on('disconnect', () => {
    joinedRooms.clear();
  });
});

server.listen(PORT, () => {
  console.log(`Chat server running on port ${PORT} (storage: ${USE_REDIS ? 'Upstash Redis' : 'local file — NOT durable on Render free tier'})`);
});
