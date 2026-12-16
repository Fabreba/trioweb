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
      const received = p.hand.find(c=>center.includes(c));
      const sent = hands[i].find(c=>!p.hand.includes(c));
      assert.deepEqual(g.viewFor(p.id).exchange,{sent:sent.v,received:received.v,cardId:received.id});
      assert.equal(g.viewFor('plateia').exchange,null);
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
  assert.equal(g.viewFor(a.id).exchange,null);
  const back = b.hand[0];
  g.finishFriends();
  assert.deepEqual(g.viewFor(a.id).exchange,{sent:sent.v,received:back.v,cardId:back.id});
  assert.equal(g.viewFor(other.id).exchange,null);
  assert.equal(g.viewFor('plateia').exchange,null);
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

test('um único sorteio respeita os quatro percentuais e a chance de não acontecer nada',()=>{
  const counts = {macaw:0,monkey:0,jaguar:0,wind:0,none:0};
  for (let i=0;i<100;i++) {
    const g=setup('macaw');
    Object.assign(g.rules,{monkey:true,jaguar:true,windRandom:true,windEvery:1,
      macawChance:10,monkeyChance:15,jaguarChance:20,windChance:25});
    g.rng=()=>(i+.5)/100;
    g.forfeitTurn();
    assert.ok(!(g.visit && g.windRound === g.round));
    counts[g.windRound === g.round ? 'wind' : g.visit?.kind || 'none']++;
  }
  assert.deepEqual(counts,{macaw:10,monkey:15,jaguar:20,wind:25,none:30});
});
test('soma acima de 100 é proporcional e eventos a zero ficam fora',()=>{
  const g=setup('macaw');
  Object.assign(g.rules,{macawChance:0,monkey:true,monkeyChance:50,windRandom:true,windChance:100});
  g.rng=()=>.33;
  g.forfeitTurn();
  assert.equal(g.visit.kind,'monkey');
  g.rng=()=>.34;
  g.forfeitTurn();
  assert.equal(g.windRound,g.round);
  g.rules.wind=false;
  g.rules.monkey=false;
  g.rng=()=>0;
  g.forfeitTurn();
  assert.equal(g.visit,null);
  assert.notEqual(g.windRound,g.round);
});
test('valida os limites de cada controle ao vivo',()=>{
  for (const key of ['macawChance','monkeyChance','jaguarChance','windChance']) {
    for (const value of [0,1,100]) assert.ok(valid('eventRule',{key,value}));
    for (const value of [-1,0.1,101,'10',true]) assert.ok(!valid('eventRule',{key,value}));
  }
  assert.ok(valid('eventRule',{key:'windRandom',value:true}));
  assert.ok(!valid('eventRule',{key:'windRandom',value:1}));
});

test('todos os bichos podem seguir intervalos, sem depender da chance',()=>{
  for (const kind of ['macaw','monkey','jaguar']) {
    const g=setup(kind);
    g.rules[kind+'Random']=false;
    g.rules[kind+'Every']=2;
    g.rules[kind+'Chance']=0;
    g.forfeitTurn();
    assert.equal(g.visit,null);
    g.forfeitTurn();
    assert.equal(g.visit.kind,kind);
    if (g.friends) g.finishFriends();
    g.forfeitTurn();
    assert.equal(g.viewFor('0').exchange,null);
    assert.equal(g.visit,null);
    assert.ok(valid('eventRule',{key:kind+'Random',value:false}));
    assert.ok(valid('eventRule',{key:kind+'Every',value:3}));
    assert.ok(!valid('eventRule',{key:kind+'Every',value:21}));
  }
});
test('intervalos coincidentes se alternam e precedem o sorteio',()=>{
  const g=setup('macaw');
  Object.assign(g.rules,{windEvery:1,macawRandom:false,macawEvery:1,monkey:true,monkeyChance:100});
  for (const kind of ['wind','macaw','wind','macaw']) {
    g.forfeitTurn();
    assert.equal(g.windRound===g.round ? 'wind' : g.visit.kind,kind);
  }
});
test('a troca de cartas iguais destaca apenas a cópia recebida',()=>{
  const g=setup('jaguar',2);
  g.forfeitTurn();
  const [a,b]=g.players;
  const received=b.hand[0];
  a.hand[0].v=a.hand[1].v=received.v;
  g.chooseSwap(a.id,a.hand[0].id);
  g.chooseSwap(b.id,received.id);
  const x=g.viewFor(a.id).exchange;
  assert.equal(x.received,x.sent);
  assert.equal(x.cardId,received.id);
});
