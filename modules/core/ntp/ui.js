// Small interface parts: context menu, dialogs, undo toast, form fields.
import '../shared/t.js';
import {el} from './tile.js';

/** entries: [{label, key, action, danger} | null (separator)] */
export function showMenu(entries, x, y, returnTo) {
  document.querySelector('.menu')?.hidePopover();
  const menu = el('div', {class: 'menu', role: 'menu', popover: 'auto'});
  for (const entry of entries) {
    menu.append(entry ? el('button', {
      type: 'button', role: 'menuitem', tabindex: '-1', class: entry.danger ? 'danger' : null,
      onclick: () => { menu.hidePopover(); entry.action(); },
    }, el('span', {}, entry.label), entry.key ? el('kbd', {}, entry.key) : null) : el('hr'));
  }
  // Inside a modal dialog everything else is inert, so the menu joins it.
  (returnTo?.closest('dialog') ?? document.body).append(menu);
  menu.showPopover();
  const r = menu.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(x, innerWidth - r.width - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(y, innerHeight - r.height - 8))}px`;
  const buttons = [...menu.querySelectorAll('button')];
  buttons[0]?.focus();
  menu.addEventListener('keydown', event => {
    const i = buttons.indexOf(document.activeElement);
    const next = {ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: buttons.length - 1}[event.key];
    if (event.key === 'Tab') { event.preventDefault(); menu.hidePopover(); }
    if (next === undefined) return;
    event.preventDefault();
    buttons.at(next % buttons.length).focus();
  });
  menu.addEventListener('toggle', event => {
    if (event.newState !== 'closed') return;
    if (!document.activeElement || document.activeElement === document.body) returnTo?.focus();
    menu.remove();
  });
}

/** Modal dialog on <dialog>: focus trap and Escape come from the platform. */
export function openDialog(title, {className = '', onClose} = {}) {
  const body = el('div', {class: 'body'});
  const heading = el('h2', {}, title);
  const dialog = el('dialog', {class: className, 'aria-label': title}, el('header', {}, heading,
      el('button', {type: 'button', class: 'round close', 'aria-label': $t('Закрыть'), onclick: () => dialog.close()}, '✕')), body);
  document.body.append(dialog);
  let pressedBackdrop = false;
  dialog.addEventListener('pointerdown', event => { pressedBackdrop = event.target === dialog; });
  dialog.addEventListener('click', event => { if (event.target === dialog && pressedBackdrop) dialog.close(); });
  dialog.addEventListener('close', () => { dialog.remove(); onClose?.(); });
  dialog.showModal();
  return {dialog, body, heading, close: () => dialog.close()};
}

export function toast(text, action, run) {
  document.querySelector('.toast')?.remove();
  const node = el('div', {class: 'toast', role: 'status', popover: 'manual'}, el('span', {}, text),
                  action ? el('button', {type: 'button', onclick: () => { node.remove(); run(); }}, action) : null);
  ([...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body).append(node);
  node.showPopover();
  setTimeout(() => node.remove(), 7000);
}

export const field = (label, ...controls) => el('label', {class: 'field'}, el('span', {}, label), ...controls);

export const check = (label, checked, onchange) => el('label', {class: 'check'},
    el('span', {}, label), el('input', {type: 'checkbox', role: 'switch', checked, onchange: event => onchange(event.target.checked)}));

export function pickFile(accept) {
  return new Promise(resolve => {
    const input = el('input', {type: 'file', accept});
    input.addEventListener('change', () => resolve(input.files[0] ?? null));
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}
