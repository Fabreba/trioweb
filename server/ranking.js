'use strict';

// O placar acompanha a sessão do membro, inclusive durante reconexões.
function recordResult(room) {
  const g = room.game;
  if (g?.phase !== 'over' || room.scoredGame === g.id) return;
  room.scoredGame = g.id;
  const winners = new Set(g.winner.playerIds);
  for (const p of g.players) {
    const member = room.members.find(m => m.id === p.id);
    if (!member) continue;
    const stats = member.stats ??= { games: 0, wins: 0, draws: 0 };
    stats.games++;
    if (winners.has(p.id)) stats[g.winner.draw ? 'draws' : 'wins']++;
  }
}

function ranking(room) {
  return room.members.filter(m => !m.spectator || m.stats)
    .map(({id, name, stats}) => ({id, name, games: 0, wins: 0, draws: 0, ...stats}))
    .sort((a,b) => b.wins - a.wins || b.draws - a.draws || a.name.localeCompare(b.name, 'pt-BR'));
}

module.exports = {recordResult, ranking};
