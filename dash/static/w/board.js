// Places widgets on the snap grid and lets the mouse move them (by the header) and resize
// them (by any edge or corner). Items are {el, rect}; the math is in layout.js.
import {el} from './dom.js';
import {COLS, ROWS, drag, solve} from './layout.js';

const EDGES = ['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'];
const SWAP = {n: 'w', w: 'n', s: 'e', e: 's'};

export function makeBoard(box, items, changed) {
  let portrait = false, active = null;
  // portrait shows the layout with its axes swapped, so widgets stay a readable shape
  const shape = r => portrait ? {x: r.y, y: r.x, w: r.h, h: r.w} : r;

  function place() {
    for (const {el: node, rect} of items()) {
      const r = shape(rect);
      Object.assign(node.style, {left: `${r.x / COLS * 100}%`, top: `${r.y / ROWS * 100}%`,
                                 width: `${r.w / COLS * 100}%`, height: `${r.h / ROWS * 100}%`});
    }
  }

  function finish(keep) {
    if (!active) return;
    const {item, grip, id, start, list} = active;
    active = null;
    if (!keep) list.forEach((it, i) => { it.rect = start[i]; });
    if (grip.hasPointerCapture(id)) grip.releasePointerCapture(id);
    item.el.classList.remove('moving');
    box.classList.remove('dragging');
    document.documentElement.classList.remove('dragging');
    place();
    changed(keep);
  }

  // make `grip` drag the item: edges '' moves it
  function handle(item, grip, edges) {
    grip.addEventListener('pointerdown', e => {
      if (e.button !== 0 || active || e.target.closest('button')) return;
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      const list = [...items()];
      active = {item, grip, id: e.pointerId, list, start: list.map(it => it.rect),
                x: e.clientX, y: e.clientY, key: '0,0'};
      item.el.classList.add('moving');
      box.classList.add('dragging');
      document.documentElement.classList.add('dragging');
    });
    grip.addEventListener('pointermove', e => {
      if (active?.grip !== grip || e.pointerId !== active.id) return;
      let dx = Math.round((e.clientX - active.x) / box.clientWidth * COLS);
      let dy = Math.round((e.clientY - active.y) / box.clientHeight * ROWS);
      if (portrait) [dx, dy] = [dy, dx];
      if (active.key === `${dx},${dy}`) return;
      active.key = `${dx},${dy}`;
      const i = active.list.indexOf(item);
      const side = portrait ? [...edges].map(c => SWAP[c]).join('') : edges;
      const next = solve(active.start, i, drag(active.start[i], side, dx, dy));
      active.list.forEach((it, j) => { it.rect = next[j]; });
      place();
    });
    const end = keep => e => { if (active?.grip === grip && e.pointerId === active.id) finish(keep); };
    grip.addEventListener('pointerup', end(true));
    grip.addEventListener('pointercancel', end(false));
    grip.addEventListener('lostpointercapture', end(false));
  }

  function attach(item, header) {
    handle(item, header, '');
    for (const edges of EDGES) {
      const grip = el('div', `grip g-${edges}${edges.length > 1 ? ' corner' : ''}`);
      item.el.append(grip);
      handle(item, grip, edges);
    }
  }

  new ResizeObserver(() => {
    const tall = box.clientHeight > box.clientWidth;
    if (tall === portrait) return;
    finish(false);
    portrait = tall;
    place();
  }).observe(box);

  return {attach, place, cancel: () => finish(false), shape};
}
