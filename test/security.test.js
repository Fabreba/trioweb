'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { Game } = require('../server/game');
const { Quota, valid, originAllowed, hashPassword } = require('../server/security');

test('cotas isoladas, reposição gradual e remoção de chaves', () => {
  const q = new Quota(2);
  assert.ok(q.take('a',2,1000,0));
  assert.ok(q.take('a',2,1000,0));
  assert.equal(q.take('a',2,1000,499),false);
  assert.ok(q.take('a',2,1000,500));
  assert.ok(q.take('b',1,1000,0));
  assert.equal(q.take('c',1,1000,0),false);
  q.prune(1500);
  assert.ok(q.take('c',1,1000,1500));
});

test('origem exata para upgrade e polling de mesma origem', () => {
  const host = 'mesa.example';
  const allowed = 'https://' + host;
  const check = extra => originAllowed({headers:{host, ...extra}},allowed);
  assert.ok(check({origin:allowed,upgrade:'websocket'}));
  assert.ok(check({'sec-fetch-site':'same-origin'}));
  assert.equal(check({upgrade:'websocket'}),false);
  assert.equal(check({origin:'null'}),false);
  assert.equal(check({origin:'https://outra.example'}),false);
  assert.equal(check({origin:'http://mesa.example'}),false);
});

test('eventos aceitam somente o contrato definido', () => {
  assert.ok(valid('rules',{cartada:true,mode:'simple',turnSeconds:30}));
  assert.ok(valid('create',{name:'Ana'}));
  assert.ok(valid('leave',null));
  assert.ok(valid('cartada',{game:'abc',round:0,ids:[1,2,3]}));
  assert.ok(!valid('chat','x'.repeat(301)));
  assert.ok(!valid('rules',{teams:'false'}));
  assert.ok(!valid('seat',{action:'outro',playerId:'p1'}));
  assert.ok(!valid('reveal',{game:'abc',round:0,step:0,type:'middle',idx:-1}));
  assert.ok(!valid('join',{code:'AAAAA',token:'abc'}));
  assert.ok(!valid('create',{name:'Ana',host:true}));
  assert.ok(!valid('swap',null));
  assert.ok(!valid('desconhecido',{}));
});

test('derivação de senha depende do sal',async () => {
  const first = await hashPassword('teste','sal1');
  assert.equal(first.length,32);
  assert.notDeepEqual(first,await hashPassword('teste','sal2'));
});

const players = ['A','B','C','D'].map(id => ({id,name:id}));
test('jogadores, observadores e adversários recebem somente as faces permitidas', () => {
  const game = new Game(players,{});
  for (const id of ['A','B','C','D','plateia']) {
    const view = game.viewFor(id);
    assert.ok(view.middle.every(c => c.v === null));
    for (const p of view.players) {
      assert.ok(p.hand.every(c => (c.v !== null) === (p.id === id)));
    }
  }
  const ids = [...game.middle,...game.players.flatMap(p=>p.hand)].map(c=>c.id);
  assert.equal(new Set(ids).size,36);
  assert.ok(ids.every(Number.isSafeInteger));
  const other = game.players.find(p=>p !== game.current());
  game.reveal(game.current().id,{type:'hand',playerId:other.id,end:'low'});
  assert.equal(game.viewFor('plateia').players.flatMap(p=>p.hand).filter(c=>c.v !== null).length,1);
});

test('troca confirmada é única e permanece privada', () => {
  const game = new Game(players,{teams:true});
  const p = game.players[0];
  game.chooseSwap(p.id,p.hand[0].id);
  assert.throws(()=>game.chooseSwap(p.id,p.hand[1].id));
  assert.equal(game.viewFor('plateia').swap.mustChoose,false);
  assert.equal(game.viewFor('B').swap.cardId,undefined);
});
