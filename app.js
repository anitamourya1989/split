import { formatINR, getBalances, parseRupees, settle } from './split.js';

const STORAGE_KEY = 'split-bill';
const $ = (id) => document.getElementById(id);

const state = load();

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (Array.isArray(saved?.people) && Array.isArray(saved?.expenses)) return saved;
  } catch {
    // Unreadable saved data: start fresh.
  }
  return { people: [], expenses: [] };
}

function update() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    $('message').textContent = '';
  } catch {
    $('message').textContent = 'Could not save in this browser. Your bills will be lost on reload.';
  }
  render();
}

// Names and titles go through textContent, never innerHTML.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

const removeButton = (label, onclick) =>
  el('button', { type: 'button', className: 'remove', ariaLabel: `Remove ${label}`, onclick }, 'Remove');

const row = (text, amount, className = '') => [
  el('span', { className: 'text' }, ...text),
  el('span', { className: `amount ${className}` }, amount),
];

function fill(id, items, emptyText) {
  $(id).replaceChildren(...(items.length ? items : [el('li', { className: 'empty' }, emptyText)]));
}

function render() {
  const { people, expenses } = state;

  fill('people', people.map((name) => el('li', {}, name, removeButton(name, () => removePerson(name)))),
    'Add everyone who is sharing.');

  const payer = $('bill-payer').value;
  $('bill-payer').replaceChildren(...people.map((name) => el('option', { value: name }, name)));
  if (people.includes(payer)) $('bill-payer').value = payer;

  // Keep unticked people unticked; anyone new starts ticked.
  const unticked = new Set([...document.querySelectorAll('#bill-sharers input:not(:checked)')].map((i) => i.value));
  $('bill-sharers').replaceChildren(...people.map((name) =>
    el('label', {}, el('input', { type: 'checkbox', value: name, checked: !unticked.has(name) }), name)));
  $('bill-submit').disabled = people.length < 2;

  fill('bills', expenses.map((bill, i) => el('li', {},
    ...row([bill.title, el('small', {}, `${bill.paidBy} paid, split between ${bill.sharedBy.join(', ')}`)],
      formatINR(bill.amount)),
    removeButton(bill.title, () => { expenses.splice(i, 1); update(); }))),
  'No bills yet.');
  $('total').textContent = formatINR(expenses.reduce((sum, bill) => sum + bill.amount, 0));

  const balances = getBalances(people, expenses);
  fill('balances', [...balances].map(([name, amount]) => {
    const status = amount > 0 ? 'gets back' : amount < 0 ? 'owes' : 'is settled';
    return el('li', {}, ...row([`${name} ${status}`], formatINR(Math.abs(amount)),
      amount > 0 ? 'owed' : amount < 0 ? 'owes' : ''));
  }), 'No people yet.');

  fill('payments', settle(balances).map(({ from, to, amount }) =>
    el('li', {}, ...row([`${from} pays ${to}`], formatINR(amount)))), 'Nothing to settle.');
}

function removePerson(name) {
  if (state.expenses.some((bill) => bill.paidBy === name || bill.sharedBy.includes(name))) {
    $('message').textContent = `${name} is part of a bill. Remove that bill first.`;
    return;
  }
  state.people = state.people.filter((person) => person !== name);
  update();
}

$('person-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const name = $('person-name').value.trim().replace(/\s+/g, ' ');
  if (!name) return;
  if (state.people.some((person) => person.toLowerCase() === name.toLowerCase())) {
    $('message').textContent = `${name} is already added. Use a different name.`;
    return;
  }
  state.people.push(name);
  event.target.reset();
  update();
});

$('bill-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const title = $('bill-title').value.trim();
  const amount = parseRupees($('bill-amount').value);
  const sharedBy = [...document.querySelectorAll('#bill-sharers input:checked')].map((input) => input.value);

  if (!title) $('message').textContent = 'Enter what the bill was for.';
  else if (amount === null) $('message').textContent = 'Enter an amount above ₹0, with at most 2 decimals.';
  else if (!sharedBy.length) $('message').textContent = 'Choose at least one person to split between.';
  else {
    state.expenses.push({ title, amount, paidBy: $('bill-payer').value, sharedBy });
    $('bill-title').value = '';
    $('bill-amount').value = '';
    update();
  }
});

render();
