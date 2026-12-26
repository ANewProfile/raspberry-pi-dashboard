// Full-screen game picker for one widget: sport tabs, league tabs, a paged grid of games.
import {byPriority} from './assign.js';
import {el, reorder, set} from './dom.js';
import {COLS, ROWS} from './layout.js';

const PAGE = 16;

// state() -> {games, shown (ids per widget), rects (as displayed), target (widget index), pinned}
export function makeMenu(state, {choose, auto}) {
  let tab = null, sub = null, order = [], page = 0;
  const title = el('div', 'title'), map = el('div', 'map');
  const autoBtn = el('button', 'auto', 'Auto'), close = el('button', 'close', '×');
  close.setAttribute('aria-label', 'Close menu');
  const prev = el('button', 'nav', '‹'), next = el('button', 'nav', '›');
  const tabs = el('div', 'tabs'), subs = el('div', 'tabs subs'), grid = el('div', 'grid');
  const menu = el('div', 'menu',
    el('div', 'menubar', map, title, prev, next, autoBtn, close), tabs, subs, grid);
  menu.hidden = true;
  document.body.append(menu);
  const tiles = new Map();   // reused across polls so a click is never lost to a re-render

  function renderTabs(row, names, on, pick) {
    if (row.dataset.names !== names.join()) {
      row.dataset.names = names.join();
      row.replaceChildren(...names.map(n => {
        const b = el('button', 'tab', n);
        b.onclick = () => pick(n);
        return b;
      }));
    }
    for (const b of row.children) b.classList.toggle('on', b.textContent === on);
  }

  // which widget this is for, drawn as a little map of the board
  function renderMap({rects, target}) {
    map.replaceChildren(...rects.map((r, i) => {
      const n = el('i', i === target ? 'on' : '');
      Object.assign(n.style, {left: `${r.x / COLS * 100}%`, top: `${r.y / ROWS * 100}%`,
                              width: `${r.w / COLS * 100}%`, height: `${r.h / ROWS * 100}%`});
      return n;
    }));
  }

  function render() {
    if (menu.hidden) return;
    const s = state(), {games, shown, target} = s;
    const mine = shown[target], now = games.find(g => g.id === mine);
    renderMap(s);
    set(title, `Pick a game for the lit widget${now ? ` (now ${now.teams.map(t => t.abbr).join('-')})` : ''}`);
    const names = (list, key) => [...new Set([...list].sort((a, b) => a.rank - b.rank).map(g => g[key]))];
    const sports = names(games, 'sport');
    if (!sports.includes(tab)) tab = sports[0];
    // a sport with several leagues (soccer) gets a second row to choose the league
    const leagues = names(games.filter(g => g.sport === tab), 'league');
    if (!leagues.includes(sub)) sub = leagues[0];
    const byId = new Map(games.filter(g => g.sport === tab && g.league === sub).map(g => [g.id, g]));
    // order is frozen while the menu is open so tiles don't move under the mouse
    order = order.filter(id => byId.has(id));
    order.push(...[...byId.values()].sort(byPriority).map(g => g.id).filter(id => !order.includes(id)));
    const pages = Math.max(1, Math.ceil(order.length / PAGE));
    page = Math.min(page, pages - 1);
    prev.hidden = next.hidden = pages < 2;
    prev.disabled = page === 0;
    next.disabled = page === pages - 1;
    autoBtn.classList.toggle('on', !s.pinned);
    renderTabs(tabs, sports, tab, n => { tab = n; sub = null; relist(); });
    subs.hidden = leagues.length < 2;
    renderTabs(subs, leagues, sub, n => { sub = n; relist(); });

    const wanted = order.slice(page * PAGE, (page + 1) * PAGE).map(id => {
      let b = tiles.get(id);
      if (!b) {
        b = el('button', 'tile', el('span', ''), el('span', ''), el('small', ''));
        b.onclick = () => { hide(); choose(id); };
        tiles.set(id, b);
      }
      const g = byId.get(id), used = shown.includes(id) && id !== mine;
      g.teams.forEach((t, i) => set(b.children[i], `${t.abbr} ${t.score ?? ''}`));
      set(b.children[2], used ? `In another widget · ${g.status}` : g.status);
      b.classList.toggle('on', id === mine);
      b.classList.toggle('used', used);
      b.classList.toggle('live', g.state === 'in');
      return b;
    });
    reorder(grid, wanted.length ? wanted : [el('div', 'nogames', 'No games right now')]);
  }

  function relist() { order = []; page = 0; render(); }
  function hide() { menu.hidden = true; }
  function open() {
    const {games, shown, target} = state();
    const now = games.find(g => g.id === shown[target]);
    tab = now?.sport ?? tab;
    sub = now?.league ?? sub;
    menu.hidden = false;
    relist();
  }
  close.onclick = hide;
  autoBtn.onclick = () => { hide(); auto(); };
  prev.onclick = () => { page--; render(); };
  next.onclick = () => { page++; render(); };
  return {open, render};
}
