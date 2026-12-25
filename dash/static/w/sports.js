// Hero view of one game, with a hamburger menu to pick which. Upstream strings
// are only ever assigned through textContent.
import {celebrate, detect} from './sports-fx.js';

const PAGE = 16;
const ORDER = {in: 0, pre: 1, post: 2};

const el = (tag, cls, ...kids) => {
  const n = document.createElement(tag);
  n.className = cls;
  n.append(...kids);
  return n;
};
const set = (n, text) => { if (n.textContent !== text) n.textContent = text; };
const byPriority = (a, b) => ORDER[a.state] - ORDER[b.state] ||
  (a.state === 'in' ? a.rank - b.rank : 0) ||   // live: favor the leagues listed first
  (a.state === 'post' ? b.start - a.start : a.start - b.start) || a.rank - b.rank;
const score = t => t.score ?? '–';

// Key names follow e.key, so AZERTY, Dvorak etc. work. Only when that is unusable (an input
// method's "Process", a dead key, a Cyrillic letter...) fall back to the physical key.
const CODES = {KeyM: 'm', KeyA: 'a', KeyD: 'd', BracketLeft: '[', BracketRight: ']', NumpadEnter: 'Enter',
  ...Object.fromEntries(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter', 'Escape', 'Tab'].map(k => [k, k]))};
const unusable = /^$|^(Process|Unidentified|Dead)$|^(?!\p{Script=Latin})\p{L}$/u;
const keyName = e => (unusable.test(e.key) && CODES[e.code]) ||
  (e.key.length === 1 ? e.key.toLowerCase() : e.key);

// Football field. The away team is on the left like its score, so it drives right.
function makeField() {
  const ends = [el('div', 'end'), el('div', 'end')];
  const drive = el('div', 'drive'), first = el('div', 'first'), ball = el('div', 'fball', '🏈');
  const arrow = el('div', 'arrow'), turf = el('div', 'turf', drive, first, ball, arrow);
  for (let y = 10; y < 100; y += 10) {
    const line = el('div', 'yard', y % 20 && y !== 50 ? '' : String(Math.min(y, 100 - y)));
    line.style.left = `${y}%`;
    turf.prepend(line);
  }
  const box = el('div', 'field', ends[0], turf, ends[1]);
  const left = yards => 100 - yards;   // the feed counts yards from the home goal line
  function update(g) {
    const f = g.field, on = f.ball != null;
    g.teams.forEach((t, i) => { set(ends[i], t.abbr); ends[i].style.background = t.color; });
    box.classList.toggle('red', f.red);
    ball.hidden = arrow.hidden = !on;
    first.hidden = f.first == null;
    drive.hidden = !on || f.drive == null;
    if (!on) return f.text;
    const at = left(f.ball), right = f.poss === 0;
    ball.style.left = `${at}%`;
    arrow.style.left = `calc(${at}% ${right ? '+' : '-'} 4.5vmin)`;
    set(arrow, right ? '▶' : '◀');
    if (f.first != null) first.style.left = `${left(f.first)}%`;
    if (f.drive != null) {
      const from = left(f.drive);
      drive.style.left = `${Math.min(from, at)}%`;
      drive.style.width = `${Math.abs(from - at)}%`;
      drive.style.background = g.teams[f.poss].color;
    }
    return `${g.teams[f.poss].abbr} ball · ${f.text}`;
  }
  return {box, update};
}

export function mount(hero, bar) {
  document.head.append(Object.assign(document.createElement('link'), {rel: 'stylesheet', href: '/w/sports.css'}));

  let games = [], loaded = false, staleLeagues = [], offline = false;
  // explicit choice, or null = auto. Not remembered across reloads: the display has no
  // touchscreen or mouse, so a stored pick could never be changed back.
  let saved = null;
  let auto = null, shown = null;
  let history = new Map();            // game id -> scores seen on the previous poll
  let tab = null, sub = null, order = [], sports = [], leagues = [];
  let demo = null;                    // while demo mode is on: {stop, saved}
  let latest = null;                  // newest real {data, stale}, kept up to date during a demo
  // keyboard highlight in the menu: the game, and its position in case the game vanishes
  let sel = null, selAt = 0;

  // ---- hero ----
  const league = el('b', 'league'), status = el('span', 'status'), warn = el('span', 'warn');
  const sides = [0, 1].map(() => {
    const abbr = el('div', 'abbr'), name = el('div', 'name'), num = el('div', 'score');
    return {box: el('div', 'team', el('div', 'who', abbr, name), num), abbr, name, num};
  });
  const teams = el('div', 'teams', sides[0].box, sides[1].box);
  const field = makeField(), note = el('div', 'note');
  const play = el('div', 'play'), scored = el('div', 'scored'), empty = el('div', 'empty', 'Loading scores…');
  const root = el('div', 'sports', el('div', 'head', league, status, warn), teams, field.box, note, play, scored, empty);
  hero.append(root);

  // ---- menu ----
  const burger = el('button', 'burger', '☰');
  burger.setAttribute('aria-label', 'Choose game');
  bar.prepend(burger);
  // key hints; .long words are dropped on narrow screens
  // names: the keys that light this hint up when pressed
  const keys = list => list.map(([key, word, names, long]) => {
    const n = el('span', 'key', el('b', '', key), el('span', long ? 'long' : '', ` ${word}`));
    n.dataset.keys = names;
    return n;
  });
  const mode = el('span', 'mode');
  const [demoKey] = keys([['D', 'demo', 'd', true]]);
  const hint = el('div', 'hint', mode,
    ...keys([['M', 'menu', 'm'], ['← →', 'game', 'ArrowLeft ArrowRight', true], ['A', 'auto', 'a']]), demoKey,
    el('span', 'lost', el('span', 'long', 'Keyboard not focused'), el('span', 'short', 'No focus'), ': press Alt+Tab'));
  burger.after(hint);
  const tabs = el('div', 'tabs'), subs = el('div', 'tabs subs'), grid = el('div', 'grid');
  const autoBtn = el('button', 'auto', 'Auto'), close = el('button', 'close', '✕');
  const prev = el('button', 'nav', '‹'), next = el('button', 'nav', '›');
  close.setAttribute('aria-label', 'Close menu');
  const [leagueKey] = keys([['[ ]', 'league', '[ ]']]);
  const help = el('div', 'hint',
    ...keys([['←↑↓→', 'move', 'ArrowLeft ArrowUp ArrowDown ArrowRight'], ['Enter', 'pick', 'Enter'], ['Tab', 'sport', 'Tab']]),
    leagueKey, ...keys([['A', 'auto', 'a'], ['Esc', 'close', 'Escape']]));
  const menu = el('div', 'menu', el('div', 'menubar', tabs, prev, next, autoBtn, close), subs, grid, help);
  menu.hidden = true;
  document.body.append(menu);
  const tiles = new Map();   // reused across polls so a tap is never lost to a re-render

  function current() {
    const chosen = games.find(g => g.id === saved);
    if (chosen) return chosen;   // if it vanishes we fall back, but remember it
    const best = [...games].sort(byPriority)[0];
    const held = games.find(g => g.id === auto);
    // stay on the auto pick unless something more interesting came along
    const keep = held && (ORDER[held.state] - ORDER[best.state] ||
      (held.state === 'in' ? held.rank - best.rank : 0)) <= 0;
    const pick = keep ? held : best;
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
    const picked = !!g && g.id === saved;
    set(mode, demo ? 'Demo' : picked ? 'Picked' : 'Auto');
    mode.classList.toggle('picked', picked && !demo);
    mode.classList.toggle('demo', !!demo);
    set(demoKey.lastChild, demo ? ' exit demo' : ' demo');
    set(league, g?.league ?? '');
    set(status, g?.status ?? '');
    if (g?.id !== shown) root.querySelectorAll('.fx').forEach(n => n.remove());
    shown = g?.id ?? null;
    field.box.hidden = !g?.field;
    note.hidden = !(g?.field || g?.note);
    scored.hidden = !(g?.state === 'in' && g.scored);
    root.classList.toggle('mid', !field.box.hidden || !note.hidden || !scored.hidden);
    root.classList.toggle('small', !field.box.hidden);
    if (!g) return;
    root.classList.toggle('live', g.state === 'in');
    set(play, g.state === 'in' ? g.last?.text ?? '' : '');
    set(scored, scored.hidden ? '' : `Last score: ${g.scored}`);
    set(note, g.field ? field.update(g) : g.note ?? '');
    g.teams.forEach((t, i) => {
      const s = sides[i];
      set(s.abbr, t.abbr);
      set(s.name, t.name);
      set(s.num, String(score(t)));
      s.box.style.setProperty('--team', t.color);
    });
  }

  function renderTabs(row, names, on, choose) {
    if (row.dataset.names !== names.join()) {
      row.dataset.names = names.join();
      row.replaceChildren(...names.map(n => {
        const b = el('button', 'tab', n);
        b.onclick = () => choose(n);
        return b;
      }));
    }
    for (const b of row.children) b.classList.toggle('on', b.textContent === on);
  }

  function renderMenu() {
    if (menu.hidden) return;
    const names = (list, key) => [...new Set([...list].sort((a, b) => a.rank - b.rank).map(g => g[key]))];
    sports = names(games, 'sport');
    if (!sports.includes(tab)) tab = sports[0];
    // a sport with several leagues (soccer) gets a second row to choose the league
    leagues = names(games.filter(g => g.sport === tab), 'league');
    if (!leagues.includes(sub)) sub = leagues[0];
    const byId = new Map(games.filter(g => g.sport === tab && g.league === sub).map(g => [g.id, g]));
    // order is frozen while the menu is open so tiles don't move under a finger
    order = order.filter(id => byId.has(id));
    order.push(...[...byId.values()].sort(byPriority).map(g => g.id).filter(id => !order.includes(id)));
    if (!order.includes(sel))   // newly opened list: the game on screen; vanished: its neighbor
      sel = (sel === null ? order.find(id => id === shown) ?? order[0] : order[Math.min(selAt, order.length - 1)]) ?? sel;
    const at = order.indexOf(sel);
    if (at >= 0) selAt = at;
    const pages = Math.max(1, Math.ceil(order.length / PAGE));
    const page = Math.max(0, Math.floor(at / PAGE));   // the page follows the highlight
    prev.hidden = next.hidden = pages < 2;
    prev.disabled = page === 0;
    next.disabled = page === pages - 1;
    autoBtn.classList.toggle('on', !saved);

    renderTabs(tabs, sports, tab, pickSport);
    subs.hidden = leagueKey.hidden = leagues.length < 2;
    renderTabs(subs, leagues, sub, pickLeague);

    const wanted = order.slice(page * PAGE, (page + 1) * PAGE).map(id => {
      let b = tiles.get(id);
      if (!b) {
        b = el('button', 'tile', el('span', ''), el('span', ''), el('small', ''));
        b.onclick = () => choose(id);
        tiles.set(id, b);
      }
      const g = byId.get(id);
      g.teams.forEach((t, i) => set(b.children[i], `${t.abbr} ${t.score ?? ''}`));
      set(b.children[2], g.status);
      b.classList.toggle('on', id === shown);
      b.classList.toggle('sel', id === sel);
      b.classList.toggle('live', g.state === 'in');
      return b;
    });
    if (wanted.length !== grid.children.length || wanted.some((b, i) => grid.children[i] !== b))
      grid.replaceChildren(...wanted);
    if (!wanted.length) grid.textContent = 'No games right now';
  }

  // switch to another list of games, highlighting afresh
  function relist() {
    sel = null; selAt = 0; order = [];
    renderMenu();
    // the tab rows scroll when narrow; keys must not select a tab that is out of sight
    menu.querySelectorAll('.tabs .on').forEach(b => b.scrollIntoView({block: 'nearest', inline: 'nearest'}));
  }
  function pickSport(s) { tab = s; sub = null; relist(); }
  function pickLeague(l) { sub = l; relist(); }
  function choose(id) { saved = id; toggle(false); render(); }
  function goAuto() { saved = null; auto = null; toggle(false); render(); }
  function highlight(i) { sel = order[i] ?? sel; renderMenu(); }

  function toggle(open) {
    menu.hidden = !open;
    if (!open) return;
    const now = games.find(g => g.id === shown);
    tab = now?.sport ?? tab;
    sub = now?.league ?? sub;
    relist();
  }
  burger.onclick = () => toggle(true);
  close.onclick = () => toggle(false);
  autoBtn.onclick = goAuto;
  prev.onclick = () => highlight((Math.floor(selAt / PAGE) - 1) * PAGE);
  next.onclick = () => highlight((Math.floor(selAt / PAGE) + 1) * PAGE);

  // ---- keyboard ----
  const cycle = (list, on, by) => list[(list.indexOf(on) + by + list.length) % list.length];
  function browse(by) {   // previous/next game from the main view
    if (!games.length) return;
    saved = cycle([...games].sort(byPriority).map(g => g.id), shown, by);
    render();
  }
  function move(key) {
    // the list is read row by row, so running off a page's edge lands on the next one
    const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
    const last = order.length - 1;
    let to = selAt + {ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols}[key];
    // down into a short last row goes to its final tile
    if (to > last && Math.floor(selAt / cols) < Math.floor(last / cols)) to = last;
    if (to >= 0 && to <= last) highlight(to);
  }
  const shared = {a: e => e.repeat || goAuto()};
  const mainKeys = {...shared,
    m: e => e.repeat || toggle(true),
    ArrowLeft: () => browse(-1),
    ArrowRight: () => browse(1),
    d: e => e.repeat || toggleDemo().catch(console.error),
  };
  const menuKeys = {...shared,
    m: e => e.repeat || toggle(false),
    Escape: e => e.repeat || toggle(false),
    Enter: e => e.repeat || (order.includes(sel) && choose(sel)),
    Tab: e => sports.length > 1 && pickSport(cycle(sports, tab, e.shiftKey ? -1 : 1)),
    '[': () => stepLeague(-1),
    ']': () => stepLeague(1),
    ArrowLeft: () => move('ArrowLeft'),
    ArrowRight: () => move('ArrowRight'),
    ArrowUp: () => move('ArrowUp'),
    ArrowDown: () => move('ArrowDown'),
  };
  const stepLeague = by => leagues.length > 1 && pickLeague(cycle(leagues, sub, by));
  // briefly light the hint of a handled key, to show that presses reach the page
  const unlight = new Map();
  function flash(name) {
    for (const n of document.querySelectorAll('.hint .key')) {
      if (!n.dataset.keys.split(' ').includes(name)) continue;
      n.classList.add('hit');
      clearTimeout(unlight.get(n));
      unlight.set(n, setTimeout(() => n.classList.remove('hit'), 200));
    }
  }
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const name = keyName(e);
    const run = (menu.hidden ? mainKeys : menuKeys)[name];
    // a held Enter must not go on to click whatever button has focus
    if (run || (name === 'Enter' && e.repeat)) e.preventDefault();
    if (run) flash(name);
    run?.(e);
  });

  // without focus no key reaches the page, so say so. Polled too: a window
  // that never had focus fires no blur.
  const checkFocus = () => hint.classList.toggle('lost', !document.hasFocus());
  addEventListener('focus', checkFocus);
  addEventListener('blur', checkFocus);
  setInterval(checkFocus, 1000);
  window.focus();   // only helps within the browser; it can't take focus from another window
  checkFocus();

  function show(data, stale) {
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

  // ---- feed, real or demo ----
  function update(data, stale) {
    latest = {data, stale};
    if (!demo) show(data, stale);
  }
  function fail() {
    if (latest) latest.stale = true;
    if (!demo) { offline = true; render(); }
  }
  async function toggleDemo() {
    if (!demo) {
      const {run} = await import('./sports-demo.js');
      if (demo) return;   // pressed twice while loading
      demo = {saved, stop: null};
      saved = auto = null;
      demo.stop = run(d => show(d, false), () => shown);
      return;
    }
    demo.stop();
    saved = demo.saved;   // back to whatever was picked before
    demo = auto = null;
    if (latest) return show(latest.data, latest.stale);
    games = []; loaded = false;   // no real scores have arrived yet
    render();
  }
  render();
  return {update, fail};
}
