import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** A problem to show to the person using the app. */
export class UserError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

const newId = () => randomBytes(16).toString('hex'); // Unguessable: the link is the only key to a split.
const check = (ok, message) => { if (!ok) throw new UserError(message); };

function cleanText(value, max, message) {
  const text = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  check(text && text.length <= max, message);
  return text;
}

function checkMembers(split, names, min, message) {
  check(Array.isArray(names) && names.length >= min && new Set(names).size === names.length, message);
  check(names.every((name) => split.people.includes(name)), 'Someone you chose is no longer in this split.');
  return [...names];
}

const findPerson = (split, name) => split.people.find((person) => person.toLowerCase() === name.toLowerCase());

const actions = {
  addPerson(split, { name }) {
    const clean = cleanText(name, 40, 'Enter a name of up to 40 characters.');
    check(!findPerson(split, clean), `${clean} is already added. Use a different name.`);
    check(split.people.length < 100, 'A split can have at most 100 people.');
    split.people.push(clean);
  },
  removePerson(split, { name }) {
    check(!split.expenses.some((bill) => bill.paidBy === name || bill.sharedBy.includes(name)),
      `${name} is part of a bill. Remove that bill first.`);
    check(!split.groups.some(({ members }) => members.includes(name)),
      `${name} is linked to someone under Pay as one. Remove that link first.`);
    split.people = split.people.filter((person) => person !== name);
  },
  addBill(split, { title, amount, paidBy, sharedBy }) {
    const bill = {
      id: newId(),
      title: cleanText(title, 60, 'Enter what the bill was for, in up to 60 characters.'),
      amount,
      paidBy,
      sharedBy: checkMembers(split, sharedBy, 1, 'Choose at least one person to split between.'),
    };
    check(Number.isSafeInteger(amount) && amount > 0 && amount < 1e12, 'Enter a valid amount above ₹0.');
    check(split.people.includes(paidBy), 'Choose who paid.');
    check(split.expenses.length < 1000, 'A split can have at most 1,000 bills.');
    split.expenses.push(bill);
  },
  removeBill(split, { id }) {
    split.expenses = split.expenses.filter((bill) => bill.id !== id);
  },
  addGroup(split, { relation, members }) {
    const group = {
      id: newId(),
      relation: cleanText(relation, 40, 'Choose a relationship.'),
      members: checkMembers(split, members, 2, 'Choose at least two people to link.'),
    };
    check(!split.groups.some((other) => other.members.some((name) => group.members.includes(name))),
      'Someone you chose is already linked.');
    split.groups.push(group);
  },
  removeGroup(split, { id }) {
    split.groups = split.groups.filter((group) => group.id !== id);
  },
};

export function applyAction(split, action) {
  check(Object.hasOwn(actions, String(action?.type)), 'Unknown action.');
  actions[action.type](split, action);
  split.version++;
}

/** Build a split, replaying any bill imported from the older browser-only app. */
export function buildSplit({ name, creator, people = [], expenses = [], groups = [] }) {
  const split = {
    id: newId(),
    name: cleanText(name, 60, 'Enter a name for the split, in up to 60 characters.'),
    version: 1,
    people: [],
    expenses: [],
    groups: [],
  };
  check([people, expenses, groups].every(Array.isArray), 'The saved bill could not be read.');
  for (const person of people) applyAction(split, { type: 'addPerson', name: person });
  const me = cleanText(creator, 40, 'Enter your name, in up to 40 characters.');
  if (!findPerson(split, me)) applyAction(split, { type: 'addPerson', name: me });
  for (const bill of expenses) applyAction(split, { ...bill, type: 'addBill' });
  for (const group of groups) applyAction(split, { ...group, type: 'addGroup' });
  return { split, me: findPerson(split, me) };
}

/** One JSON file per split. */
export function createStore(dir) {
  // Everything runs one at a time, so simultaneous edits never overwrite each other.
  let last = Promise.resolve();
  const inTurn = (task) => {
    const result = last.then(task);
    last = result.catch(() => {});
    return result;
  };
  const path = (id) => join(dir, `${id}.json`);

  async function read(id) {
    try {
      if (/^[0-9a-f]{32}$/.test(id)) return JSON.parse(await readFile(path(id), 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    throw new UserError('This split was not found. Check the link.', 404);
  }

  async function write(split) {
    await mkdir(dir, { recursive: true });
    await writeFile(`${path(split.id)}.tmp`, JSON.stringify(split));
    await rename(`${path(split.id)}.tmp`, path(split.id)); // A crash cannot leave a half-written split.
  }

  return {
    get: (id) => inTurn(() => read(id)),
    create: (details) => inTurn(async () => {
      const built = buildSplit(details);
      await write(built.split);
      return built;
    }),
    act: (id, action) => inTurn(async () => {
      const split = await read(id);
      applyAction(split, action);
      await write(split);
      return split;
    }),
  };
}
