import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

let base;
let child;
let dir;

test.before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'split-'));
  child = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], {
    env: { ...process.env, PORT: '0', HOST: '127.0.0.1', DATA_DIR: dir },
  });
  const [line] = await once(child.stdout, 'data');
  base = `http://127.0.0.1:${String(line).match(/localhost:(\d+)/)[1]}`;
});

test.after(async () => {
  child.kill();
  await once(child, 'exit');
  await rm(dir, { recursive: true });
});

async function call(path, body) {
  const response = await fetch(base + path, body && {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

const create = async (details) => (await call('/api/splits', { name: 'Goa', creator: 'Om', ...details })).body;

test('a created split opens from its link', async () => {
  const { split, me } = await create();
  assert.equal(me, 'Om');
  assert.deepEqual((await call(`/api/splits/${split.id}`)).body, split);
  const page = await fetch(`${base}/s/${split.id}`);
  assert.match(await page.text(), /Who are you\?/);
});

test('people joining at the same moment are all kept', async () => {
  const { split } = await create();
  const names = Array.from({ length: 20 }, (_, i) => `Friend ${i}`);
  await Promise.all(names.map((name) => call(`/api/splits/${split.id}/actions`, { type: 'addPerson', name })));
  assert.equal((await call(`/api/splits/${split.id}`)).body.people.length, 21);
});

test('an older browser-only bill can be imported', async () => {
  const { split, me } = await create({
    creator: 'om',
    people: ['Om', 'Anita'],
    expenses: [{ title: 'Dinner', amount: 1000, paidBy: 'Om', sharedBy: ['Om', 'Anita'] }],
    groups: [{ relation: 'Partners', members: ['Om', 'Anita'] }],
  });
  assert.equal(me, 'Om');
  assert.deepEqual(split.people, ['Om', 'Anita']);
  assert.ok(split.expenses[0].id && split.groups[0].id);
});

test('invalid changes are refused and not saved', async () => {
  const { split } = await create();
  const bill = { type: 'addBill', title: 'Tea', amount: 100, paidBy: 'Om', sharedBy: ['Om'] };
  for (const action of [
    { type: 'addPerson', name: 'OM' }, { type: 'addPerson', name: ' ' }, { type: 'constructor' }, { type: 'nope' },
    { ...bill, amount: -5 }, { ...bill, amount: 1.5 }, { ...bill, paidBy: 'Ghost' },
    { ...bill, sharedBy: ['Ghost'] }, { ...bill, sharedBy: ['Om', 'Om'] }, { ...bill, sharedBy: [] },
  ]) {
    assert.equal((await call(`/api/splits/${split.id}/actions`, action)).status, 400, JSON.stringify(action));
  }
  assert.deepEqual((await call(`/api/splits/${split.id}`)).body, split);
});

test('unknown splits, private files and non-JSON posts are refused', async () => {
  assert.equal((await call(`/api/splits/${'0'.repeat(32)}`)).status, 404);
  assert.equal((await call('/api/splits/..%2Fpackage')).status, 404);
  assert.equal((await fetch(`${base}/store.js`)).status, 404);
  assert.equal((await fetch(`${base}/api/splits`, { method: 'POST', body: '{}' })).status, 415);
});
