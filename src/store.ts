import { defaultState, type State } from './model.ts';

export const STORAGE_KEY = 'makers-market-register-v1';

export function uid(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

/** Merge possibly-partial saved data onto defaults so older/partial saves still load. */
export function normalize(raw: unknown): State {
  const d = defaultState();
  if (!raw || typeof raw !== 'object') return d;
  const r = raw as Partial<State>;
  const arr = <T>(v: T[] | undefined, fb: T[]) => (Array.isArray(v) ? v : fb);
  return {
    ...d,
    eventName: typeof r.eventName === 'string' ? r.eventName : d.eventName,
    startingCash: Number.isFinite(r.startingCash) ? Number(r.startingCash) : 0,
    kids: arr(r.kids, []),
    items: arr(r.items, []).map((i) => ({ ...i, cost: i.cost ?? 0, kidId: i.kidId ?? null, hidden: !!i.hidden })),
    sales: arr(r.sales, []),
    expenses: arr(r.expenses, []),
    payouts: arr(r.payouts, []),
    adjustments: arr(r.adjustments, []),
    count: r.count && typeof r.count === 'object' ? { bills: r.count.bills ?? {}, coins: r.count.coins ?? 0 } : d.count,
  };
}

export function load(storage: Storage = localStorage): State {
  try {
    const s = storage.getItem(STORAGE_KEY);
    return s ? normalize(JSON.parse(s)) : defaultState();
  } catch {
    return defaultState();
  }
}

export function save(state: State, storage: Storage = localStorage): void {
  storage.setItem(STORAGE_KEY, JSON.stringify(state));
}
