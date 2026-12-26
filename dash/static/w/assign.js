// Which game each widget shows: no DOM, so it can be tested. A slot is {pin, held}:
// the game the user chose (null = auto) and the game it showed last.
const ORDER = {in: 0, pre: 1, post: 2};
// how interesting a game is, ignoring start times: live leagues by rank, else NBA first
const tier = g => g.state === 'in' ? g.rank : g.sport === 'NBA' ? 0 : 1;
const byTier = (a, b) => ORDER[a.state] - ORDER[b.state] || tier(a) - tier(b);
export const byPriority = (a, b) => byTier(a, b) ||
  (a.state === 'post' ? b.start - a.start : a.start - b.start) || a.rank - b.rank;

// Returns the game id (or null) for each slot, never the same id twice. Pins go first. An
// auto slot keeps its game until something in a strictly better tier has no widget.
export function assign(games, slots) {
  const byId = new Map(games.map(g => [g.id, g])), taken = new Set();
  const out = slots.map(() => null);
  const give = (i, id) => { out[i] = id; taken.add(id); };
  const open = [];   // slots on auto, including those whose pinned game is gone
  slots.forEach((s, i) => byId.has(s.pin) && !taken.has(s.pin) ? give(i, s.pin) : open.push(i));
  for (const i of open) {
    const {held} = slots[i];
    if (byId.has(held) && !taken.has(held)) give(i, held);
  }
  const spare = games.filter(g => !taken.has(g.id)).sort(byPriority);
  for (const i of open) if (!out[i] && spare.length) give(i, spare.shift().id);
  while (spare.length) {
    const worst = open.filter(i => out[i])
      .sort((a, b) => byPriority(byId.get(out[b]), byId.get(out[a])))[0];
    if (worst === undefined || byTier(spare[0], byId.get(out[worst])) >= 0) break;
    const old = byId.get(out[worst]);
    taken.delete(old.id);
    give(worst, spare.shift().id);
    spare.push(old);
    spare.sort(byPriority);
  }
  return out;
}

// The slots after the user pins game `id` to slot i; `shown` is what each displays now.
// If another pinned widget had that game the two swap, and an auto one just moves on.
export function pin(slots, shown, i, id) {
  const mine = slots[i].pin && slots[i].pin === shown[i] ? shown[i] : null;
  return slots.map((s, j) => {
    if (j === i) return {pin: id, held: id};
    if (s.pin === id) return {pin: mine, held: mine};
    return {pin: s.pin, held: shown[j] === id ? null : s.held};
  });
}

// The widget a new game should replace when there's no room for another: one on auto,
// preferably showing the least interesting game. null = all are pinned: the user chooses.
export function victim(games, slots, shown) {
  const byId = new Map(games.map(g => [g.id, g]));
  // a widget whose pinned game is gone is on auto for now, but is the last to be taken
  const auto = slots.map((s, i) => i).filter(i => !slots[i].pin || slots[i].pin !== shown[i]);
  const rank = (a, b) => !!slots[a].pin - !!slots[b].pin || !!byId.get(shown[a]) - !!byId.get(shown[b]) ||
    (byId.has(shown[a]) ? byPriority(byId.get(shown[b]), byId.get(shown[a])) : 0);
  return auto.sort(rank)[0] ?? null;
}
