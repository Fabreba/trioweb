'use strict';
const test = require('node:test');
const assert = require('node:assert');
process.env.PORT = 0;
process.env.METRICS_TOKEN = require('node:crypto').randomBytes(32).toString('hex');
process.env.REVEAL_PAUSE_MS = 50;
const { server, rooms } = require('../server/index');
const { io: ioc } = require('socket.io-client');

const url = () => `http://127.0.0.1:${server.address().port}`;
const call = (s, ev, data) => new Promise((r) => s.emit(ev, data, r));
const nextRoom = (s) => new Promise((r) => s.once('room', r));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('pausa do evento protege a troca e preserva o relógio', {timeout:12000}, async t => {
  t.after(() => setTimeout(() => process.exit(0), 50));
  if (!server.listening) await new Promise(resolve => server.once('listening',resolve));
  const connect = () => ioc(url(), {transports:['websocket'],extraHeaders:{Origin:url()}});
  const a = connect(), b = connect();
  t.after(() => { a.disconnect(); b.disconnect(); });
  const {code,playerId,token} = await call(a,'create',{name:'Lia'});
  assert.ok((await call(b,'join',{code,name:'Caio'})).ok);
  assert.ok((await call(a,'rules',{jaguar:true,windEvery:0,cartada:true,turnSeconds:30})).ok);
  assert.ok((await call(a,'start')).ok);
  const room = rooms.get(code);
  const game = room.game;
  game.rng = () => 0;
  game.middle[0].v = 1;
  game.middle[1].v = 2;
  const cur = game.current().id === playerId ? a : b;
  let latest;
  b.on('room', view => { latest = view; });
  for (const step of [0,1]) {
    assert.ok((await call(cur,'reveal',{game:game.id,round:0,step,type:'middle',idx:step})).ok);
  }
  while (!latest?.scene) await wait(10);
  assert.equal(latest.scene.kind,'jaguar');
  assert.equal(latest.turnDeadline,null);
  const ref = {game:game.id,round:game.round};
  const action = {...ref,cardId:game.players.find(p=>p.id===playerId).hand[0].id};
  const attempts = {
    reveal: {...ref,step:0,type:'middle',idx:0},
    cartada: {...ref,ids:game.middle.slice(0,3).map(c=>c.id)},
    swap: action
  };
  for (const [event,payload] of Object.entries(attempts)) {
    assert.match((await call(a,event,payload)).error,/fim do evento/,event);
  }
  const end = room.scene.endsAt;
  assert.ok((await call(b,'chat','oi')).ok);
  assert.equal(room.scene.endsAt,end);
  a.disconnect();
  await wait(80);
  const back = connect();
  t.after(() => back.disconnect());
  const restored = nextRoom(back);
  assert.ok((await call(back,'join',{code,token})).ok);
  const view = await restored;
  assert.ok(view.scene.remaining > 0 && view.scene.remaining < view.scene.duration);
  assert.equal(view.turnDeadline,null);
  assert.equal(room.scene.endsAt,end);
  while (latest.scene) await wait(10);
  assert.ok(latest.turnDeadline - Date.now() > 11000);
  assert.ok((await call(back,'swap',action)).ok);
});
