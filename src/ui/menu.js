// A secondary menu owns keyboard navigation until it returns to its opener.
// Re-query controls on Tab because the slots and controls tabs re-render.
let active = null;
export const menuOpen = () => !!active;

export function bindMenu(root, onClose) {
  let opener;
  root.setAttribute('aria-modal', 'true');
  function keys(e) {
    if (document.querySelector('#recovery[open]')) return;
    if (e.code === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) close();
    } else if (e.code === 'Tab') {
      e.preventDefault();
      e.stopImmediatePropagation();
      const items = [...root.querySelectorAll('button:enabled, input:enabled, select:enabled, summary, a[href], [tabindex]')]
        .filter((el) => el.tabIndex >= 0 && el.getClientRects().length);
      const i = items.indexOf(document.activeElement);
      const next = e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : (i + 1) % items.length;
      items[next]?.focus();
    } else if (e.target === window || !root.contains(e.target)) {
      // Gamepad events target the document. Do not start or resume behind a menu.
      e.stopImmediatePropagation();
      if (e.code === 'Enter' || e.code === 'Space') e.preventDefault();
    }
  }
  root.addEventListener('keydown', (e) => e.stopPropagation());
  function open(trigger = document.activeElement) {
    if (active && active !== root) return;
    if (!active) opener = trigger;
    active = root;
    root.inert = false;
    root.classList.remove('hidden');
    root.querySelector('.x')?.focus({ preventScroll: true });
    window.addEventListener('keydown', keys, true);
  }
  function close() {
    if (active !== root) return;
    active = null;
    window.removeEventListener('keydown', keys, true);
    root.inert = true;
    root.classList.add('hidden');
    opener?.focus({ preventScroll: true });
    onClose?.();
  }
  return { open, close };
}
