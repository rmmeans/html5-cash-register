import { defaultState, type Method, type SaleLine, type State } from '../src/model.ts';
import { linesTotal } from '../src/calc.ts';

let n = 0;
const id = () => `t${++n}`;

export function state(patch: Partial<State> = {}): State {
  return { ...defaultState(), ...patch };
}

export function line(name: string, price: number, qty = 1, opts: Partial<SaleLine> = {}): SaleLine {
  return { itemId: name, name, price, cost: 0, kidId: null, qty, ...opts };
}

export function sell(s: State, method: Method, lines: SaleLine[], tendered: number | null = null): void {
  const total = linesTotal(lines);
  s.sales.push({ id: id(), ts: Date.now(), method, total, tendered: method === 'cash' ? (tendered ?? total) : null, lines });
}

export function payout(s: State, kidId: string, amount: number): void {
  s.payouts.push({ id: id(), ts: Date.now(), kidId, amount, note: '' });
}

export function expense(s: State, amount: number, kidId: string | null = null): void {
  s.expenses.push({ id: id(), ts: Date.now(), desc: 'x', amount, kidId });
}

export function adjust(s: State, amount: number): void {
  s.adjustments.push({ id: id(), ts: Date.now(), amount, note: '' });
}
