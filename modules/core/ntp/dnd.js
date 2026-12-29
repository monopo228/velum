// Pointer-driven reordering. Tiles are moved with transforms only; the DOM and
// the store change once, on drop.
const START = 6;          // px before a press becomes a drag
const LIFT = 1.06;

/**
 * grid: element whose .cell children (except .fixed) can be dragged.
 * options: {pinnedCount(), canCombine(dragged, target), onMove(id, index),
 *           onCombine(id, targetId), outside: element|null, onOutside(id), onEnd()}
 */
export function enableDrag(grid, options) {
  grid.addEventListener('dragstart', event => event.preventDefault());
  grid.addEventListener('pointerdown', event => {
    if (event.button !== 0 || event.ctrlKey || event.shiftKey || event.metaKey) return;
    const cell = event.target.closest('.cell');
    if (!cell || cell.classList.contains('fixed') || cell.parentElement !== grid) return;
    const from = {x: event.clientX, y: event.clientY};
    const wait = move => {
      if (Math.hypot(move.clientX - from.x, move.clientY - from.y) < START) return;
      stop();
      drag(grid, cell, from, move, event.pointerId, options);
    };
    const stop = () => {
      removeEventListener('pointermove', wait);
      removeEventListener('pointerup', stop);
      removeEventListener('pointercancel', stop);
    };
    addEventListener('pointermove', wait);
    addEventListener('pointerup', stop);
    addEventListener('pointercancel', stop);
  });
}

/**
 * Where a drag points to. slots: rectangles; current: slot the dragged tile
 * occupies now. Returns {index} | {combine: slot} | null (keep as is).
 */
export function aim(slots, current, x, y, combinable) {
  const hit = slots.findIndex(s => x >= s.x && x < s.x + s.w && y >= s.y && y < s.y + s.h);
  if (hit < 0) {
    const last = slots.at(-1);
    const below = y > last.y + last.h || (y > last.y && x > last.x + last.w);
    return below ? {index: slots.length - 1} : null;
  }
  if (hit === current) return {index: current};
  const slot = slots[hit];
  const t = (x - slot.x) / slot.w;
  if (!combinable(hit)) return {index: hit};
  // The far part of a tile means "past it", the middle means "into it".
  if (hit > current ? t > 0.72 : t < 0.28) return {index: hit};
  if (t > 0.2 && t < 0.8) return {combine: hit};
  return null;
}

function drag(grid, cell, from, first, pointerId, options) {
  const cells = [...grid.children].filter(each => each.classList.contains('cell') && !each.classList.contains('fixed'));
  const scroller = grid.closest('[data-scroll]') ?? document.scrollingElement;
  const startScroll = scroller.scrollTop;
  const slots = cells.map(each => {
    const r = each.getBoundingClientRect();
    return {x: r.left, y: r.top + startScroll, w: r.width, h: r.height};
  });
  const start = cells.indexOf(cell);
  const id = each => each.querySelector('.tile').dataset.id;
  const pinned = options.pinnedCount();
  const [low, high] = start < pinned ? [0, pinned - 1] : [pinned, cells.length - 1];
  let order = cells.slice();
  let target = null;
  let last = first;
  let frame = 0;
  let outside = false;
  let done = false;

  document.documentElement.classList.add('dragging');
  cell.classList.add('lifted');
  try { grid.setPointerCapture(pointerId); } catch { /* pointer already released */ }

  const settle = () => order.forEach((each, i) => {
    if (each === cell) return;
    const home = slots[cells.indexOf(each)];
    each.style.transform = `translate(${slots[i].x - home.x}px, ${slots[i].y - home.y}px)`;
  });
  const setTarget = next => {
    if (target === next) return;
    target?.classList.remove('target');
    target = next;
    target?.classList.add('target');
  };
  const update = () => {
    frame = 0;
    const scrolled = scroller.scrollTop - startScroll;
    cell.style.transform = `translate(${last.clientX - from.x}px, ${last.clientY - from.y + scrolled}px) scale(${LIFT})`;
    if (options.outside) {
      const r = options.outside.getBoundingClientRect();
      outside = last.clientX < r.left || last.clientX > r.right || last.clientY < r.top || last.clientY > r.bottom;
      options.outside.classList.toggle('leaving', outside);
      if (outside) return setTarget(null);
    }
    const current = order.indexOf(cell);
    const goal = aim(slots, current, last.clientX, last.clientY + scroller.scrollTop, i => options.canCombine(id(cell), id(order[i])));
    setTarget(goal?.combine === undefined ? null : order[goal.combine]);
    if (goal?.index === undefined) return;
    const index = Math.max(low, Math.min(high, goal.index));
    if (index === current) return;
    order.splice(current, 1);
    order.splice(index, 0, cell);
    settle();
  };
  const autoscroll = setInterval(() => {
    const edge = 60;
    const speed = last.clientY < edge ? last.clientY - edge : last.clientY > innerHeight - edge ? last.clientY - innerHeight + edge : 0;
    if (!speed) return;
    scroller.scrollBy(0, speed / 4);
    frame ||= requestAnimationFrame(update);
  }, 16);

  const onMove = event => { last = event; frame ||= requestAnimationFrame(update); };
  const finish = async commit => {
    if (done) return;
    done = true;
    clearInterval(autoscroll);
    cancelAnimationFrame(frame);
    if (commit) update();
    removeEventListener('pointermove', onMove);
    removeEventListener('pointerup', onUp);
    removeEventListener('pointercancel', onCancel);
    removeEventListener('keydown', onKey, true);
    // The click that follows a drag must not open the site.
    const swallow = event => { event.preventDefault(); event.stopPropagation(); };
    addEventListener('click', swallow, {capture: true, once: true});
    setTimeout(() => removeEventListener('click', swallow, {capture: true}), 60);
    options.outside?.classList.remove('leaving');
    if (!commit) { order = cells.slice(); settle(); setTarget(null); }
    const leaving = commit && outside;
    const index = order.indexOf(cell);
    if (!target && !leaving) {
      cell.classList.add('landing');
      cell.style.transform = `translate(${slots[index].x - slots[start].x}px, ${slots[index].y - slots[start].y}px)`;
      await new Promise(resolve => setTimeout(resolve, 170));
    }
    try {
      if (target) await options.onCombine(id(cell), id(target));
      else if (leaving) await options.onOutside(id(cell));
      else if (index !== start) await options.onMove(id(cell), index);
    } finally {
      setTarget(null);
      document.documentElement.classList.add('still');
      document.documentElement.classList.remove('dragging');
      // Redraw in the new order in the same frame in which transforms go away.
      await options.onEnd?.();
      for (const each of cells) {
        each.classList.remove('lifted', 'landing');
        each.style.transform = '';
      }
      requestAnimationFrame(() => document.documentElement.classList.remove('still'));
    }
  };
  const onUp = event => { last = event; finish(true); };
  const onCancel = () => finish(false);
  const onKey = event => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    finish(false);
  };
  addEventListener('pointermove', onMove);
  addEventListener('pointerup', onUp);
  addEventListener('pointercancel', onCancel);
  addEventListener('keydown', onKey, true);
  update();
}
