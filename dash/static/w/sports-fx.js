// Score-change detection and animations. Only transform/opacity are animated (cheap on a Pi).
const GAP = 60000;    // don't celebrate across a long gap (sleep, outage)
const FLAP = 20000;   // a score that dips and returns within this isn't new points

// history: id -> {at, teams: [{score, peak, peakAt}], play}
export function detect(games, history, now) {
  const events = new Map(), seen = new Map();
  for (const g of games) {
    const old = history.get(g.id);
    const fresh = old && now - old.at < GAP;
    const newPlay = g.last && g.last.id !== old?.play;
    const teams = g.teams.map((t, i) => {
      const was = fresh ? old.teams[i] : null;
      if (t.score == null) return {score: null, peak: 0, peakAt: 0};
      if (!was) return {score: t.score, peak: t.score, peakAt: now};
      const held = now - was.peakAt < FLAP ? was.peak : 0;
      // a game going from "no score yet" to live counts up from 0
      const base = Math.max(was.score ?? 0, held);
      const delta = t.score - base;
      if (delta > 0) {
        const play = newPlay && g.last.team === i ? g.last : null;
        if (!events.has(g.id)) events.set(g.id, []);
        events.get(g.id).push({team: i, delta, kind: classify(g.sport, delta, play)});
      }
      // peakAt is when the score was last at its peak, so the window starts at the dip
      return t.score >= base ? {score: t.score, peak: t.score, peakAt: now}
                             : {score: t.score, peak: was.peak, peakAt: was.peakAt};
    });
    seen.set(g.id, {at: now, teams, play: g.last?.id ?? old?.play});
  }
  return {events, seen};
}

export function classify(sport, delta, play) {
  if (sport === 'NBA' || sport === 'WNBA') {
    // a +3 may be several baskets: trust the last play if it shows this team scoring
    if (play?.value > 0) {
      if (play.value === 3) return 'three';
      return delta === 1 ? 'one' : delta === 2 ? 'two' : 'points';
    }
    return delta === 1 ? 'one' : delta === 2 ? 'two' : delta === 3 ? 'three' : 'points';
  }
  if (sport === 'SOCCER') return 'goal';
  if (sport === 'MLB' && /homer|home run|grand slam/i.test(play?.text ?? '')) return 'hr';
  if (sport === 'NFL') {
    if (delta >= 6 && delta <= 8) return 'td';
    if (delta === 3) return 'fg';
    if (delta > 8 && /touchdown/i.test(play?.type ?? '')) return 'td';
  }
  return 'points';
}

// bigger number wins the banner when both teams score in one poll
const RANK = {one: 0, points: 1, two: 2, fg: 3, three: 4, goal: 5, hr: 5, td: 5};
const LABEL = {two: 'BUCKET!', three: 'THREE!', fg: 'FIELD GOAL!', td: 'TOUCHDOWN!', goal: 'GOAL!', hr: 'HOME RUN!'};
const LIFE = {one: 1200, points: 1400, two: 1500, fg: 2600, three: 2600, goal: 3200, hr: 3200, td: 3200};
const CONFETTI = 24;

export function celebrate(root, sides, game, events) {
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!calm) for (const {team, kind} of events) pop(sides[team].num, kind);

  const top = events.reduce((a, b) => RANK[b.kind] > RANK[a.kind] ? b : a);
  const {kind, team, delta} = top, t = game.teams[team];
  root.querySelectorAll('.fx').forEach(n => n.remove());
  const fx = add(root, `fx ${kind}${calm ? ' calm' : ''}`);
  // distances are relative to the widget, not the screen
  const w = x => `${x * root.clientWidth / 100}px`, h = y => `${y * root.clientHeight / 100}px`;
  fx.style.setProperty('--team', t.color);
  setTimeout(() => fx.remove(), LIFE[kind]);

  const big = LABEL[kind];
  const banner = add(fx, big ? 'banner' : 'chip');
  if (big) add(banner, 'big', big);
  add(banner, 'small', `${t.abbr} +${delta}`);
  if (!big) {   // small "+N" floating up over the team that scored
    const at = sides[team].num.getBoundingClientRect(), box = root.getBoundingClientRect();
    banner.style.left = `${at.left - box.left + at.width / 2}px`;
    banner.style.top = `${at.top - box.top + at.height / 2}px`;
  }

  if (calm) return anim(fx, [{opacity: 0}, {opacity: 1, offset: .15}, {opacity: 1, offset: .85}, {opacity: 0}], LIFE[kind]);
  if (!big) return anim(banner, [
    {opacity: 0, transform: 'translate(-50%,0) scale(.6)'},
    {opacity: 1, transform: 'translate(-50%,-60%) scale(1.1)', offset: .25},
    {opacity: 0, transform: 'translate(-50%,-160%) scale(1)'}], LIFE[kind]);

  anim(add(fx, 'flash'), [{opacity: 0}, {opacity: .5, offset: .1}, {opacity: 0}], 900);
  anim(banner, kind === 'td'
    ? [{opacity: 0, transform: `translateX(${w(-100)}) skewX(-20deg)`},
       {opacity: 1, transform: `translateX(${w(3)}) skewX(-8deg)`, offset: .14},
       {opacity: 1, transform: 'none', offset: .2},
       {opacity: 1, transform: 'scale(1.06)', offset: .85},
       {opacity: 0, transform: `translateX(${w(100)}) skewX(-20deg)`}]
    : [{opacity: 0, transform: 'scale(.2)'},
       {opacity: 1, transform: 'scale(1.15)', offset: .15},
       {opacity: 1, transform: 'scale(1)', offset: .25},
       {opacity: 1, transform: 'scale(1)', offset: .8},
       {opacity: 0, transform: 'scale(1.3)'}], LIFE[kind]);

  if (kind === 'three') {
    for (const delay of [0, 180, 360])
      anim(add(fx, 'ring'), [{opacity: .9, transform: 'scale(.1)'}, {opacity: 0, transform: 'scale(1.6)'}], 1100, 900 + delay);
    add(fx, 'hoop');
    anim(add(fx, 'ball', '🏀'), [   // arc into the hoop, then drop through
      {transform: `translate(${w(-45)},${h(30)}) rotate(0)`, opacity: 1},
      {transform: `translate(${w(-20)},${h(-28)}) rotate(300deg)`, opacity: 1, offset: .35},
      {transform: 'translate(0,0) rotate(640deg)', opacity: 1, offset: .65},
      {transform: `translate(0,${h(22)}) rotate(800deg)`, opacity: 0}], 1500);
  } else if (kind === 'fg') {
    add(fx, 'posts');
    anim(add(fx, 'ball', '🏈'), [   // kicked up between the uprights, shrinking away
      {transform: `translate(0,${h(45)}) scale(1.8) rotate(0)`, opacity: 1},
      {transform: 'translate(0,0) scale(1) rotate(540deg)', opacity: 1, offset: .6},
      {transform: `translate(0,${h(-14)}) scale(.5) rotate(900deg)`, opacity: 0}], 1700);
  } else if (kind === 'td' || kind === 'goal' || kind === 'hr') {
    const colors = [t.color, '#fff', '#ffb000'];
    for (let i = 0; i < CONFETTI; i++) {
      const bit = add(fx, 'bit');
      bit.style.left = `${(i + Math.random()) * 100 / CONFETTI}%`;
      bit.style.background = colors[i % colors.length];
      anim(bit, [{transform: 'translateY(0) rotate(0)', opacity: 1},
                 {transform: `translate(${w(Math.random() * 16 - 8)},${h(105)}) rotate(${Math.random() * 1080}deg)`, opacity: .8}],
           1500 + Math.random() * 900, Math.random() * 500);
    }
  }
}

function pop(num, kind) {
  const peak = {one: 1.08, points: 1.12, two: 1.2, fg: 1.25, three: 1.4, goal: 1.45, hr: 1.45, td: 1.45}[kind];
  anim(num, [{transform: 'scale(1)'}, {transform: `scale(${peak}) rotate(-3deg)`, offset: .3},
             {transform: 'scale(.95)', offset: .65}, {transform: 'scale(1)'}],
       RANK[kind] >= 3 ? 1100 : 600);
}
function add(parent, cls, text = '') {
  const n = document.createElement('div');
  n.className = cls;
  n.textContent = text;
  parent.append(n);
  return n;
}
function anim(node, frames, duration, delay = 0) {
  node.animate(frames, {duration, delay, easing: 'ease-out', fill: 'backwards'})
    // hold the end state until the overlay is removed
    .finished.then(() => { if (node.matches('.ball,.ring,.flash,.bit,.banner')) node.style.opacity = 0; }, () => {});
}
