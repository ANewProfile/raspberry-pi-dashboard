// Small DOM helpers. Upstream strings are only ever assigned through textContent.
export const el = (tag, cls, ...kids) => {
  const n = document.createElement(tag);
  n.className = cls;
  n.append(...kids);
  return n;
};
export const set = (n, text) => { if (n.textContent !== text) n.textContent = text; };
export const score = t => t.score ?? '–';
// which side is ahead: 'up', 'down' or '' (tied, or no score yet)
export const lead = (g, i) => {
  const mine = g.teams[i].score, theirs = g.teams[1 - i].score;
  return mine == null || theirs == null || mine === theirs ? '' : mine > theirs ? 'up' : 'down';
};
// Make `nodes` the children, moving as few as possible so that a click in progress survives.
export function reorder(parent, nodes) {
  nodes.forEach((n, i) => { if (parent.childNodes[i] !== n) parent.insertBefore(n, parent.childNodes[i] ?? null); });
  while (parent.childNodes.length > nodes.length) parent.lastChild.remove();
}
