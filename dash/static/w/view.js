// The view of one game inside a widget. Sizes follow the widget, not the screen.
import {el, lead, score, set} from './dom.js';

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
    arrow.style.left = `calc(${at}% ${right ? '+' : '-'} 6cqmin)`;
    arrow.classList.toggle('back', !right);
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

export function makeView() {
  const status = el('div', 'status'), warn = el('div', 'warn');
  const sides = [0, 1].map(() => {
    const abbr = el('div', 'abbr'), name = el('div', 'name'), num = el('div', 'score');
    return {box: el('div', 'team', el('div', 'who', abbr, name), num), abbr, name, num};
  });
  const teams = el('div', 'teams', sides[0].box, sides[1].box);
  const field = makeField(), note = el('div', 'note');
  const play = el('div', 'play'), scored = el('div', 'scored'), empty = el('div', 'empty');
  const root = el('div', 'sports', warn, status, teams, field.box, note, play, scored, empty);
  let shown = null;

  // g: the game, or null with `message` saying why there is none
  function render(g, message, old) {
    teams.hidden = play.hidden = status.hidden = !g;
    empty.hidden = !!g;
    set(empty, g ? '' : message);
    warn.hidden = !old;
    set(warn, old ? '! Old scores, reconnecting' : '');
    root.classList.toggle('old', old);
    if ((g?.id ?? null) !== shown) root.querySelectorAll('.fx').forEach(n => n.remove());
    shown = g?.id ?? null;
    field.box.hidden = !g?.field;
    note.hidden = !(g?.field || g?.note);
    scored.hidden = !(g?.state === 'in' && g.scored);
    root.classList.toggle('mid', !field.box.hidden || !note.hidden || !scored.hidden);
    root.classList.toggle('small', !field.box.hidden);
    root.classList.toggle('live', g?.state === 'in');
    set(status, g?.status ?? '');
    set(play, g?.state === 'in' ? g.last?.text ?? '' : '');
    set(scored, scored.hidden ? '' : `Last score: ${g.scored}`);
    set(note, g?.field ? field.update(g) : g?.note ?? '');
    g?.teams.forEach((t, i) => {
      const s = sides[i];
      set(s.abbr, t.abbr);
      set(s.name, t.name);
      set(s.num, String(score(t)));
      s.num.classList.toggle('up', lead(g, i) === 'up');
      s.num.classList.toggle('down', lead(g, i) === 'down');
      s.box.style.setProperty('--team', t.color);
    });
  }
  return {root, sides, render};
}
