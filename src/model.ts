// All money is stored as integer cents to avoid floating-point drift.
export type Cents = number;
export type Method = 'cash' | 'venmo';

export interface Kid { id: string; name: string }

export interface Item {
  id: string;
  name: string;
  price: Cents;
  /** Materials cost per unit, reimbursed to parents on each sale. */
  cost: Cents;
  /** Child this item's profit goes to; null = shared, split evenly. */
  kidId: string | null;
  hidden: boolean;
}

/** A snapshot of an item at the time of sale, so later edits don't rewrite history. */
export interface SaleLine {
  itemId: string | null;
  name: string;
  price: Cents;
  cost: Cents;
  kidId: string | null;
  qty: number;
}

export interface Sale {
  id: string;
  ts: number;
  method: Method;
  total: Cents;
  /** Cash handed over by the customer (cash sales only). */
  tendered: Cents | null;
  lines: SaleLine[];
}

/** Lump-sum expense reimbursed to parents (e.g. "Flour & sugar"). */
export interface Expense { id: string; ts: number; desc: string; amount: Cents; kidId: string | null }

/** Cash taken out of the drawer and handed to a child against their earnings. */
export interface Payout { id: string; ts: number; kidId: string; amount: Cents; note: string }

/** Any other cash added (+) to or removed (-) from the drawer. */
export interface Adjustment { id: string; ts: number; amount: Cents; note: string }

/** Number of each bill counted, plus loose coins in cents. */
export interface CashCount { bills: Record<string, number>; coins: Cents }

export interface State {
  version: 1;
  eventName: string;
  startingCash: Cents;
  kids: Kid[];
  items: Item[];
  sales: Sale[];
  expenses: Expense[];
  payouts: Payout[];
  adjustments: Adjustment[];
  count: CashCount;
}

export function defaultState(): State {
  return {
    version: 1,
    eventName: 'Makers Market',
    startingCash: 0,
    kids: [],
    items: [],
    sales: [],
    expenses: [],
    payouts: [],
    adjustments: [],
    count: { bills: {}, coins: 0 },
  };
}
