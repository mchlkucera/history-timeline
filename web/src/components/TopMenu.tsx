'use client';
/* ONE POPOVER FOR THE WHOLE TOP BAR (Dec 2026). "this is still not modern, find
   a better way to do this top meanu" (Michal, 10. 12. 2026). The app menu and
   the narrow-width modes menu are the same object: an anchored panel 8px under
   its trigger, radius 10, --tl-shadow-panel, one entry motion. It owns its own
   placement, dismissal and keyboard, so no trigger re-implements any of it.

   Keyboard: ↓ ↑ Home End walk the items, ← → walk a radio row (Appearance),
   Esc closes and hands focus back to the trigger, Tab closes and lets focus go
   on. A press outside the panel and its trigger closes it. */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

const ITEMS = '[role="menuitem"]:not([disabled]), [role="menuitemradio"]:not([disabled])';

export function AnchoredMenu(o: {
  open: boolean;
  anchorId: string;
  /** 'end' hangs it off the trigger's right edge (the app menu), 'start' off its left */
  align?: 'start' | 'end';
  id: string;
  label: string;
  width?: number;
  onClose: (refocus: boolean) => void;
  children: ReactNode;
}) {
  const { open, anchorId, align = 'end', id, label, width = 240, onClose, children } = o;
  const ref = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  // Placed in viewport coordinates, re-measured while open. The bar's middle is a
  // scroller that clips, so nothing in it can host a popover of its own.
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const a = document.getElementById(anchorId);
      if (!a) return;
      const r = a.getBoundingClientRect();
      const w = Math.min(width, innerWidth - 16);
      const left = align === 'end' ? r.right - w : r.left;
      setPos({ left: Math.round(Math.max(8, Math.min(left, innerWidth - w - 8))), top: Math.round(r.bottom + 8) });
    };
    place();
    addEventListener('resize', place);
    return () => removeEventListener('resize', place);
  }, [open, anchorId, align, width]);

  // Focus goes in on open — the first checked radio or the first item.
  useEffect(() => {
    if (!open || !pos) return;
    const p = ref.current; if (!p) return;
    const first = p.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]') ?? p.querySelector<HTMLElement>(ITEMS);
    first?.focus({ preventScroll: true });
  }, [open, pos]);

  // A press anywhere else closes it; the trigger toggles through its own handler.
  useEffect(() => {
    if (!open) return;
    const away = (ev: PointerEvent) => {
      const t = ev.target as Node | null;
      if (!t || ref.current?.contains(t) || document.getElementById(anchorId)?.contains(t)) return;
      onClose(false);
    };
    addEventListener('pointerdown', away, true);
    return () => removeEventListener('pointerdown', away, true);
  }, [open, anchorId, onClose]);

  if (!open || !pos) return null;

  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const p = ref.current; if (!p) return;
    const items = [...p.querySelectorAll<HTMLElement>(ITEMS)];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => { const n = items.length; if (n) items[(i + n) % n].focus(); };
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onClose(true); return; }
    if (e.key === 'Tab') { onClose(false); return; }
    if (e.key === 'ArrowDown') { e.preventDefault(); go(at + 1); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); go(at < 0 ? -1 : at - 1); return; }
    if (e.key === 'Home') { e.preventDefault(); go(0); return; }
    if (e.key === 'End') { e.preventDefault(); go(-1); return; }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const cur = document.activeElement as HTMLElement | null;
      const row = cur?.closest('[role="group"]');
      if (!row) return;
      const radios = [...row.querySelectorAll<HTMLElement>('[role="menuitemradio"]')];
      const i = radios.indexOf(cur as HTMLElement);
      if (i < 0) return;
      e.preventDefault();
      radios[(i + (e.key === 'ArrowRight' ? 1 : radios.length - 1)) % radios.length].focus();
    }
  };

  return (
    <div ref={ref} className="tl-menu tl-menu--at tl-amenu" id={id} role="menu" aria-label={label}
      style={{ left: pos.left, top: pos.top, width: Math.min(width, innerWidth - 16) }}
      onKeyDown={onKey}>
      {children}
    </div>
  );
}
