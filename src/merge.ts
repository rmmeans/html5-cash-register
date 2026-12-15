// Merge two phones' data. Pure, and safe to repeat in any order:
//  - every record has a unique id, so the same sale is never counted twice
//  - deletions are remembered (tombstones), so an undone sale stays undone
//  - edits to items/kids/expenses/settings: newest edit wins
import type { Stamped, State } from './model.ts';

type WithId = { id: string };

/** Deterministic tie-break so merge(a,b) and merge(b,a) agree. */
function pick<T>(a: T, b: T, va: number, vb: number): T {
  if (va !== vb) return va > vb ? a : b;
  return JSON.stringify(a) >= JSON.stringify(b) ? a : b;
}

function unionById<T extends WithId>(a: T[], b: T[], version: (x: T) => number, deleted: Record<string, number>): T[] {
  const out = new Map<string, T>();
  for (const x of [...a, ...b]) {
    const prev = out.get(x.id);
    out.set(x.id, prev ? pick(prev, x, version(prev), version(x)) : x);
  }
  return [...out.values()].filter((x) => !(x.id in deleted));
}

function lwwMap<T>(a: Record<string, Stamped<T>>, b: Record<string, Stamped<T>>): Record<string, Stamped<T>> {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = out[k] ? pick(out[k]!, v, out[k]!.updatedAt, v.updatedAt) : v;
  return out;
}

const byTime = <T extends { ts: number; id: string }>(xs: T[]) =>
  xs.sort((x, y) => x.ts - y.ts || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));

/** True if a state holds any sales, payouts, cash moves, expenses or starting cash. */
export function hasEventData(s: State): boolean {
  return s.sales.length + s.payouts.length + s.adjustments.length + s.expenses.length > 0
    || s.startingCash.value !== 0;
}

export type MergeOutcome =
  | 'merged'
  /** This phone had nothing yet (or chose to switch) and joined the other phone's event. */
  | 'adopted-their-event'
  /** The other phone has a newer event with data; this phone kept its own. Ask the user. */
  | 'different-event'
  /** The other phone is still on an older event; only items/kids were taken from it. */
  | 'their-event-older';

export interface MergeResult { state: State; outcome: MergeOutcome }

/**
 * Merge `theirs` into `mine`.
 * If the phones are on different events (someone pressed "Start new event"):
 *  - an older event never overwrites a newer one; only items, kids and names are taken from it;
 *  - a phone with no event data simply joins the other phone's newer event;
 *  - otherwise only setup merges, unless `switchToTheirEvent` is set, in which case this
 *    phone drops its own event data and takes theirs.
 */
export function merge(mine: State, theirs: State, opts: { switchToTheirEvent?: boolean } = {}): MergeResult {
  const deleted: Record<string, number> = { ...mine.deleted };
  for (const [k, t] of Object.entries(theirs.deleted)) deleted[k] = Math.max(deleted[k] ?? 0, t);

  const shared = {
    kids: unionById(mine.kids, theirs.kids, (k) => k.updatedAt, deleted),
    items: unionById(mine.items, theirs.items, (i) => i.updatedAt, deleted),
    devices: lwwMap(mine.devices, theirs.devices),
    eventName: pick(mine.eventName, theirs.eventName, mine.eventName.updatedAt, theirs.eventName.updatedAt),
    deleted,
  };

  let outcome: MergeOutcome = 'merged';
  let base = mine;
  if (mine.eventId !== theirs.eventId) {
    const keepMine = (o: MergeOutcome): MergeResult => ({ state: { ...mine, ...shared }, outcome: o });
    if (theirs.eventStartedAt < mine.eventStartedAt) return keepMine('their-event-older');
    if (hasEventData(mine) && !opts.switchToTheirEvent) return keepMine(hasEventData(theirs) ? 'different-event' : 'merged');
    outcome = 'adopted-their-event';
    base = {
      ...mine, eventId: theirs.eventId, eventStartedAt: theirs.eventStartedAt,
      sales: [], payouts: [], adjustments: [], expenses: [], startingCash: { value: 0, updatedAt: 0 },
    };
  }

  return {
    outcome,
    state: {
      ...base,
      ...shared,
      startingCash: pick(base.startingCash, theirs.startingCash, base.startingCash.updatedAt, theirs.startingCash.updatedAt),
      register: pick(mine.register, theirs.register, mine.register.updatedAt, theirs.register.updatedAt),
      sales: byTime(unionById(base.sales, theirs.sales, () => 0, deleted)),
      payouts: byTime(unionById(base.payouts, theirs.payouts, () => 0, deleted)),
      adjustments: byTime(unionById(base.adjustments, theirs.adjustments, () => 0, deleted)),
      expenses: byTime(unionById(base.expenses, theirs.expenses, (e) => e.updatedAt, deleted)),
      count: mine.count, // a count in progress stays on the phone doing it
    },
  };
}
