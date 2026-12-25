// ?demo: made-up games with scripted scoring, to preview the animations.
const SCRIPT = {NBA: [2, 3, 1, 2, 3], NFL: [3, 7, 2, 6, 1]};
const TEAMS = {
  NBA: ['BOS NY LAL GS MIA CHI DEN PHX DAL HOU MIL PHI CLE ATL OKC', '#1fa45a', '#f58426'],
  NFL: ['KC BUF PHI DAL SF SEA GB CHI DET MIN BAL CIN MIA NYJ LAR ARI', '#e31837', '#4a90e2'],
};

function make(league, n) {
  const [list, ...colors] = TEAMS[league], abbrs = list.split(' ');
  return Array.from({length: n}, (_, i) => {
    const state = i < 3 ? 'in' : i % 2 ? 'pre' : 'post';
    return {
      id: `${league}:demo${i}`, league, state, start: i,
      status: {in: 'Demo · Live', pre: '7:30 PM', post: 'Final'}[state],
      teams: [0, 1].map(s => ({abbr: abbrs[(i * 2 + s) % abbrs.length], name: 'Demo', color: colors[s],
                               score: state === 'pre' ? null : league === 'NBA' ? 98 + s * 3 : 14 + s * 3})),
      last: null,
    };
  });
}

export function run(update, shown) {
  const games = [...make('NBA', 15), ...make('NFL', 16)];
  const steps = new Map();
  const send = () => update({games: structuredClone(games), stale: []});
  send();
  setInterval(() => {
    const g = games.find(g => g.id === shown());
    if (g?.state === 'in') {
      const n = steps.get(g.id) ?? 0, team = n % 2;
      const points = SCRIPT[g.league][n % 5];
      steps.set(g.id, n + 1);
      g.teams[team].score += points;
      g.last = {id: `${g.id}-${n}`, team, value: points, type: '',
                text: `Demo play: ${g.teams[team].abbr} scores ${points}`};
    }
    send();
  }, 4000);
}
