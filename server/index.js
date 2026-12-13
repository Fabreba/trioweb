'use strict';
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const { Server } = require('socket.io');
const { Game, DEFAULT_RULES, sanitizeRules, computeDeal } = require('./game');

const PORT = process.env.PORT || 3000;
const REVEAL_PAUSE_MS = Number(process.env.REVEAL_PAUSE_MS || 2200);
const ROOM_IDLE_MS = 1000 * 60 * 60 * 3; // sala vazia/inativa some depois de 3h

const app = express();
app.use(express.static(path.join(__dirname, '..', 'public')));
app.get('/health', (_req, res) => res.json({ ok: true, rooms: rooms.size }));
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: false } });

/** @type {Map<string, any>} */
const rooms = new Map();

function newCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do {
    code = Array.from({ length: 5 }, () => letters[crypto.randomInt(letters.length)]).join('');
  } while (rooms.has(code));
  return code;
}

function hashPw(pw, salt) {
  return crypto.scryptSync(String(pw), salt, 32).toString('hex');
}

function cleanName(name) {
  return String(name || '').replace(/\s+/g, ' ').trim().slice(0, 20);
}

function lobbyView(room, viewerId) {
  return {
    code: room.code,
    hostId: room.hostId,
    you: viewerId,
    hasPassword: !!room.pwHash,
    rules: room.rules,
    players: room.members.filter((m) => !m.spectator).map((m) => ({ id: m.id, name: m.name, online: m.online })),
    spectators: room.members.filter((m) => m.spectator).map((m) => ({ id: m.id, name: m.name, online: m.online })),
    chat: room.chat.slice(-100),
    game: room.game ? room.game.viewFor(viewerId) : null,
    turnDeadline: room.turnDeadline || null,
    dealPreview: dealPreview(room),
  };
}

function dealPreview(room) {
  const n = room.members.filter((m) => !m.spectator).length;
  try {
    const d = computeDeal(room.rules, Math.max(2, n));
    return { ok: true, ...d, players: n };
  } catch (e) {
    return { ok: false, error: e.message, players: n };
  }
}

function broadcast(room) {
  room.lastActive = Date.now();
  for (const m of room.members) {
    if (m.socketId) io.to(m.socketId).emit('room', lobbyView(room, m.id));
  }
}

function sysMsg(room, text) {
  room.chat.push({ id: crypto.randomUUID(), sys: true, text, t: Date.now() });
  if (room.chat.length > 200) room.chat.shift();
}

function clearTimers(room) {
  clearTimeout(room.resolveTimer);
  clearTimeout(room.turnTimer);
  room.resolveTimer = null;
  room.turnTimer = null;
  room.turnDeadline = null;
}

// Agenda o que for preciso depois de cada mudança no jogo.
function schedule(room) {
  const g = room.game;
  if (!g) return;
  clearTimeout(room.turnTimer);
  room.turnTimer = null;
  room.turnDeadline = null;
  if (g.phase === 'resolving' && !room.resolveTimer) {
    room.resolveTimer = setTimeout(() => {
      room.resolveTimer = null;
      g.resolve();
      if (g.phase === 'over') onGameOver(room);
      schedule(room);
      broadcast(room);
    }, g.lastOutcome.cartada ? Math.min(1800, REVEAL_PAUSE_MS) : REVEAL_PAUSE_MS);
    return;
  }
  if (g.phase === 'playing') {
    const cur = room.members.find((m) => m.id === g.current().id);
    const offline = !cur || !cur.online;
    const secs = g.rules.turnSeconds;
    const ms = offline ? 20000 : secs * 1000;
    if (ms > 0) {
      room.turnDeadline = Date.now() + ms;
      room.turnTimer = setTimeout(() => {
        room.turnTimer = null;
        sysMsg(room, offline ? `${g.current().name} está desconectado: vez pulada.` : `Tempo esgotado para ${g.current().name}.`);
        g.forfeitTurn();
        schedule(room);
        broadcast(room);
      }, ms);
    }
  }
}

function onGameOver(room) {
  const g = room.game;
  sysMsg(room, `🏆 ${g.winnerNames()} venceu! (${g.winner.reason})`);
}

function getRoom(socket) {
  const room = rooms.get(socket.data.code);
  if (!room) throw new Error('Sala não encontrada.');
  const me = room.members.find((m) => m.id === socket.data.playerId);
  if (!me) throw new Error('Você não está nesta sala.');
  return { room, me };
}

function handler(socket, fn) {
  return (...args) => {
    const cb = typeof args[args.length - 1] === 'function' ? args.pop() : () => {};
    try {
      const res = fn(...args);
      cb({ ok: true, ...(res || {}) });
    } catch (e) {
      cb({ ok: false, error: e.message || 'Erro' });
    }
  };
}

function attach(socket, room, member) {
  socket.data.code = room.code;
  socket.data.playerId = member.id;
  member.socketId = socket.id;
  member.online = true;
  socket.join(room.code);
}

io.on('connection', (socket) => {
  socket.on('create', handler(socket, (data = {}) => {
    const name = cleanName(data.name);
    if (!name) throw new Error('Digite seu apelido.');
    const code = newCode();
    const salt = crypto.randomBytes(8).toString('hex');
    const member = { id: crypto.randomUUID(), token: crypto.randomUUID(), name, online: true, spectator: false };
    const room = {
      code,
      salt,
      pwHash: data.password ? hashPw(data.password, salt) : null,
      hostId: member.id,
      members: [member],
      rules: sanitizeRules(data.rules || DEFAULT_RULES),
      chat: [],
      game: null,
      lastActive: Date.now(),
    };
    rooms.set(code, room);
    sysMsg(room, `${name} criou a sala.`);
    attach(socket, room, member);
    broadcast(room);
    return { code, playerId: member.id, token: member.token };
  }));

  socket.on('join', handler(socket, (data = {}) => {
    const code = String(data.code || '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) throw new Error('Sala não encontrada. Confira o código.');
    // reconexão
    if (data.token) {
      const back = room.members.find((m) => m.token === data.token);
      if (back) {
        attach(socket, room, back);
        sysMsg(room, `${back.name} voltou.`);
        schedule(room);
        broadcast(room);
        return { code, playerId: back.id, token: back.token };
      }
    }
    if (room.pwHash && hashPw(data.password || '', room.salt) !== room.pwHash) throw new Error('Senha incorreta.');
    const name = cleanName(data.name);
    if (!name) throw new Error('Digite seu apelido.');
    if (room.members.some((m) => m.name.toLowerCase() === name.toLowerCase())) throw new Error('Já tem alguém com esse apelido na sala.');
    if (room.members.length >= 20) throw new Error('Sala cheia.');
    const players = room.members.filter((m) => !m.spectator).length;
    const spectator = !!room.game || players >= 6;
    const member = { id: crypto.randomUUID(), token: crypto.randomUUID(), name, online: true, spectator };
    room.members.push(member);
    sysMsg(room, spectator ? `${name} entrou para assistir.` : `${name} entrou na sala.`);
    attach(socket, room, member);
    broadcast(room);
    return { code, playerId: member.id, token: member.token };
  }));

  socket.on('chat', handler(socket, (text) => {
    const { room, me } = getRoom(socket);
    const msg = String(text || '').trim().slice(0, 300);
    if (!msg) return;
    const now = Date.now();
    if (me.lastChat && now - me.lastChat < 400) throw new Error('Calma, devagar no chat.');
    me.lastChat = now;
    room.chat.push({ id: crypto.randomUUID(), from: me.name, fromId: me.id, text: msg, t: now });
    if (room.chat.length > 200) room.chat.shift();
    broadcast(room);
  }));

  socket.on('rules', handler(socket, (rules) => {
    const { room, me } = getRoom(socket);
    if (me.id !== room.hostId) throw new Error('Só o anfitrião muda as regras.');
    if (room.game && room.game.phase !== 'over') throw new Error('Espere a partida acabar.');
    room.rules = sanitizeRules(rules);
    broadcast(room);
  }));

  socket.on('setPassword', handler(socket, (pw) => {
    const { room, me } = getRoom(socket);
    if (me.id !== room.hostId) throw new Error('Só o anfitrião muda a senha.');
    room.pwHash = pw ? hashPw(pw, room.salt) : null;
    sysMsg(room, pw ? 'O anfitrião definiu uma nova senha.' : 'O anfitrião removeu a senha.');
    broadcast(room);
  }));

  socket.on('seat', handler(socket, (data = {}) => {
    // anfitrião reordena / alterna jogador e espectador
    const { room, me } = getRoom(socket);
    if (room.game && room.game.phase !== 'over') throw new Error('Espere a partida acabar.');
    const target = room.members.find((m) => m.id === data.playerId);
    if (!target) throw new Error('Jogador não encontrado.');
    if (me.id !== room.hostId && target.id !== me.id) throw new Error('Só o anfitrião organiza a mesa.');
    if (data.action === 'spectate') target.spectator = true;
    if (data.action === 'play') {
      if (room.members.filter((m) => !m.spectator).length >= 6) throw new Error('Mesa cheia (máx. 6).');
      target.spectator = false;
    }
    if (data.action === 'up' || data.action === 'down') {
      const i = room.members.indexOf(target);
      const j = data.action === 'up' ? i - 1 : i + 1;
      if (j >= 0 && j < room.members.length) [room.members[i], room.members[j]] = [room.members[j], room.members[i]];
    }
    if (data.action === 'kick' && me.id === room.hostId && target.id !== me.id) {
      room.members = room.members.filter((m) => m !== target);
      if (target.socketId) io.to(target.socketId).emit('kicked');
      sysMsg(room, `${target.name} foi removido da sala.`);
    }
    if (data.action === 'host' && me.id === room.hostId) {
      room.hostId = target.id;
      sysMsg(room, `${target.name} agora é o anfitrião.`);
    }
    broadcast(room);
  }));

  socket.on('start', handler(socket, () => {
    const { room, me } = getRoom(socket);
    if (me.id !== room.hostId) throw new Error('Só o anfitrião começa a partida.');
    if (room.game && room.game.phase !== 'over') throw new Error('Já tem uma partida rolando.');
    const players = room.members.filter((m) => !m.spectator);
    clearTimers(room);
    room.game = new Game(players.map((p) => ({ id: p.id, name: p.name })), room.rules);
    sysMsg(room, `Partida iniciada! ${room.game.current().name} começa.`);
    schedule(room);
    broadcast(room);
  }));

  socket.on('stop', handler(socket, () => {
    const { room, me } = getRoom(socket);
    if (me.id !== room.hostId) throw new Error('Só o anfitrião encerra a partida.');
    clearTimers(room);
    room.game = null;
    sysMsg(room, 'O anfitrião encerrou a partida.');
    broadcast(room);
  }));

  socket.on('reveal', handler(socket, (action) => {
    const { room, me } = getRoom(socket);
    if (!room.game) throw new Error('Nenhuma partida em andamento.');
    const res = room.game.reveal(me.id, action || {});
    if (res.result === 'trio') sysMsg(room, `✨ ${me.name} achou a trinca de ${res.v}!`);
    schedule(room);
    broadcast(room);
    return res;
  }));

  socket.on('cartada', handler(socket, data => {
    const { room, me } = getRoom(socket);
    if (!room.game || me.socketId !== socket.id) throw new Error('Partida indisponível.');
    room.game.bid(me.id, data);
    // Não reinicia o relógio nem avisa os adversários.
    socket.emit('room', lobbyView(room, me.id));
  }));

  socket.on('swap', handler(socket, (cardId) => {
    const { room, me } = getRoom(socket);
    if (!room.game) throw new Error('Nenhuma partida em andamento.');
    room.game.chooseSwap(me.id, Number(cardId));
    schedule(room);
    broadcast(room);
  }));

  socket.on('leave', handler(socket, () => {
    const { room, me } = getRoom(socket);
    leave(room, me, true);
    socket.leave(room.code);
    socket.data.code = null;
  }));

  socket.on('disconnect', () => {
    const room = rooms.get(socket.data.code);
    if (!room) return;
    const me = room.members.find((m) => m.socketId === socket.id);
    if (!me) return;
    me.online = false;
    me.socketId = null;
    sysMsg(room, `${me.name} desconectou.`);
    if (room.hostId === me.id) {
      const next = room.members.find((m) => m.online && !m.spectator) || room.members.find((m) => m.online);
      if (next) {
        room.hostId = next.id;
        sysMsg(room, `${next.name} agora é o anfitrião.`);
      }
    }
    schedule(room);
    broadcast(room);
  });
});

function leave(room, me, explicit) {
  const inGame = room.game && room.game.phase !== 'over' && room.game.player(me.id);
  if (inGame) {
    // continua na partida como desconectado (vez é pulada) para não quebrar o jogo
    me.online = false;
    me.socketId = null;
  } else {
    room.members = room.members.filter((m) => m !== me);
  }
  sysMsg(room, `${me.name} saiu.`);
  if (room.hostId === me.id) {
    const next = room.members.find((m) => m.online && m !== me) || room.members.find((m) => m !== me);
    if (next) {
      room.hostId = next.id;
      sysMsg(room, `${next.name} agora é o anfitrião.`);
    }
  }
  if (!room.members.some((m) => m.online)) {
    if (explicit && !room.game) { clearTimers(room); rooms.delete(room.code); return; }
  }
  schedule(room);
  broadcast(room);
}

// limpeza de salas abandonadas
setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms) {
    const anyone = room.members.some((m) => m.online);
    if ((!anyone && now - room.lastActive > 1000 * 60 * 30) || now - room.lastActive > ROOM_IDLE_MS) {
      clearTimers(room);
      rooms.delete(code);
    }
  }
}, 60 * 1000).unref();

server.listen(PORT, () => console.log(`TrioWeb rodando em http://localhost:${PORT}`));

module.exports = { server, io, rooms };
