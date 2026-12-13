'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Game } = require('../server/game');

function setup(rules = {}) {
  const g = new Game(['A','B','C','D'].map(id => ({ id, name: id })), { cartada:true, ...rules }, () => 0);
  return g;
}
const payload = (g, ids) => ({ game:g.id, round:g.round, ids });
const center = g => g.middle.slice(0, 3).map(c => c.id);

test('prioridade de chegada, sigilo, acerto, sem turno extra e sem encadear', () => {
  const g = setup();
  const ids = center(g);
  g.middle.slice(0,3).forEach(c => c.v = 4);
  const before = g.viewFor('B');
  g.bid('D', payload(g, ids));
  assert.deepEqual(g.viewFor('B'), before);
  assert.equal(g.viewFor('D').bid.queued, true);
  g.bid('B', payload(g, ids));
  g.forfeitTurn();
  assert.equal(g.lastOutcome.by, 'D');
  assert.equal(g.revealed.length, 3);
  assert.throws(() => g.bid('C', payload(g,ids)));
  g.resolve();
  assert.deepEqual(g.trios[3], [4]);
  assert.equal(g.current().id,'B');
  assert.equal(g.used.has('B'), false);
  assert.throws(() => g.bid('D', payload(g, g.middle.slice(3,6).map(c => c.id))));
});

test('erro mostra todas, devolve e pula somente a próxima vez do autor', () => {
  const g = setup();
  g.middle[0].v = 1; g.middle[1].v = 2;
  g.bid('C',payload(g,center(g)));
  g.forfeitTurn();
  assert.equal(g.revealed.length,3);
  g.resolve();
  assert.ok(g.middle.every(c => !c.up));
  assert.equal(g.current().id,'B');
  g.forfeitTurn();
  assert.equal(g.current().id,'D');
  for (let i=0;i<3;i++) g.forfeitTurn();
  assert.equal(g.current().id,'C');
});

test('trinca normal invalida a primeira aposta e a próxima ganha com o sete', () => {
  const g = setup();
  g.middle.slice(0,3).forEach(c => c.v = 1);
  g.middle.slice(3,6).forEach(c => c.v = 7);
  g.bid('B',payload(g,center(g)));
  g.bid('D',payload(g,g.middle.slice(3,6).map(c => c.id)));
  for (let idx=0;idx<3;idx++) g.reveal('A',{type:'middle',idx});
  g.resolve();
  assert.equal(g.used.has('B'),false);
  assert.equal(g.lastOutcome.by,'D');
  g.resolve();
  assert.deepEqual(g.winner.playerIds,['D']);
});

test('recusa espectador, vez própria, duplicatas, interior, repetição e envio atrasado', () => {
  const g = setup({allowOwnHand:false});
  const data = payload(g,center(g));
  for (const who of ['A','X']) assert.throws(() => g.bid(who,data));
  for (const id of [g.players[1].hand[0].id, g.players[0].hand[1].id, data.ids[1], -1])
    assert.throws(() => g.bid('B',payload(g,[id,...data.ids.slice(1)])));
  g.bid('B',data);
  assert.throws(() => g.bid('B',data));
  g.forfeitTurn(); g.resolve();
  assert.throws(() => g.bid('D',data));
  const off = setup({cartada:false});
  assert.throws(() => off.bid('B',payload(off,center(off))));
});

test('pontas sucessivas e troca de times após Cartada', () => {
  const g = setup({teams:true});
  for (const p of g.players) g.chooseSwap(p.id,p.hand[0].id);
  const cards = g.players[0].hand.slice(0,3);
  cards.forEach(c => c.v = 5);
  g.bid('D',payload(g,cards.map(c=>c.id)));
  g.forfeitTurn(); g.resolve();
  assert.equal(g.phase,'swap');
  assert.deepEqual(Object.keys(g.pendingSwaps),['A','C']);
  assert.deepEqual(g.trios[1],[5]);
});
