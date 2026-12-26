// The board: up to four game widgets on a snap grid, each on auto or pinned to a game, and
// a tape of all the other games. Upstream strings are only ever assigned through textContent.
import {assign, pin, victim} from './assign.js';
import {makeBoard} from './board.js';
import {el, set} from './dom.js';
import {MAX, add, preset, remove, valid} from './layout.js';
import {makeMenu} from './menu.js';
import {celebrate, detect} from './sports-fx.js';
import {makeTape} from './tape.js';
import {makeView} from './view.js';

const STORE = 'board';

// the saved layout and pins, or one full-screen widget on auto if there's nothing usable
function load() {
  try {
    const list = JSON.parse(localStorage.getItem(STORE));
    const rects = list.map(({x, y, w, h}) => ({x, y, w, h}));
    if (valid(rects)) {
      const pins = list.map(s => typeof s.pin === 'string' ? s.pin : null);
      return rects.map((rect, i) => ({rect, pin: pins.indexOf(pins[i]) === i ? pins[i] : null}));
    }
  } catch { /* unreadable: start over */ }
  return [{rect: preset(1)[0], pin: null}];
}

export function mount(main) {
  document.head.append(Object.assign(document.createElement('link'), {rel: 'stylesheet', href: '/w/sports.css'}));

  let games = [], loaded = false, staleLeagues = [], offline = false;
  let history = new Map();   // game id -> scores seen on the previous poll
  let slots = [];            // one per widget
  let target = null;         // the widget the menu is open for
  let waiting = null;        // game from the tape, waiting for the user to choose a widget
  let waitTimer;

  const boardBox = el('div', 'board');
  const tape = makeTape(fromTape);
  const addBtn = el('button', '', '+ Add'), resetBtn = el('button', '', 'Reset layout');
  const cancelBtn = el('button', 'cancel', 'Cancel: keep all four');
  cancelBtn.hidden = true;
  main.append(boardBox, el('footer', 'bottom', tape.el, el('div', 'tools ctl', addBtn, resetBtn), cancelBtn));
  const board = makeBoard(boardBox, () => slots, keep => { if (keep) save(); });
  const menu = makeMenu(() => ({
    games, target: slots.indexOf(target), shown: slots.map(s => s.shown),
    rects: slots.map(s => board.shape(s.rect)), pinned: !!target.pin,
  }), {
    choose: id => setPin(target, id),
    auto: () => goAuto(target),
  });

  function save() {
    try {
      localStorage.setItem(STORE, JSON.stringify(slots.map(s => ({...s.rect, pin: s.pin}))));
    } catch { /* storage full or blocked: keep going without it */ }
  }

  function makeSlot({rect, pin: picked}) {
    const view = makeView();
    const league = el('span', 'league'), mode = el('span', 'mode');
    const pickBtn = el('button', '', 'Pick'), autoBtn = el('button', '', 'Auto');
    const gone = el('button', 'remove', '×');
    gone.setAttribute('aria-label', 'Remove widget');
    const header = el('header', 'bar', league, mode, el('span', 'buttons ctl', pickBtn, autoBtn, gone));
    const replace = el('button', 'replace');
    const node = el('section', 'widget', el('div', 'frame', header, view.root), replace);
    const slot = {rect, pin: picked, held: null, shown: null, el: node, view, league, mode, autoBtn, gone, replace};
    pickBtn.onclick = () => { target = slot; menu.open(); };
    autoBtn.onclick = () => goAuto(slot);
    gone.onclick = () => drop(slot);
    replace.onclick = () => {
      const id = waiting;
      stopChoosing();
      setPin(slot, id);
      flash(slot);
    };
    boardBox.append(node);
    board.attach(slot, header);
    return slot;
  }

  // ---- what each widget shows ----
  function render(events) {
    const ids = loaded ? assign(games, slots) : slots.map(() => null);
    const message = !loaded ? (offline ? "Can't reach scores. Retrying…" : 'Loading scores…')
      : games.length ? 'No other games' : 'No games right now';
    slots.forEach((s, i) => {
      const g = games.find(x => x.id === ids[i]) ?? null;
      const before = s.shown;
      s.shown = g?.id ?? null;
      if (loaded) s.held = s.shown;
      const old = loaded && (offline || (!!g && staleLeagues.includes(g.league)));
      s.view.render(g, message, old);
      set(s.league, g?.league ?? '');
      const pinned = !!g && g.id === s.pin;
      set(s.mode, pinned ? 'Pinned' : 'Auto');
      s.mode.classList.toggle('pinned', pinned);
      s.autoBtn.hidden = !s.pin;
      s.gone.hidden = slots.length < 2;
      if (g && g.id === before && events?.has(g.id) && !document.hidden)
        celebrate(s.view.root, s.view.sides, g, events.get(g.id));
    });
    addBtn.disabled = slots.length >= MAX;
    // the tape keeps a steady order: by league, then start time
    const rest = games.filter(g => !ids.includes(g.id))
      .sort((a, b) => a.rank - b.rank || a.start - b.start || a.id.localeCompare(b.id));
    tape.update(rest, message, loaded && offline);
    menu.render();
  }

  // ---- what the mouse does ----
  function setPin(slot, id) {
    if (!games.some(g => g.id === id)) return;
    const next = pin(slots, slots.map(s => s.shown), slots.indexOf(slot), id);
    slots.forEach((s, i) => Object.assign(s, next[i]));
    save();
    render();
  }

  function goAuto(slot) {
    slot.pin = slot.held = null;
    save();
    render();
  }

  function relayout(rects) {
    slots.forEach((s, i) => { s.rect = rects[i]; });
    board.place();
  }

  // a new widget, or null if there are four already
  function grow() {
    board.cancel();
    const rects = add(slots.map(s => s.rect));
    if (!rects) return null;
    const slot = makeSlot({rect: rects.at(-1), pin: null});
    slots.push(slot);
    relayout(rects);
    return slot;
  }

  function drop(slot) {
    if (slots.length < 2) return;
    board.cancel();
    stopChoosing();
    const i = slots.indexOf(slot);
    const rects = remove(slots.map(s => s.rect), i);
    slot.el.remove();
    slots.splice(i, 1);
    relayout(rects);
    save();
    render();
  }

  function flash(slot) {
    slot.el.classList.remove('flash-new');
    void slot.el.offsetWidth;   // restart the animation
    slot.el.classList.add('flash-new');
    clearTimeout(slot.flashing);
    slot.flashing = setTimeout(() => slot.el.classList.remove('flash-new'), 2400);
  }

  function fromTape(id) {
    stopChoosing();
    let slot = grow();
    if (!slot) slot = slots[victim(games, slots, slots.map(s => s.shown))];
    if (slot) {
      setPin(slot, id);
      flash(slot);
      return;
    }
    // all four are pinned: ask which one to give up
    waiting = id;
    const g = games.find(x => x.id === id);
    for (const s of slots) set(s.replace, `Show ${g.teams.map(t => t.abbr).join('-')} here`);
    boardBox.classList.add('choosing');
    cancelBtn.hidden = false;
    waitTimer = setTimeout(stopChoosing, 15000);
  }

  function stopChoosing() {
    clearTimeout(waitTimer);
    waiting = null;
    boardBox.classList.remove('choosing');
    cancelBtn.hidden = true;
  }

  cancelBtn.onclick = stopChoosing;
  addBtn.onclick = () => {
    const slot = grow();
    if (!slot) return;
    save();
    render();
    flash(slot);
  };
  resetBtn.onclick = () => {
    board.cancel();
    relayout(preset(slots.length));
    save();
  };

  slots = load().map(makeSlot);
  board.place();

  function update(data, stale) {
    games = data.games;
    loaded = true;
    offline = stale;
    staleLeagues = data.stale ?? [];
    if (waiting && !games.some(g => g.id === waiting)) stopChoosing();
    // diff every game each poll, but only celebrate those already on screen
    const {events, seen} = detect(games, history, Date.now());
    history = seen;
    render(events);
  }

  function fail() {
    offline = true;
    render();
  }
  render();
  return {update, fail};
}
