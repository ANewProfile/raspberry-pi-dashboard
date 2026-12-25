// Hero view of one game, with a hamburger menu to pick which. Upstream strings
// are only ever assigned through textContent.
import {celebrate, detect} from './sports-fx.js';

const KEY = 'dash.game', PAGE = 16;
const ORDER = {in: 0, pre: 1, post: 2};

const el = (tag, cls, ...kids) => {
  const n = document.createElement(tag);
  n.className = cls;
  n.append(...kids);
  return n;
};
const set = (n, text) => { if (n.textContent !== text) n.textContent = text; };
const byPriority = (a, b) => ORDER[a.state] - ORDER[b.state] ||
  (a.state === 'post' ? b.start - a.start : a.start - b.start);
const score = t => t.score ?? '–';

export function mount(hero, bar) {
  document.head.append(Object.assign(document.createElement('link'), {rel: 'stylesheet', href: '/w/sports.css'}));
  const demo = new URLSearchParams(location.search).has('demo');

  let games = [], loaded = false, staleLeagues = [], offline = false;
  let saved = demo ? null : read();   // explicit choice, or null = auto
  let auto = null, shown = null;
  let history = new Map();            // game id -> scores seen on the previous poll
  let tab = null, page = 0, order = [];

  function read() { try { return localStorage.getItem(KEY); } catch { return null; } }
  function write(id) {
    saved = id;
    if (demo) return;
    try { id ? localStorage.setItem(KEY, id) : localStorage.removeItem(KEY); } catch {}
  }

  // ---- hero ----
  const league = el('b', 'league'), status = el('span', 'status'), warn = el('span', 'warn');
  const sides = [0, 1].map(() => {
    const abbr = el('div', 'abbr'), name = el('div', 'name'), num = el('div', 'score');
    return {box: el('div', 'team', el('div', 'who', abbr, name), num), abbr, name, num};
  });
  const teams = el('div', 'teams', sides[0].box, sides[1].box);
  const play = el('div', 'play'), empty = el('div', 'empty', 'Loading scores…');
  const root = el('div', 'sports', el('div', 'head', league, status, warn), teams, play, empty);
  hero.append(root);
  if (demo) bar.prepend(el('span', 'demo', 'DEMO'));

  // ---- menu ----
  const burger = el('button', 'burger', '☰');
  burger.setAttribute('aria-label', 'Choose game');
  bar.prepend(burger);
  const tabs = el('div', 'tabs'), grid = el('div', 'grid');
  const autoBtn = el('button', 'auto', 'Auto'), close = el('button', 'close', '✕');
  const prev = el('button', 'nav', '‹'), next = el('button', 'nav', '›');
  close.setAttribute('aria-label', 'Close menu');
  const menu = el('div', 'menu', el('div', 'menubar', tabs, prev, next, autoBtn, close), grid);
  menu.hidden = true;
  document.body.append(menu);
  const tiles = new Map();   // reused across polls so a tap is never lost to a re-render

  function current() {
    const chosen = games.find(g => g.id === saved);
    if (chosen) return chosen;   // if it vanishes we fall back, but remember it
    const best = [...games].sort(byPriority)[0];
    const held = games.find(g => g.id === auto);
    // stay on the auto pick unless something more interesting came along
    const pick = held && ORDER[held.state] <= ORDER[best.state] ? held : best;
    auto = pick?.id ?? null;
    return pick;
  }

  function render() {
    const g = games.length ? current() : null;
    teams.hidden = play.hidden = !g;
    empty.hidden = !!g;
    set(empty, !loaded ? (offline ? "Can't reach scores. Retrying…" : 'Loading scores…') : 'No games right now');
    const old = offline || (g && staleLeagues.includes(g.league));
    set(warn, old && loaded ? '⚠ Reconnecting, scores may be old' : '');
    root.classList.toggle('old', !!old);
    set(league, g?.league ?? '');
    set(status, g?.status ?? '');
    if (g?.id !== shown) root.querySelectorAll('.fx').forEach(n => n.remove());
    shown = g?.id ?? null;
    if (!g) return;
    root.classList.toggle('live', g.state === 'in');
    set(play, g.state === 'in' ? g.last?.text ?? '' : '');
    g.teams.forEach((t, i) => {
      const s = sides[i];
      set(s.abbr, t.abbr);
      set(s.name, t.name);
      set(s.num, String(score(t)));
      s.box.style.setProperty('--team', t.color);
    });
  }

  function renderMenu() {
    if (menu.hidden) return;
    const leagues = [...new Set(games.map(g => g.league))].sort();
    if (!leagues.includes(tab)) tab = leagues[0];
    const byId = new Map(games.filter(g => g.league === tab).map(g => [g.id, g]));
    // order is frozen while the menu is open so tiles don't move under a finger
    order = order.filter(id => byId.has(id));
    order.push(...[...byId.values()].sort(byPriority).map(g => g.id).filter(id => !order.includes(id)));
    const pages = Math.max(1, Math.ceil(order.length / PAGE));
    page = Math.min(page, pages - 1);
    prev.hidden = next.hidden = pages < 2;
    prev.disabled = page === 0;
    next.disabled = page === pages - 1;
    autoBtn.classList.toggle('on', !saved);

    if (tabs.dataset.leagues !== leagues.join()) {
      tabs.dataset.leagues = leagues.join();
      tabs.replaceChildren(...leagues.map(l => {
        const b = el('button', 'tab', l);
        b.onclick = () => { tab = l; page = 0; order = []; renderMenu(); };
        return b;
      }));
    }
    for (const b of tabs.children) b.classList.toggle('on', b.textContent === tab);

    const wanted = order.slice(page * PAGE, (page + 1) * PAGE).map(id => {
      let b = tiles.get(id);
      if (!b) {
        b = el('button', 'tile', el('span', ''), el('span', ''), el('small', ''));
        b.onclick = () => { write(id); toggle(false); render(); };
        tiles.set(id, b);
      }
      const g = byId.get(id);
      g.teams.forEach((t, i) => set(b.children[i], `${t.abbr} ${t.score ?? ''}`));
      set(b.children[2], g.status);
      b.classList.toggle('on', id === shown);
      b.classList.toggle('live', g.state === 'in');
      return b;
    });
    if (wanted.length !== grid.children.length || wanted.some((b, i) => grid.children[i] !== b))
      grid.replaceChildren(...wanted);
    if (!wanted.length) grid.textContent = 'No games right now';
  }

  function toggle(open) {
    menu.hidden = !open;
    if (!open) return;
    tab = games.find(g => g.id === shown)?.league ?? tab;
    order = [];
    const sorted = games.filter(g => g.league === tab).sort(byPriority);
    page = Math.max(0, Math.floor(sorted.findIndex(g => g.id === shown) / PAGE));
    renderMenu();
  }
  burger.onclick = () => toggle(true);
  close.onclick = () => toggle(false);
  autoBtn.onclick = () => { write(null); auto = null; toggle(false); render(); };
  prev.onclick = () => { page--; renderMenu(); };
  next.onclick = () => { page++; renderMenu(); };
  addEventListener('keydown', e => e.key === 'Escape' && toggle(false));

  function update(data, stale) {
    const before = shown;
    games = data.games;
    loaded = true;
    offline = stale;
    staleLeagues = data.stale ?? [];
    // diff every game each poll, but only celebrate the one already on screen
    const {events, seen} = detect(games, history, Date.now());
    history = seen;
    render();
    renderMenu();
    if (shown && shown === before && events.has(shown) && !document.hidden)
      celebrate(root, sides, games.find(g => g.id === shown), events.get(shown));
  }
  const fail = () => { offline = true; render(); };
  render();

  if (!demo) return {update, fail};
  import('./sports-demo.js').then(m => m.run(d => update(d, false), () => shown));
  return null;   // demo never polls the real feed
}
