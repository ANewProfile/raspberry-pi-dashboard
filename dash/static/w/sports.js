export default d => d.games.map(g =>
  `<div>${g.teams.map(t => `${t.abbr} <b>${t.score}</b>`).join(' @ ')}
   <small style="color:#888">${g.status}</small></div>`).join('') || 'No games';
