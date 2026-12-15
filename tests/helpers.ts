import { defaultState, type Kid, type Method, type SaleLine, type State } from '../src/model.ts';
import { linesTotal } from '../src/calc.ts';

let n = 0;
const id = () => `t${++n}`;
export const PHONE = 'p1';

export function kid(id: string, name: string): Kid {
  return { id, name, updatedAt: 0 };
}

export function state(patch: Omit<Partial<State>, 'startingCash'> & { startingCash?: number } = {}): State {
  const { startingCash, ...rest } = patch;
  return { ...defaultState(), ...rest, startingCash: { value: startingCash ?? 0, updatedAt: startingCash ? 1 : 0 } };
}

export function line(name: string, price: number, qty = 1, opts: Partial<SaleLine> = {}): SaleLine {
  return { itemId: name, name, price, cost: 0, kidId: null, qty, ...opts };
}

export function sell(s: State, method: Method, lines: SaleLine[], tendered: number | null = null, device = PHONE): string {
  const total = linesTotal(lines);
  const sid = id();
  s.sales.push({ id: sid, ts: n, device, method, total, tendered: method === 'cash' ? (tendered ?? total) : null, lines });
  return sid;
}

export function payout(s: State, kidId: string, amount: number, device = PHONE): void {
  s.payouts.push({ id: id(), ts: n, device, kidId, amount, note: '' });
}

export function expense(s: State, amount: number, kidId: string | null = null, device = PHONE): void {
  s.expenses.push({ id: id(), ts: n, device, desc: 'x', amount, kidId, updatedAt: n });
}

export function adjust(s: State, amount: number, device = PHONE): void {
  s.adjustments.push({ id: id(), ts: n, device, amount, note: '' });
}
