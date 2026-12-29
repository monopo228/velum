// Bookmarks as records: {p: parent, n: name, u: address, k: place}. A folder has
// no address. `k` is a number, siblings are sorted by it, so a move changes one
// record. The browser gives every bookmark an id of its own; the common ids and
// the way between them are kept by sync.js.
export const ROOTS = ['bookmarks-bar', 'other', 'mobile'];
const FALLBACK = 'other';

export const tagOf = ({p, n, u, k}) => JSON.stringify([p, n, u ?? null, k]);

/** Positions for ids in this order; as many as possible stay as they were. */
export function places(ids, old) {
  // The longest run of growing numbers stays.
  const tails = [], before = new Map();
  ids.forEach((id, i) => {
    const k = old(id);
    if (typeof k !== 'number') return;
    let low = 0, high = tails.length;
    while (low < high) { const middle = (low + high) >> 1; if (old(ids[tails[middle]]) < k) low = middle + 1; else high = middle; }
    before.set(i, tails[low - 1]);
    tails[low] = i;
  });
  const kept = new Set();
  for (let i = tails.at(-1); i !== undefined; i = before.get(i)) kept.add(i);
  const result = ids.map((id, i) => kept.has(i) ? old(id) : undefined);
  for (let i = 0; i < ids.length; i++) {
    if (result[i] !== undefined) continue;
    let end = i;
    while (end < ids.length && result[end] === undefined) end++;
    const low = i ? result[i - 1] : undefined, high = end < ids.length ? result[end] : undefined;
    const from = low ?? (high === undefined ? 0 : high - (end - i) - 1);
    const step = high === undefined ? 1 : (high - from) / (end - i + 1);
    if (step < 1e-6) return ids.map((_, n) => n + 1);
    for (let n = i; n < end; n++) result[n] = from + step * (n - i + 1);
  }
  return result;
}

/** Place of a bookmark in its folder as this device saw it last. */
export function placeIn(seen, records) {
  return (id, parent) => {
    const [p, , , k] = seen[id] ? JSON.parse(seen[id]) : [records[id]?.v?.p, 0, 0, records[id]?.v?.k];
    return p === parent ? k : undefined;
  };
}

/**
 * tree: chrome.bookmarks.getTree(); ids: {[browser id]: common id}, completed
 * here. A bookmark without a common id gets the one of the same bookmark in
 * `records`, so that joining does not double everything. `seen` as in
 * engine.js: the places come from there, not from what others have moved since.
 */
export function read(tree, ids, records, seen = {}) {
  const placeOf = placeIn(seen, records);
  const local = {}, nodes = {}, taken = new Set(Object.values(ids));
  const same = new Map();
  for (const [id, {v}] of Object.entries(records)) {
    if (!v || taken.has(id)) continue;
    const key = JSON.stringify([v.p, v.n, v.u ?? null]);
    same.set(key, [...(same.get(key) ?? []), id]);
  }
  const visit = (node, common) => {
    const children = (node.children ?? []).filter(child => !child.unmodifiable);
    const names = children.map(child => {
      const id = ids[child.id] ?? same.get(JSON.stringify([common, child.title, child.url ?? null]))?.shift() ?? crypto.randomUUID();
      ids[child.id] = id;
      nodes[id] = child;
      return id;
    });
    const order = places(names, id => placeOf(id, common));
    children.forEach((child, i) => {
      local[names[i]] = {p: common, n: child.title, ...(child.url && {u: child.url}), k: order[i]};
      if (!child.url) visit(child, names[i]);
    });
  };
  const roots = {};
  for (const root of tree[0].children) {
    // With an account Chromium has two bars; the one of this profile is meant.
    if (!ROOTS.includes(root.folderType) || roots[root.folderType] && root.syncing) continue;
    roots[root.folderType] = root;
  }
  for (const [name, root] of Object.entries(roots)) visit(root, name);
  const present = new Set(Object.values(nodes).map(node => node.id));
  for (const id of Object.keys(ids)) if (!present.has(id)) delete ids[id];
  return {local, nodes, roots};
}

/** {[parent]: ids in order}. Whatever has lost its folder goes to "other". */
export function arrange(records) {
  const live = Object.keys(records).filter(id => records[id].v);
  const reachable = new Map(ROOTS.map(root => [root, true]));
  const reaches = (id, path = new Set()) => {
    if (reachable.has(id)) return reachable.get(id);
    const record = records[id];
    if (!record?.v || record.v.u || path.has(id)) return false;
    const result = reaches(record.v.p, path.add(id));
    reachable.set(id, result);
    return result;
  };
  const tree = {};
  const put = (id, parent) => (tree[parent] ??= []).push(id);
  for (const id of live.sort()) {
    const {p} = records[id].v;
    if (reaches(p)) { put(id, p); continue; }
    // Two devices put two folders into each other: one of them comes out, the
    // same one everywhere; the rest hangs on it.
    const lost = !records[p]?.v || Boolean(records[p].v.u);
    const circle = [];
    for (let each = id; records[each]?.v && !circle.includes(each); each = records[each].v.p) circle.push(each);
    const first = !lost && circle.includes(p) && records[circle.at(-1)].v?.p === id && [...circle].sort()[0] === id;
    put(id, lost || first ? FALLBACK : p);
  }
  for (const [parent, children] of Object.entries(tree)) {
    children.sort((a, b) => records[a].v.k - records[b].v.k || (a < b ? -1 : 1));
    tree[parent] = children;
  }
  return tree;
}

/** Makes the bookmarks of this browser as in `records`. `ids` is completed. */
export async function apply(records, changes, {nodes, roots}, ids, api = chrome.bookmarks) {
  const tree = arrange(records);
  const browserId = new Map([...Object.entries(roots), ...Object.entries(nodes)].map(([id, node]) => [id, node.id]));
  const queue = Object.keys(roots);
  for (let parent; (parent = queue.shift()) !== undefined;) {
    const parentId = browserId.get(parent);
    const children = tree[parent] ?? [];
    for (const id of children) {
      const {n: title, u: url} = records[id].v;
      const node = nodes[id];
      if (!node) {
        const made = await api.create({parentId, title, ...(url && {url})});
        ids[made.id] = id;
        browserId.set(id, made.id);
      } else {
        if (node.title !== title || (url && node.url !== url)) await api.update(node.id, {title, ...(url && {url})});
        if (node.parentId !== parentId) await api.move(node.id, {parentId});
      }
      if (!url) queue.push(id);
    }
    // From left to right: a bookmark only ever moves to the left.
    const order = (await api.getChildren(parentId)).map(node => node.id).filter(id => ids[id] === undefined || changes[ids[id]] !== null);
    const current = (await api.getChildren(parentId)).map(node => node.id);
    if (children.some((id, i) => order[i] !== browserId.get(id))) {
      for (const [i, id] of children.entries()) {
        const own = browserId.get(id);
        if (current[i] === own) continue;
        await api.move(own, {parentId, index: i});
        current.splice(current.indexOf(own), 1);
        current.splice(i, 0, own);
      }
    }
  }
  for (const [id, value] of Object.entries(changes)) {
    // Everything that stays has already been moved out of a deleted folder.
    if (value === null && nodes[id]) await api.removeTree(nodes[id].id).catch(() => {});  // Gone with its folder.
  }
}
