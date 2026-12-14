// Pure money math. Everything here is integer cents and covered by tests/.
import type { CashCount, Cents, Kid, Method, SaleLine, State } from './model.ts';

export const BILLS: { key: string; value: Cents; label: string }[] = [
  { key: '100', value: 10000, label: '$100' },
  { key: '50', value: 5000, label: '$50' },
  { key: '20', value: 2000, label: '$20' },
  { key: '10', value: 1000, label: '$10' },
  { key: '5', value: 500, label: '$5' },
  { key: '2', value: 200, label: '$2' },
  { key: '1', value: 100, label: '$1' },
];

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

export function lineTotal(l: Pick<SaleLine, 'price' | 'qty'>): Cents {
  return l.price * l.qty;
}

export function linesTotal(lines: Pick<SaleLine, 'price' | 'qty'>[]): Cents {
  return sum(lines.map(lineTotal));
}

/** Change to hand back. Negative means the customer hasn't given enough. */
export function changeDue(total: Cents, tendered: Cents): Cents {
  return tendered - total;
}

/** Suggested "amount handed to you" buttons: exact, next dollar, then common bills above the total. */
export function tenderSuggestions(total: Cents): Cents[] {
  const out = new Set<Cents>([total]);
  const nextDollar = Math.ceil(total / 100) * 100;
  if (nextDollar > total) out.add(nextDollar);
  for (const b of [500, 1000, 2000, 5000, 10000]) if (b > total) out.add(b);
  return [...out].sort((a, b) => a - b).slice(0, 6);
}

export function salesByMethod(s: State): Record<Method, { total: Cents; count: number }> {
  const r = { cash: { total: 0, count: 0 }, venmo: { total: 0, count: 0 } };
  for (const sale of s.sales) {
    r[sale.method].total += sale.total;
    r[sale.method].count += 1;
  }
  return r;
}

export interface DrawerSummary {
  startingCash: Cents;
  cashSales: Cents;
  adjustments: Cents;
  payouts: Cents;
  /** What should physically be in the bag right now. */
  expected: Cents;
}

export function drawer(s: State): DrawerSummary {
  const cashSales = salesByMethod(s).cash.total;
  const adjustments = sum(s.adjustments.map((a) => a.amount));
  const payouts = sum(s.payouts.map((p) => p.amount));
  return {
    startingCash: s.startingCash,
    cashSales,
    adjustments,
    payouts,
    expected: s.startingCash + cashSales + adjustments - payouts,
  };
}

export function countTotal(c: CashCount): Cents {
  return sum(BILLS.map((b) => (c.bills[b.key] || 0) * b.value)) + (c.coins || 0);
}

export interface ItemRow { key: string; name: string; qty: number; revenue: Cents }

/** Quantity and revenue per item, highest revenue first. Custom amounts are grouped by description. */
export function itemReport(s: State): ItemRow[] {
  const m = new Map<string, ItemRow>();
  for (const sale of s.sales) {
    for (const l of sale.lines) {
      const key = l.itemId ?? `custom:${l.name}`;
      const row = m.get(key) ?? { key, name: l.name, qty: 0, revenue: 0 };
      row.qty += l.qty;
      row.revenue += lineTotal(l);
      m.set(key, row);
    }
  }
  return [...m.values()].sort((a, b) => b.revenue - a.revenue || a.name.localeCompare(b.name));
}

/**
 * Split `amount` evenly across `n` people with no lost or invented cents.
 * Leftover cents go one each to the first people in the list.
 */
export function splitEvenly(amount: Cents, n: number): Cents[] {
  if (n <= 0) return [];
  const base = Math.trunc(amount / n);
  let rem = amount - base * n; // same sign as amount, |rem| < n
  const step = Math.sign(rem);
  return Array.from({ length: n }, () => {
    if (rem !== 0) { rem -= step; return base + step; }
    return base;
  });
}

export interface KidEarnings {
  kid: Kid;
  /** Profit from items/expenses assigned directly to this child. */
  direct: Cents;
  /** This child's even share of the shared pool. */
  share: Cents;
  earned: Cents;
  paid: Cents;
  /** Still owed to the child (earned - paid). */
  owed: Cents;
}

export interface EarningsSummary {
  revenue: Cents;
  /** Per-item materials cost x quantity sold. */
  materials: Cents;
  /** Lump-sum expenses. */
  expenses: Cents;
  /** Owed back to parents: materials + expenses. */
  reimburse: Cents;
  /** revenue - reimburse: everything the kids earned together. */
  profit: Cents;
  /** Portion of profit not assigned to a specific child. */
  pool: Cents;
  kids: KidEarnings[];
  /** Total paid out to kids so far. */
  paid: Cents;
}

export function earnings(s: State): EarningsSummary {
  const kidIds = new Set(s.kids.map((k) => k.id));
  const direct = new Map<string, Cents>(s.kids.map((k) => [k.id, 0]));
  let pool = 0;
  let revenue = 0;
  let materials = 0;

  const assign = (kidId: string | null, amount: Cents) => {
    if (kidId && kidIds.has(kidId)) direct.set(kidId, direct.get(kidId)! + amount);
    else pool += amount; // shared, or the child was removed
  };

  for (const sale of s.sales) {
    for (const l of sale.lines) {
      const rev = lineTotal(l);
      const mat = (l.cost || 0) * l.qty;
      revenue += rev;
      materials += mat;
      assign(l.kidId, rev - mat);
    }
  }
  const expenses = sum(s.expenses.map((e) => e.amount));
  for (const e of s.expenses) assign(e.kidId, -e.amount);

  const shares = splitEvenly(pool, s.kids.length);
  const kids = s.kids.map((kid, i): KidEarnings => {
    const d = direct.get(kid.id)!;
    const share = shares[i]!;
    const paid = sum(s.payouts.filter((p) => p.kidId === kid.id).map((p) => p.amount));
    return { kid, direct: d, share, earned: d + share, paid, owed: d + share - paid };
  });

  return {
    revenue,
    materials,
    expenses,
    reimburse: materials + expenses,
    profit: revenue - materials - expenses,
    pool,
    kids,
    paid: sum(s.payouts.map((p) => p.amount)),
  };
}
