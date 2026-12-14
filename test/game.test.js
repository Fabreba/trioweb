'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Game, computeDeal, sanitizeRules, isLinked } = require('../server/game');

const P = (n) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `J${i}` }));

test('distribuição oficial', () => {
  const r = sanitizeRules({});
  assert.deepStrictEqual(computeDeal(r, 3), { hand: 9, middle: 9 });
  assert.deepStrictEqual(computeDeal(r, 4), { hand: 7, middle: 8 });
  assert.deepStrictEqual(computeDeal(r, 5), { hand: 6, middle: 6 });
  assert.deepStrictEqual(computeDeal(r, 6), { hand: 5, middle: 6 });
  assert.deepStrictEqual(computeDeal(sanitizeRules({ teams: true }), 4), { hand: 9, middle: 0 });
  assert.deepStrictEqual(computeDeal(sanitizeRules({ teams: true }), 6), { hand: 6, middle: 0 });
  assert.throws(() => computeDeal(sanitizeRules({ handSize: 20 }), 3));
});

test('ligações do picante', () => {
  assert.ok(isLinked(2, 5, 7));
  assert.ok(isLinked(2, 9, 7));
  assert.ok(!isLinked(2, 3, 7));
});

test('mãos ordenadas e erro devolve cartas', () => {
  const g = new Game(P(3), {});
  g.players.forEach((p) => {
    const vs = p.hand.map((c) => c.v);
    assert.deepStrictEqual(vs, [...vs].sort((a, b) => a - b));
  });
  const cur = g.current();
  const other = g.players.find((p) => p !== cur);
  // força erro: menor e maior do outro (se forem iguais, usa centro)
  const r1 = g.reveal(cur.id, { type: 'hand', playerId: other.id, end: 'low' });
  assert.strictEqual(r1.result, 'continue');
  let r2;
  const lowV = other.hand[0].v;
  const midIdx = g.middle.findIndex((c) => c.v !== lowV);
  r2 = g.reveal(cur.id, { type: 'middle', idx: midIdx });
  assert.strictEqual(r2.result, 'miss');
  assert.throws(() => g.reveal(cur.id, { type: 'middle', idx: 0 }));
  g.resolve();
  assert.ok(g.players.every((p) => p.hand.every((c) => !c.up)));
  assert.ok(g.middle.every((c) => !c.up));
  assert.notStrictEqual(g.current().id, cur.id);
});

function findTrio(g, v) {
  // revela as 3 cartas de valor v em ordem possível (centro, ou pontas)
  const me = g.current();
  for (let k = 0; k < 3; k++) {
    let acted = false;
    const mi = g.middle.findIndex((c) => c && !c.up && c.v === v);
    if (mi >= 0) { g.reveal(me.id, { type: 'middle', idx: mi }); acted = true; continue; }
    for (const p of g.players.filter((q) => q !== me)) {
      for (const end of ['low', 'high']) {
        const i = g.edgeIndex(p, end);
        if (!acted && i >= 0 && p.hand[i].v === v) { g.reveal(me.id, { type: 'hand', playerId: p.id, end }); acted = true; }
      }
    }
    if (!acted) return false;
  }
  return true;
}

test('trinca de 7 vence na hora (cartas todas no centro)', () => {
  const g = new Game(P(3), { handSize: 1, middleSize: 33 });
  // garante que os 7 estejam no centro trocando com o necessário
  for (const p of g.players) {
    if (p.hand[0].v === 7) {
      const j = g.middle.findIndex((c) => c.v !== 7);
      [p.hand[0], g.middle[j]] = [g.middle[j], p.hand[0]];
    }
  }
  assert.ok(findTrio(g, 7));
  assert.strictEqual(g.phase, 'resolving');
  g.resolve();
  assert.strictEqual(g.phase, 'over');
  assert.match(g.winner.reason, /7/);
});

test('modo simples: 3 trincas vencem', () => {
  const g = new Game(P(2), { handSize: 1, middleSize: 28, instantWin: false });
  const first = g.current();
  for (const v of [1, 2, 3]) {
    // faz o mesmo jogador jogar sempre
    g.turn = g.players.indexOf(first);
    const inHands = g.players.some((p) => p.hand.some((c) => c.v === v));
    if (inHands) continue;
    assert.ok(findTrio(g, v));
    g.resolve();
  }
  // completa até 3 se algum pulou
  for (const v of [4, 5, 6, 8, 9]) {
    if (g.phase === 'over') break;
    g.turn = g.players.indexOf(first);
    if (g.players.some((p) => p.hand.some((c) => c.v === v))) continue;
    assert.ok(findTrio(g, v));
    g.resolve();
  }
  assert.strictEqual(g.phase, 'over');
  assert.strictEqual(g.trios[first.team].length, 3);
});

test('modo picante: duas trincas ligadas', () => {
  const g = new Game(P(2), { mode: 'spicy', handSize: 1, middleSize: 28, instantWin: false });
  const me = g.current();
  const ok = (v) => !g.players.some((p) => p.hand.some((c) => c.v === v));
  const pairs = [[1, 4], [2, 3], [1, 6], [2, 7], [3, 8], [4, 9], [5, 10]].filter(([a, b]) => ok(a) && ok(b));
  const [a, b] = pairs[0];
  g.turn = g.players.indexOf(me); findTrio(g, a); g.resolve();
  assert.strictEqual(g.phase, 'playing');
  g.turn = g.players.indexOf(me); findTrio(g, b); g.resolve();
  assert.strictEqual(g.phase, 'over');
});

test('times: troca secreta inicial', () => {
  const g = new Game(P(4), { teams: true });
  assert.strictEqual(g.phase, 'swap');
  assert.strictEqual(g.players[0].team, g.players[2].team);
  const given = g.players[0].hand[0];
  for (const p of g.players) g.chooseSwap(p.id, p.hand[0].id);
  assert.strictEqual(g.phase, 'playing');
  assert.ok(g.players[2].hand.some((c) => c.id === given.id));
  assert.strictEqual(g.players[0].hand.length, 9);
});

test('não pode revelar a própria mão quando desativado', () => {
  const g = new Game(P(3), { allowOwnHand: false });
  const me = g.current();
  assert.throws(() => g.reveal(me.id, { type: 'hand', playerId: me.id, end: 'low' }));
});

test('visão esconde cartas alheias', () => {
  const g = new Game(P(3), {});
  const v = g.viewFor('p0');
  assert.ok(v.players[0].hand.every((c) => c.v !== null));
  assert.ok(v.players[1].hand.every((c) => c.v === null));
  assert.ok(v.middle.every((c) => c.v === null));
});

test('casual friendly: carta revelada da mão continua visível, centro não', () => {
  const g = new Game(P(3), { casual: true });
  const me = g.current();
  const other = g.players.find((p) => p !== me);
  const low = other.hand[0];
  g.reveal(me.id, { type: 'hand', playerId: other.id, end: 'low' });
  const mi = g.middle.findIndex((c) => c.v !== low.v);
  g.reveal(me.id, { type: 'middle', idx: mi });
  g.resolve();
  const third = g.players.find((p) => p !== me && p !== other);
  const v = g.viewFor(third.id);
  const seen = v.players.find((p) => p.id === other.id).hand[0];
  assert.strictEqual(seen.v, low.v);
  assert.strictEqual(v.middle[mi].v, null);
  // a carta continua revelável (é a menor)
  assert.strictEqual(g.edgeIndex(other, 'low'), 0);
  const off = new Game(P(3), {});
  const m2 = off.current(); const o2 = off.players.find((p) => p !== m2);
  off.reveal(m2.id, { type: 'hand', playerId: o2.id, end: 'low' });
  off.reveal(m2.id, { type: 'middle', idx: off.middle.findIndex((c) => c.v !== o2.hand[0].v) });
  off.resolve();
  const t2 = off.players.find((p) => p !== m2 && p !== o2);
  assert.strictEqual(off.viewFor(t2.id).players.find((p) => p.id === o2.id).hand[0].v, null);
});

test('revelar a maior/menor da mesma mão várias vezes pega cartas diferentes e para no erro ou na trinca', () => {
  for (let k = 0; k < 300; k++) {
    const g = new Game(P(3), {});
    const me = g.current();
    const tgt = g.players.find((p) => p !== me);
    const end = k % 2 ? 'low' : 'high';
    const ids = [];
    let r;
    do { r = g.reveal(me.id, { type: 'hand', playerId: tgt.id, end }); ids.push(g.revealed.at(-1).cardId); } while (r.result === 'continue');
    assert.strictEqual(new Set(ids).size, ids.length);
    assert.ok(ids.length <= 3);
    assert.throws(() => g.reveal(me.id, { type: 'hand', playerId: tgt.id, end }));
  }
});

test('revelar a maior/menor da mesma mão várias vezes pega cartas diferentes e para no erro ou na trinca', () => {
  for (let k = 0; k < 300; k++) {
    const g = new Game(P(3), {});
    const me = g.current();
    const tgt = k % 3 === 0 ? me : g.players.find((p) => p !== me);
    const end = k % 2 ? 'low' : 'high';
    const ids = [];
    let r;
    do { r = g.reveal(me.id, { type: 'hand', playerId: tgt.id, end }); ids.push(g.revealed.at(-1).cardId); } while (r.result === 'continue');
    assert.strictEqual(new Set(ids).size, ids.length);
    assert.ok(ids.length <= 3);
    assert.throws(() => g.reveal(me.id, { type: 'hand', playerId: tgt.id, end }));
  }
});

test('trinca com duas cartas da própria mão e uma de outro jogador', () => {
  const g = new Game(P(3), {});
  const me = g.current();
  const other = g.players.find((p) => p !== me);
  // monta: eu tenho 1,1 nas pontas de baixo e o outro tem um 1 como menor
  const all = [...g.players.flatMap((p) => p.hand), ...g.middle];
  const ones = all.filter((c) => c.v === 1);
  const pull = (arr, card) => { const i = arr.indexOf(card); if (i >= 0) arr.splice(i, 1); };
  ones.forEach((c) => { pull(me.hand, c); pull(other.hand, c); const i = g.middle.indexOf(c); if (i >= 0) g.middle[i] = { id: 999 + i, v: 12, up: false }; });
  for (const p of g.players) ones.forEach((c) => pull(p.hand, c));
  me.hand.unshift(ones[0], ones[1]);
  other.hand.unshift(ones[2]);
  assert.strictEqual(g.reveal(me.id, { type: 'hand', playerId: me.id, end: 'low' }).result, 'continue');
  assert.strictEqual(g.reveal(me.id, { type: 'hand', playerId: me.id, end: 'low' }).result, 'continue');
  assert.strictEqual(g.reveal(me.id, { type: 'hand', playerId: other.id, end: 'low' }).result, 'trio');
  g.resolve();
  assert.deepStrictEqual(g.trios[me.team], [1]);
});

test('a visão do jogo não expõe histórico de cartas reveladas', () => {
  const g = new Game(P(3), {});
  const me = g.current();
  const other = g.players.find((p) => p !== me);
  g.reveal(me.id, { type: 'hand', playerId: other.id, end: 'low' });
  const v = g.viewFor('p0');
  assert.strictEqual(v.log, undefined);
  assert.ok(!JSON.stringify(v).includes('revelou'));
});

test('1x1 usa 30 cartas, sem alterar as regras das demais mesas', () => {
  const base = sanitizeRules({});
  assert.deepStrictEqual(computeDeal(base, 2), { hand:10, middle:10 });
  const g = new Game(P(2),base);
  const cards = [...g.middle, ...g.players.flatMap(p => p.hand)];
  assert.deepStrictEqual(g.players.map(p => p.hand.length),[10,10]);
  assert.strictEqual(g.middle.length,10);
  assert.strictEqual(cards.length,30);
  for (let n=1;n<=10;n++) assert.strictEqual(cards.filter(c => c.v === n).length,3);
  assert.strictEqual(g.viewFor('p0').rules.maxNumber,10);
  assert.strictEqual(g.checkWin(0,7),null);
  assert.strictEqual(new Game(P(3),base).rules.instantNumber,7);
  assert.strictEqual(base.maxNumber,12);
});

test('1x1 usa 5 no Simples, no Picante e nas ligações', () => {
  for (const mode of ['simple','spicy']) {
    const g = new Game(P(2),{mode,handSize:1},()=>0.999);
    assert.strictEqual(g.rules.linkTarget,5);
    assert.ok(findTrio(g,5));
    g.resolve();
    assert.strictEqual(g.phase,'over');
    assert.match(g.winner.reason,/trinca de 5/);
  }
  const g = new Game(P(2),{instantWin:false,mode:'spicy'});
  assert.strictEqual(g.checkWin(0,5),null);
  g.trios[0] = [2,5];
  assert.strictEqual(g.checkWin(0,5),null);
  for (const v of [3,7]) {
    g.trios[0] = [2,v];
    assert.ok(g.checkWin(0,v));
  }
});
