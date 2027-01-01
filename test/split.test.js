import test from 'node:test';
import assert from 'node:assert/strict';
import { combineGroups, formatINR, getBalances, parseRupees, settle, splitEqually } from '../split.js';

test('formats with Indian digit grouping', () => {
  assert.equal(formatINR(12345650), '₹1,23,456.50');
});

test('parses rupees to paise and rejects bad amounts', () => {
  assert.equal(parseRupees('₹1,250.50'), 125050);
  assert.equal(parseRupees('1.15'), 115);
  for (const bad of ['', '0', '-5', 'abc', '1.234', '1e3']) assert.equal(parseRupees(bad), null);
});

test('leftover paise are not lost', () => {
  assert.deepEqual([...splitEqually(10000, ['A', 'B', 'C']).values()], [3334, 3333, 3333]);
  assert.throws(() => splitEqually(100, []));
});

test('balances and payments across several bills', () => {
  const people = ['Aarav', 'Priya', 'Rohan'];
  const balances = getBalances(people, [
    { amount: 120000, paidBy: 'Aarav', sharedBy: people },
    { amount: 30000, paidBy: 'Priya', sharedBy: ['Priya', 'Rohan'] },
  ]);
  assert.deepEqual(Object.fromEntries(balances), { Aarav: 80000, Priya: -25000, Rohan: -55000 });
  assert.deepEqual(settle(balances), [
    { from: 'Rohan', to: 'Aarav', amount: 55000 },
    { from: 'Priya', to: 'Aarav', amount: 25000 },
  ]);
});

test('payer can be outside the split', () => {
  const balances = getBalances(['A', 'B'], [{ amount: 500, paidBy: 'A', sharedBy: ['B'] }]);
  assert.deepEqual(settle(balances), [{ from: 'B', to: 'A', amount: 500 }]);
});

test('a linked couple settles as one', () => {
  const people = ['Om', 'Rohan', 'Anita'];
  const balances = getBalances(people, [
    { amount: 90000, paidBy: 'Rohan', sharedBy: people },
    { amount: 30000, paidBy: 'Om', sharedBy: people },
  ]);
  const combined = combineGroups(balances, [{ relation: 'Husband and wife', members: ['Om', 'Anita'] }]);
  assert.deepEqual(combined, [['Om & Anita', -50000], ['Rohan', 50000]]);
  assert.deepEqual(settle(combined), [{ from: 'Om & Anita', to: 'Rohan', amount: 50000 }]);
});

test('debts inside a group need no payment', () => {
  const balances = getBalances(['Om', 'Anita'], [{ amount: 1000, paidBy: 'Om', sharedBy: ['Om', 'Anita'] }]);
  assert.deepEqual(settle(combineGroups(balances, [{ members: ['Om', 'Anita'] }])), []);
});
