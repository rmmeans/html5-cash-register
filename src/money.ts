import type { Cents } from './model.ts';

export function fmt(c: Cents): string {
  const sign = c < 0 ? '-' : '';
  const abs = Math.abs(Math.round(c));
  const dollars = Math.floor(abs / 100).toLocaleString('en-US');
  return `${sign}$${dollars}.${String(abs % 100).padStart(2, '0')}`;
}

/** Plain "12.50" form for pre-filling inputs. */
export function plain(c: Cents): string {
  return (c / 100).toFixed(2);
}

/** Parse "$12.50", "12.5", "12" into cents. Returns null if blank/invalid. */
export function parseMoney(input: string): Cents | null {
  const s = input.replace(/[$,\s]/g, '');
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const neg = s.startsWith('-');
  const [whole = '0', frac = ''] = s.replace('-', '').split('.');
  const cents = Number(whole || '0') * 100 + Number((frac + '00').slice(0, 2));
  // Round half-up on a third decimal digit, e.g. 1.005 -> 1.01
  const extra = frac.length > 2 && Number(frac[2]) >= 5 ? 1 : 0;
  return (neg ? -1 : 1) * (cents + extra);
}

export function esc(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
