/* =============================================================================
   lanemenu.ts — the small menu behind every ⋯ in the lanes panel.

   The owner (12. 12. 2026): "in lanes show the buttons only after clicking on
   some three dots or something". So a lane row is its name, its chevron and one
   ⋯; Less · Normal · More, the moves and Remove live here.

   A real menu: role=menu on <body> (fixed, so it does not travel with the
   scrolling sheet), focus on its first item when it opens, ↑ ↓ Home End walk
   it, Esc and Tab close it, and focus goes back to the ⋯ that opened it — found
   again by a callback, because most actions rebuild the panel's rows.
   ============================================================================= */

export type MenuItem =
  | { sep: true }
  | { head: string }
  | {
      label: string; act: () => void;
      disabled?: boolean; danger?: boolean; radio?: boolean; checked?: boolean;
      kbd?: string; title?: string;
    };

let _m: HTMLElement | null = null;
let _from: HTMLElement | null = null;
let _ret: (() => HTMLElement | null) | null = null;

const CHECK = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 8.5l3 3 6-7"/></svg>';

function host(): HTMLElement {
  if (_m) return _m;
  const m = _m = document.createElement('div');
  m.className = 'tl-lmenu';
  m.setAttribute('role', 'menu');
  m.hidden = true;
  m.addEventListener('keydown', e => {
    const items = [...m.querySelectorAll<HTMLButtonElement>('.tl-lmenu__i:not(:disabled)')];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    const go = (j: number) => { e.preventDefault(); items[(j + items.length) % items.length]?.focus(); };
    switch (e.key) {
      case 'ArrowDown': go(i + 1); break;
      case 'ArrowUp': go(i < 0 ? items.length - 1 : i - 1); break;
      case 'Home': go(0); break;
      case 'End': go(items.length - 1); break;
      case 'Escape': e.preventDefault(); e.stopPropagation(); closeMenu(true); break;
      case 'Tab': closeMenu(false); break;
    }
  });
  document.body.appendChild(m);
  return m;
}

/** Is the menu open, and opened from this button? (A second press closes it.) */
export function menuOpen(from: HTMLElement): boolean {
  return !!_m && !_m.hidden && _from === from;
}

export function closeMenu(refocus = false) {
  if (!_m || _m.hidden) return;
  _m.hidden = true;
  _from?.setAttribute('aria-expanded', 'false');
  _from?.classList.remove('is-open');
  const ret = _ret;
  _from = null; _ret = null;
  if (refocus) ret?.()?.focus({ preventScroll: true });
}

export function openMenu(from: HTMLElement, items: MenuItem[], ret: () => HTMLElement | null, label: string) {
  closeMenu(false);
  const m = host();
  m.textContent = '';
  m.setAttribute('aria-label', label);
  for (const it of items) {
    if ('sep' in it) { const s = document.createElement('div'); s.className = 'tl-lmenu__sep'; s.setAttribute('role', 'separator'); m.append(s); continue; }
    if ('head' in it) { const h = document.createElement('div'); h.className = 'tl-lmenu__h'; h.textContent = it.head; m.append(h); continue; }
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tl-lmenu__i' + (it.danger ? ' is-danger' : '');
    b.setAttribute('role', it.radio ? 'menuitemradio' : 'menuitem');
    if (it.radio) b.setAttribute('aria-checked', String(!!it.checked));
    b.disabled = !!it.disabled;
    if (it.title) b.title = it.title;
    const ic = document.createElement('span'); ic.className = 'tl-lmenu__c';
    if (it.radio && it.checked) ic.innerHTML = CHECK;
    const t = document.createElement('span'); t.className = 'tl-lmenu__t'; t.textContent = it.label;
    b.append(ic, t);
    if (it.kbd) { const k = document.createElement('kbd'); k.className = 'tl-kbd tl-lmenu__k'; k.textContent = it.kbd; b.append(k); }
    b.addEventListener('click', () => {
      closeMenu(false);
      it.act();
      // the rows were most likely rebuilt: hand focus to the ⋯ that is there now
      requestAnimationFrame(() => ret()?.focus({ preventScroll: true }));
    });
    m.append(b);
  }
  _from = from; _ret = ret;
  from.setAttribute('aria-expanded', 'true');
  from.classList.add('is-open');
  m.hidden = false;
  // under the ⋯, its right edge on the button's; above it when there is no room
  const r = from.getBoundingClientRect();
  m.style.left = '0px'; m.style.top = '-9999px';
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8)) + 'px';
  const below = r.bottom + 4;
  m.style.top = Math.max(8, Math.min(below + h <= innerHeight - 8 ? below : r.top - 4 - h, innerHeight - 8 - h)) + 'px';
  m.querySelector<HTMLButtonElement>('.tl-lmenu__i:not(:disabled)')?.focus({ preventScroll: true });
}
