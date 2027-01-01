// The see-through look for what the extension draws itself. Menus and panels
// put into pages call $glass(root) for their shadow root and take the colour
// and the blur from the variables below; without them they are solid. The pages
// of the extension read $glass.level().
//
// 0, 1 or 2 as in the settings of the look. Changes only with a restart, and
// background/glass.js writes it then.
globalThis.$glass ??= (() => {
  // Read when something is drawn for the first time, most pages never ask.
  let known;
  const level = () => known ??= Promise.resolve(globalThis.chrome?.storage?.local.get('glass')).then(stored => stored?.glass ?? 0, () => 0);
  // Light text needs a dark background and the other way round, whatever the
  // page is: contrast() makes its colours middling, brightness() shifts them.
  const css = ([light, dark]) => `
    :host{--glass-color:#ffffff${light};--glass-blur:blur(30px) saturate(1.5) contrast(.4) brightness(1.5)}
    @media(prefers-color-scheme:dark){:host{--glass-color:#1c2842${dark};--glass-blur:blur(30px) saturate(1.5) contrast(.5) brightness(.6)}}`;
  let sheet;
  const add = async root => {
    const text = [, ['99', '99'], ['73', '73']][await level()];
    if (!text) return;
    if (!sheet) {
      sheet = new CSSStyleSheet();
      sheet.replaceSync(css(text));
    }
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
  };
  return Object.assign(add, {level});
})();
