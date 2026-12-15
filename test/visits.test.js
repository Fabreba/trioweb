'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {Game} = require('../server/game');
const {valid} = require('../server/security');
function setup(kind,n=3) {
  const g = new Game(Array.from({length:n},(_,i)=>({id:String(i),name:'P'+i})),
    {windEvery:0,[kind]:true},()=>0);
  return g;
}
const deck = g => [...g.players.flatMap(p=>p.hand),...g.middle.filter(Boolean)].map(c=>c.v).sort((a,b)=>a-b);
test('arara anuncia um par real e a pista é pública',()=>{
  const g=setup('macaw');
  g.players[0].hand[0].v=g.players[0].hand[1].v=3;
  g.forfeitTurn();
  assert.match(g.visit.hint,/número 3!/);
  assert.deepEqual(g.viewFor('0').visit,g.viewFor('plateia').visit);
  assert.ok(g.viewFor('plateia').players.every(p=>p.hand.every(c=>c.v===null)));
});
test('arara sem pares escolhe uma carta presente no centro',()=>{
  const g=setup('macaw');
  g.players.forEach(p=>p.hand.forEach((c,i)=>c.v=i+1));
  g.forfeitTurn();
  assert.ok(g.visit.hint.includes('um '+g.middle[0].v+' '));
});
test('macaco troca uma por pessoa, sem repetir o centro nem perder cartas',()=>{
  for (let n=2;n<=6;n++) {
    const g=setup('monkey',n), before=deck(g);
    const hands=g.players.map(p=>p.hand.slice()), center=g.middle.slice();
    g.forfeitTurn();
    assert.equal(new Set(g.visit.positions).size,n);
    g.players.forEach((p,i)=>{
      assert.equal(p.hand.length,hands[i].length);
      assert.equal(p.hand.filter(c=>center.includes(c)).length,1);
      assert.equal(g.middle.filter(c=>hands[i].includes(c)).length,1);
      assert.ok(p.hand.every((c,j)=>!j||p.hand[j-1].v<=c.v));
    });
    assert.deepEqual(deck(g),before);
  }
});
test('macaco só aparece se puder trocar com todos',()=>{
  const g=setup('monkey');
  g.middle.fill(null,2);
  const before=deck(g);
  g.forfeitTurn();
  assert.equal(g.visit,null);
  assert.deepEqual(deck(g),before);
});
test('onça aceita só os dois sorteados, protege as escolhas e completa o prazo',()=>{
  const g=setup('jaguar'), before=deck(g);
  g.forfeitTurn();
  const [a,b]=g.friends.map(id=>g.player(id));
  const other=g.players.find(p=>p!==a&&p!==b);
  const sent=a.hand.at(-1), oldId=sent.id;
  assert.throws(()=>g.chooseSwap(other.id,other.hand[0].id));
  g.chooseSwap(a.id,oldId);
  assert.deepEqual(g.viewFor(b.id).swap.waiting,[b.id]);
  assert.throws(()=>g.chooseSwap(a.id,oldId));
  g.finishFriends();
  assert.ok(b.hand.includes(sent));
  assert.notEqual(sent.id,oldId);
  assert.equal(g.phase,'playing');
  assert.deepEqual(deck(g),before);
});
test('onça termina assim que os dois escolhem, mesmo se desligada no meio',()=>{
  const g=setup('jaguar',2);
  g.forfeitTurn();
  g.rules.jaguar=false;
  const [a,b]=g.players, x=a.hand[0], y=b.hand[0];
  g.chooseSwap(a.id,x.id);
  g.chooseSwap(b.id,y.id);
  assert.ok(a.hand.includes(y)&&b.hand.includes(x));
  assert.equal(g.friends,null);
  g.forfeitTurn();
  assert.equal(g.visit,null);
});
test('ventania tem prioridade e o sorteio respeita a chance de visita',()=>{
  const g=setup('monkey');
  g.rules.windEvery=1;
  g.forfeitTurn();
  assert.equal(g.visit,null);
  g.rules.windEvery=0;
  g.rng=()=>.8;
  g.forfeitTurn();
  assert.equal(g.visit,null);
});
test('controle ao vivo aceita apenas as regras de eventos',()=>{
  assert.ok(valid('eventRule',{key:'macaw',value:true}));
  assert.ok(valid('eventRule',{key:'windEvery',value:0}));
  assert.ok(!valid('eventRule',{key:'windEvery',value:21}));
  assert.ok(!valid('eventRule',{key:'teams',value:true}));
  assert.ok(!valid('eventRule',{key:'monkey',value:1}));
});
