import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmt, parseMoney, plain } from '../src/money.ts';

test('fmt formats cents as dollars', () => {
  assert.equal(fmt(0), '$0.00');
  assert.equal(fmt(5), '$0.05');
  assert.equal(fmt(1250), '$12.50');
  assert.equal(fmt(123456), '$1,234.56');
  assert.equal(fmt(-75), '-$0.75');
});

test('parseMoney reads what people type', () => {
  assert.equal(parseMoney('12'), 1200);
  assert.equal(parseMoney('12.5'), 1250);
  assert.equal(parseMoney('$12.50'), 1250);
  assert.equal(parseMoney('.75'), 75);
  assert.equal(parseMoney('1,000'), 100000);
  assert.equal(parseMoney(' 7.00 '), 700);
  assert.equal(parseMoney('0.1'), 10);
  assert.equal(parseMoney('-5'), -500);
});

test('parseMoney avoids floating-point errors', () => {
  // 0.29 * 100 = 28.999999999999996 in floating point
  assert.equal(parseMoney('0.29'), 29);
  assert.equal(parseMoney('1.15'), 115);
  assert.equal(parseMoney('4.35'), 435);
  assert.equal(parseMoney('1.005'), 101);
});

test('parseMoney rejects junk', () => {
  for (const s of ['', 'abc', '1.2.3', '$', '--5', '12a']) assert.equal(parseMoney(s), null, s);
});

test('plain round-trips through parseMoney', () => {
  for (let c = 0; c <= 10000; c += 7) assert.equal(parseMoney(plain(c)), c);
});
