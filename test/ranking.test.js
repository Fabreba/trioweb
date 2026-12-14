'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { ranking, recordResult } = require('../server/ranking');

function setup() {
  const players = ['Ana','Bia','Caio','Dan'].map((name,id) => ({name,id,team:id%2}));
  return {
    members: [...players, {id:4,spectator:true,name:'Eva'}],
    game: {id:'one', phase:'over', players, winner:{playerIds:[1,3]}}
  };
}

test('vitória em dupla conta uma vez para cada parceiro e exclui espectadores', () => {
  const room = setup();
  recordResult(room);
  recordResult(room);
  assert.deepEqual(ranking(room).map(p => [p.id,p.wins,p.games]), [[1,1,1],[3,1,1],[0,0,1],[2,0,1]]);
});

test('partida incompleta não pontua e empate na revanche não dá outra vitória', () => {
  const room = setup();
  room.game.phase = 'playing';
  recordResult(room);
  assert.equal(ranking(room)[0].games,0);
  room.game.phase = 'over';
  recordResult(room);
  room.game.id = 'two';
  room.game.winner.playerIds = [0,1,2,3];
  room.game.winner.draw = true;
  recordResult(room);
  assert.deepEqual(ranking(room)[0],{id:1,name:'Bia',wins:1,games:2,draws:1});
});
