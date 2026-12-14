'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Game, sanitizeRules } = require('../server/game');

const game = windEvery => new Game(['A','B','C'].map(id => ({id, name:id})),
  {windEvery, cartada:true}, () => 0);
const ids = g => g.middle.map(c => c?.id);

test('ventania respeita frequência, preserva espaços e sincroniza espectadores', () => {
  const g = game(2);
  g.middle[2] = null;
  const before = ids(g);
  const hands = structuredClone(g.players);
  g.forfeitTurn();
  assert.deepEqual(ids(g), before);
  g.forfeitTurn();
  assert.equal(g.windRound, 2);
  assert.equal(g.middle[2], null);
  assert.deepEqual(new Set(ids(g)), new Set(before));
  g.middle.forEach((c,i) => { if (c) assert.notEqual(c.id, before[i]); });
  assert.deepEqual(g.players, hands);
  for (const viewer of ['A','B','C','plateia']) {
    const view = g.viewFor(viewer);
    assert.deepEqual(ids(view), ids(g));
    assert.equal(view.windRound, 2);
    assert.ok(view.middle.every(c => !c || c.v === null));
  }
  const moved = ids(g);
  g.forfeitTurn();
  assert.deepEqual(ids(g), moved);
  g.forfeitTurn();
  assert.equal(g.windRound, 4);
});

test('zero desliga, padrão é quatro e uma carta sozinha não dispara o evento', () => {
  assert.equal(sanitizeRules().windEvery,4);
  assert.equal(sanitizeRules({windEvery:50}).windEvery,20);
  const g = game(0);
  const before = ids(g);
  for (let i=0;i<8;i++) g.forfeitTurn();
  assert.deepEqual(ids(g),before);
  const single = game(1);
  single.middle.fill(null,1);
  single.forfeitTurn();
  assert.equal(single.windRound,null);
});

test('Cartada resolve nas posições originais antes da ventania', () => {
  const g = game(1);
  const before = ids(g);
  g.middle.slice(0,3).forEach(c => c.v = 3);
  g.bid('B',{game:g.id,round:g.round,ids:before.slice(0,3)});
  g.forfeitTurn();
  assert.deepEqual(ids(g),before);
  assert.equal(g.windRound,null);
  g.resolve();
  assert.deepEqual(g.trios[1],[3]);
  assert.deepEqual(g.middle.slice(0,3),[null,null,null]);
  assert.equal(g.windRound,1);
  assert.notEqual(g.middle[3].id,before[3]);
});

test('erro devolve as cartas antes da troca e o próximo clique usa a nova posição', () => {
  const g = game(1);
  const before = ids(g);
  g.middle[0].v = 1;
  g.middle[1].v = 2;
  const pick = idx => g.reveal(g.current().id,{type:'middle',idx});
  pick(0); pick(1);
  assert.deepEqual(ids(g),before);
  g.resolve();
  assert.ok(g.middle.every(c => !c.up));
  pick(0);
  assert.notEqual(g.revealed[0].cardId,before[0]);
  assert.equal(g.revealed[0].cardId,g.middle[0].id);
});
