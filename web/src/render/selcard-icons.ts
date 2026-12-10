/* eslint-disable @typescript-eslint/no-explicit-any */
/* =============================================================================
   selcard-icons.ts — THE CARD'S PICTURE: one small glyph per kind of thing, and
   a Wikipedia thumbnail over it when there is one.

   Founder: "these dialogs could be made way better visually. They could use
   some simple icon or image when possible?" — so there are two layers, and the
   order is the whole rule:

     1. THE GLYPH, ALWAYS. Drawn synchronously from the subject's own type and
        domain, so the card is never empty for a frame and never waits on the
        network. Same 16-unit grid and ~1.4 stroke as the app's chrome icons
        (Lab.tsx `I`), so it reads as the shell's vocabulary and not as clip
        art. It is INK, never a domain hue: the domain dot beside the kicker is
        the card's one legend key, and a second coloured mark would split it.

     2. THE IMAGE, WHEN POSSIBLE. The Wikipedia REST summary for the subject's
        name, fetched lazily on first open and cached per id for the session
        (failures too — a miss is not retried on every repaint). It is used only
        when Wikipedia calls the page `standard` AND gives a thumbnail: a
        disambiguation page's "may refer to" has no picture of THIS thing, and a
        page with no image has nothing to add over the glyph. The image is laid
        OVER the glyph in the same fixed box, so arriving late shifts nothing;
        any failure — network, CSP, 404, a broken image — leaves the glyph.

   This file imports no renderer either (see selcard.ts's header). It reads the
   corpus (BELIEFS) only to tell a religion from an ideology.
   ============================================================================= */

import { BELIEFS } from './shared';
import type { Subject } from './subject';

const svg = (body: string) =>
  `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" ` +
  `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

/** The glyphs. One per KIND of thing the corpus holds, not one per domain:
 *  a person and a state are both "Power & states" and look nothing alike. */
export const GLYPH: Record<string, string> = {
  // a polity — a crown: the one thing every state on the board shares
  polity: svg('<path d="M2.8 12.5h10.4"/><path d="M3.2 10.5 2.4 4.8l3.3 2.6L8 3.2l2.3 4.2 3.3-2.6-.8 5.7z"/>'),
  // a life — head and shoulders
  person: svg('<circle cx="8" cy="5.2" r="2.5"/><path d="M3.2 13.6c.6-2.6 2.5-4.1 4.8-4.1s4.2 1.5 4.8 4.1"/>'),
  // a religion — a radiant sun
  belief: svg('<circle cx="8" cy="8" r="2.4"/><path d="M8 1.9v1.7M8 12.4v1.7M1.9 8h1.7M12.4 8h1.7M3.7 3.7l1.2 1.2M11.1 11.1l1.2 1.2M3.7 12.3l1.2-1.2M11.1 4.9l1.2-1.2"/>'),
  // an idea or ideology — a bulb
  idea: svg('<path d="M6.2 12.2h3.6M6.7 14.2h2.6"/><path d="M8 1.9a4.1 4.1 0 0 0-2.5 7.4c.5.4.8 1 .8 1.6v.3h3.4v-.3c0-.6.3-1.2.8-1.6A4.1 4.1 0 0 0 8 1.9z"/>'),
  // a war — two crossed blades with their guards
  war: svg('<path d="M3 3l8 8M13 3l-8 8"/><path d="M9.6 12.4l2.8-2.8M3.6 9.6l2.8 2.8M12 12l1.6 1.6M4 12l-1.6 1.6"/>'),
  // science and technology — an atom
  tech: svg('<circle cx="8" cy="8" r=".9" fill="currentColor" stroke="none"/><ellipse cx="8" cy="8" rx="6" ry="2.3"/><ellipse cx="8" cy="8" rx="6" ry="2.3" transform="rotate(60 8 8)"/><ellipse cx="8" cy="8" rx="6" ry="2.3" transform="rotate(120 8 8)"/>'),
  // art and culture — a palette
  culture: svg('<path d="M8 2a6 6 0 0 0 0 12c.9 0 1.4-.6 1.4-1.3 0-.9-.8-1.2-.8-2 0-.7.6-1.2 1.4-1.2H12a2 2 0 0 0 2-2C14 4.4 11.3 2 8 2z"/><circle cx="5" cy="7.2" r=".7" fill="currentColor" stroke="none"/><circle cx="7.2" cy="4.8" r=".7" fill="currentColor" stroke="none"/><circle cx="10.3" cy="5.2" r=".7" fill="currentColor" stroke="none"/>'),
  // nature and catastrophe — a peak
  nature: svg('<path d="M1.6 13.4 6 5.6l2.4 4 1.9-2.8 4.1 6.6z"/>'),
  // society and economy — a stack of coins
  society: svg('<ellipse cx="8" cy="4.6" rx="4.6" ry="1.8"/><path d="M3.4 4.6v6.8c0 1 2.1 1.8 4.6 1.8s4.6-.8 4.6-1.8V4.6M3.4 8c0 1 2.1 1.8 4.6 1.8s4.6-.8 4.6-1.8"/>'),
  // exploration and movement — a compass
  reach: svg('<circle cx="8" cy="8" r="6"/><path d="M10.6 5.4 9.1 9.1l-3.7 1.5 1.5-3.7z"/>'),
  // an era — an hourglass
  era: svg('<path d="M4 2.4h8M4 13.6h8"/><path d="M5 2.4c0 3.1 6 2.9 6 5.6s-6 2.5-6 5.6M11 2.4c0 3.1-6 2.9-6 5.6s6 2.5 6 5.6"/>'),
  // an event with nothing more specific to say — a calendar leaf
  event: svg('<rect x="2.6" y="3.4" width="10.8" height="10.2" rx="1.5"/><path d="M2.6 6.6h10.8M5.4 2v2.6M10.6 2v2.6"/>'),
  // a nameless patch of the atlas — a pin, because WHERE is all it has
  place: svg('<path d="M8 14.2s4.4-4.1 4.4-7.6a4.4 4.4 0 0 0-8.8 0c0 3.5 4.4 7.6 4.4 7.6z"/><circle cx="8" cy="6.5" r="1.5"/>'),
};

const BY_CAT: Record<string, string> = {
  // A crown is a STATE's mark, not a political event's: "Mandela elected
  // president" showed one (audit D15, 10. 12. 2026). glyphKey gives polities
  // the crown by type; a power EVENT is an event.
  power: 'event', war: 'war', belief: 'belief', sci: 'tech', art: 'culture',
  nature: 'nature', society: 'society', reach: 'reach',
};

/** Is this belief stream one of the ideologies rather than a religion? Read
 *  from the corpus by the stream's own system, the same fact Lab.tsx routes
 *  the Beliefs cell by. */
function isIdeology(id: string): boolean {
  const sid = id.replace(/^belief:/, '');
  for (const sys of ((BELIEFS as any)?.systems || [])) {
    if (!/ideolog/i.test(String(sys.id ?? sys.name ?? ''))) continue;
    if ((sys.streams || []).some((st: any) => st.id === sid)) return true;
  }
  return false;
}

/** Which glyph a subject wears. TYPE FIRST — a life is a person whatever its
 *  domain — then domain, then the plain event leaf. */
export function glyphKey(s: Subject): string {
  if (s.minimal) return 'place';
  if (s.type === 'life') return 'person';
  if (s.type === 'polity') return 'polity';
  if (s.type === 'belief') return isIdeology(s.id) ? 'idea' : 'belief';
  if (s.type === 'movement' && s.cat === 'belief') return 'idea';
  if (s.type === 'era') return 'era';
  return BY_CAT[s.cat] || 'event';
}

export const glyphFor = (s: Subject) => GLYPH[glyphKey(s)] || GLYPH.event;

// ── the image ────────────────────────────────────────────────────────────────

/** id → thumbnail URL, or null for "looked, there is none". Absent = not asked. */
const THUMB = new Map<string, string | null>();
const PENDING = new Map<string, Promise<string | null>>();

/** What has already been learned about this id's picture, without asking. */
export function thumbKnown(id: string): string | null | undefined {
  return THUMB.get(id);
}

/**
 * Ask Wikipedia for a picture of `name`, once per id. Resolves to a thumbnail
 * URL, or null for every flavour of "no": no page, a disambiguation page, a
 * page without an image, the network refusing. Never rejects.
 */
export function thumbFor(id: string, name: string): Promise<string | null> {
  if (THUMB.has(id)) return Promise.resolve(THUMB.get(id)!);
  const p = PENDING.get(id);
  if (p) return p;
  const title = encodeURIComponent(name.trim().replace(/\s+/g, '_'));
  const req = (async () => {
    let url: string | null = null;
    try {
      if (!title || typeof fetch !== 'function') throw 0;
      const r = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${title}`, {
        headers: { accept: 'application/json' },
      });
      if (r.ok) {
        const j: any = await r.json();
        const src = j?.thumbnail?.source;
        if (j?.type === 'standard' && typeof src === 'string' && /^https:\/\//.test(src)) url = src;
      }
    } catch { /* offline, blocked, malformed — the glyph stays */ }
    THUMB.set(id, url);
    PENDING.delete(id);
    return url;
  })();
  PENDING.set(id, req);
  return req;
}

/** A thumbnail that 404s or will not decode is a miss, and stays one. */
export function thumbFailed(id: string) { THUMB.set(id, null); }
