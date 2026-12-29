// What to show on the start page now. Pure functions.

/** Negative if version a is older than b. */
export function compare(a, b) {
  const [x, y] = [a, b].map(each => String(each).split('.').map(Number));
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
}

/**
 * state: {version, seen: [ids], offered}; `version` is the one whose news the
 * user has seen. Result: {kind: 'import' | 'news' | 'tip', ...} or null.
 * An offer to move data comes first, then news, then one tip for every start.
 */
export function choose(state, version, tips, {browsers}) {
  if (!state.offered && browsers.length) return {kind: 'import', browsers};
  const seen = new Set(state.seen);
  const fresh = tips.filter(tip => !seen.has(tip.id) && compare(tip.since, state.version) > 0 && compare(tip.since, version) <= 0);
  if (fresh.length) return {kind: 'news', version, tips: fresh};
  const tip = tips.find(each => !seen.has(each.id) && compare(each.since, version) <= 0);
  return tip ? {kind: 'tip', tip} : null;
}

/** The state after the card was closed. */
export function after(state, card, version) {
  if (card.kind === 'import') return {...state, offered: true};
  const ids = card.kind === 'news' ? card.tips.map(tip => tip.id) : [card.tip.id];
  return {...state, version: card.kind === 'news' ? version : state.version, seen: [...new Set([...state.seen, ...ids])]};
}
