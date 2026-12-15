import test from 'node:test';
import assert from 'node:assert/strict';
import { applyKey } from '../src/keypad.ts';
import { parseMoney } from '../src/money.ts';

const type = (keys: string, kind: 'money' | 'count' = 'money', start = '') =>
  [...keys].reduce((v, k) => applyKey(v, k === '<' ? 'del' : k, kind), start);

test('keypad types money amounts', () => {
  assert.equal(type('20'), '20');
  assert.equal(type('3.5'), '3.5');
  assert.equal(type('3.50'), '3.50');
  assert.equal(type('.75'), '0.75');
  assert.equal(type('1.2.3'), '1.23', 'only one decimal point');
  assert.equal(type('1.239'), '1.23', 'at most two decimal places');
  assert.equal(type('005'), '5', 'no leading zeros');
  assert.equal(type('12<'), '1');
  assert.equal(type('<<'), '');
  assert.equal(type('123456789'), '1234567', 'length cap');
});

test('keypad counts are whole numbers', () => {
  assert.equal(type('12', 'count'), '12');
  assert.equal(type('1.2', 'count'), '12', 'decimal point ignored');
});

test('everything the keypad can type parses to the right cents', () => {
  const cases: Array<[string, number]> = [['20', 2000], ['3.5', 350], ['3.50', 350], ['.75', 75], ['0.05', 5], ['1234.56', 123456], ['7.', 700]];
  for (const [keys, cents] of cases) assert.equal(parseMoney(type(keys)), cents, keys);
});
