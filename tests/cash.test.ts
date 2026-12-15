import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changeDue, countTotal, drawer, itemReport, linesTotal, salesByMethod, tenderSuggestions } from '../src/calc.ts';
import { adjust, kid, line, payout, sell, state } from './helpers.ts';

test('order total multiplies price by quantity', () => {
  assert.equal(linesTotal([line('Bread', 800, 2), line('Fudge', 350, 3)]), 1600 + 1050);
  assert.equal(linesTotal([]), 0);
});

test('change due', () => {
  assert.equal(changeDue(1150, 2000), 850);
  assert.equal(changeDue(1150, 1150), 0);
  assert.equal(changeDue(1150, 1000), -150); // short
});

test('tender suggestions: exact first, then amounts in $1, $5, $10 and $20 bills (never $50/$100)', () => {
  assert.deepEqual(tenderSuggestions(100), [100, 500, 1000, 2000]);       // $1 item: $1, $5, $10, $20
  assert.deepEqual(tenderSuggestions(300), [300, 500, 1000, 2000]);       // $3
  assert.deepEqual(tenderSuggestions(500), [500, 1000, 2000]);            // $5
  assert.deepEqual(tenderSuggestions(600), [600, 1000, 2000]);            // $6
  assert.deepEqual(tenderSuggestions(350), [350, 400, 500, 1000, 2000]);  // $3.50
  assert.deepEqual(tenderSuggestions(1150), [1150, 1200, 1500, 2000]);
  assert.deepEqual(tenderSuggestions(1950), [1950, 2000]);
  assert.deepEqual(tenderSuggestions(2000), [2000]);
  assert.deepEqual(tenderSuggestions(2600), [2600, 3000, 4000]);
  assert.deepEqual(tenderSuggestions(2650), [2650, 2700, 3000, 4000]);
  for (let t = 1; t < 15000; t += 37) {
    const s = tenderSuggestions(t);
    assert.equal(s[0], t);
    assert.ok(s.length <= 5);
    assert.ok(!s.slice(1).some((v) => v - t >= 2000), 'never more than a $20 bill over the total');
    assert.ok(s.slice(1).every((v) => v > t), 'only amounts above the total');
    assert.equal(new Set(s).size, s.length, 'no duplicates');
  }
});

test('empty drawer holds just the starting cash', () => {
  const s = state({ startingCash: 5000 });
  assert.equal(drawer(s).expected, 5000);
});

test('cash sales add to the drawer, Venmo sales do not', () => {
  const s = state({ startingCash: 5000 });
  sell(s, 'cash', [line('Bread', 800)], 2000); // customer paid $20, got $12 back
  sell(s, 'venmo', [line('Fudge', 350, 4)]);
  sell(s, 'cash', [line('Fudge', 350, 2)]);
  const d = drawer(s);
  assert.equal(d.cashSales, 800 + 700);
  assert.equal(d.cashSaleCount, 2);
  assert.equal(d.expected, 5000 + 1500);
  const m = salesByMethod(s);
  assert.deepEqual(m.cash, { total: 1500, count: 2 });
  assert.deepEqual(m.venmo, { total: 1400, count: 1 });
});

test('tendered amount and change cancel out: only the sale total stays in the bag', () => {
  const s = state({ startingCash: 2000 });
  sell(s, 'cash', [line('Bread', 800)], 10000); // $100 bill, $92 change
  assert.equal(drawer(s).expected, 2800);
});

test('payouts to kids and other withdrawals come out of the drawer', () => {
  const s = state({ startingCash: 5000, kids: [kid('a', 'A')] });
  sell(s, 'cash', [line('Bread', 800, 5)]);
  payout(s, 'a', 1500);
  adjust(s, -1000); // took $10 out for lunch
  adjust(s, 500); // added $5 of change
  const d = drawer(s);
  assert.equal(d.payouts, 1500);
  assert.equal(d.adjustments, -500);
  assert.equal(d.expected, 5000 + 4000 - 1500 - 500);
});

test('counting the bag', () => {
  assert.equal(countTotal({ bills: {}, coins: 0 }), 0);
  assert.equal(countTotal({ bills: { '100': 1, '20': 3, '5': 2, '1': 7 }, coins: 135 }), 10000 + 6000 + 1000 + 700 + 135);
  assert.equal(countTotal({ bills: { '50': 1, '10': 1, '2': 1 }, coins: 0 }), 6200);
});

test('a counted bag matches the expected drawer after a busy run of sales', () => {
  const s = state({ startingCash: 4000 }); // $20 + 4x$5
  const bag = { bills: { '20': 1, '5': 4 } as Record<string, number>, coins: 0 };
  // Simulate customers paying with bills and receiving change from the bag.
  const prices = [800, 350, 1150, 700, 350, 1600, 800, 2400];
  for (const total of prices) {
    const tendered = total <= 1000 ? 1000 : 2000;
    sell(s, 'cash', [line('x', total)], tendered);
    bag.bills[tendered === 1000 ? '10' : '20'] = (bag.bills[tendered === 1000 ? '10' : '20'] ?? 0) + 1;
    bag.coins -= changeDue(total, tendered); // pay change out as "coins" to keep it simple
  }
  assert.equal(countTotal(bag), drawer(s).expected);
});

test('item report groups quantity and revenue per item', () => {
  const s = state();
  sell(s, 'cash', [line('Bread', 800, 2), line('Fudge', 350)]);
  sell(s, 'venmo', [line('Fudge', 350, 3)]);
  sell(s, 'cash', [line('Tip jar', 200, 1, { itemId: null })]);
  sell(s, 'cash', [line('Tip jar', 300, 1, { itemId: null })]);
  assert.deepEqual(
    itemReport(s).map((r) => [r.name, r.qty, r.revenue]),
    [['Bread', 2, 1600], ['Fudge', 4, 1400], ['Tip jar', 2, 500]],
  );
});
