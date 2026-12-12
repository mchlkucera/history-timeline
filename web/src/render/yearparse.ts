/* =============================================================================
   yearparse.ts — what a reader types into the bar's year readout, as a year on
   the app's one axis (shared.ts: 500 BCE is -500, YREF is now).

   Pure and import-free so it can be checked with plain node (checkParseYear).
   It never clamps: the caller clamps to YMIN/YMAX, so a typo is told apart from
   a year past the end of the axis.
   ============================================================================= */

const MULT: [RegExp, number][] = [
  [/^(thousand|kyr|kya|ka|ky|k)\b/, 1e3],
  [/^(million|myr|mya|ma|my|m)\b/, 1e6],
  [/^(billion|gyr|gya|ga|gy|g|bya|by|b)\b/, 1e9],
];

/**
 * "1850", "1850 CE", "AD 1850", "500 BC", "500 BCE", "-500", "3000BC",
 * "10,000 BC", "12000 years ago", "65 ka", "10 Ma", "300 million years ago",
 * "4.5 Ga", "4.5 billion years ago", "c. 1200", "today" → a year; anything
 * else → null. A multiplier (ka/Ma/Ga, thousand/million/billion) without an
 * era means "ago", the way geology writes it.
 */
export function parseYear(input: string, yref: number): number | null {
  let s = input.toLowerCase().normalize('NFKC')
    .replace(/[−‒–—]/g, '-')        // typographic minus and dashes
    .replace(/(\d)[,_'   ](?=\d{3}\b)/g, '$1')  // 10,000 · 10 000 · 10_000
    .replace(/\.(?!\d)/g, '')                           // b.c. → bc, c. 1200 → c 1200
    .replace(/\s+/g, ' ').trim();
  if (!s) return null;
  if (/^(now|today|present)$/.test(s)) return yref;
  s = s.replace(/^(?:(?:circa|ca|c|about|around)\b|~)\s*/, '');
  let era: 'bc' | 'ce' | null = null;
  const pre = /^(ad|ce|bce|bc)\s*(?=[\d+-])/.exec(s);
  if (pre) { era = pre[1].startsWith('b') ? 'bc' : 'ce'; s = s.slice(pre[0].length); }
  const num = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*/.exec(s);
  if (!num) return null;
  const n0 = parseFloat(num[1]);
  let rest = s.slice(num[0].length);
  let f = 1;
  for (const [re, k] of MULT) {
    const m = re.exec(rest);
    if (m) { f = k; rest = rest.slice(m[0].length).trim(); break; }
  }
  const yrs = /^(years?|yrs?|y)\b\s*/.exec(rest);
  if (yrs) rest = rest.slice(yrs[0].length);
  let ago = false;
  const a = /^(ago|bp|before present)\b\s*/.exec(rest);
  if (a) { ago = true; rest = rest.slice(a[0].length); }
  const post = /^(bce|bc|ce|ad)\b\s*/.exec(rest);
  if (post) {
    if (era) return null;                               // "AD 500 BC"
    era = post[1].startsWith('b') ? 'bc' : 'ce';
    rest = rest.slice(post[0].length);
  }
  if (rest.trim()) return null;
  if (!Number.isFinite(n0)) return null;
  const n = n0 * f;
  if (era) {
    if (ago || n0 < 0) return null;                     // "500 years ago BC", "-500 BC"
    return Math.round(era === 'bc' ? -n : n);
  }
  if (ago || f > 1) return n0 < 0 ? null : Math.round(yref - n);
  // a bare decimal is a slip, not a year ("18.5")
  if (!Number.isInteger(n0)) return null;
  return n0;
}

/** The checks behind parseYear, run once with node: returns the failures. */
export function checkParseYear(): string[] {
  const Y = 2026;
  const cases: [string, number | null][] = [
    ['1850', 1850], ['1850 CE', 1850], ['1850 ad', 1850], ['AD 1850', 1850],
    ['500 BC', -500], ['500 BCE', -500], ['500 b.c.', -500], ['3000BC', -3000],
    ['-500', -500], ['−500', -500], ['10,000 BC', -10000], ['c. 1200', 1200],
    ['12000 years ago', Y - 12000], ['65 ka', Y - 65000], ['10 Ma', Y - 1e7],
    ['10 mya', Y - 1e7], ['300 million years ago', Y - 3e8], ['300 million years', Y - 3e8],
    ['4.5 Ga', Y - 4.5e9], ['4.5 billion years ago', Y - 4.5e9], ['13.8 Gyr', Y - 13.8e9],
    ['2 million BC', -2e6], ['today', Y], ['0', 0],
    ['garbage', null], ['', null], ['500 BC AD', null], ['18.5', null],
    ['-10 Ma', null], ['10 Ma BC', -1e7], ['5 years ago BC', null], ['1850x', null],
  ];
  const out: string[] = [];
  for (const [s, want] of cases) {
    const got = parseYear(s, Y);
    if (got !== want) out.push(`${JSON.stringify(s)} → ${got}, want ${want}`);
  }
  return out;
}
