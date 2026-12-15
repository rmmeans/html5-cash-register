import type { Cents, Item, Method, SaleLine, State } from './model.ts';
import { defaultState, newEventId } from './model.ts';
import { deviceId, load, normalize, save, uid } from './store.ts';
import { esc, fmt, parseMoney, plain } from './money.ts';
import { BILLS, changeDue, countTotal, drawer, earnings, itemReport, linesTotal, salesByMethod, tenderSuggestions } from './calc.ts';
import { icon } from './icons.ts';
import { closeKeypad, initKeypad } from './keypad.ts';

type Tab = 'sell' | 'bag' | 'kids' | 'report' | 'setup';
interface CartLine extends SaleLine { key: string }

const TAB_KEY = 'makers-market-register-tab';
const ME = deviceId();
let S: State = load();
let tab: Tab = (localStorage.getItem(TAB_KEY) as Tab) || 'sell';
if (!['sell', 'bag', 'kids', 'report', 'setup'].includes(tab)) tab = 'sell';
let cart: CartLine[] = [];
let reorder = false;

const $ = <T extends HTMLElement = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T;
const val = (sel: string) => ($<HTMLInputElement>(sel)?.value ?? '').trim();
const now = () => Date.now();
const tomb = (id: string) => { S.deleted[id] = now(); };

function commit(): void {
  save(S);
  render();
}

// ---------- helpers ----------

const kidName = (id: string | null) => (id && S.kids.find((k) => k.id === id)?.name) || 'Shared';
const time = (ts: number) => new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

function toast(msg: string, ms = 2400): void {
  const t = $('#toast');
  t.innerHTML = `${icon('check')}<span>${esc(msg)}</span>`;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms);
}
let toastTimer: ReturnType<typeof setTimeout> | undefined;

// ---------- bottom sheets ----------

let sheetEl: HTMLElement | null = null;
let scrimEl: HTMLElement | null = null;

function openSheet(opts: { title: string; body: string; done?: { label: string; act: string; id?: string }; focus?: string }): void {
  closeSheet(true);
  scrimEl = Object.assign(document.createElement('div'), { className: 'scrim' });
  scrimEl.dataset.act = 'close';
  sheetEl = Object.assign(document.createElement('div'), { className: 'sheet' });
  sheetEl.setAttribute('role', 'dialog');
  sheetEl.innerHTML = `<div class="grabber"></div><div class="sheet-head">
      <button class="cancel" data-act="close">Cancel</button><h2>${esc(opts.title)}</h2>
      ${opts.done ? `<button class="done" data-act="${opts.done.act}" ${opts.done.id ? `data-id="${esc(opts.done.id)}"` : ''}>${opts.done.label}</button>` : '<span style="min-width:64px"></span>'}
    </div>${opts.body}`;
  document.body.append(scrimEl, sheetEl);
  requestAnimationFrame(() => { scrimEl?.classList.add('show'); sheetEl?.classList.add('show'); });
  // Focus the first field once the sheet is in place, unless the person already tapped into one.
  const mine = sheetEl;
  if (opts.focus) setTimeout(() => { if (sheetEl === mine && !mine.contains(document.activeElement)) $<HTMLInputElement>(opts.focus!)?.focus(); }, 320);
}

function closeSheet(instant = false): void {
  closeKeypad();
  const s = sheetEl, c = scrimEl;
  sheetEl = scrimEl = null;
  if (!s || !c) return;
  if (instant) { s.remove(); c.remove(); return; }
  // While it animates away, make sure nothing can read from or tap the old sheet.
  s.inert = true;
  s.querySelectorAll('[id]').forEach((n) => n.removeAttribute('id'));
  s.classList.remove('show');
  c.classList.remove('show');
  setTimeout(() => { s.remove(); c.remove(); }, 320);
}

const field = (label: string, input: string) => `<label class="field"><span>${label}</span>${input}</label>`;
const moneyInput = (id: string, value: Cents | null, placeholder = '$0.00') =>
  `<input id="${id}" inputmode="none" data-pad="money" autocomplete="off" placeholder="${placeholder}" value="${value == null ? '' : plain(value)}">`;

function kidSelect(id: string, selected: string | null): string {
  if (!S.kids.length) return '';
  return field('Goes to', `<select id="${id}">
    <option value="">Shared</option>
    ${S.kids.map((k) => `<option value="${esc(k.id)}" ${k.id === selected ? 'selected' : ''}>${esc(k.name)}</option>`).join('')}
  </select>`);
}

// ---------- render ----------

const TABS: { id: Tab; label: string; icon: string; title: () => string }[] = [
  { id: 'sell', label: 'Sell', icon: 'cart', title: () => S.eventName.value },
  { id: 'bag', label: 'Cash Bag', icon: 'wallet', title: () => 'Cash Bag' },
  { id: 'kids', label: 'Kids', icon: 'users', title: () => 'Kids & Earnings' },
  { id: 'report', label: 'Report', icon: 'chart', title: () => 'Report' },
  { id: 'setup', label: 'Setup', icon: 'gear', title: () => 'Setup' },
];

function render(): void {
  closeKeypad();
  const t = TABS.find((x) => x.id === tab)!;
  // The Sell screen wears the market's branding; other tabs get a plain title.
  if (tab === 'sell') {
    $('#title').innerHTML = `<span class="brand" aria-label="${esc(S.eventName.value)}"><span class="caps first">Mini Maker's</span><span class="script">Christmas</span><span class="caps">Market</span></span>`;
  } else {
    $('#title').textContent = t.title();
  }
  $('.top-row .bow').hidden = tab !== 'sell';
  $('#tabs').innerHTML = TABS.map((x) =>
    `<button class="${x.id === tab ? 'on' : ''}" data-act="tab" data-tab="${x.id}" aria-label="${x.label}">${icon(x.icon)}<span>${x.label}</span></button>`).join('');
  document.body.classList.toggle('selling', tab === 'sell');
  const views: Record<Tab, () => string> = { sell: viewSell, bag: viewBag, kids: viewKids, report: viewReport, setup: viewSetup };
  $('#view').innerHTML = views[tab]();
  renderCheckout();
}

function cartQty(itemId: string): number {
  return cart.filter((l) => l.itemId === itemId).reduce((a, l) => a + l.qty, 0);
}

function viewSell(): string {
  if (!S.items.length) {
    return `<div class="empty"><img class="bow" src="bow.png" alt=""><h2>What are you selling?</h2><p>Add your bread, fudge and anything else, with prices.</p>
      <button class="btn" style="max-width:240px;margin:8px auto 0" data-act="additem">${icon('plus')} Add an item</button></div>`;
  }
  let h = '<div class="sell"><div class="products">';
  for (const it of S.items.filter((i) => !i.hidden)) {
    const q = cartQty(it.id);
    h += `<button class="product${q ? ' in' : ''}" data-act="add" data-id="${esc(it.id)}">
      <div><div class="name">${esc(it.name)}</div>${S.kids.length && it.kidId ? `<div class="who">${esc(kidName(it.kidId))}</div>` : ''}</div>
      <div class="price">${fmt(it.price)}</div>${q ? `<span class="badge">${q}</span>` : ''}</button>`;
  }
  h += `<button class="product custom" data-act="custom"><div class="name">Custom amount</div><div class="price">${icon('plus')}</div></button></div>`;

  // The order: below the products on a phone, a sticky side panel on iPad.
  h += `<aside class="order-panel${cart.length ? '' : ' empty-order'}"><div class="section-title">Current order</div><div class="group order">`;
  if (!cart.length) h += `<div class="cell muted">Tap items to add them.</div>`;
  {
    for (const l of cart) {
      h += `<div class="cell"><div class="grow"><div class="title">${esc(l.name)}</div><div class="sub money">${fmt(l.price)} each</div></div>
        <div class="stepper"><button data-act="dec" data-key="${l.key}" aria-label="One less">−</button><span>${l.qty}</span><button data-act="inc" data-key="${l.key}" aria-label="One more">+</button></div>
        <b class="money" style="min-width:64px;text-align:right">${fmt(l.price * l.qty)}</b></div>`;
    }
  }
  h += '</div></aside></div>';
  return h;
}

function renderCheckout(): void {
  const el = $('#checkout');
  if (tab !== 'sell' || !S.items.length) { el.hidden = true; return; }
  el.hidden = false;
  const n = cart.reduce((a, l) => a + l.qty, 0);
  const dis = n ? '' : 'disabled';
  el.innerHTML = `<div class="inner"><div class="sum"><span>${n ? plural(n, 'item') : 'Tap items to add'}${n ? `<button class="clear" data-act="clearcart">Clear</button>` : ''}</span><b>${fmt(linesTotal(cart))}</b></div>
    <div class="paybar"><button class="btn big" data-act="paycash" ${dis}>${icon('banknote')} Cash</button><button class="btn big venmo" data-act="payvenmo" ${dis}>Venmo</button></div></div>`;
}

function viewBag(): string {
  const d = drawer(S);
  const m = salesByMethod(S);
  const counted = countTotal(S.count);
  let h = `<div class="hero"><div class="label">Should be in the bag</div><div class="amount">${fmt(d.expected)}</div>
    <div class="meta"><div><b>${fmt(d.cashSales)}</b><span>${plural(d.cashSaleCount, 'cash sale')}</span></div>
    <div><b>${fmt(d.payouts)}</b><span>Paid to kids</span></div><div><b>${fmt(m.venmo.total)}</b><span>Venmo</span></div></div></div>`;

  h += `<div class="section-title">How it adds up</div><div class="group">
    <button class="cell" data-act="editstart"><span class="grow">Starting cash</span><span class="val money">${fmt(d.startingCash)}</span><span class="chev">${icon('chevron')}</span></button>
    <div class="cell"><span class="grow">Cash sales</span><span class="val money">+${fmt(d.cashSales)}</span></div>
    <div class="cell"><span class="grow">Paid to kids</span><span class="val money">−${fmt(d.payouts)}</span></div>
    <div class="cell"><span class="grow">Other cash in/out</span><span class="val money">${d.adjustments >= 0 ? '+' : ''}${fmt(d.adjustments)}</span></div>
    <div class="cell total"><span class="grow">Expected in bag</span><span class="val money">${fmt(d.expected)}</span></div></div>
    <div class="section-foot">Venmo payments go to your Venmo account, so they aren't in the bag.</div>`;

  h += `<div class="section-title">Take out or add cash</div><div class="group">
    ${S.kids.length ? `<button class="cell" data-act="payout"><span class="icon-chip" style="background:var(--tint)">${icon('banknote')}</span><span class="grow">Pay a kid</span><span class="chev">${icon('chevron')}</span></button>` : ''}
    <button class="cell" data-act="adjust" data-dir="-1"><span class="icon-chip" style="background:var(--orange)">${icon('arrowUp')}</span><span class="grow">Take cash out</span><span class="chev">${icon('chevron')}</span></button>
    <button class="cell" data-act="adjust" data-dir="1"><span class="icon-chip" style="background:var(--blue)">${icon('arrowDown')}</span><span class="grow">Add cash</span><span class="chev">${icon('chevron')}</span></button></div>`;

  const moves = [
    ...S.payouts.map((p) => ({ ts: p.ts, id: p.id, kind: 'payout', amount: -p.amount, label: `Paid ${kidName(p.kidId)}`, note: p.note })),
    ...S.adjustments.map((a) => ({ ts: a.ts, id: a.id, kind: 'adj', amount: a.amount, label: a.amount < 0 ? 'Cash out' : 'Cash in', note: a.note })),
  ].sort((a, b) => b.ts - a.ts);
  if (moves.length) {
    h += `<div class="section-title">Cash moved</div><div class="group">${moves.map((x) => `<button class="cell" data-act="move" data-kind="${x.kind}" data-id="${esc(x.id)}">
      <div class="grow"><div class="title">${esc(x.label)}</div><div class="sub">${time(x.ts)}${x.note ? ' · ' + esc(x.note) : ''}</div></div>
      <span class="val money">${x.amount > 0 ? '+' : ''}${fmt(x.amount)}</span></button>`).join('')}</div>`;
  }

  h += `<div class="section-title">Count the bag</div><div class="group"><div class="bills">
    ${BILLS.map((b) => `<label class="cell"><span class="den">${b.label}</span><input id="den${b.key}" data-den="${b.key}" inputmode="none" data-pad="count" autocomplete="off" placeholder="0" value="${S.count.bills[b.key] || ''}"></label>`).join('')}
    <label class="cell"><span class="den">Coins</span><input id="coins" data-den="coins" inputmode="none" data-pad="money" autocomplete="off" placeholder="$0.00" value="${S.count.coins ? plain(S.count.coins) : ''}"></label></div>
    <div class="cell total" style="border-top:.5px solid var(--sep)"><span class="grow">Counted</span><span class="val money" id="counted">${fmt(counted)}</span></div></div>
    <div id="countStatus">${countStatus(counted, d.expected)}</div>
    ${counted ? `<button class="btn plain" style="width:100%" data-act="clearcount">Clear count</button>` : ''}`;
  return h;
}

function countStatus(counted: Cents, expected: Cents): string {
  if (!counted) return '';
  const diff = counted - expected;
  if (diff === 0) return `<div class="status ok">Bag matches exactly</div>`;
  if (diff > 0) return `<div class="status over">Over by ${fmt(diff)}</div>`;
  return `<div class="status short">Short by ${fmt(-diff)}</div>`;
}

function viewKids(): string {
  const e = earnings(S);
  let h = `<div class="hero"><div class="label">Kids' profit</div><div class="amount">${fmt(e.profit)}</div>
    <div class="meta"><div><b>${fmt(e.revenue)}</b><span>Total sales</span></div><div><b>${fmt(e.reimburse)}</b><span>Back to parents</span></div><div><b>${fmt(e.paid)}</b><span>Paid out</span></div></div></div>`;

  if (!S.kids.length) {
    h += `<div class="empty" style="padding-top:32px">${icon('users')}<h2>Add your kids</h2><p>Profit is split evenly between them. You can also mark items or expenses for one child.</p>
      <button class="btn" style="max-width:240px;margin:8px auto 0" data-act="addkid">${icon('plus')} Add a kid</button></div>`;
  } else {
    h += `<div class="section-title">Each kid</div><div class="group">`;
    for (const k of e.kids) {
      h += `<div class="cell"><div class="grow"><div class="title"><b>${esc(k.kid.name)}</b></div>
        <div class="sub money">Earned ${fmt(k.earned)} · Paid ${fmt(k.paid)}</div></div>
        <div style="text-align:right"><div class="small muted">Owed</div><b class="money" style="font-size:20px">${fmt(k.owed)}</b></div>
        <button class="btn" style="flex:none;height:34px;padding:0 14px;font-size:15px;border-radius:17px" data-act="payout" data-kid="${esc(k.kid.id)}">Pay</button></div>`;
    }
    h += `</div><div class="section-foot">Shared profit (${fmt(e.pool)}) is split evenly. Profit from items marked for one child goes only to them. "Pay" takes cash from the bag.</div>`;
  }

  h += `<div class="section-title">Paying parents back</div><div class="group">
    <div class="cell"><div class="grow"><div class="title">Materials</div><div class="sub">Cost per item × number sold</div></div><span class="val money">${fmt(e.materials)}</span></div>
    ${S.expenses.map((x) => `<button class="cell" data-act="editexpense" data-id="${esc(x.id)}"><div class="grow"><div class="title">${esc(x.desc || 'Expense')}</div>${S.kids.length ? `<div class="sub">${esc(kidName(x.kidId))}</div>` : ''}</div>
      <span class="val money">${fmt(x.amount)}</span><span class="chev">${icon('chevron')}</span></button>`).join('')}
    <button class="cell action" data-act="addexpense">Add Expense</button>
    <div class="cell total"><span class="grow">Owed to parents</span><span class="val money">${fmt(e.reimburse)}</span></div></div>
    <div class="section-foot">Sales ${fmt(e.revenue)} = parents ${fmt(e.reimburse)} + kids ${fmt(e.profit)}.</div>`;
  return h;
}

function viewReport(): string {
  const m = salesByMethod(S);
  const rows = itemReport(S);
  let h = `<div class="hero"><div class="label">Total sales</div><div class="amount">${fmt(m.cash.total + m.venmo.total)}</div>
    <div class="meta"><div><b>${fmt(m.cash.total)}</b><span>Cash</span></div><div><b>${fmt(m.venmo.total)}</b><span>Venmo</span></div><div><b>${m.cash.count + m.venmo.count}</b><span>Orders</span></div></div></div>`;
  h += `<div class="section-title">By item</div><div class="group" id="byItem">${rows.length
    ? rows.map((r) => `<div class="cell"><span class="grow title">${esc(r.name)}</span><span class="muted num">×${r.qty}</span><b class="money" style="min-width:72px;text-align:right">${fmt(r.revenue)}</b></div>`).join('')
    : '<div class="cell muted">No sales yet</div>'}</div>`;
  h += `<div class="btn-row"><button class="btn gray" data-act="sharesummary">${icon('share')} Summary</button><button class="btn gray" data-act="exportcsv">${icon('share')} CSV</button></div>`;
  if (S.sales.length) {
    h += `<div class="section-title">Sales</div><div class="group">${[...S.sales].reverse().map((s) => `<button class="cell" data-act="sale" data-id="${esc(s.id)}">
      <div class="grow"><div class="title">${esc(s.lines.map((l) => (l.qty > 1 ? `${l.qty}× ` : '') + l.name).join(', '))}</div>
      <div class="sub">${time(s.ts)} <span class="pill ${s.method === 'venmo' ? 'venmo' : ''}">${s.method === 'cash' ? 'Cash' : 'Venmo'}</span></div></div>
      <b class="money">${fmt(s.total)}</b><span class="chev">${icon('chevron')}</span></button>`).join('')}</div>`;
  }
  return h;
}

function viewSetup(): string {
  const standalone = (navigator as any).standalone || matchMedia('(display-mode: standalone)').matches;
  let h = '';
  const ios = /iPhone|iPad/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  if (!standalone && ios) {
    h += `<div class="banner"><span class="icon-chip">${icon('share')}</span><div class="grow"><b>Add to Home Screen first.</b> Tap Share, then "Add to Home Screen", and set up there. It works offline, and the Home Screen app keeps its own data.</div></div>`;
  }
  h += `<div class="section-title">Event</div><div class="group">
    <label class="cell"><span class="grow">Name</span><input class="inline" data-field="eventName" value="${esc(S.eventName.value)}" enterkeyhint="done"></label>
    <label class="cell"><span class="grow">Starting cash</span><input class="inline" data-field="startingCash" inputmode="none" data-pad="money" autocomplete="off" placeholder="$0.00" value="${S.startingCash.value ? plain(S.startingCash.value) : ''}"></label></div>
    <div class="section-foot">Starting cash is what's in the bag for making change before the first sale.</div>`;

  h += `<div class="section-title" style="display:flex">Items <span style="flex:1"></span>${S.items.length > 1 ? `<button style="color:var(--tint);text-transform:none;font-size:15px" data-act="reorder">${reorder ? 'Done' : 'Reorder'}</button>` : ''}</div><div class="group">`;
  S.items.forEach((it, i) => {
    const sub = [fmt(it.price), it.cost ? `cost ${fmt(it.cost)}` : '', S.kids.length ? kidName(it.kidId) : ''].filter(Boolean).join(' · ');
    const body = `<div class="grow"><div class="title">${esc(it.name)} ${it.hidden ? '<span class="pill gray">Hidden</span>' : ''}</div><div class="sub money">${esc(sub)}</div></div>`;
    h += reorder
      ? `<div class="cell">${body}<div class="stepper"><button data-act="moveitem" data-id="${esc(it.id)}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button><button data-act="moveitem" data-id="${esc(it.id)}" data-dir="1" ${i === S.items.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button></div></div>`
      : `<button class="cell" data-act="edititem" data-id="${esc(it.id)}">${body}<span class="chev">${icon('chevron')}</span></button>`;
  });
  h += `<button class="cell action" data-act="additem">Add Item</button></div>`;

  h += `<div class="section-title">Kids</div><div class="group">
    ${S.kids.map((k) => `<button class="cell" data-act="editkid" data-id="${esc(k.id)}"><span class="grow title">${esc(k.name)}</span><span class="chev">${icon('chevron')}</span></button>`).join('')}
    <button class="cell action" data-act="addkid">Add Kid</button></div>
    <div class="section-foot">Profit is split evenly between these kids, except items or expenses marked for one child.</div>`;

  h += `<div class="section-title">Data</div><div class="group">
    <button class="cell" data-act="backup"><span class="grow">Back up to Files</span><span class="chev">${icon('chevron')}</span></button>
    <button class="cell" data-act="restore"><span class="grow">Restore from backup</span><span class="chev">${icon('chevron')}</span></button></div>
    <div class="section-foot">Everything is saved on this phone. Back up before resetting.</div>
    <div class="group" style="margin-top:22px">
    <button class="cell danger" data-act="newevent">Start New Event</button>
    <button class="cell danger" data-act="eraseall">Erase Everything</button></div>
    <div class="section-foot">Start New Event clears sales, payouts and expenses but keeps items and kids.</div>`;
  return h;
}

// ---------- sheets ----------

function itemSheet(id?: string): void {
  const it = S.items.find((i) => i.id === id);
  openSheet({
    title: it ? 'Edit Item' : 'New Item',
    done: { label: 'Save', act: 'saveitem', id: id ?? '' },
    focus: it ? undefined : '#iName',
    body: `<div class="group">
      ${field('Name', `<input id="iName" value="${esc(it?.name ?? '')}" placeholder="Sourdough loaf" enterkeyhint="next">`)}
      ${field('Price', moneyInput('iPrice', it ? it.price : null))}
      ${field('Materials', moneyInput('iCost', it?.cost || null, 'Optional'))}
      ${kidSelect('iKid', it?.kidId ?? null)}
      <label class="field toggle"><span class="grow" style="width:auto;flex:1">Show on Sell screen</span><input type="checkbox" role="switch" id="iShow" ${it?.hidden ? '' : 'checked'}></label></div>
      <div class="section-foot">Materials is the cost to make one, paid back to parents each time one sells.</div>
      ${it ? `<div class="group" style="margin-top:22px"><button class="cell danger" data-act="delitem" data-id="${esc(it.id)}">Delete Item</button></div>` : ''}`,
  });
}

function saveItem(id: string): void {
  const name = val('#iName');
  const price = parseMoney(val('#iPrice'));
  const cost = val('#iCost') ? parseMoney(val('#iCost')) : 0;
  if (!name) return toast('Enter a name');
  if (price == null || price < 0) return toast('Enter a price');
  if (cost == null || cost < 0) return toast('Check the materials cost');
  const data = { name, price, cost, kidId: val('#iKid') || null, hidden: !$<HTMLInputElement>('#iShow').checked, updatedAt: now() };
  const existing = S.items.find((i) => i.id === id);
  if (existing) Object.assign(existing, data);
  else S.items.push({ id: uid(), ...data } satisfies Item);
  closeSheet();
  commit();
}

function kidSheet(id?: string): void {
  const k = S.kids.find((x) => x.id === id);
  openSheet({
    title: k ? 'Edit Kid' : 'Add Kid',
    done: { label: 'Save', act: 'savekid', id: id ?? '' },
    focus: '#kName',
    body: `<div class="group">${field('Name', `<input id="kName" value="${esc(k?.name ?? '')}" placeholder="Name" enterkeyhint="done">`)}</div>
      ${k ? `<div class="group" style="margin-top:22px"><button class="cell danger" data-act="delkid" data-id="${esc(k.id)}">Remove Kid</button></div>` : ''}`,
  });
}

function customSheet(): void {
  openSheet({
    title: 'Custom Amount',
    done: { label: 'Add', act: 'addcustom' },
    focus: '#cAmt',
    body: `<div class="group">${field('Amount', moneyInput('cAmt', null))}${field('For', '<input id="cDesc" placeholder="Donation, bundle…">')}${kidSelect('cKid', null)}</div>`,
  });
}

let tendered: Cents = 0;
function cashSheet(): void {
  const total = linesTotal(cart);
  tendered = total;
  openSheet({
    title: 'Cash',
    body: `<div class="big-amount">${fmt(total)}</div><div class="section-foot" style="text-align:center;margin-top:0">How much did they hand you?</div>
      <div class="chips">${tenderSuggestions(total).map((v) => `<button class="chip" data-act="tender" data-v="${v}">${v === total ? 'Exact' : v % 100 === 0 ? '$' + v / 100 : fmt(v)}</button>`).join('')}</div>
      <div class="group">${field('Other', `<input id="tendered" inputmode="none" data-pad="money" autocomplete="off" placeholder="$0.00">`)}</div>
      <div id="change" style="margin-top:14px"></div>
      <div class="btn-row"><button class="btn big" id="completeCash" data-act="completecash">Complete Sale</button></div>`,
  });
  updateChange();
}

function updateChange(): void {
  const total = linesTotal(cart);
  const c = changeDue(total, tendered);
  const typed = !!val('#tendered');
  document.querySelectorAll<HTMLElement>('.chip').forEach((b) => b.classList.toggle('on', !typed && Number(b.dataset.v) === tendered));
  $('#change').innerHTML = c < 0
    ? `<div class="change short"><div class="lbl">Still need</div><div class="amt">${fmt(-c)}</div></div>`
    : `<div class="change ok"><div class="lbl">Change to give back</div><div class="amt">${fmt(c)}</div></div>`;
  $<HTMLButtonElement>('#completeCash').disabled = c < 0;
}

function venmoSheet(): void {
  openSheet({
    title: 'Venmo',
    body: `<div class="big-amount" style="color:var(--venmo)">${fmt(linesTotal(cart))}</div>
      <div class="section-foot" style="text-align:center">Check the payment shows up in Venmo first.</div>
      <div class="btn-row"><button class="btn big venmo" data-act="completevenmo">Payment Received</button></div>`,
  });
}

function recordSale(method: Method, tenderedAmt: Cents | null): void {
  const total = linesTotal(cart);
  S.sales.push({
    id: uid(), ts: now(), device: ME, method, total, tendered: tenderedAmt,
    lines: cart.map(({ itemId, name, price, cost, kidId, qty }) => ({ itemId, name, price, cost, kidId, qty })),
  });
  cart = [];
  closeSheet();
  commit();
  if (method === 'cash' && tenderedAmt != null && tenderedAmt > total) toast(`Sale saved · give back ${fmt(tenderedAmt - total)}`, 4000);
  else toast(`${method === 'cash' ? 'Cash' : 'Venmo'} sale saved · ${fmt(total)}`);
}

let payKid: string | null = null;
function payoutSheet(kidId?: string): void {
  const e = earnings(S);
  payKid = kidId ?? (S.kids.length === 1 ? S.kids[0]!.id : null);
  const inBag = drawer(S).expected;
  const suggest = (id: string | null) => {
    const owed = e.kids.find((k) => k.kid.id === id)?.owed ?? 0;
    return owed > 0 ? Math.min(owed, Math.max(inBag, 0)) : null;
  };
  openSheet({
    title: 'Pay a Kid',
    done: { label: 'Pay', act: 'savepayout' },
    body: `${S.kids.length > 1 ? `<div class="seg" id="kidSeg">${e.kids.map((k) => `<button class="${k.kid.id === payKid ? 'on' : ''}" data-act="pickkid" data-id="${esc(k.kid.id)}">${esc(k.kid.name)}</button>`).join('')}</div>` : ''}
      <div class="group">${field('Amount', moneyInput('pAmt', suggest(payKid)))}${field('Note', '<input id="pNote" placeholder="Optional">')}</div>
      <div class="section-foot" id="payInfo">${payInfo(payKid)}</div>`,
  });
}

function payInfo(id: string | null): string {
  const k = earnings(S).kids.find((x) => x.kid.id === id);
  const bag = `The bag has ${fmt(drawer(S).expected)}.`;
  return k ? `${esc(k.kid.name)} is owed ${fmt(k.owed)}. ${bag}` : `Pick who you're paying. ${bag}`;
}

function adjustSheet(dir: 1 | -1): void {
  openSheet({
    title: dir < 0 ? 'Take Cash Out' : 'Add Cash',
    done: { label: 'Save', act: 'saveadjust', id: String(dir) },
    focus: '#aAmt',
    body: `<div class="group">${field('Amount', moneyInput('aAmt', null))}${field('Note', `<input id="aNote" placeholder="${dir < 0 ? 'Lunch, deposit…' : 'More change…'}">`)}</div>
      ${dir < 0 && S.kids.length ? `<div class="section-foot">Paying a kid? Use "Pay a Kid" instead so it counts toward what they're owed.</div>` : ''}`,
  });
}

function expenseSheet(id?: string): void {
  const x = S.expenses.find((e) => e.id === id);
  openSheet({
    title: x ? 'Edit Expense' : 'Add Expense',
    done: { label: 'Save', act: 'saveexpense', id: id ?? '' },
    focus: x ? undefined : '#eDesc',
    body: `<div class="group">${field('What', `<input id="eDesc" value="${esc(x?.desc ?? '')}" placeholder="Flour, sugar, butter">`)}
      ${field('Amount', moneyInput('eAmt', x ? x.amount : null))}${kidSelect('eKid', x?.kidId ?? null)}</div>
      <div class="section-foot">Expenses are paid back to parents before profit is split.</div>
      ${x ? `<div class="group" style="margin-top:22px"><button class="cell danger" data-act="delexpense" data-id="${esc(x.id)}">Delete Expense</button></div>` : ''}`,
  });
}

function saleSheet(id: string): void {
  const s = S.sales.find((x) => x.id === id);
  if (!s) return;
  openSheet({
    title: `${s.method === 'cash' ? 'Cash' : 'Venmo'} Sale · ${time(s.ts)}`,
    body: `<div class="group">${s.lines.map((l) => `<div class="cell"><span class="grow title">${l.qty > 1 ? `${l.qty}× ` : ''}${esc(l.name)}</span><span class="val money">${fmt(l.price * l.qty)}</span></div>`).join('')}
      <div class="cell total"><span class="grow">Total</span><span class="val money">${fmt(s.total)}</span></div>
      ${s.tendered != null && s.tendered > s.total ? `<div class="cell"><span class="grow muted">Received ${fmt(s.tendered)}</span><span class="val money">Change ${fmt(s.tendered - s.total)}</span></div>` : ''}</div>
      <div class="group" style="margin-top:22px"><button class="cell danger" data-act="delsale" data-id="${esc(s.id)}">Undo Sale</button></div>`,
  });
}

function moveSheet(kind: string, id: string): void {
  const p = kind === "payout" ? S.payouts.find((q) => q.id === id) : undefined;
  const x = p ?? S.adjustments.find((a) => a.id === id);
  if (!x) return;
  const label = p ? `Paid ${kidName(p.kidId)}` : x.amount < 0 ? "Cash Out" : "Cash In";
  openSheet({
    title: label,
    body: `<div class="big-amount">${fmt(Math.abs(x.amount))}</div><div class="section-foot" style="text-align:center">${time(x.ts)}${x.note ? ' · ' + esc(x.note) : ''}</div>
      <div class="group" style="margin-top:22px"><button class="cell danger" data-act="delmove" data-kind="${kind}" data-id="${esc(id)}">Undo</button></div>`,
  });
}

// ---------- export ----------

const fileStamp = () => new Date().toISOString().slice(0, 10);
const slug = () => (S.eventName.value || 'market').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

async function shareFile(text: string, name: string, type: string): Promise<void> {
  const file = new File([text], name, { type });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

function csv(): string {
  const d2 = (c: Cents) => (c / 100).toFixed(2);
  const rows: (string | number)[][] = [['Sale #', 'Date', 'Time', 'Payment', 'Item', 'For', 'Qty', 'Unit price', 'Line total', 'Materials', 'Sale total', 'Cash received', 'Change given']];
  S.sales.forEach((s, i) => {
    const dt = new Date(s.ts);
    for (const l of s.lines) {
      rows.push([i + 1, dt.toLocaleDateString(), dt.toLocaleTimeString(), s.method === 'cash' ? 'Cash' : 'Venmo', l.name, kidName(l.kidId), l.qty,
        d2(l.price), d2(l.price * l.qty), d2(l.cost * l.qty), d2(s.total),
        s.tendered != null ? d2(s.tendered) : '', s.tendered != null ? d2(s.tendered - s.total) : '']);
    }
  });
  return rows.map((r) => r.map((v) => { const s = String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(',')).join('\n');
}

function summaryText(): string {
  const m = salesByMethod(S);
  const e = earnings(S);
  return [
    `${S.eventName.value} · ${new Date().toLocaleDateString()}`,
    `Total sales: ${fmt(m.cash.total + m.venmo.total)} (${plural(m.cash.count + m.venmo.count, 'order')})`,
    `Cash ${fmt(m.cash.total)} · Venmo ${fmt(m.venmo.total)}`,
    '',
    ...itemReport(S).map((r) => `${r.name}: ${r.qty} sold, ${fmt(r.revenue)}`),
    '',
    `Back to parents: ${fmt(e.reimburse)}`,
    `Kids' profit: ${fmt(e.profit)}`,
    ...e.kids.map((k) => `  ${k.kid.name}: earned ${fmt(k.earned)}, paid ${fmt(k.paid)}, owed ${fmt(k.owed)}`),
    '',
    `Cash bag should hold: ${fmt(drawer(S).expected)}`,
  ].join('\n');
}

// ---------- actions ----------

const findCart = (key?: string) => cart.find((l) => l.key === key);

const actions: Record<string, (el: HTMLElement) => void | Promise<void>> = {
  tab: (el) => { tab = el.dataset.tab as Tab; reorder = false; localStorage.setItem(TAB_KEY, tab); render(); scrollTo(0, 0); },
  close: () => closeSheet(),

  add: (el) => {
    const it = S.items.find((i) => i.id === el.dataset.id);
    if (!it) return;
    const l = cart.find((x) => x.itemId === it.id);
    if (l) l.qty++;
    else cart.push({ key: uid(), itemId: it.id, name: it.name, price: it.price, cost: it.cost, kidId: it.kidId, qty: 1 });
    render();
  },
  inc: (el) => { const l = findCart(el.dataset.key); if (l) { l.qty++; render(); } },
  dec: (el) => { const l = findCart(el.dataset.key); if (l) { l.qty--; if (l.qty <= 0) cart = cart.filter((x) => x !== l); render(); } },
  clearcart: () => { cart = []; render(); },
  custom: () => customSheet(),
  addcustom: () => {
    const amt = parseMoney(val('#cAmt'));
    if (amt == null || amt <= 0) return toast('Enter an amount');
    cart.push({ key: uid(), itemId: null, name: val('#cDesc') || 'Custom', price: amt, cost: 0, kidId: val('#cKid') || null, qty: 1 });
    closeSheet();
    render();
  },

  paycash: () => cashSheet(),
  payvenmo: () => venmoSheet(),
  tender: (el) => { $<HTMLInputElement>('#tendered').value = ''; tendered = Number(el.dataset.v); updateChange(); },
  completecash: () => { if (tendered >= linesTotal(cart)) recordSale('cash', tendered); },
  completevenmo: () => recordSale('venmo', null),
  sale: (el) => saleSheet(el.dataset.id!),
  delsale: (el) => {
    const s = S.sales.find((x) => x.id === el.dataset.id);
    if (!s || !confirm(`Undo this ${fmt(s.total)} sale?`)) return;
    S.sales = S.sales.filter((x) => x !== s);
    tomb(s.id);
    closeSheet();
    commit();
    toast('Sale undone');
  },

  editstart: () => openSheet({
    title: 'Starting Cash', done: { label: 'Save', act: 'savestart' }, focus: '#sAmt',
    body: `<div class="group">${field('Amount', moneyInput('sAmt', S.startingCash.value || null))}</div><div class="section-foot">Cash in the bag before the first sale, for making change.</div>`,
  }),
  savestart: () => {
    const v = parseMoney(val('#sAmt') || '0');
    if (v == null || v < 0) return toast('Enter an amount');
    S.startingCash = { value: v, updatedAt: now() };
    closeSheet();
    commit();
  },
  payout: (el) => payoutSheet(el.dataset.kid),
  pickkid: (el) => {
    payKid = el.dataset.id ?? null;
    document.querySelectorAll<HTMLElement>('#kidSeg button').forEach((c) => c.classList.toggle('on', c.dataset.id === payKid));
    const owed = earnings(S).kids.find((k) => k.kid.id === payKid)?.owed ?? 0;
    $<HTMLInputElement>('#pAmt').value = owed > 0 ? plain(Math.min(owed, Math.max(drawer(S).expected, 0))) : '';
    $('#payInfo').innerHTML = payInfo(payKid);
  },
  savepayout: () => {
    if (!payKid) return toast('Pick a kid');
    const amt = parseMoney(val('#pAmt'));
    if (amt == null || amt <= 0) return toast('Enter an amount');
    S.payouts.push({ id: uid(), ts: now(), device: ME, kidId: payKid, amount: amt, note: val('#pNote') });
    closeSheet();
    commit();
    toast(`Paid ${kidName(payKid)} ${fmt(amt)}`);
  },
  adjust: (el) => adjustSheet(Number(el.dataset.dir) < 0 ? -1 : 1),
  saveadjust: (el) => {
    const amt = parseMoney(val('#aAmt'));
    if (amt == null || amt <= 0) return toast('Enter an amount');
    S.adjustments.push({ id: uid(), ts: now(), device: ME, amount: amt * Number(el.dataset.id), note: val('#aNote') });
    closeSheet();
    commit();
  },
  move: (el) => moveSheet(el.dataset.kind!, el.dataset.id!),
  delmove: (el) => {
    if (!confirm('Undo this?')) return;
    const id = el.dataset.id!;
    if (el.dataset.kind === 'payout') S.payouts = S.payouts.filter((p) => p.id !== id);
    else S.adjustments = S.adjustments.filter((a) => a.id !== id);
    tomb(id);
    closeSheet();
    commit();
  },
  clearcount: () => { S.count = { bills: {}, coins: 0 }; commit(); },

  addexpense: () => expenseSheet(),
  editexpense: (el) => expenseSheet(el.dataset.id),
  saveexpense: (el) => {
    const amt = parseMoney(val('#eAmt'));
    if (amt == null || amt <= 0) return toast('Enter an amount');
    const data = { desc: val('#eDesc') || 'Expense', amount: amt, kidId: val('#eKid') || null, updatedAt: now() };
    const x = S.expenses.find((e) => e.id === el.dataset.id);
    if (x) Object.assign(x, data);
    else S.expenses.push({ id: uid(), ts: now(), device: ME, ...data });
    closeSheet();
    commit();
  },
  delexpense: (el) => {
    if (!confirm('Delete this expense?')) return;
    S.expenses = S.expenses.filter((e) => e.id !== el.dataset.id);
    tomb(el.dataset.id!);
    closeSheet();
    commit();
  },

  additem: () => itemSheet(),
  edititem: (el) => itemSheet(el.dataset.id),
  saveitem: (el) => saveItem(el.dataset.id ?? ''),
  delitem: (el) => {
    const it = S.items.find((i) => i.id === el.dataset.id);
    if (!it || !confirm(`Delete "${it.name}"? Past sales stay in the report.`)) return;
    S.items = S.items.filter((i) => i !== it);
    tomb(it.id);
    closeSheet();
    commit();
  },
  reorder: () => { reorder = !reorder; render(); },
  moveitem: (el) => {
    const i = S.items.findIndex((x) => x.id === el.dataset.id);
    const j = i + Number(el.dataset.dir);
    if (i < 0 || j < 0 || j >= S.items.length) return;
    [S.items[i], S.items[j]] = [S.items[j]!, S.items[i]!];
    S.items[i]!.updatedAt = S.items[j]!.updatedAt = now();
    commit();
  },

  addkid: () => kidSheet(),
  editkid: (el) => kidSheet(el.dataset.id),
  savekid: (el) => {
    const name = val('#kName');
    if (!name) return toast('Enter a name');
    const k = S.kids.find((x) => x.id === el.dataset.id);
    if (k) Object.assign(k, { name, updatedAt: now() });
    else S.kids.push({ id: uid(), name, updatedAt: now() });
    closeSheet();
    commit();
  },
  delkid: (el) => {
    const id = el.dataset.id!;
    if (S.payouts.some((p) => p.kidId === id)) return toast('Undo their payouts first', 3000);
    if (!confirm('Remove this kid? Their items and expenses become shared.')) return;
    S.kids = S.kids.filter((k) => k.id !== id);
    tomb(id);
    for (const x of [...S.items, ...S.expenses]) if (x.kidId === id) Object.assign(x, { kidId: null, updatedAt: now() });
    closeSheet();
    commit();
  },

  exportcsv: () => shareFile(csv(), `${slug()}-sales-${fileStamp()}.csv`, 'text/csv'),
  sharesummary: async () => {
    const text = summaryText();
    if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(text); toast('Summary copied'); } catch { alert(text); }
  },
  backup: () => shareFile(JSON.stringify(S, null, 2), `${slug()}-backup-${fileStamp()}.json`, 'application/json'),
  restore: () => $<HTMLInputElement>('#fileIn').click(),
  newevent: () => {
    if (!confirm('Start a new event? This clears sales, payouts, expenses and cash moves. Items and kids are kept.')) return;
    S = { ...S, eventId: newEventId(), eventStartedAt: now(), sales: [], payouts: [], expenses: [], adjustments: [], startingCash: { value: 0, updatedAt: now() }, count: { bills: {}, coins: 0 } };
    cart = [];
    commit();
    toast('Ready for a new event');
  },
  eraseall: () => {
    if (!confirm('Erase everything, including items and kids?')) return;
    S = defaultState();
    cart = [];
    commit();
  },
};

document.addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
  if (!el || (el as HTMLButtonElement).disabled) return;
  actions[el.dataset.act!]?.(el);
});

// Live-updating inputs (no full re-render while typing).
document.addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.id === 'tendered') {
    tendered = parseMoney(el.value) ?? linesTotal(cart);
    updateChange();
  } else if (el.dataset.den) {
    if (el.dataset.den === 'coins') S.count.coins = Math.max(0, parseMoney(el.value) ?? 0);
    else S.count.bills[el.dataset.den] = Math.max(0, parseInt(el.value, 10) || 0);
    save(S);
    const counted = countTotal(S.count);
    $('#counted').textContent = fmt(counted);
    $('#countStatus').innerHTML = countStatus(counted, drawer(S).expected);
  }
});

document.addEventListener('change', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.dataset.field === 'eventName') {
    S.eventName = { value: el.value.trim() || defaultState().eventName.value, updatedAt: now() };
    commit();
  } else if (el.dataset.field === 'startingCash') {
    const v = parseMoney(el.value || '0');
    if (v == null || v < 0) { toast('Enter a valid amount'); el.value = S.startingCash.value ? plain(S.startingCash.value) : ''; return; }
    S.startingCash = { value: v, updatedAt: now() };
    commit();
  } else if (el.id === 'fileIn' && el.files?.[0]) {
    el.files[0].text().then((txt) => {
      try {
        const data = JSON.parse(txt);
        if (!Array.isArray(data.items) || !Array.isArray(data.sales)) throw new Error("That isn't a register backup.");
        if (!confirm(`Restore a backup with ${plural(data.items.length, 'item')} and ${plural(data.sales.length, 'sale')}? This replaces everything on this phone.`)) return;
        S = normalize(data, ME);
        cart = [];
        commit();
        toast('Backup restored');
      } catch (err) {
        alert(`Couldn't restore: ${(err as Error).message}`);
      } finally {
        el.value = '';
      }
    });
  }
});

// Enter submits the open sheet.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || !sheetEl) return;
  const primary = sheetEl.querySelector<HTMLButtonElement>('.sheet-head .done') ?? sheetEl.querySelector<HTMLButtonElement>('.btn-row .btn');
  if (primary && !primary.disabled) { e.preventDefault(); primary.click(); }
});

// Keep the screen on while the register is open (re-acquired when the app comes back to the front).
let wakeLock: { released: boolean } | null = null;
async function keepAwake(): Promise<void> {
  if (document.visibilityState !== 'visible' || (wakeLock && !wakeLock.released)) return;
  try { wakeLock = await (navigator as any).wakeLock?.request('screen'); } catch { /* not supported or not allowed yet */ }
}
document.addEventListener('visibilitychange', keepAwake);
initKeypad();
document.addEventListener('pointerdown', keepAwake, { passive: true });
keepAwake();

addEventListener('scroll', () => $('header.top').classList.toggle('scrolled', scrollY > 4), { passive: true });

// Ask the browser not to evict our storage, and enable offline use.
navigator.storage?.persist?.().catch(() => {});
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
    // Check for a new version whenever the app comes back to the front.
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
  }).catch(() => {});
  // A new version took over: reload into it, but never in the middle of a sale or an open sheet.
  let reloading = false;
  const reloadWhenIdle = () => {
    if (reloading) return;
    if (cart.length || sheetEl) { setTimeout(reloadWhenIdle, 2000); return; }
    reloading = true;
    location.reload();
  };
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) reloadWhenIdle(); });
}

render();
