// Snap-grid layout math: no DOM, so it can be tested. A layout is a list of {x, y, w, h}
// in grid units, described for a landscape screen (portrait swaps the axes on display).
export const COLS = 24, ROWS = 24, MIN_W = 6, MIN_H = 8, MAX = 4;
const WIDE = 1.7;        // a cell is about this much wider than it is tall
const BUDGET = 1500;     // search steps before giving up on a placement

const rect = (x, y, w, h) => ({x, y, w, h});
const copy = r => rect(r.x, r.y, r.w, r.h);
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
export const overlaps = (a, b) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const free = (r, others) => !others.some(o => overlaps(r, o));
export const fits = r => !!r && [r.x, r.y, r.w, r.h].every(Number.isInteger) &&
  r.w >= MIN_W && r.h >= MIN_H && r.x >= 0 && r.y >= 0 && r.x + r.w <= COLS && r.y + r.h <= ROWS;
export const valid = rs => Array.isArray(rs) && rs.length >= 1 && rs.length <= MAX &&
  rs.every((r, i) => fits(r) && free(r, rs.slice(i + 1)));

export function preset(n) {
  const w = COLS / 2, h = ROWS / 2;
  return [
    [rect(0, 0, COLS, ROWS)],
    [rect(0, 0, w, ROWS), rect(w, 0, w, ROWS)],
    [rect(0, 0, w, ROWS), rect(w, 0, w, h), rect(w, h, w, h)],
    [rect(0, 0, w, h), rect(w, 0, w, h), rect(0, h, w, h), rect(w, h, w, h)],
  ][n - 1];
}

// Where a drag puts a widget: `edges` is '' to move it, else some of n, s, e, w to resize.
export function drag(r, edges, dx, dy) {
  if (!edges) return rect(clamp(r.x + dx, 0, COLS - r.w), clamp(r.y + dy, 0, ROWS - r.h), r.w, r.h);
  let left = r.x, top = r.y, right = r.x + r.w, bottom = r.y + r.h;
  if (edges.includes('w')) left = clamp(left + dx, 0, right - MIN_W);
  if (edges.includes('e')) right = clamp(right + dx, left + MIN_W, COLS);
  if (edges.includes('n')) top = clamp(top + dy, 0, bottom - MIN_H);
  if (edges.includes('s')) bottom = clamp(bottom + dy, top + MIN_H, ROWS);
  return rect(left, top, right - left, bottom - top);
}

// Positions worth trying for a neighbor along one axis, as [start, length].
function spans(start, len, min, total, fixed, marks) {
  const base = new Set([0, total, ...marks]);
  const ends = new Set([...base, min, total - min, fixed[0] - min, fixed[1] + min]);
  const out = new Map();
  const put = (a, l) => { if (a >= 0 && a + l <= total && l >= min && l <= len) out.set(a * 100 + l, [a, l]); };
  for (const a of ends) for (const b of ends) put(a, b - a);
  for (const e of base) { put(e, len); put(e - len, len); }
  put(start, len);
  return [...out.values()];
}

// Keep widget i at `r` and find the cheapest spots for the others, which may move or
// shrink but not grow. Returns the layout, or null if none was found.
function arrange(start, i, r) {
  const marks = (key, size) => [...start, r].flatMap(o => [o[key], o[key] + o[size]]);
  const xm = marks('x', 'w'), ym = marks('y', 'h');
  const from = start[i], moving = r.w === from.w && r.h === from.h;
  const todo = [];
  for (const [j, o] of start.entries()) {
    if (j === i) continue;
    const list = [];
    // a widget dragged over the middle of another swaps with it, if that one fits there
    const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
    const swaps = moving && cx > r.x && cx < r.x + r.w && cy > r.y && cy < r.y + r.h;
    const ys = spans(o.y, o.h, MIN_H, ROWS, [r.y, r.y + r.h], ym);
    for (const [x, w] of spans(o.x, o.w, MIN_W, COLS, [r.x, r.x + r.w], xm))
      for (const [y, h] of ys) {
        const c = rect(x, y, w, h);
        if (overlaps(c, r)) continue;
        // how far its edges travel, plus extra for lost size: push first, then squeeze
        c.cost = Math.abs(x - o.x) + Math.abs(x + w - o.x - o.w) +
                 Math.abs(y - o.y) + Math.abs(y + h - o.y - o.h) + 1.5 * (o.w - w + o.h - h);
        if (swaps && x === from.x && y === from.y && w === from.w && h === from.h) c.cost = .5;
        list.push(c);
      }
    if (!list.length) return null;
    todo.push({j, list: list.sort((a, b) => a.cost - b.cost)});
  }
  todo.sort((a, b) => a.list.length - b.list.length);

  let best = null, bestCost = Infinity, steps = BUDGET;
  const picked = [];
  (function search(lists, cost) {
    if (!lists.length) {
      best = [...picked];
      bestCost = cost;
      return;
    }
    const rest = lists.slice(1).reduce((sum, l) => sum + l[0].cost, 0);
    for (const c of lists[0]) {
      if (cost + c.cost + rest >= bestCost || steps-- <= 0) return;
      const next = lists.slice(1).map(l => l.filter(o => !overlaps(o, c)));
      if (next.some(l => !l.length)) continue;
      picked.push(c);
      search(next, cost + c.cost);
      picked.pop();
    }
  })(todo.map(t => t.list), 0);
  if (!best) return null;
  const out = start.map(copy);
  out[i] = copy(r);
  todo.forEach((t, k) => { out[t.j] = copy(best[k]); });
  return out;
}

// The layout with widget i at `target`, or as near to it as can be done. Always call it
// with the layout from the start of the drag, so that moving back restores the neighbors.
export function solve(start, i, target) {
  const edges = r => [r.x, r.y, r.x + r.w, r.y + r.h];
  const a = edges(start[i]), b = edges(target);
  const n = Math.max(...a.map((v, k) => Math.abs(b[k] - v)));
  for (let k = n; k > 0; k--) {   // back off towards the start until it works
    const [x0, y0, x1, y1] = a.map((v, e) => Math.round(v + (b[e] - v) * k / n));
    const r = rect(x0, y0, x1 - x0, y1 - y0);
    const out = fits(r) && arrange(start, i, r);
    if (out) return out;
  }
  return start.map(copy);
}

function biggestGap(rs) {
  let best = null;
  for (let y = 0; y <= ROWS - MIN_H; y++)
    for (let x = 0; x <= COLS - MIN_W; x++)
      for (let w = MIN_W; x + w <= COLS; w++)
        for (let h = MIN_H; y + h <= ROWS; h++) {
          const r = rect(x, y, w, h);
          if (!free(r, rs)) break;
          if (!best || w * h > best.w * best.h) best = r;
        }
  return best;
}

// The layout with one more widget (last in the list): in free space, else by halving the
// biggest widget, else by retiling.
export function add(rs) {
  if (rs.length >= MAX) return null;
  const area = r => r.w * r.h;
  const gap = biggestGap(rs);
  const big = rs.filter(r => r.w >= 2 * MIN_W || r.h >= 2 * MIN_H).sort((a, b) => area(b) - area(a))[0];
  if (gap && (!big || area(gap) >= area(big) / 2)) return [...rs.map(copy), gap];
  if (!big) return preset(rs.length + 1);
  const side = big.w >= 2 * MIN_W && (big.w * WIDE >= big.h || big.h < 2 * MIN_H);
  const half = Math.floor((side ? big.w : big.h) / 2);
  const kept = side ? rect(big.x, big.y, big.w - half, big.h) : rect(big.x, big.y, big.w, big.h - half);
  const made = side ? rect(big.x + kept.w, big.y, half, big.h) : rect(big.x, big.y + kept.h, big.w, half);
  return [...rs.map(r => r === big ? kept : copy(r)), made];
}

// The layout without widget i; neighbors that line up with the hole grow into it.
export function remove(rs, i) {
  const hole = rs[i], out = rs.filter((_, j) => j !== i).map(copy);
  if (out.length === 1) return preset(1);
  out.forEach((r, k) => {
    const others = out.filter((_, j) => j !== k);
    const inY = r.y >= hole.y && r.y + r.h <= hole.y + hole.h;
    const inX = r.x >= hole.x && r.x + r.w <= hole.x + hole.w;
    const grown =
      inY && r.x + r.w === hole.x ? rect(r.x, r.y, r.w + hole.w, r.h) :
      inY && hole.x + hole.w === r.x ? rect(hole.x, r.y, r.w + hole.w, r.h) :
      inX && r.y + r.h === hole.y ? rect(r.x, r.y, r.w, r.h + hole.h) :
      inX && hole.y + hole.h === r.y ? rect(r.x, hole.y, r.w, r.h + hole.h) : null;
    if (grown && free(grown, others)) out[k] = grown;
  });
  return out;
}
