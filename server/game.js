'use strict';
const { randomInt, randomUUID } = require('node:crypto');
const secureRandom = () => randomInt(2 ** 32) / 2 ** 32;
// Motor do jogo TrioWeb. Puro: não conhece sockets nem timers.
// Quem chama (room.js) decide quando aplicar resolveTurn() após a pausa de exibição.

const DEFAULT_RULES = {
  mode: 'simple',          // 'simple' | 'spicy'
  teams: false,            // modo times (4 ou 6 jogadores)
  maxNumber: 12,           // cartas de 1..maxNumber
  copies: 3,               // cópias de cada número (tamanho da trinca)
  triosToWin: 3,           // modo simples
  linkedToWin: 2,          // modo picante: trincas ligadas necessárias
  linkTarget: 7,           // picante: ligadas se soma ou diferença = linkTarget
  instantWin: true,        // trinca do número "instantNumber" vence na hora
  instantNumber: 7,
  handSize: 0,             // 0 = automático (tabela oficial)
  middleSize: 0,           // 0 = automático (resto do baralho, limitado pela tabela)
  allowOwnHand: true,      // pode revelar a menor/maior da própria mão
  turnSeconds: 0,          // 0 = sem limite de tempo
  swapOnScore: true,       // times: adversários trocam de novo quando um time pontua
  cartada: false,
  macaw:false, monkey:false, jaguar:false,
  macawChance:11, monkeyChance:11, jaguarChance:11,
  macawRandom:true, monkeyRandom:true, jaguarRandom:true,
  macawEvery:3, monkeyEvery:5, jaguarEvery:6,
  wind:true, windRandom:false, windChance:25,
  windEvery: 4,            // trocas de turno entre ventanias, 0 desliga
  casual: false,           // casual friendly: cartas reveladas das mãos continuam visíveis (centro não)
};

const OFFICIAL = { 3: [9, 9], 4: [7, 8], 5: [6, 6], 6: [5, 6] };
const OFFICIAL_TEAMS = { 4: [9, 0], 6: [6, 0] };

function clampInt(v, min, max, def) {
  const n = Number.parseInt(v, 10);
  if (Number.isNaN(n)) return def;
  return Math.min(max, Math.max(min, n));
}

function sanitizeRules(input = {}) {
  const r = { ...DEFAULT_RULES };
  if (input.mode === 'spicy' || input.mode === 'simple') r.mode = input.mode;
  r.cartada = input.cartada === true;
  for (const key of ['macaw','monkey','jaguar']) r[key] = input[key] === true;
  for (const key of ['macaw','monkey','jaguar']) {
    r[key+'Random'] = input[key+'Random'] !== false;
    r[key+'Every'] = clampInt(input[key+'Every'],0,20,r[key+'Every']);
  }
  r.wind = input.wind !== false;
  r.windRandom = input.windRandom === true;
  for (const key of ['macawChance','monkeyChance','jaguarChance','windChance'])
    r[key] = clampInt(input[key], 0, 100, r[key]);
  r.windEvery = clampInt(input.windEvery, 0, 20, r.windEvery);
  r.teams = !!input.teams;
  r.maxNumber = clampInt(input.maxNumber, 4, 20, r.maxNumber);
  r.copies = clampInt(input.copies, 2, 4, r.copies);
  r.triosToWin = clampInt(input.triosToWin, 1, 10, r.triosToWin);
  r.linkedToWin = clampInt(input.linkedToWin, 2, 4, r.linkedToWin);
  r.linkTarget = clampInt(input.linkTarget, 1, 40, r.linkTarget);
  r.instantWin = input.instantWin === undefined ? r.instantWin : !!input.instantWin;
  r.instantNumber = clampInt(input.instantNumber, 1, r.maxNumber, Math.min(7, r.maxNumber));
  r.handSize = clampInt(input.handSize, 0, 30, 0);
  r.middleSize = clampInt(input.middleSize, 0, 60, 0);
  r.allowOwnHand = input.allowOwnHand === undefined ? r.allowOwnHand : !!input.allowOwnHand;
  r.turnSeconds = clampInt(input.turnSeconds, 0, 300, 0);
  if (r.turnSeconds > 0 && r.turnSeconds < 10) r.turnSeconds = 10;
  r.casual = !!input.casual;
  r.swapOnScore = input.swapOnScore === undefined ? r.swapOnScore : !!input.swapOnScore;
  return r;
}

function isLinked(a, b, target) {
  return a !== b && (a + b === target || Math.abs(a - b) === target);
}

function linksOf(n, rules) {
  const out = [];
  for (let m = 1; m <= rules.maxNumber; m++) if (isLinked(n, m, rules.linkTarget)) out.push(m);
  return out;
}

function duelRules(rules, nPlayers) {
  return nPlayers === 2 && !rules.teams
    ? { maxNumber: 10, instantNumber: 5, linkTarget: 5 }
    : null;
}

// Devolve { hand, middle } ou lança Error com mensagem amigável.
function computeDeal(input, nPlayers) {
  const rules = { ...input, ...duelRules(input, nPlayers) };
  const total = rules.maxNumber * rules.copies;
  let hand = rules.handSize;
  let middle = rules.middleSize;
  const standard = rules.maxNumber === 12 && rules.copies === 3;
  const table = rules.teams ? OFFICIAL_TEAMS : OFFICIAL;
  if (!hand) {
    if (standard && table[nPlayers]) hand = table[nPlayers][0];
    else hand = Math.floor(total / (rules.teams ? nPlayers : nPlayers + 1));
  }
  if (!rules.handSize && !rules.middleSize) {
    middle = standard && table[nPlayers] ? table[nPlayers][1] : total - hand * nPlayers;
  } else if (!rules.middleSize) {
    middle = total - hand * nPlayers;
  }
  if (middle < 0) throw new Error(`Não há cartas suficientes para ${nPlayers} jogadores com ${hand} cartas cada.`);
  if (hand < 1) throw new Error('Cartas por mão precisa ser pelo menos 1.');
  if (hand * nPlayers + middle > total) {
    throw new Error(`Não há cartas suficientes: ${nPlayers}×${hand} + ${middle} no centro > ${total} cartas.`);
  }
  return { hand, middle };
}

function shuffle(arr, rng = secureRandom) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function sortHand(hand) {
  hand.sort((a, b) => a.v - b.v);
}

class Game {
  // players: [{id, name}] na ordem dos assentos
  constructor(players, rulesInput, rng = secureRandom) {
    const n = players.length;
    const base = sanitizeRules(rulesInput);
    this.rules = { ...base, ...duelRules(base, n) };
    if (n < 2 || n > 6) throw new Error('O jogo aceita de 2 a 6 jogadores.');
    if (this.rules.teams && n !== 4 && n !== 6) throw new Error('O modo times precisa de 4 ou 6 jogadores.');
    const { hand, middle } = computeDeal(this.rules, n);
    const deck = [];
    for (let v = 1; v <= this.rules.maxNumber; v++) {
      for (let c = 0; c < this.rules.copies; c++) deck.push({ v, up: false });
    }
    shuffle(deck, rng);
    // Identificadores independentes dos valores, exclusivos nesta partida.
    const assigned = new Set();
    for (const card of deck) {
      do { card.id = randomInt(1, 2 ** 40); } while (assigned.has(card.id));
      assigned.add(card.id);
    }
    this.players = players.map((p, i) => ({
      id: p.id,
      name: p.name,
      seat: i,
      team: this.rules.teams ? i % (n / 2) : i,
      hand: deck.splice(0, hand),
    }));
    this.players.forEach((p) => sortHand(p.hand));
    this.middle = deck.splice(0, middle); // cartas viradas para baixo; null = posição vazia
    this.unused = deck.length;
    this.trios = {}; // team -> [números]
    this.players.forEach((p) => { this.trios[p.team] = []; });
    this.turn = Math.floor(rng() * n);
    this.revealed = []; // {cardId, v, from: 'middle'|'hand', idx?, playerId?}
    this.phase = 'playing'; // 'swap' | 'playing' | 'resolving' | 'over'
    this.pendingSwaps = {}; // playerId -> cardId | null (precisa escolher)
    this.lastOutcome = null; // {type:'trio'|'miss', v?, by}
    this.winner = null; // {team, reason, playerIds}
    this.log = [];
    this.round = 0;
    this.receipts = new Map();
    this.lastFixed = new Map();
    this.windRound = null;
    this.visit = null;
    this.friends = null;
    this.rng = rng;
    this.bids = new Map(); // ordem de confirmação no servidor
    this.used = new Set();
    this.skip = new Set();
    this.swapTeams = new Set();
    this.id = randomUUID();
    if (this.rules.teams) this.startSwap(this.players.map((p) => p.team));
  }

  player(id) {
    return this.players.find((p) => p.id === id);
  }

  current() {
    return this.players[this.turn];
  }

  partnerOf(p) {
    return this.players.find((q) => q !== p && q.team === p.team);
  }

  startSwap(teams) {
    this.pendingSwaps = {};
    for (const p of this.players) {
      if (teams.includes(p.team) && p.hand.length > 0 && this.partnerOf(p).hand.length > 0) {
        this.pendingSwaps[p.id] = null;
      }
    }
    if (Object.keys(this.pendingSwaps).length) this.phase = 'swap';
    else this.phase = 'playing';
  }

  chooseSwap(playerId, cardId) {
    if (this.phase !== 'swap') throw new Error('Não é hora de trocar.');
    if (!Object.hasOwn(this.pendingSwaps, playerId) || this.pendingSwaps[playerId] !== null) throw new Error('Você não troca agora.');
    const p = this.player(playerId);
    if (!p.hand.some((c) => c.id === cardId)) throw new Error('Carta inválida.');
    this.pendingSwaps[playerId] = cardId;
    if (Object.values(this.pendingSwaps).every((c) => c !== null)) this.applySwaps();
  }

  applySwaps() {
    const moves = [];
    for (const [pid, cid] of Object.entries(this.pendingSwaps)) {
      const p = this.player(pid);
      const partner = this.friends ? this.player(this.friends.find(id => id !== pid)) : this.partnerOf(p);
      moves.push({ from: p, to: partner, cid });
    }
    const taken = moves.map((m) => {
      const i = m.from.hand.findIndex((c) => c.id === m.cid);
      return { card: m.from.hand.splice(i, 1)[0], from: m.from, to: m.to };
    });
    taken.forEach((t) => { t.card.known = false; t.to.hand.push(t.card); });
    if (this.friends) {
      this.renewIds(this.friends.flatMap(id => this.player(id).hand));
      for (const {to,card} of taken) {
        const outgoing = taken.find(t => t.from === to).card;
        this.receipts.set(to.id,{sent:outgoing.v,received:card.v,cardId:card.id});
      }
      this.friends = null;
    }
    this.players.forEach((p) => sortHand(p.hand));
    this.pendingSwaps = {};
    this.phase = 'playing';
    this.addLog('Troca secreta concluída.');
  }

  addLog(text) {
    this.log.push({ t: Date.now(), text });
    if (this.log.length > 60) this.log.shift();
  }

  // Índice da carta que pode ser revelada na ponta indicada, ou -1
  edgeIndex(p, end) {
    const hidden = p.hand.map((c, i) => (c.up ? -1 : i)).filter((i) => i >= 0);
    if (!hidden.length) return -1;
    return end === 'low' ? hidden[0] : hidden[hidden.length - 1];
  }

  // action: {type:'middle', idx} | {type:'hand', playerId, end:'low'|'high'}
  reveal(byId, action) {
    if (this.phase !== 'playing') throw new Error('Aguarde.');
    const me = this.current();
    if (me.id !== byId) throw new Error('Não é sua vez.');
    let card;
    let entry;
    if (action.type === 'middle') {
      const idx = Number(action.idx);
      card = this.middle[idx];
      if (!card || card.up) throw new Error('Essa carta do centro não pode ser revelada.');
      entry = { from: 'middle', idx };
    } else if (action.type === 'hand') {
      const target = this.player(action.playerId);
      if (!target) throw new Error('Jogador inválido.');
      if (target.id === me.id && !this.rules.allowOwnHand) throw new Error('Nesta sala não pode revelar a própria mão.');
      const end = action.end === 'high' ? 'high' : 'low';
      const i = this.edgeIndex(target, end);
      if (i < 0) throw new Error('Essa mão não tem cartas para revelar.');
      card = target.hand[i];
      entry = { from: 'hand', playerId: target.id, end };
    } else {
      throw new Error('Ação inválida.');
    }
    card.up = true;
    if (entry.from === 'hand') card.known = true;
    this.revealed.push({ ...entry, cardId: card.id, v: card.v });
    const where = entry.from === 'middle' ? 'do centro' : `${entry.end === 'low' ? 'menor' : 'maior'} de ${this.player(entry.playerId).name}`;
    this.addLog(`${me.name} revelou ${card.v} (${where}).`);

    const values = this.revealed.map((r) => r.v);
    const allSame = values.every((v) => v === values[0]);
    if (!allSame) {
      this.phase = 'resolving';
      this.lastOutcome = { type: 'miss', by: me.id };
      return { result: 'miss' };
    }
    if (values.length >= this.rules.copies) {
      this.phase = 'resolving';
      this.lastOutcome = { type: 'trio', v: values[0], by: me.id };
      return { result: 'trio', v: values[0] };
    }
    return { result: 'continue' };
  }

  // Replica as pontas acessíveis depois de recolher as revelações normais.
  // A aposta guarda as cartas exatas, nunca substitui uma ponta removida.
  locateBid(by, ids) {
    if (!Array.isArray(ids) || ids.length !== this.rules.copies || new Set(ids).size !== ids.length) return null;
    const hands = this.players.filter(p => p.id !== by || this.rules.allowOwnHand)
      .map(p => ({ playerId: p.id, cards: p.hand.slice() }));
    const picks = [];
    for (const id of ids) {
      const idx = this.middle.findIndex(c => c && c.id === id);
      if (idx >= 0) {
        picks.push({ card: this.middle[idx], from: 'middle', idx });
        continue;
      }
      const hand = hands.find(h => h.cards.length && (h.cards[0].id === id || h.cards.at(-1).id === id));
      if (!hand) return null;
      const card = hand.cards[0].id === id ? hand.cards.shift() : hand.cards.pop();
      picks.push({ card, from: 'hand', playerId: hand.playerId });
    }
    return picks;
  }

  bid(by, data) {
    if (!this.rules.cartada || !this.player(by) || this.current().id === by || this.used.has(by) || this.bids.has(by))
      throw new Error('Cartada indisponível.');
    if (this.phase !== 'playing' || data?.game !== this.id || data.round !== this.round)
      throw new Error('A vez já terminou.');
    if (!this.locateBid(by, data.ids)) throw new Error('Seleção inválida.');
    this.bids.set(by, data.ids.slice());
  }

  endTurn() {
    for (const [by, ids] of this.bids) {
      const picks = this.locateBid(by, ids);
      if (!picks) continue;
      this.bids.clear();
      this.used.add(by);
      this.revealed = picks.map(({ card, ...location }) => {
        card.up = true;
        if (location.from === 'hand') card.known = true;
        return { ...location, cardId: card.id, v: card.v };
      });
      const v = this.revealed[0].v;
      const hit = this.revealed.every(c => c.v === v);
      this.lastOutcome = { by, cartada: true, type: hit ? 'trio' : 'miss', v: hit ? v : null };
      if (!hit) this.skip.add(by);
      this.phase = 'resolving';
      return;
    }
    this.bids.clear();
    this.advance();
    this.phase = 'playing';
    if (this.swapTeams.size) {
      this.startSwap([...this.swapTeams]);
      this.swapTeams.clear();
    }
    this.visit = null;
    this.receipts.clear();
    this.drawVisit();
  }

  // Não deixe que os identificadores anteriores denunciem as cartas trocadas.
  renewIds(cards) {
    const used = new Set([...this.middle.filter(Boolean), ...this.players.flatMap(p => p.hand)].map(c => c.id));
    for (const c of cards) {
      do { c.id = randomInt(1, 2 ** 40); } while (used.has(c.id));
      used.add(c.id);
    }
  }

  drawVisit() {
    const active = this.players.filter(p => p.hand.length);
    const slots = this.middle.flatMap((c,i) => c ? [i] : []);
    const eligible = [];
    if (this.phase === 'playing') {
      if (this.rules.macaw && active.length) eligible.push('macaw');
      if (this.rules.monkey && active.length === this.players.length && slots.length >= active.length) eligible.push('monkey');
      if (this.rules.jaguar && active.length >= 2) eligible.push('jaguar');
    }
    if (this.rules.wind && slots.length >= 2) eligible.push('wind');
    // Em coincidências, prioriza quem ficou mais tempo sem aparecer.
    const due = eligible.filter(key => !this.rules[key+'Random'] &&
      this.rules[key+'Every'] > 0 && this.round % this.rules[key+'Every'] === 0);
    due.sort((a,b) => (this.lastFixed.get(a) || 0) - (this.lastFixed.get(b) || 0) ||
      Number(b === 'wind') - Number(a === 'wind'));
    let kind = due[0];
    if (kind) this.lastFixed.set(kind,this.round);
    else if (this.phase === 'playing')
      kind = this.rollEvent(eligible.filter(key => this.rules[key+'Random']));
    if (!kind) return;
    if (kind === 'wind') return this.shuffleMiddle();
    this.applyVisit(kind,active,slots);
  }

  rollEvent(choices) {
    // Um único sorteio. Até 100, a sobra é uma vez sem evento.
    const weight = key => this.rules[key + 'Chance'];
    const total = choices.reduce((sum,key) => sum + weight(key),0);
    if (!total) return;
    const roll = this.rng() * Math.max(100,total);
    let limit = 0;
    return choices.find(key => {
      limit += weight(key);
      return roll < limit;
    });
  }

  applyVisit(kind,active,slots) {
    const pick = list => list[Math.floor(this.rng()*list.length)];
    this.visit = {kind, round:this.round};
    if (kind === 'macaw') {
      const pairs = new Set();
      for (const {hand} of active) {
        hand.forEach((c,i) => { if (c.v === hand[i-1]?.v) pairs.add(c.v); });
      }
      if (pairs.size) this.visit.hint = 'Pssiu… alguém tem pelo menos duas cartas de número ' + pick([...pairs]) + '!';
      else if (slots.length) this.visit.hint = 'Vi um ' + this.middle[pick(slots)].v + ' no centro da mesa!';
      else this.visit.hint = 'Alguém tem um ' + pick(pick(active).hand).v + ' na mão!';
    } else if (kind === 'monkey') {
      const positions = shuffle(slots,this.rng).slice(0,active.length);
      const swaps = active.map(({hand,id},i) => {
        const j = Math.floor(this.rng()*hand.length), k = positions[i];
        [hand[j],this.middle[k]] = [this.middle[k],hand[j]];
        hand[j].known = this.middle[k].known = false;
        const received = hand[j];
        sortHand(hand);
        return {id,received,sent:this.middle[k].v};
      });
      this.renewIds([...active.flatMap(p => p.hand), ...positions.map(i => this.middle[i])]);
      for (const {id,received,sent} of swaps)
        this.receipts.set(id,{sent,received:received.v,cardId:received.id});
      this.visit.positions = positions.sort((a,b) => a-b);
    } else {
      this.friends = shuffle(active,this.rng).slice(0,2).map(p => p.id);
      this.visit.pair = this.friends;
      this.pendingSwaps = Object.fromEntries(this.friends.map(id => [id,null]));
      this.phase = 'swap';
    }
  }

  finishFriends() {
    if (!this.friends) return;
    for (const id of this.friends) {
      const hand = this.player(id).hand;
      this.pendingSwaps[id] ??= hand[Math.floor(this.rng()*hand.length)].id;
    }
    this.applySwaps();
  }

  // Aplica o resultado depois da pausa de exibição.
  resolve() {
    if (this.phase !== 'resolving') return;
    const out = this.lastOutcome;
    const me = this.player(out.by);
    const ids = new Set(this.revealed.map((r) => r.cardId));
    if (out.type === 'trio') {
      for (const p of this.players) p.hand = p.hand.filter((c) => !ids.has(c.id));
      this.middle = this.middle.map((c) => (c && ids.has(c.id) ? null : c));
      this.trios[me.team].push(out.v);
      this.addLog(`${me.name} formou a trinca de ${out.v}!`);
      const win = this.checkWin(me.team, out.v);
      this.revealed = [];
      if (win) {
        this.phase = 'over';
        this.winner = { team: me.team, reason: win, playerIds: this.players.filter((p) => p.team === me.team).map((p) => p.id) };
        this.addLog(`Fim de jogo: ${this.winnerNames()} venceu (${win}).`);
        return;
      }
      if (this.noCardsLeft()) return this.finishByCount();
      if (this.rules.teams && this.rules.swapOnScore) {
        for (const p of this.players) if (p.team !== me.team) this.swapTeams.add(p.team);
      }
    } else {
      for (const p of this.players) p.hand.forEach((c) => { if (ids.has(c.id)) c.up = false; });
      this.middle.forEach((c) => { if (c && ids.has(c.id)) c.up = false; });
      this.revealed = [];
    }
    this.endTurn();
  }

  // Tempo esgotado ou jogador saiu: encerra a vez como erro.
  forfeitTurn() {
    if (this.phase === 'playing') {
      if (this.revealed.length) {
        this.phase = 'resolving';
        this.lastOutcome = { type: 'miss', by: this.current().id };
      } else {
        this.endTurn();
      }
    }
  }

  advance() {
    this.round++;
    do {
      this.turn = (this.turn + 1) % this.players.length;
    } while (this.skip.delete(this.current().id));
  }

  // Só depois de resolver a jogada e a Cartada. O ciclo de Sattolo
  // muda toda carta de lugar, mantendo os espaços vazios nas mesmas casas.
  shuffleMiddle() {
    const slots = [];
    this.middle.forEach((card, i) => { if (card && !card.up) slots.push(i); });
    if (slots.length < 2) return;
    for (let i = slots.length - 1; i > 0; i--) {
      const a = slots[i], b = slots[Math.floor(this.rng() * i)];
      [this.middle[a], this.middle[b]] = [this.middle[b], this.middle[a]];
    }
    this.windRound = this.round;
    this.addLog('Ventania! As cartas do centro mudaram de lugar.');
  }

  noCardsLeft() {
    return this.players.every((p) => p.hand.length === 0) && this.middle.every((c) => c === null);
  }

  finishByCount() {
    const teams = Object.keys(this.trios).map(Number);
    const best = Math.max(...teams.map((t) => this.trios[t].length));
    const winners = teams.filter((t) => this.trios[t].length === best);
    this.phase = 'over';
    this.winner = {
      team: winners[0],
      draw: winners.length > 1,
      reason: winners.length > 1 ? 'empate em número de trincas' : 'mais trincas quando as cartas acabaram',
      playerIds: this.players.filter((p) => winners.includes(p.team)).map((p) => p.id),
    };
    this.addLog(`Fim de jogo: ${this.winnerNames()} (${this.winner.reason}).`);
  }

  winnerNames() {
    return this.players.filter((p) => this.winner.playerIds.includes(p.id)).map((p) => p.name).join(' e ');
  }

  checkWin(team, v) {
    const r = this.rules;
    const mine = this.trios[team];
    if (r.instantWin && v === r.instantNumber) return `trinca de ${r.instantNumber}`;
    if (r.mode === 'simple') {
      if (mine.length >= r.triosToWin) return `${mine.length} trincas`;
    } else {
      // maior grupo conectado (componente) de trincas ligadas
      const seen = new Set();
      for (const start of mine) {
        if (seen.has(start)) continue;
        const stack = [start];
        const comp = new Set([start]);
        while (stack.length) {
          const a = stack.pop();
          for (const b of mine) if (!comp.has(b) && isLinked(a, b, r.linkTarget)) { comp.add(b); stack.push(b); }
        }
        comp.forEach((x) => seen.add(x));
        if (comp.size >= r.linkedToWin) return `trincas ligadas ${[...comp].join(' e ')}`;
      }
    }
    return null;
  }

  // Visão do jogo para um jogador (esconde o que ele não pode ver).
  viewFor(viewerId) {
    const viewer = this.player(viewerId);
    const showAll = this.phase === 'over';
    return {
      id: this.id,
      rules: this.rules,
      phase: this.phase,
      turn: this.current().id,
      round: this.round,
      windRound: this.windRound,
      visit: this.visit,
      exchange: viewer ? this.receipts.get(viewerId) || null : null,
      bid: this.rules.cartada && viewer ? {
        used: this.used.has(viewerId),
        queued: this.phase !== 'over' && this.bids.has(viewerId),
        skip: this.skip.has(viewerId),
      } : null,
      players: this.players.map((p) => ({
        id: p.id,
        name: p.name,
        team: p.team,
        count: p.hand.length,
        hand: p.hand.map((c) => {
          const open = this.rules.casual && c.known;
          const visible = c.up || open || showAll || (viewer && viewer.id === p.id);
          return { id: c.id, v: visible ? c.v : null, up: c.up, open: !!open };
        }),
        lowIdx: this.edgeIndex(p, 'low'),
        highIdx: this.edgeIndex(p, 'high'),
      })),
      middle: this.middle.map((c) => (c ? { id: c.id, v: c.up || showAll ? c.v : null, up: c.up } : null)),
      revealed: this.revealed.map((r) => ({ from: r.from, playerId: r.playerId, idx: r.idx, v: r.v, cardId: r.cardId })),
      trios: this.trios,
      lastOutcome: this.lastOutcome,
      winner: this.winner,
      swap: this.phase === 'swap'
        ? { mustChoose: viewer ? viewer.id in this.pendingSwaps && this.pendingSwaps[viewer.id] === null : false,
            waiting: Object.entries(this.pendingSwaps).filter(([, c]) => c === null).map(([id]) => id) }
        : null,
    };
  }
}

module.exports = { duelRules, Game, DEFAULT_RULES, sanitizeRules, computeDeal, isLinked, linksOf };
