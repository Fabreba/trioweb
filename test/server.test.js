'use strict';
const test = require('node:test');
const assert = require('node:assert');
process.env.PORT = 0;
process.env.REVEAL_PAUSE_MS = 50;
const { server, rooms } = require('../server/index');
const { io: ioc } = require('socket.io-client');

const url = () => `http://127.0.0.1:${server.address().port}`;
const call = (s, ev, data) => new Promise((r) => s.emit(ev, data, r));
const nextRoom = (s) => new Promise((r) => s.once('room', r));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('sala com senha, chat, regras e partida', async (t) => {
  t.after(() => setTimeout(() => process.exit(0), 50));
  await new Promise((r) => (server.listening ? r() : server.once('listening', r)));
  const a = ioc(url(), { transports: ['websocket'] }); const b = ioc(url(), { transports: ['websocket'] }); const c = ioc(url(), { transports: ['websocket'] });
    const created = await call(a, 'create', { name: 'Ana', password: 'segredo' });
  assert.ok(created.ok);
  const bad = await call(b, 'join', { name: 'Beto', code: created.code, password: 'errada' });
  assert.strictEqual(bad.ok, false);
  assert.match(bad.error, /Senha/);
  assert.ok((await call(b, 'join', { name: 'Beto', code: created.code, password: 'segredo' })).ok);
  assert.ok((await call(c, 'join', { name: 'Caio', code: created.code.toLowerCase(), password: 'segredo' })).ok);
  // só anfitrião muda regra
  assert.strictEqual((await call(b, 'rules', { mode: 'spicy' })).ok, false);
  assert.ok((await call(a, 'rules', { mode: 'spicy', turnSeconds: 30, cartada: true })).ok);
  await call(a, 'chat', 'oi gente');
  await wait(450);
  const view = await new Promise((r) => { b.once('room', r); call(a, 'chat', 'segunda'); });
  assert.strictEqual(view.chat.at(-2).text, 'oi gente');
  assert.strictEqual(view.rules.mode, 'spicy');
  // começa
  const started = nextRoom(a);
  assert.ok((await call(a, 'start')).ok);
  const v = await started;
  assert.ok(v.game);
  const turnId = v.game.turn;
  const sockets = { [created.playerId]: a };
  const room = rooms.get(created.code);
  room.members.forEach((m, i) => { sockets[m.id] = [a, b, c][i]; });
  const cur = sockets[turnId];
  const r1 = await call(cur, 'reveal', { type: 'middle', idx: 0 });
  assert.ok(r1.ok, r1.error);
  // não-vez não joga
  const other = [a, b, c].find((s) => s !== cur);
  assert.strictEqual((await call(other, 'reveal', { type: 'middle', idx: 1 })).ok, false);
  const deadline = room.turnDeadline;
  const bid = { game:v.game.id, round:v.game.round, ids:v.game.middle.slice(0,3).map(c => c.id) };
  assert.equal((await call(cur,'cartada',bid)).ok,false);
  assert.equal((await call(other,'cartada',bid)).ok,true);
  assert.equal(room.turnDeadline,deadline);
  assert.equal((await call(other,'cartada',bid)).ok,false);
  // reconexão com token
  const tokenB = room.members[1].token;
  b.disconnect();
  await wait(50);
  const b2 = ioc(url(), { transports: ['websocket'] });
  const back = await call(b2, 'join', { code: created.code, token: tokenB });
  assert.ok(back.ok);
  assert.strictEqual(back.playerId, room.members[1].id);
  [a, b2, c].forEach((s) => s.disconnect());
  server.close();
  setTimeout(() => process.exit(0), 100);
});
