// Scrolling score tape. Two identical copies of the list slide left by one copy's width and
// repeat; only transform is animated, and updates keep the games on screen where they are.
import {el, lead, reorder, score, set} from './dom.js';

const PAGE_MS = 8000;   // reduced motion: show a new page this often instead of scrolling

export function makeTape(pick) {
  const copies = [0, 1].map(() => ({box: el('div', 'seg'), items: new Map()}));
  const track = el('div', 'track', copies[0].box, copies[1].box);
  const none = el('div', 'none');
  const tape = el('div', 'tape', track, none);
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let games = [], drawn = '', anim = null, width = 0, speed = 0, offset = 0, hover = false;
  // the mouse is on the tape and in use (one just left lying there doesn't count)
  const held = () => hover && !document.documentElement.classList.contains('idle');

  function item(copy, g) {
    let b = copy.items.get(g.id);
    if (!b) {
      b = el('button', 'quote', el('span', 'lg'), el('span', ''), el('span', ''), el('span', 'when'));
      b.onclick = () => pick(g.id);
      copy.items.set(g.id, b);
    }
    const [league, away, home, when] = b.children;
    set(league, g.league);
    [away, home].forEach((n, i) => {
      set(n, g.state === 'pre' ? g.teams[i].abbr : `${g.teams[i].abbr} ${score(g.teams[i])}`);
      n.className = lead(g, i);
    });
    set(when, g.status);
    b.classList.toggle('live', g.state === 'in');
    return b;
  }

  // how many pixels the tape is scrolled by right now
  const position = () => anim && width ? (anim.currentTime / 1000 * speed) % width : offset;

  function draw() {
    const at = position();
    // remember where one game on screen is, to put it back there afterwards
    const still = new Set(games.map(g => g.id));
    let anchor = null;
    for (const lap of [0, width]) {
      for (const [id, n] of copies[0].items) {
        if (!still.has(id) || !n.isConnected) continue;
        const x = n.offsetLeft + lap - at;
        if (x + n.offsetWidth > 0 && (!anchor || x < anchor.x)) anchor = {id, x};
      }
      if (anchor) break;
    }
    for (const copy of copies) {
      reorder(copy.box, games.map(g => item(copy, g)));
      for (const id of copy.items.keys()) if (!still.has(id)) copy.items.delete(id);
      // at least a screen wide, so a game is never on screen twice
      copy.box.style.minWidth = calm.matches ? '' : `${tape.clientWidth}px`;
    }
    copies[1].box.hidden = calm.matches;
    none.hidden = !!games.length;
    width = copies[0].box.offsetWidth;
    speed = tape.clientHeight * 1.5;   // pixels per second, however long the list
    offset = anchor ? copies[0].items.get(anchor.id).offsetLeft - anchor.x : at;
    offset = width ? ((offset % width) + width) % width : 0;
    run();
  }

  function run() {
    if (calm.matches || !games.length || !speed) {
      anim?.cancel();
      anim = null;
      if (!games.length) offset = 0;
      track.style.transform = `translateX(${-offset}px)`;
      return;
    }
    track.style.transform = '';
    const frames = [{transform: 'translateX(0)'}, {transform: `translateX(${-width}px)`}];
    const duration = width / speed * 1000;
    if (!anim) anim = track.animate(frames, {duration, iterations: Infinity});
    else {
      anim.effect.setKeyframes(frames);
      anim.effect.updateTiming({duration});
    }
    anim.currentTime = offset / speed * 1000;
    hold();
  }

  function hold() {   // paused while hovered, so that a game can be clicked
    if (anim && (anim.playState === 'paused') !== held()) held() ? anim.pause() : anim.play();
  }

  setInterval(() => {
    if (!calm.matches || held()) return;
    const next = [...copies[0].box.children].find(n => n.offsetLeft + n.offsetWidth > offset + tape.clientWidth);
    offset = next && next.offsetLeft > offset ? next.offsetLeft : 0;
    track.style.transform = `translateX(${-offset}px)`;
  }, PAGE_MS);

  tape.addEventListener('pointerenter', () => { hover = true; hold(); });
  tape.addEventListener('pointerleave', () => { hover = false; hold(); });
  addEventListener('idle', hold);
  addEventListener('pointermove', hold);
  calm.addEventListener('change', draw);
  new ResizeObserver(draw).observe(tape);
  document.fonts.ready.then(draw);

  function update(list, message, old) {
    games = list;
    set(none, message);
    none.hidden = !!games.length;
    tape.classList.toggle('old', old);
    const key = JSON.stringify(list.map(g => [g.id, g.status, g.state, g.teams.map(t => [t.abbr, t.score])]));
    if (key === drawn) return;
    drawn = key;
    draw();
  }
  return {el: tape, update};
}
