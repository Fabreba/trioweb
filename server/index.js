'use strict';
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const { Server } = require('socket.io');
const { Game, DEFAULT_RULES, sanitizeRules, computeDeal, duelRules } = require('./game');

const PORT = process.env.PORT || 3000;
const REVEAL_PAUSE_MS = Number(process.env.REVEAL_PAUSE_MS || 2200);
const ROOM_IDLE_MS = 1000 * 60 * 60 * 3; // sala vazia/inativa some depois de 3h

const { Quota, source, valid, hashPassword, originAllowed, headers } = require('./security');
const { observe } = require('./metrics');
const { recordResult, ranking } = require('./ranking');
const quota = new Quota();
const connections = new Map();
const MAX_ROOMS = 150;
const MAX_SOCKETS = 500;
const RECONNECT_MS = 30 * 60 * 1000;
const app = express();
app.disable('x-powered-by');
app.use(headers);
app.use(express.static(path.join(__dirname, '..', 'public')));
app.get('/health', (_req, res) => res.json({ ok: true }));
const server = http.createServer(app);
server.headersTimeout = 15000;
server.requestTimeout = 30000;
const io = new Server(server, {
  cors: { origin: false }, maxHttpBufferSize: 8192, perMessageDeflate: false,
  connectTimeout: 12000, allowEIO3: false,
  allowRequest(req, done) {
    const key = source(req);
    const allowed = originAllowed(req) && io.engine.clientsCount < MAX_SOCKETS &&
      quota.take('connect:' + key, 80, 60000);
    if (!allowed) stats.limited++;
    done(null, allowed);
  }
});
io.engine.use(headers);

/** @type {Map<string, any>} */
const rooms = new Map();
const { stats, record } = observe(app, io, rooms);

function newCode() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code;
  do {
    code = Array.from({ length: 5 }, () => letters[crypto.randomInt(letters.length)]).join('');
  } while (rooms.has(code));
  return code;
}

function cleanName(name) {
  return String(name || '').replace(/\s+/g, ' ').trim().slice(0, 20);
}

function lobbyView(room, viewerId) {
  return {
    code: room.code,
    hostId: room.hostId,
    you: viewerId,
    ranking: ranking(room),
    hasPassword: !!room.pwHash,
    rules: room.rules,
    players: room.members.filter((m) => !m.spectator).map((m) => ({ id: m.id, name: m.name, online: m.online })),
    spectators: room.members.filter((m) => m.spectator).map((m) => ({ id: m.id, name: m.name, online: m.online })),
    chat: room.chat.slice(-100),
    game: room.game ? room.game.viewFor(viewerId) : null,
    turnDeadline: room.turnDeadline || null,
    scene: room.scene ? { kind: room.scene.kind, duration: room.scene.duration,
      remaining: Math.max(0,room.scene.endsAt - Date.now()) } : null,
    dealPreview: dealPreview(room),
  };
}

function dealPreview(room) {
  const n = room.members.filter((m) => !m.spectator).length;
  const duel = duelRules(room.rules, n);
  try {
    const d = computeDeal(room.rules, Math.max(2, n));
    return { ok: true, ...d, players: n, duel };
  } catch (e) {
    return { ok: false, error: e.message, players: n, duel };
  }
}

function broadcast(room) {
  if (room.members.some(m => m.online)) room.emptySince = null;
  else room.emptySince ??= Date.now();
  for (const m of room.members) {
    if (m.socketId) io.to(m.socketId).emit('room', lobbyView(room, m.id));
  }
}

function sysMsg(room, text) {
  room.chat.push({ id: crypto.randomUUID(), sys: true, text, t: Date.now() });
  if (room.chat.length > 200) room.chat.shift();
}

const sceneLengths = { macaw: 2600, monkey: 2100, jaguar: 2400, wind: 1600 };

// Só uma mudança de turno abre a cena. Presença e chat não reiniciam o relógio.
function afterAction(room, previousRound) {
  const g = room.game;
  const kind = g.windRound === g.round ? 'wind' : g.visit?.kind;
  if (g.round !== previousRound && kind) {
    const duration = sceneLengths[kind];
    room.turnDeadline = null;
    room.scene = {kind, duration, endsAt: Date.now() + duration};
    room.scene.timer = setTimeout(() => {
      room.scene = null;
      schedule(room);
      broadcast(room);
    }, duration);
  } else schedule(room);
  broadcast(room);
}

function requireOpenTable(room) {
  if (room.scene) throw new Error('Aguarde o fim do evento.');
}

function clearTimers(room) {
  clearTimeout(room.scene?.timer);
  room.scene = null;
  clearTimeout(room.resolveTimer);
  clearTimeout(room.turnTimer);
  room.resolveTimer = null;
  room.turnTimer = null;
  room.turnDeadline = null;
}

// Agenda o que for preciso depois de cada mudança no jogo.
function schedule(room, presence = false) {
  const g = room.game;
  if (!g || room.scene) return;
  const currentOnline = room.members.some(m => m.id === g.current().id && m.online);
  if (g.friends) {
    if (room.turnTimer) return;
    room.turnDeadline = Date.now() + 12000;
    room.turnTimer = setTimeout(() => {
      room.turnTimer = null;
      g.finishFriends();
      schedule(room);
      broadcast(room);
    }, 12000);
    return;
  }
  if (presence && room.timerOnline === currentOnline && room.turnTimer) return;
  const remaining = room.turnDeadline ? Math.max(1, room.turnDeadline - Date.now()) : 0;
  room.timerOnline = currentOnline;
  clearTimeout(room.turnTimer);
  room.turnTimer = null;
  room.turnDeadline = null;
  if (g.phase === 'resolving' && !room.resolveTimer) {
    room.resolveTimer = setTimeout(() => {
      room.resolveTimer = null;
      const round = g.round;
      g.resolve();
      if (g.phase === 'over') onGameOver(room);
      afterAction(room, round);
    }, g.lastOutcome.cartada ? Math.min(1800, REVEAL_PAUSE_MS) : REVEAL_PAUSE_MS);
    return;
  }
  if (g.phase === 'playing') {
    const cur = room.members.find((m) => m.id === g.current().id);
    const offline = !cur || !cur.online;
    const secs = g.rules.turnSeconds;
    let ms = offline ? 20000 : secs * 1000;
    if (presence && remaining && ms) ms = Math.min(ms,remaining);
    if (ms > 0) {
      room.turnDeadline = Date.now() + ms;
      room.turnTimer = setTimeout(() => {
        room.turnTimer = null;
        sysMsg(room, offline ? `${g.current().name} está desconectado: vez pulada.` : `Tempo esgotado para ${g.current().name}.`);
        const round = g.round;
        g.forfeitTurn();
        afterAction(room, round);
      }, ms);
    }
  }
}

function onGameOver(room) {
  const g = room.game;
  recordResult(room);
  sysMsg(room, g.winner.draw ? `Empate entre ${g.winnerNames()}.` :
    `🏆 ${g.winnerNames()} ${g.winner.playerIds.length > 1 ? 'venceram' : 'venceu'}! (${g.winner.reason})`);
}

function getRoom(socket) {
  const room = rooms.get(socket.data.code);
  if (!room) throw new Error('Sala não encontrada.');
  const me = room.members.find((m) => m.id === socket.data.playerId);
  if (!me || !me.online || me.socketId !== socket.id) throw new Error('Sessão encerrada.');
  return { room, me };
}

function handler(socket, fn) {
  return async (value, reply) => {
    const cb = typeof value === 'function' ? value : typeof reply === 'function' ? reply : () => {};
    const start = performance.now();
    if (socket.data.busy) return cb({ok:false, error:'Aguarde a ação anterior.'});
    socket.data.busy = true;
    try {
      const res = await fn(typeof value === 'function' ? undefined : value);
      const room = rooms.get(socket.data.code);
      if (room) room.lastActive = Date.now();
      cb({ok:true, ...(res || {})});
    } catch (e) {
      stats.rejected++;
      socket.data.flag();
      const expected = e.constructor === Error && !e.code;
      if (!expected) stats.errors++;
      cb({ok:false, error: expected ? e.message : 'Ação indisponível.'});
    } finally {
      socket.data.busy = false;
      record(start);
    }
  };
}

function detach(socket) {
  if (!socket) return;
  socket.leave(socket.data.code);
  socket.data.code = null;
  socket.data.playerId = null;
  socket.emit('kicked');
}

function tokenDigest(token) {
  return crypto.createHash('sha256').update(token).digest();
}

function attach(socket, room, member) {
  if (member.socketId && member.socketId !== socket.id) detach(io.sockets.sockets.get(member.socketId));
  const token = crypto.randomBytes(32).toString('hex');
  member.tokenDigest = tokenDigest(token);
  member.expires = null;
  socket.data.code = room.code;
  socket.data.playerId = member.id;
  member.socketId = socket.id;
  member.online = true;
  if (!member.spectator && !room.members.some(m => m.id === room.hostId)) room.hostId = member.id;
  socket.join(room.code);
  return token;
}

io.use((socket,next) => {
  const key = source(socket.request);
  const count = connections.get(key) || 0;
  if (count >= 40 || io.engine.clientsCount > MAX_SOCKETS) {
    stats.limited++;
    return next(new Error('Limite de conexões atingido.'));
  }
  connections.set(key,count+1);
  socket.conn.once('close', () => {
    const remaining = (connections.get(key) || 1)-1;
    if (remaining > 0) connections.set(key,remaining);
    else connections.delete(key);
  });
  next();
});

io.on('connection', (socket) => {
  const ip = source(socket.request);
  const local = new Quota(24);
  // Alertas agregados, sem bloquear por velocidade de reação isolada.
  function flag() {
    if (!local.take('irregular',12,30000) && local.take('flag',1,60000)) stats.alerts++;
  }
  socket.data.flag = flag;
  socket.use((packet, next) => {
    const [event, ...args] = packet;
    stats.messages++;
    const cb = typeof args.at(-1) === 'function' ? args.pop() : () => {};
    function reject(message, kind) {
      stats.rejected++;
      stats[kind]++;
      flag();
      cb({ ok:false, error:message });
    }
    const auth = event === 'join' || event === 'create';
    if (!local.take('all',30,5000) || !quota.take('messages:'+ip,300,5000) ||
        (auth && !quota.take('entry:'+ip,40,60000)) ||
        (event === 'create' && !quota.take('create:'+ip,8,60000)) ||
        (event === 'setPassword' && !local.take('password',3,60000)) ||
        (event === 'chat' && !local.take('chat',8,10000)) ||
        (!auth && !local.take('play',15,3000))) {
      return reject('Muitas ações. Aguarde alguns segundos.', 'limited');
    }
    if (args.length > 1 || !valid(event,args[0])) return reject('Pedido inválido.', 'invalid');
    if (auth && socket.data.code) return reject('Saia da sala atual primeiro.', 'invalid');
    next();
  });
  socket.on('create', handler(socket, async (data = {}) => {
    if (rooms.size >= MAX_ROOMS) throw new Error('Limite de salas atingido.');
    const name = cleanName(data.name);
    if (!name) throw new Error('Digite seu apelido.');

    const salt = crypto.randomBytes(16).toString('hex');
    const pwHash = data.password ? await hashPassword(data.password, salt) : null;
    if (!socket.connected || rooms.size >= MAX_ROOMS) throw new Error('Sala indisponível.');
    const code = newCode();
    const member = { id: crypto.randomUUID(), name, online: true, spectator: false };
    const room = {
      code,
      salt,
      pwHash,
      hostId: member.id,
      members: [member],
      rules: sanitizeRules(data.rules || DEFAULT_RULES),
      chat: [],
      game: null,
      lastActive: Date.now(),
    };
    rooms.set(code, room);
    sysMsg(room, `${name} criou a sala.`);
    const token = attach(socket, room, member);
    broadcast(room);
    return { code, playerId: member.id, token };
  }));

  socket.on('join', handler(socket, async (data = {}) => {
    const code = String(data.code || '').trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) throw new Error('Sala não encontrada. Confira o código.');
    // reconexão
    if (data.token) {
      const digest = tokenDigest(data.token);
      const back = room.members.find(m => m.tokenDigest && crypto.timingSafeEqual(m.tokenDigest,digest));
      if (back && (!back.expires || back.expires > Date.now())) {
        stats.reconnects++;
        const token = attach(socket, room, back);
        sysMsg(room, `${back.name} voltou.`);
        schedule(room,true);
        broadcast(room);
        return { code, playerId: back.id, token };
      }
      throw new Error('Sessão expirada.');
    }
    const expected = room.pwHash;
    if (expected) {
      if (!quota.take('protected:'+ip,12,60000)) throw new Error('Aguarde antes de tentar de novo.');
      const actual = await hashPassword(data.password || '',room.salt);
      if (!crypto.timingSafeEqual(actual,expected)) throw new Error('Senha incorreta.');
    }
    if (!socket.connected || rooms.get(code) !== room || room.pwHash !== expected) throw new Error('Tente entrar novamente.');
    const name = cleanName(data.name);
    if (!name) throw new Error('Digite seu apelido.');
    if (room.members.some((m) => m.name.toLowerCase() === name.toLowerCase())) throw new Error('Já tem alguém com esse apelido na sala.');
    if (room.members.length >= 20) throw new Error('Sala cheia.');
    const players = room.members.filter((m) => !m.spectator).length;
    const spectator = !!room.game || players >= 6;
    const member = { id: crypto.randomUUID(), name, online: true, spectator };
    room.members.push(member);
    sysMsg(room, spectator ? `${name} entrou para assistir.` : `${name} entrou na sala.`);
    const token = attach(socket, room, member);
    broadcast(room);
    return { code, playerId: member.id, token };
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

  socket.on('eventRule', handler(socket, ({key,value}) => {
    const {room,me} = getRoom(socket);
    if (room.hostId !== me.id) throw new Error('Só o anfitrião pode mudar os eventos.');
    room.rules[key] = value;
    if (room.game) room.game.rules[key] = value;
    broadcast(room);
  }));

  socket.on('rules', handler(socket, (rules) => {
    const { room, me } = getRoom(socket);
    if (me.id !== room.hostId) throw new Error('Só o anfitrião muda as regras.');
    if (room.game && room.game.phase !== 'over') throw new Error('Espere a partida acabar.');
    room.rules = sanitizeRules(rules);
    broadcast(room);
  }));

  socket.on('setPassword', handler(socket, async (pw) => {
    const { room, me } = getRoom(socket);
    if (me.id !== room.hostId) throw new Error('Só o anfitrião muda a senha.');
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = pw ? await hashPassword(pw, salt) : null;
    if (getRoom(socket).room !== room || me.id !== room.hostId) throw new Error('Sessão alterada.');
    room.salt = salt;
    room.pwHash = hash;
    sysMsg(room, pw ? 'O anfitrião definiu uma nova senha.' : 'O anfitrião removeu a senha.');
    broadcast(room);
  }));

  socket.on('seat', handler(socket, (data = {}) => {
    // anfitrião reordena / alterna jogador e espectador
    const { room, me } = getRoom(socket);
    if (room.game && room.game.phase !== 'over') throw new Error('Espere a partida acabar.');
    const target = room.members.find((m) => m.id === data.playerId);
    if (!target) throw new Error('Jogador não encontrado.');
    if (me.id !== room.hostId && (target.id !== me.id || !['play','spectate'].includes(data.action))) throw new Error('Só o anfitrião organiza a mesa.');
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
      if (target.socketId) detach(io.sockets.sockets.get(target.socketId));
      sysMsg(room, `${target.name} foi removido da sala.`);
    }
    if (data.action === 'host' && me.id === room.hostId) {
      if (!target.online || target.spectator) throw new Error('Escolha um jogador conectado.');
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
    if (players.some(p => !p.online)) throw new Error('Remova os jogadores desconectados antes de iniciar.');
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
    requireOpenTable(room);
    if (!room.game) throw new Error('Nenhuma partida em andamento.');
    const g = room.game;
    if (g.id !== action.game || g.round !== action.round || g.revealed.length !== action.step)
      throw new Error('Jogada desatualizada.');
    const res = g.reveal(me.id, action);
    if (res.result === 'trio') sysMsg(room, `✨ ${me.name} achou a trinca de ${res.v}!`);
    schedule(room);
    broadcast(room);
    return res;
  }));

  socket.on('cartada', handler(socket, data => {
    const { room, me } = getRoom(socket);
    requireOpenTable(room);
    if (!room.game || me.socketId !== socket.id) throw new Error('Partida indisponível.');
    room.game.bid(me.id, data);
    // Não reinicia o relógio nem avisa os adversários.
    socket.emit('room', lobbyView(room, me.id));
  }));

  socket.on('swap', handler(socket, (data) => {
    const { room, me } = getRoom(socket);
    requireOpenTable(room);
    if (!room.game) throw new Error('Nenhuma partida em andamento.');
    if (room.game.id !== data.game || room.game.round !== data.round) throw new Error('Troca desatualizada.');
    room.game.chooseSwap(me.id, data.cardId);
    schedule(room);
    broadcast(room);
  }));

  socket.on('leave', handler(socket, () => {
    const { room, me } = getRoom(socket);
    me.tokenDigest = null;
    leave(room, me, true);
    socket.leave(room.code);
    socket.data.code = null;
  }));

  socket.on('disconnect', () => {
    stats.disconnects++;
    const room = rooms.get(socket.data.code);
    if (!room) return;
    const me = room.members.find((m) => m.socketId === socket.id);
    if (!me) return;
    me.online = false;
    me.expires = Date.now() + RECONNECT_MS;
    me.socketId = null;
    sysMsg(room, `${me.name} desconectou.`);
    if (room.hostId === me.id) {
      const next = room.members.find((m) => m.online && !m.spectator);
      if (next) {
        room.hostId = next.id;
        sysMsg(room, `${next.name} agora é o anfitrião.`);
      }
    }
    schedule(room,true);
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
    const next = room.members.find((m) => m.online && !m.spectator && m !== me);
    if (next) {
      room.hostId = next.id;
      sysMsg(room, `${next.name} agora é o anfitrião.`);
    }
  }
  if (!room.members.some((m) => m.online)) {
    if (explicit && !room.game) { clearTimers(room); rooms.delete(room.code); return; }
  }
  schedule(room,true);
  broadcast(room);
}

// limpeza de salas abandonadas
setInterval(() => {
  const now = Date.now();
  quota.prune(now);
  for (const [code, room] of rooms) {
    const anyone = room.members.some((m) => m.online);
    if (!room.game && anyone) {
      const size = room.members.length;
      room.members = room.members.filter(m => m.online || !m.expires || m.expires > now);
      if (room.members.length !== size) broadcast(room);
    }
    if ((!anyone && now - room.emptySince >= RECONNECT_MS) || now - room.lastActive > ROOM_IDLE_MS) {
      clearTimers(room);
      rooms.delete(code);
      for (const m of room.members) if (m.socketId) detach(io.sockets.sockets.get(m.socketId));
    }
  }
}, 60 * 1000).unref();

server.listen(PORT, () => console.log(`TrioWeb rodando em http://localhost:${PORT}`));

module.exports = { server, io, rooms };
