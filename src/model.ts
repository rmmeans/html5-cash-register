// All money is stored as integer cents to avoid floating-point drift.
export type Cents = number;
export type Method = 'cash' | 'venmo';

/** Editable records carry updatedAt so two phones can merge (newest edit wins). */
export interface Kid { id: string; name: string; updatedAt: number }

export interface Item {
  id: string;
  name: string;
  price: Cents;
  /** Materials cost per unit, reimbursed to parents on each sale. */
  cost: Cents;
  /** Child this item's profit goes to; null = shared, split evenly. */
  kidId: string | null;
  hidden: boolean;
  updatedAt: number;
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

/** Records below are stamped with the phone ("device") they were entered on. */
export interface Sale {
  id: string;
  ts: number;
  device: string;
  method: Method;
  total: Cents;
  /** Cash handed over by the customer (cash sales only). */
  tendered: Cents | null;
  lines: SaleLine[];
}

/** Lump-sum expense reimbursed to parents (e.g. "Flour & sugar"). */
export interface Expense { id: string; ts: number; device: string; desc: string; amount: Cents; kidId: string | null; updatedAt: number }

/** Cash taken out of the bag and handed to a child against their earnings. */
export interface Payout { id: string; ts: number; device: string; kidId: string; amount: Cents; note: string }

/** Any other cash added (+) to or removed (-) from the bag. */
export interface Adjustment { id: string; ts: number; device: string; amount: Cents; note: string }

/** Number of each bill counted, plus loose coins in cents. Local to each phone, never merged. */
export interface CashCount { bills: Record<string, number>; coins: Cents }

/** A value that merges by "newest edit wins". */
export interface Stamped<T> { value: T; updatedAt: number }

export interface State {
  version: 2;
  /** Changes when "Start new event" is used, so old sales never merge into a new event. */
  eventId: string;
  /** When "Start new event" was pressed (0 = never). The newer event wins. */
  eventStartedAt: number;
  eventName: Stamped<string>;
  /** Cash in the (single, shared) bag before the first sale. */
  startingCash: Stamped<Cents>;
  /** Device id of the phone currently acting as the register ('' = handed off, not yet taken). */
  register: Stamped<string>;
  /** Phone names (device id -> name). */
  devices: Record<string, Stamped<string>>;
  kids: Kid[];
  items: Item[];
  sales: Sale[];
  expenses: Expense[];
  payouts: Payout[];
  adjustments: Adjustment[];
  /** Tombstones: id of anything deleted -> when, so merges don't bring it back. */
  deleted: Record<string, number>;
  count: CashCount;
}

export function newEventId(): string {
  return 'ev' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

export function defaultState(): State {
  return {
    version: 2,
    eventId: newEventId(),
    eventStartedAt: 0,
    eventName: { value: "Mini Maker's Christmas Market", updatedAt: 0 },
    startingCash: { value: 0, updatedAt: 0 },
    register: { value: '', updatedAt: 0 },
    devices: {},
    kids: [],
    items: [],
    sales: [],
    expenses: [],
    payouts: [],
    adjustments: [],
    deleted: {},
    count: { bills: {}, coins: 0 },
  };
}
