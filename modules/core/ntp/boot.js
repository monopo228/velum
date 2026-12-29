// Classic script, runs before the first paint: applies the saved theme and
// background synchronously so that a new tab never flashes white.

/** Another palette and another scene than last time. */
window.ntpNewLook = ({palettes, scenes}, last) => {
  const other = (list, value) => {
    const rest = list.filter(each => each !== value);
    return rest[Math.floor(Math.random() * rest.length)];
  };
  const look = {palette: other(palettes, last?.palette), scene: other(scenes, last?.scene)};
  localStorage.setItem('ntp.look', JSON.stringify(look));
  return look;
};

/** The window of the browser takes the colour of the page. */
window.ntpTint = () => {
  document.querySelector('meta[name=theme-color]').content = getComputedStyle(document.documentElement).backgroundColor;
};

try {
  const saved = JSON.parse(localStorage.getItem('ntp.snapshot') || 'null');
  if (saved) {
    window.ntpSnapshot = saved;
    for (const [name, value] of Object.entries(saved.css)) document.documentElement.style.setProperty(name, value);
    Object.assign(document.documentElement.dataset, saved.data);
    if (saved.looks) {
      const last = JSON.parse(localStorage.getItem('ntp.look') || 'null');
      window.ntpLook = last && saved.settings.shuffle !== 'open' ? last : window.ntpNewLook(saved.looks, last);
      Object.assign(document.documentElement.dataset, window.ntpLook);
    }
    window.ntpTint();
  }
} catch { /* a damaged cache only costs one slower paint */ }
