// All amounts are integer paise, so rupee totals never drift from rounding.

const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });

export const formatINR = (paise) => inr.format(paise / 100);

/** "1,250.50" -> 125050. Returns null unless it is a positive amount with at most 2 decimals. */
export function parseRupees(text) {
  const clean = String(text).replace(/[₹,\s]/g, '');
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(clean)) return null;
  const paise = Math.round(Number(clean) * 100);
  return paise > 0 ? paise : null;
}

/** Split equally; leftover paise go one each to the first people. */
export function splitEqually(paise, people) {
  if (people.length === 0) throw new Error('Choose at least one person');
  const base = Math.floor(paise / people.length);
  const extra = paise % people.length;
  return new Map(people.map((name, i) => [name, base + (i < extra ? 1 : 0)]));
}

/** Net balance per person: positive is owed money, negative owes money. */
export function getBalances(people, expenses) {
  const balances = new Map(people.map((name) => [name, 0]));
  for (const { amount, paidBy, sharedBy } of expenses) {
    balances.set(paidBy, balances.get(paidBy) + amount);
    for (const [name, share] of splitEqually(amount, sharedBy)) {
      balances.set(name, balances.get(name) - share);
    }
  }
  return balances;
}

export const groupLabel = (members) =>
  members.length > 2 ? `${members.slice(0, -1).join(', ')} & ${members.at(-1)}` : members.join(' & ');

/** Merge each group's balances into one [label, amount] entry, placed where its first member was. */
export function combineGroups(balances, groups) {
  const entries = [];
  const done = new Set();
  for (const [name, amount] of balances) {
    if (done.has(name)) continue;
    const group = groups.find(({ members }) => members.includes(name));
    if (!group) {
      entries.push([name, amount]);
      continue;
    }
    group.members.forEach((member) => done.add(member));
    entries.push([groupLabel(group.members), group.members.reduce((sum, member) => sum + balances.get(member), 0)]);
  }
  return entries;
}

/** Payments that clear every balance, matching the largest debts and credits first. */
export function settle(balances) {
  const debtors = [];
  const creditors = [];
  for (const [name, amount] of balances) {
    if (amount < 0) debtors.push({ name, left: -amount });
    if (amount > 0) creditors.push({ name, left: amount });
  }
  debtors.sort((a, b) => b.left - a.left);
  creditors.sort((a, b) => b.left - a.left);

  const payments = [];
  let d = 0;
  let c = 0;
  while (d < debtors.length && c < creditors.length) {
    const amount = Math.min(debtors[d].left, creditors[c].left);
    payments.push({ from: debtors[d].name, to: creditors[c].name, amount });
    debtors[d].left -= amount;
    creditors[c].left -= amount;
    if (debtors[d].left === 0) d++;
    if (creditors[c].left === 0) c++;
  }
  return payments;
}
