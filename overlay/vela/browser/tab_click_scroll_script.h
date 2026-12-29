// Part of Vela. Script behind "click the active tab to scroll to the top".

#ifndef VELA_BROWSER_TAB_CLICK_SCROLL_SCRIPT_H_
#define VELA_BROWSER_TAB_CLICK_SCROLL_SCRIPT_H_

namespace vela {

// Runs in an isolated world of the main frame, so pages can neither see nor
// break its state. The saved position lives in that world, which makes it
// per-tab and discards it on navigation.
inline constexpr char16_t kTabClickScrollScript[] = uR"js(
(() => {
  const state = globalThis.__velaTabScroll ??= {saved: null};
  const root = document.scrollingElement || document.documentElement;
  const range = e => e.scrollHeight - e.clientHeight;
  const scrollable = e => {
    if (range(e) < 8) return false;
    if (e === root) return getComputedStyle(e).overflowY !== 'hidden';
    return /auto|scroll|overlay/.test(getComputedStyle(e).overflowY);
  };
  const visibleArea = e => {
    const r = e.getBoundingClientRect();
    return Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0)) *
        Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
  };
  const findScroller = () => {
    if (scrollable(root) && root.scrollTop > 0) return root;
    // Apps often scroll an inner container. Take the largest one found under a
    // few probe points, looking through open shadow roots.
    const found = new Set();
    for (const [fx, fy] of [[.5, .5], [.5, .25], [.5, .75], [.3, .5], [.7, .5]]) {
      let scope = document, hit = null;
      while (scope) {
        const next = scope.elementFromPoint(innerWidth * fx, innerHeight * fy);
        if (!next || next === hit) break;
        hit = next;
        scope = hit.shadowRoot;
      }
      for (let e = hit; e; e = e.assignedSlot || e.parentElement ||
               (e.getRootNode() instanceof ShadowRoot ? e.getRootNode().host : null)) {
        if (e !== root && e !== document.body && scrollable(e)) found.add(e);
      }
    }
    let best = null, bestArea = innerWidth * innerHeight * .2;
    for (const e of found) {
      const area = visibleArea(e);
      // On a tie the outer element (added later) wins only if it has scrolled.
      if (area > bestArea || (area === bestArea && e.scrollTop > 0)) {
        best = e;
        bestArea = area;
      }
    }
    return best || (scrollable(root) ? root : null);
  };
  const behavior =
      matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
  const saved = state.saved;
  const savedUsable = saved && saved.element.isConnected &&
      saved.href === location.href.split('#')[0];
  const goingUp = savedUsable && state.goingUpUntil > performance.now() &&
      saved.element.scrollTop > 0;
  const target = savedUsable && (goingUp || saved.element.scrollTop < 2) ?
      saved.element : findScroller();
  if (!target) return 'none';
  if (!goingUp && target.scrollTop > 1) {
    state.saved = {element: target, top: target.scrollTop,
                   href: location.href.split('#')[0]};
    state.goingUpUntil = performance.now() + 1500;
    target.scrollTo({top: 0, behavior});
    return 'top';
  }
  if (!savedUsable || saved.element !== target) return 'none';
  state.goingUpUntil = 0;
  state.saved = null;
  target.scrollTo({top: saved.top, behavior});
  return 'restored';
})()
)js";

}  // namespace vela

#endif  // VELA_BROWSER_TAB_CLICK_SCROLL_SCRIPT_H_
