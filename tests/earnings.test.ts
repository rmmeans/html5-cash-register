import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawer, earnings, splitEvenly } from '../src/calc.ts';
import { adjust, expense, line, payout, sell, state } from './helpers.ts';

const kids = [{ id: 'a', name: 'Ann' }, { id: 'b', name: 'Ben' }, { id: 'c', name: 'Cy' }];
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

test('splitEvenly never loses or invents a cent', () => {
  for (let n = 1; n <= 7; n++) {
    for (let amt = -1000; amt <= 1000; amt += 1) {
      const parts = splitEvenly(amt, n);
      assert.equal(parts.length, n);
      assert.equal(sum(parts), amt, `${amt}/${n}`);
      assert.ok(Math.max(...parts) - Math.min(...parts) <= 1, `${amt}/${n} uneven`);
    }
  }
  assert.deepEqual(splitEvenly(1000, 3), [334, 333, 333]);
  assert.deepEqual(splitEvenly(-100, 3), [-34, -33, -33]);
  assert.deepEqual(splitEvenly(500, 0), []);
});

test('shared sales split evenly among all kids', () => {
  const s = state({ kids });
  sell(s, 'cash', [line('Bread', 800, 3)]);
  const e = earnings(s);
  assert.equal(e.profit, 2400);
  assert.deepEqual(e.kids.map((k) => k.earned), [800, 800, 800]);
});

test('items assigned to a child go only to that child', () => {
  const s = state({ kids });
  sell(s, 'cash', [line('Bread', 800, 3)]); // shared: 800 each
  sell(s, 'venmo', [line("Ben's bracelet", 500, 2, { kidId: 'b' })]); // Ben +1000
  const e = earnings(s);
  assert.deepEqual(e.kids.map((k) => [k.direct, k.share, k.earned]), [[0, 800, 800], [1000, 800, 1800], [0, 800, 800]]);
});

test('per-item materials cost is reimbursed to parents before splitting', () => {
  const s = state({ kids: kids.slice(0, 2) });
  sell(s, 'cash', [line('Bread', 800, 5, { cost: 300 })]); // revenue 4000, materials 1500
  sell(s, 'cash', [line('Slime', 600, 2, { cost: 100, kidId: 'a' })]); // revenue 1200, materials 200
  const e = earnings(s);
  assert.equal(e.revenue, 5200);
  assert.equal(e.materials, 1700);
  assert.equal(e.reimburse, 1700);
  assert.equal(e.profit, 3500);
  assert.equal(e.pool, 2500);
  assert.deepEqual(e.kids.map((k) => k.earned), [1250 + 1000, 1250]);
});

test('lump expenses: shared ones reduce the pool, assigned ones reduce that child', () => {
  const s = state({ kids: kids.slice(0, 2) });
  sell(s, 'cash', [line('Fudge', 400, 10)]); // 4000 shared
  expense(s, 1000); // flour & sugar, shared
  expense(s, 300, 'b'); // Ben's packaging
  const e = earnings(s);
  assert.equal(e.expenses, 1300);
  assert.equal(e.reimburse, 1300);
  assert.equal(e.profit, 2700);
  assert.deepEqual(e.kids.map((k) => k.earned), [1500, 1200]);
});

test('payouts reduce what is still owed to each child', () => {
  const s = state({ kids: kids.slice(0, 2) });
  sell(s, 'cash', [line('Bread', 1000, 4)]);
  payout(s, 'a', 1500);
  payout(s, 'a', 500);
  payout(s, 'b', 700);
  const e = earnings(s);
  assert.deepEqual(e.kids.map((k) => [k.earned, k.paid, k.owed]), [[2000, 2000, 0], [2000, 700, 1300]]);
  assert.equal(e.paid, 2700);
});

test('if expenses exceed sales, kids show a negative balance (nothing invented)', () => {
  const s = state({ kids: kids.slice(0, 2) });
  sell(s, 'cash', [line('Bread', 800)]);
  expense(s, 2000);
  const e = earnings(s);
  assert.equal(e.profit, -1200);
  assert.deepEqual(e.kids.map((k) => k.earned), [-600, -600]);
});

test('a removed child’s assigned sales fall back into the shared pool', () => {
  const s = state({ kids: kids.slice(0, 2) });
  sell(s, 'cash', [line('Old item', 900, 1, { kidId: 'gone' })]);
  const e = earnings(s);
  assert.equal(e.pool, 900);
  assert.deepEqual(e.kids.map((k) => k.earned), [450, 450]);
});

test('with no kids set up, profit is still computed', () => {
  const s = state();
  sell(s, 'cash', [line('Bread', 800, 2, { cost: 200 })]);
  const e = earnings(s);
  assert.equal(e.profit, 1200);
  assert.deepEqual(e.kids, []);
});

test('a full market day balances to the cent', () => {
  const s = state({ startingCash: 5000, kids });
  const bread = { cost: 250 };
  sell(s, 'cash', [line('Bread', 800, 2, bread), line('Fudge', 350, 1, { cost: 100 })], 2000);
  sell(s, 'venmo', [line('Fudge', 350, 6, { cost: 100 })]);
  sell(s, 'cash', [line("Cy's cards", 300, 3, { kidId: 'c' })], 1000);
  sell(s, 'venmo', [line('Bread', 800, 1, bread), line("Ann's bookmarks", 150, 4, { kidId: 'a' })]);
  sell(s, 'cash', [line('Donation', 1000, 1, { itemId: null })]);
  expense(s, 1500); // flour, sugar, butter
  expense(s, 250, 'c'); // card stock
  payout(s, 'a', 1000);
  payout(s, 'b', 500);
  adjust(s, -2000); // lunch money
  adjust(s, 1000); // extra $1 bills

  const e = earnings(s);
  const revenue = 1600 + 350 + 2100 + 900 + 800 + 600 + 1000; // 7350
  const materials = 2 * 250 + 100 + 6 * 100 + 250; // 1450
  assert.equal(e.revenue, revenue);
  assert.equal(e.materials, materials);
  assert.equal(e.expenses, 1750);
  assert.equal(e.profit, revenue - materials - 1750); // 4150

  // Invariant: every cent of revenue goes either back to parents or to a child.
  assert.equal(e.reimburse + sum(e.kids.map((k) => k.earned)), e.revenue);
  // Invariant: earned = paid + still owed, for each child.
  for (const k of e.kids) assert.equal(k.earned, k.paid + k.owed);

  // Cy: cards 900 - card stock 250 = 650 direct. Ann: bookmarks 600 direct.
  // Shared pool: 4150 - 650 - 600 = 2900 -> 967, 967, 966
  assert.equal(e.pool, 2900);
  assert.deepEqual(e.kids.map((k) => [k.kid.name, k.earned, k.owed]), [
    ['Ann', 1567, 567],
    ['Ben', 967, 467],
    ['Cy', 1616, 1616],
  ]);

  // Drawer: 5000 start + cash sales (1950 + 900 + 1000) - payouts 1500 - 1000 net adjustments
  assert.equal(drawer(s).expected, 5000 + 3850 - 1500 - 1000);
});
