import { combineGroups, formatINR, getBalances, groupLabel, parseRupees, settle } from './split.js';

const OLD_KEY = 'split-bill'; // Where the earlier, browser-only version kept its one bill.
const RECENT_KEY = 'split-recent';
const $ = (id) => document.getElementById(id);

const splitId = location.pathname.match(/^\/s\/([^/]+)$/)?.[1];
const meKey = `split-me:${splitId}`;
let state = null;
let me = saved(meKey);

function saved(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null; // Blocked or unreadable storage.
  }
}

function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Without storage the app still works, but asks who you are on each visit.
  }
}

const say = (text) => { $('message').textContent = text; };

async function request(path, body) {
  let response;
  try {
    response = await fetch(path, body && {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error('Could not reach the server. Check your connection and try again.');
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw Object.assign(new Error(result.error ?? 'Something went wrong. Try again.'), { status: response.status });
  }
  return result;
}

/** Ignore replies that arrive after a newer one. */
function accept(split) {
  if (state && split.version <= state.version) return;
  state = split;
  show();
}

/** Send one change. Returns whether it was saved. */
async function act(action) {
  try {
    const split = await request(`/api/splits/${splitId}/actions`, action);
    say('');
    accept(split);
    return true;
  } catch (error) {
    say(error.message);
    return false;
  }
}

// Names and titles go through textContent, never innerHTML.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

const removeButton = (label, onclick) =>
  el('button', { type: 'button', className: 'remove', title: `Remove ${label}`, ariaLabel: `Remove ${label}`, onclick });

const row = (text, amount, className = '') => [
  el('span', { className: 'text' }, ...text),
  el('span', { className: `amount ${className}` }, amount),
];

function fill(id, items, emptyText) {
  $(id).replaceChildren(...(items.length ? items : [el('li', { className: 'empty' }, emptyText)]));
}

function render() {
  const { people, expenses, groups } = state;

  fill('people', people.map((name) => el('li', {}, name, removeButton(name, () => act({ type: 'removePerson', name })))),
    'Add everyone who is sharing.');

  const ticked = new Set([...document.querySelectorAll('#group-members input:checked')].map((i) => i.value));
  const ungrouped = people.filter((name) => !groups.some(({ members }) => members.includes(name)));
  $('group-members').replaceChildren(...ungrouped.map((name) =>
    el('label', {}, el('input', { type: 'checkbox', value: name, checked: ticked.has(name) }), name)));
  $('group-form').hidden = ungrouped.length < 2; // Nobody left to link.
  fill('groups', groups.map(({ id, relation, members }) => el('li', {},
    el('span', { className: 'text' }, groupLabel(members), el('small', {}, relation)),
    removeButton(`link between ${groupLabel(members)}`, () => act({ type: 'removeGroup', id })))),
  people.length < 2 ? 'Add at least two people first.' : 'No one is linked yet.');

  const payer = $('bill-payer').value;
  $('bill-payer').replaceChildren(...people.map((name) => el('option', { value: name }, name)));
  $('bill-payer').value = people.includes(payer) ? payer : me;

  // Keep unticked people unticked; anyone new starts ticked.
  const unticked = new Set([...document.querySelectorAll('#bill-sharers input:not(:checked)')].map((i) => i.value));
  $('bill-sharers').replaceChildren(...people.map((name) =>
    el('label', {}, el('input', { type: 'checkbox', value: name, checked: !unticked.has(name) }), name)));
  $('bill-submit').disabled = people.length < 2;

  fill('bills', expenses.map((bill) => el('li', {},
    ...row([bill.title, el('small', {}, `${bill.paidBy} paid, split between ${bill.sharedBy.join(', ')}`)],
      formatINR(bill.amount)),
    removeButton(bill.title, () => act({ type: 'removeBill', id: bill.id })))),
  'No bills yet.');
  $('total').textContent = formatINR(expenses.reduce((sum, bill) => sum + bill.amount, 0));

  const balances = getBalances(people, expenses);
  const combined = combineGroups(balances, groups);
  const groupsByLabel = new Map(groups.map((group) => [groupLabel(group.members), group]));
  fill('balances', combined.map(([name, amount]) => {
    const group = groupsByLabel.get(name);
    const [back, owes, settled] = group ? ['get back', 'owe', 'are settled'] : ['gets back', 'owes', 'is settled'];
    const text = [`${name} ${amount > 0 ? back : amount < 0 ? owes : settled}`];
    if (group) {
      text.push(el('small', {}, group.members.map((member) => {
        const own = balances.get(member);
        return `${member}: ${own > 0 ? '+' : ''}${formatINR(own)}`;
      }).join(', ')));
    }
    return el('li', {}, ...row(text, formatINR(Math.abs(amount)),
      amount > 0 ? 'owed' : amount < 0 ? 'owes' : ''));
  }), 'No people yet.');

  const payments = settle(combined);
  fill('payments', payments.map(({ from, to, amount }) =>
    el('li', {}, ...row([`${from} ${groupsByLabel.has(from) ? 'pay' : 'pays'} ${to}`], formatINR(amount)))), 'Nothing to settle.');

  // Someone linked under Pay as one settles through their group.
  const myGroup = groups.find(({ members }) => members.includes(me));
  const myLabel = myGroup ? groupLabel(myGroup.members) : me;
  const you = myGroup ? `You (${myLabel})` : 'You';
  $('me').textContent = me;
  fill('my-summary', payments.filter(({ from, to }) => from === myLabel || to === myLabel).map(({ from, to, amount }) =>
    (from === myLabel
      ? el('li', { className: 'owes' }, `${you} pay ${to} ${formatINR(amount)}`)
      : el('li', { className: 'owed' }, `${you} get ${formatINR(amount)} from ${from}`))), 'You are all settled.');
}

function show() {
  const known = state.people.includes(me);
  document.title = `${state.name} – Split the bill`;
  $('title').textContent = state.name;
  $('who-view').hidden = known;
  $('split-view').hidden = !known;
  if (known) {
    render();
  } else {
    $('who-people').replaceChildren(...state.people.map((name) =>
      el('button', { type: 'button', className: 'choice', onclick: () => setMe(name) }, name)));
  }
}

function setMe(name) {
  me = name;
  save(meKey, me);
  say('');
  show();
  if (me) $('bill-payer').value = me;
}

const typedName = (id) => $(id).value.trim().replace(/\s+/g, ' ');

$('join-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const name = typedName('join-name');
  const existing = state.people.find((person) => person.toLowerCase() === name.toLowerCase());
  if (existing) {
    say(`${existing} is already on the list. If that is you, choose it above. Otherwise use a different name.`);
  } else if (await act({ type: 'addPerson', name })) {
    event.target.reset();
    setMe(name);
  }
});

$('change-me').addEventListener('click', () => setMe(null));

$('share-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  $('share-link').select();
  let copied;
  try {
    await navigator.clipboard.writeText($('share-link').value);
    copied = true;
  } catch {
    copied = document.execCommand('copy'); // The clipboard API needs https, which a home network lacks.
  }
  if (['localhost', '127.0.0.1'].includes(location.hostname)) {
    say('This link only opens on this computer. To share it, start the app with "npm run share" and open the network address it prints.');
  }
  $('copy').textContent = copied ? 'Copied' : 'Press Ctrl+C';
  setTimeout(() => { $('copy').textContent = 'Copy link'; }, 2000);
});

$('person-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (await act({ type: 'addPerson', name: typedName('person-name') })) event.target.reset();
});

$('group-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const option = $('group-relation').selectedOptions[0];
  const members = [...document.querySelectorAll('#group-members input:checked')].map((input) => input.value);
  if ('pair' in option.dataset && members.length !== 2) {
    $('message').textContent = `Choose exactly two people for "${option.value}".`;
  } else if (members.length < 2) {
    $('message').textContent = 'Choose at least two people to link.';
  } else {
    act({ type: 'addGroup', relation: option.value, members });
  }
});

$('bill-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const title = $('bill-title').value.trim();
  const amount = parseRupees($('bill-amount').value);
  const sharedBy = [...document.querySelectorAll('#bill-sharers input:checked')].map((input) => input.value);

  if (!title) $('message').textContent = 'Enter what the bill was for.';
  else if (amount === null) $('message').textContent = 'Enter an amount above ₹0, with at most 2 decimals.';
  else if (!sharedBy.length) $('message').textContent = 'Choose at least one person to split between.';
  else {
    $('bill-submit').disabled = true; // A double tap must not add the bill twice.
    if (await act({ type: 'addBill', title, amount, paidBy: $('bill-payer').value, sharedBy })) {
      $('bill-title').value = '';
      $('bill-amount').value = '';
    }
    $('bill-submit').disabled = state.people.length < 2;
  }
});

const recent = () => {
  const list = saved(RECENT_KEY);
  return Array.isArray(list) ? list : [];
};

function openHome() {
  $('home-view').hidden = false;
  fill('recent', recent().map(({ id, name }) => el('li', {}, el('a', { href: `/s/${id}` }, name))),
    'Splits you create or open will be listed here.');

  const old = saved(OLD_KEY);
  const hasOld = Array.isArray(old?.people) && old.people.length > 0 && Array.isArray(old.expenses);
  $('import-option').hidden = !hasOld;
  if (hasOld) {
    $('import-text').textContent =
      `Include the people (${old.people.length}) and bills (${old.expenses.length}) already saved in this browser`;
  }

  $('create-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const importing = hasOld && $('import-old').checked;
    const button = event.submitter;
    if (button) button.disabled = true;
    try {
      const created = await request('/api/splits', {
        ...(importing && { people: old.people, expenses: old.expenses, groups: old.groups ?? [] }),
        name: $('split-name').value,
        creator: $('creator-name').value,
      });
      save(`split-me:${created.split.id}`, created.me);
      if (importing) localStorage.removeItem(OLD_KEY); // It lives in the new split now.
      location.href = `/s/${created.split.id}`;
    } catch (error) {
      say(error.message);
      if (button) button.disabled = false;
    }
  });
}

async function openSplit() {
  $('home-link').hidden = false;
  $('share-link').value = location.origin + location.pathname;
  const others = recent().filter(({ id }) => id !== splitId);
  try {
    accept(await request(`/api/splits/${splitId}`));
    save(RECENT_KEY, [{ id: splitId, name: state.name }, ...others].slice(0, 50));
  } catch (error) {
    say(error.message);
    if (error.status === 404) {
      save(RECENT_KEY, others);
      return;
    }
  }

  // Pick up what other people add.
  setInterval(async () => {
    if (document.hidden) return;
    try {
      const first = !state;
      accept(await request(`/api/splits/${splitId}`));
      if (first) say('');
    } catch {
      // Keep showing the last known split; the next check may work.
    }
  }, 4000);
}

if (splitId) openSplit();
else openHome();
