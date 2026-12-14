import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, normalize, save, STORAGE_KEY } from '../src/store.ts';
import { defaultState } from '../src/model.ts';
import { drawer, earnings } from '../src/calc.ts';
import { line, payout, sell, state } from './helpers.ts';

class MemStorage implements Pick<Storage, 'getItem' | 'setItem'> {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
}

test('save then load round-trips every total exactly', () => {
  const mem = new MemStorage() as unknown as Storage;
  const s = state({ startingCash: 3000, kids: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] });
  sell(s, 'cash', [line('Bread', 800, 3, { cost: 200 })], 3000);
  sell(s, 'venmo', [line('Fudge', 350, 2, { kidId: 'b' })]);
  payout(s, 'a', 700);
  save(s, mem);
  const back = load(mem);
  assert.deepEqual(back, s);
  assert.deepEqual(drawer(back), drawer(s));
  assert.deepEqual(earnings(back), earnings(s));
});

test('missing or corrupt storage loads a fresh state instead of crashing', () => {
  const mem = new MemStorage() as unknown as Storage;
  assert.deepEqual(load(mem), defaultState());
  mem.setItem(STORAGE_KEY, '{not json');
  assert.deepEqual(load(mem), defaultState());
});

test('normalize fills in fields missing from older saves', () => {
  const s = normalize({ eventName: 'X', items: [{ id: '1', name: 'Bread', price: 800 }] });
  assert.equal(s.eventName, 'X');
  assert.deepEqual(s.items[0], { id: '1', name: 'Bread', price: 800, cost: 0, kidId: null, hidden: false });
  assert.deepEqual(s.payouts, []);
  assert.deepEqual(s.count, { bills: {}, coins: 0 });
});
