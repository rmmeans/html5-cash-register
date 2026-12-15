import { test } from 'node:test';
import assert from 'node:assert/strict';
import { merge, hasEventData } from '../src/merge.ts';
import { drawer, earnings, salesByDevice } from '../src/calc.ts';
import { defaultState, type State } from '../src/model.ts';
import { adjust, expense, kid, line, payout, sell } from './helpers.ts';

const clone = (s: State): State => JSON.parse(JSON.stringify(s));

/** Dad sets up, then hands the register to Mom (her phone was fresh). */
function setUp() {
  const dad = defaultState();
  dad.kids = [kid('a', 'Ann'), kid('b', 'Ben')];
  dad.items = [{ id: 'bread', name: 'Bread', price: 800, cost: 200, kidId: null, hidden: false, updatedAt: 1 }];
  dad.devices = { dad: { value: 'Dad', updatedAt: 1 } };
  dad.startingCash = { value: 5000, updatedAt: 1 };
  dad.register = { value: 'dad', updatedAt: 1 };
  const fresh = defaultState();
  fresh.devices = { mom: { value: 'Mom', updatedAt: 1 } };
  const r = merge(fresh, dad);
  assert.equal(r.outcome, 'adopted-their-event');
  return { dad, mom: r.state };
}

const bread = (qty: number) => line('Bread', 800, qty, { cost: 200, itemId: 'bread' });

test('a fresh phone takes over everything on first hand-off', () => {
  const { dad, mom } = setUp();
  assert.equal(hasEventData(defaultState()), false);
  assert.equal(mom.eventId, dad.eventId);
  assert.deepEqual(mom.items, dad.items);
  assert.deepEqual(mom.kids, dad.kids);
  assert.equal(drawer(mom).expected, 5000);
  assert.deepEqual(Object.keys(mom.devices).sort(), ['dad', 'mom']);
});

test('register hand-off back and forth during the day keeps one bag exact', () => {
  let { dad, mom } = setUp();
  // Dad runs the table.
  sell(dad, 'cash', [bread(2)], 2000, 'dad');
  sell(dad, 'venmo', [bread(1)], null, 'dad');
  payout(dad, 'a', 500, 'dad');
  // Dad hands off to Mom.
  dad.register = { value: '', updatedAt: 10 };
  mom = merge(mom, dad).state;
  mom.register = { value: 'mom', updatedAt: 11 };
  assert.deepEqual(drawer(mom), drawer(dad));
  // Mom runs the table.
  sell(mom, 'cash', [bread(3)], null, 'mom');
  sell(mom, 'cash', [line("Ben's card", 300, 2, { kidId: 'b', itemId: null })], null, 'mom');
  payout(mom, 'b', 1000, 'mom');
  adjust(mom, -400, 'mom');
  expense(mom, 600, null, 'mom');
  // Mom hands back to Dad.
  mom.register = { value: '', updatedAt: 20 };
  dad = merge(dad, mom).state;
  dad.register = { value: 'dad', updatedAt: 21 };

  // One bag: 5000 + cash (1600 + 2400 + 600) - payouts 1500 - 400
  assert.equal(drawer(dad).expected, 5000 + 4600 - 1500 - 400);
  assert.equal(dad.sales.length, 4);
  assert.deepEqual(salesByDevice(dad).map((d) => [d.device, d.total]), [['mom', 3000], ['dad', 2400]]);
  const e = earnings(dad);
  // Revenue 5400, materials 1200, expense 600 → shared 3000 → 1500 each; Ben + 600.
  assert.deepEqual(e.kids.map((k) => [k.earned, k.paid, k.owed]), [[1500, 500, 1000], [2100, 1000, 1100]]);
  // Mom's phone learns Dad has the register next time she receives.
  assert.equal(merge(mom, dad).state.register.value, 'dad');
});

test('handing off the same data twice never double-counts', () => {
  const { dad, mom } = setUp();
  sell(dad, 'cash', [bread(2)], null, 'dad');
  const once = merge(mom, dad).state;
  const twice = merge(once, dad).state;
  assert.deepEqual(twice, once);
  assert.deepEqual(merge(once, once).state, once);
  assert.equal(twice.sales.length, 1);
});

test('a sale rung up on the non-register phone still merges in', () => {
  const { dad, mom } = setUp();
  sell(dad, 'cash', [bread(1)], null, 'dad');
  sell(mom, 'cash', [bread(2)], null, 'mom'); // Mom sold one while walking around
  const a = merge(dad, mom).state;
  const b = merge(mom, dad).state;
  assert.equal(drawer(a).expected, 5000 + 2400);
  assert.deepEqual(drawer(a), drawer(b));
  assert.deepEqual(earnings(a), earnings(b));
});

test('an undone sale stays undone after merging with a phone that still has it', () => {
  const { dad, mom } = setUp();
  const sid = sell(dad, 'cash', [bread(1)], null, 'dad');
  const momHasIt = merge(mom, dad).state;
  dad.sales = [];
  dad.deleted[sid] = 99;
  assert.equal(merge(dad, momHasIt).state.sales.length, 0);
  assert.equal(merge(momHasIt, dad).state.sales.length, 0);
});

test('newest edit wins for items, starting cash and register holder', () => {
  const { dad, mom } = setUp();
  dad.items[0] = { ...dad.items[0]!, price: 900, updatedAt: 10 };
  mom.items[0] = { ...mom.items[0]!, price: 1000, updatedAt: 20 };
  dad.startingCash = { value: 6000, updatedAt: 30 };
  assert.equal(merge(dad, mom).state.items[0]!.price, 1000);
  assert.equal(merge(mom, dad).state.items[0]!.price, 1000);
  assert.equal(merge(mom, dad).state.startingCash.value, 6000);
});

test('deleted items stay deleted; new items appear on both', () => {
  const { dad, mom } = setUp();
  mom.items.push({ id: 'fudge', name: 'Fudge', price: 350, cost: 0, kidId: null, hidden: false, updatedAt: 5 });
  dad.items = [];
  dad.deleted.bread = 5;
  assert.deepEqual(merge(dad, mom).state.items.map((i) => i.id), ['fudge']);
});

test('after "Start new event", the old event never leaks back in', () => {
  const { dad, mom } = setUp();
  sell(dad, 'cash', [bread(1)], null, 'dad');
  const momOld = merge(mom, dad).state;
  const dadNew: State = { ...clone(dad), eventId: 'new', eventStartedAt: 100, sales: [], startingCash: { value: 0, updatedAt: 0 } };

  // Mom (old event) hands to Dad (new event): Dad keeps his clean new event.
  const r1 = merge(dadNew, momOld);
  assert.equal(r1.outcome, 'their-event-older');
  assert.equal(r1.state.eventId, 'new');
  assert.equal(r1.state.sales.length, 0);

  // Dad (new, empty) hands to Mom (old, with sales): Mom is asked before switching.
  dadNew.startingCash = { value: 2000, updatedAt: 101 };
  const r2 = merge(momOld, dadNew);
  assert.equal(r2.outcome, 'different-event');
  assert.equal(r2.state.sales.length, 1);
  const r3 = merge(momOld, dadNew, { switchToTheirEvent: true });
  assert.equal(r3.outcome, 'adopted-their-event');
  assert.equal(r3.state.eventId, 'new');
  assert.equal(drawer(r3.state).expected, 2000);
});

test('a count in progress stays on the phone doing it', () => {
  const { dad, mom } = setUp();
  dad.count = { bills: { '20': 2 }, coins: 0 };
  mom.count = { bills: { '5': 1 }, coins: 0 };
  assert.deepEqual(merge(dad, mom).state.count, dad.count);
});
