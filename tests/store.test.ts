import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEVICE_KEY, deviceId, load, normalize, save, STORAGE_KEY } from '../src/store.ts';
import { drawer, earnings } from '../src/calc.ts';
import { kid, line, payout, sell, state } from './helpers.ts';

class MemStorage {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
}
const mem = () => new MemStorage() as unknown as Storage;

test('save then load round-trips every total exactly', () => {
  const store = mem();
  const s = state({ startingCash: 3000, kids: [kid('a', 'A'), kid('b', 'B')] });
  sell(s, 'cash', [line('Bread', 800, 3, { cost: 200 })], 3000);
  sell(s, 'venmo', [line('Fudge', 350, 2, { kidId: 'b' })]);
  payout(s, 'a', 700);
  save(s, store);
  const back = load(store);
  assert.deepEqual(back, s);
  assert.deepEqual(drawer(back), drawer(s));
  assert.deepEqual(earnings(back), earnings(s));
});

test('missing or corrupt storage loads a fresh state instead of crashing', () => {
  const store = mem();
  assert.equal(load(store).sales.length, 0);
  store.setItem(STORAGE_KEY, '{not json');
  assert.equal(load(store).sales.length, 0);
});

test('each phone gets one stable id, stored outside the shared data', () => {
  const store = mem();
  const a = deviceId(store);
  assert.match(a, /^ph/);
  assert.equal(deviceId(store), a);
  assert.equal(store.getItem(DEVICE_KEY), a);
  assert.notEqual(deviceId(mem()), a);
});

test('older single-phone saves upgrade without losing money', () => {
  const v1 = {
    eventName: 'X',
    startingCash: 5000,
    items: [{ id: '1', name: 'Bread', price: 800 }],
    sales: [{ id: 's1', ts: 1, method: 'cash', total: 800, tendered: 1000, lines: [line('Bread', 800)] }],
    payouts: [{ id: 'p1', ts: 2, kidId: 'a', amount: 300, note: '' }],
  };
  const s = normalize(v1, 'me');
  assert.equal(s.eventName.value, 'X');
  assert.deepEqual(s.items[0], { id: '1', name: 'Bread', price: 800, cost: 0, kidId: null, hidden: false, updatedAt: 0 });
  assert.equal(s.sales[0]!.device, 'me');
  assert.deepEqual(s.startingCash, { value: 5000, updatedAt: 1 });
  assert.equal(drawer(s).expected, 5000 + 800 - 300);
  assert.deepEqual(s.count, { bills: {}, coins: 0 });
});
