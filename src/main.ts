import type { Cents, Item, Kid, Method, SaleLine, State } from './model.ts';
import { defaultState } from './model.ts';
import { load, normalize, save, uid } from './store.ts';
import { esc, fmt, parseMoney, plain } from './money.ts';
import { BILLS, changeDue, countTotal, drawer, earnings, itemReport, linesTotal, salesByMethod, tenderSuggestions } from './calc.ts';

type Tab = 'sell' | 'drawer' | 'earn' | 'report' | 'setup';
interface CartLine extends SaleLine { key: string }

const TAB_KEY = 'makers-market-register-tab';
let S: State = load();
let tab: Tab = (localStorage.getItem(TAB_KEY) as Tab) || 'sell';
let cart: CartLine[] = [];

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T;
const val = (sel: string) => ($<HTMLInputElement>(sel)?.value ?? '').trim();

function commit(): void {
  save(S);
  render();
}

// ---------- helpers ----------

const kidName = (id: string | null) => (id && S.kids.find((k) => k.id === id)?.name) || 'Shared';
const time = (ts: number) => new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

function kidSelect(id: string, selected: string | null): string {
  if (!S.kids.length) return '';
  return `<label class="field"><span>Whose is it?</span><select id="${id}">
    <option value="">Shared: split evenly between all kids</option>
    ${S.kids.map((k) => `<option value="${esc(k.id)}" ${k.id === selected ? 'selected' : ''}>${esc(k.name)} only</option>`).join('')}
  </select></label>`;
}

function moneyField(id: string, label: string, value: Cents | null, placeholder = '0.00'): string {
  return `<label class="field"><span>${label}</span><input id="${id}" inputmode="decimal" autocomplete="off" placeholder="${placeholder}" value="${value == null ? '' : plain(value)}"></label>`;
}

function toast(msg: string, ms = 2600): void {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout((toast as any).t);
  (toast as any).t = setTimeout(() => t.classList.remove('show'), ms);
}

function openModal(html: string, focus?: string): void {
  $('#sheet').innerHTML = html;
  $('#modal').hidden = false;
  if (focus) setTimeout(() => $<HTMLInputElement>(focus)?.focus(), 50);
}
function closeModal(): void {
  $('#modal').hidden = true;
  $('#sheet').innerHTML = '';
}

// ---------- render ----------

function render(): void {
  $('#title').textContent = S.eventName || 'Makers Market';
  document.querySelectorAll<HTMLElement>('nav#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  document.body.classList.toggle('selling', tab === 'sell');
  const views: Record<Tab, () => string> = { sell: viewSell, drawer: viewDrawer, earn: viewEarn, report: viewReport, setup: viewSetup };
  $('#view').innerHTML = views[tab]();
  renderCheckout();
}

function cartQty(itemId: string): number {
  return cart.filter((l) => l.itemId === itemId).reduce((a, l) => a + l.qty, 0);
}

function viewSell(): string {
  const items = S.items.filter((i) => !i.hidden);
  let h = '';
  if (!S.items.length) {
    h += `<div class="card empty">No items yet.<br><button class="btn block" data-act="tab" data-tab="setup">Add items in Setup</button></div>`;
  }
  h += '<div class="grid">';
  for (const it of items) {
    const q = cartQty(it.id);
    h += `<button class="item${q ? ' in' : ''}" data-act="add" data-id="${esc(it.id)}">
      <span class="nm">${esc(it.name)}</span>
      ${S.kids.length && it.kidId ? `<span class="who">${esc(kidName(it.kidId))}</span>` : ''}
      <span class="pr num">${fmt(it.price)}</span>${q ? `<span class="badge">${q}</span>` : ''}</button>`;
  }
  h += `<button class="item custom" data-act="custom"><span class="nm">Custom amount</span><span class="pr">＋</span></button></div>`;

  if (cart.length) {
    h += `<div class="card"><div class="row head"><b class="grow">Current order</b><button class="link red" data-act="clearcart">Clear</button></div>`;
    for (const l of cart) {
      h += `<div class="row"><div class="grow"><div>${esc(l.name)}</div><div class="sub num">${fmt(l.price)} each</div></div>
        <button class="mini" data-act="dec" data-key="${l.key}" aria-label="One less">−</button>
        <span class="qty">${l.qty}</span>
        <button class="mini" data-act="inc" data-key="${l.key}" aria-label="One more">+</button>
        <b class="num" style="min-width:68px;text-align:right">${fmt(l.price * l.qty)}</b></div>`;
    }
    h += '</div>';
  } else if (S.items.length) {
    h += `<p class="sub" style="text-align:center">Tap items to start an order.</p>`;
  }
  return h;
}

function renderCheckout(): void {
  const el = $('#checkout');
  if (tab !== 'sell') { el.hidden = true; return; }
  el.hidden = false;
  const n = cart.reduce((a, l) => a + l.qty, 0);
  const dis = n ? '' : 'disabled';
  el.innerHTML = `<div class="tot"><span class="sub">${n} item${n === 1 ? '' : 's'}</span><b class="num">${fmt(linesTotal(cart))}</b></div>
    <div class="btns"><button class="btn" data-act="paycash" ${dis}>💵 Cash</button><button class="btn venmo" data-act="payvenmo" ${dis}>Venmo</button></div>`;
}

function viewDrawer(): string {
  const d = drawer(S);
  const m = salesByMethod(S);
  const counted = countTotal(S.count);
  let h = `<div class="stats"><div class="stat hero"><div class="l">Should be in the cash bag</div><div class="v num">${fmt(d.expected)}</div></div></div>
  <div class="card">
    <div class="row"><span class="grow">Starting cash <button class="link" data-act="editstart">edit</button></span><span class="num">${fmt(d.startingCash)}</span></div>
    <div class="row"><span class="grow">+ Cash sales (${m.cash.count})</span><span class="num">${fmt(d.cashSales)}</span></div>
    <div class="row"><span class="grow">− Paid out to kids</span><span class="num">${fmt(-d.payouts)}</span></div>
    <div class="row"><span class="grow">± Other cash in/out</span><span class="num">${fmt(d.adjustments)}</span></div>
    <div class="row total-row"><span class="grow">Expected in bag</span><span class="num">${fmt(d.expected)}</span></div>
    <p class="sub">Venmo: ${fmt(m.venmo.total)} (${m.venmo.count} sale${m.venmo.count === 1 ? '' : 's'}). Goes to your Venmo account, not the bag.</p>
    <div class="btns">${S.kids.length ? `<button class="btn" data-act="payout">🧒 Pay a kid</button>` : ''}
      <button class="btn ghost" data-act="adjust" data-dir="-1">Take cash out</button>
      <button class="btn ghost" data-act="adjust" data-dir="1">Add cash</button></div>
  </div>`;

  const moves = [
    ...S.payouts.map((p) => ({ ts: p.ts, id: p.id, kind: 'payout' as const, amount: -p.amount, label: `Paid ${kidName(p.kidId)}${p.note ? ' · ' + p.note : ''}` })),
    ...S.adjustments.map((a) => ({ ts: a.ts, id: a.id, kind: 'adj' as const, amount: a.amount, label: a.note || (a.amount < 0 ? 'Cash out' : 'Cash in') })),
  ].sort((a, b) => b.ts - a.ts);
  if (moves.length) {
    h += `<div class="card"><h2>Cash moved in/out</h2>${moves.map((x) => `<div class="row"><div class="grow"><div>${esc(x.label)}</div><div class="sub">${time(x.ts)}</div></div>
      <span class="num">${fmt(x.amount)}</span><button class="link red" data-act="${x.kind === 'payout' ? 'delpayout' : 'deladj'}" data-id="${esc(x.id)}">Undo</button></div>`).join('')}</div>`;
  }

  h += `<div class="card"><h2>Count the bag</h2><p class="sub" style="margin-top:-6px">Enter how many of each bill you have. The app checks it against the expected amount.</p>
    <div class="denoms">${BILLS.map((b) => `<div class="denom"><label for="den${b.key}">${b.label}</label>
      <input id="den${b.key}" data-den="${b.key}" inputmode="numeric" pattern="[0-9]*" placeholder="0" value="${S.count.bills[b.key] || ''}"></div>`).join('')}
      <div class="denom"><label for="coins">Coins</label><input id="coins" data-den="coins" inputmode="decimal" placeholder="$0.00" value="${S.count.coins ? plain(S.count.coins) : ''}"></div>
    </div>
    <div class="row total-row" style="margin-top:12px"><span class="grow">Counted</span><span class="num" id="counted">${fmt(counted)}</span></div>
    <div id="countStatus">${countStatus(counted, d.expected)}</div>
    <button class="link" data-act="clearcount">Clear count</button></div>`;
  return h;
}

function countStatus(counted: Cents, expected: Cents): string {
  if (!counted) return '';
  const diff = counted - expected;
  if (diff === 0) return `<div class="status ok">✓ Bag matches exactly</div>`;
  if (diff > 0) return `<div class="status over">Over by ${fmt(diff)}</div>`;
  return `<div class="status short">Short by ${fmt(-diff)}</div>`;
}

function viewEarn(): string {
  const e = earnings(S);
  let h = `<div class="stats">
    <div class="stat hero"><div class="l">Kids' profit (sales − costs)</div><div class="v num">${fmt(e.profit)}</div></div>
    <div class="stat"><div class="l">Total sales</div><div class="v num">${fmt(e.revenue)}</div></div>
    <div class="stat"><div class="l">Owed back to parents</div><div class="v num">${fmt(e.reimburse)}</div></div>
  </div>`;

  if (!S.kids.length) {
    h += `<div class="card empty">Add your kids in Setup to split earnings and track payouts.<br><button class="btn block" data-act="tab" data-tab="setup">Go to Setup</button></div>`;
  } else {
    h += `<div class="card"><h2>Each kid</h2>`;
    for (const k of e.kids) {
      h += `<div class="row"><div class="grow"><div><b>${esc(k.kid.name)}</b></div>
        <div class="sub num">Earned ${fmt(k.earned)} · Paid ${fmt(k.paid)}</div>
        <div class="sub num">${k.direct ? `Own items ${fmt(k.direct)} + ` : ''}shared ${fmt(k.share)}</div></div>
        <div style="text-align:right"><div class="sub">Still owed</div><b class="num" style="font-size:20px">${fmt(k.owed)}</b></div>
        <button class="btn" style="min-height:40px;padding:8px 12px" data-act="payout" data-kid="${esc(k.kid.id)}">Pay</button></div>`;
    }
    h += `<p class="sub">Shared profit of ${fmt(e.pool)} is split evenly between ${S.kids.length} kid${S.kids.length === 1 ? '' : 's'}. Profit from items marked for one child goes only to that child.</p></div>`;
  }

  h += `<div class="card"><h2>Paying parents back</h2>
    <div class="row"><span class="grow">Materials (per-item cost × sold)</span><span class="num">${fmt(e.materials)}</span></div>
    <div class="row"><span class="grow">Expenses</span><span class="num">${fmt(e.expenses)}</span></div>
    <div class="row total-row"><span class="grow">Total owed to parents</span><span class="num">${fmt(e.reimburse)}</span></div>
    ${S.expenses.map((x) => `<div class="row"><div class="grow"><div>${esc(x.desc || 'Expense')}</div><div class="sub">${esc(kidName(x.kidId))}</div></div>
      <span class="num">${fmt(x.amount)}</span><button class="link" data-act="editexpense" data-id="${esc(x.id)}">Edit</button></div>`).join('')}
    <button class="btn ghost block" data-act="addexpense">+ Add expense</button></div>`;

  h += `<div class="card"><p class="sub" style="margin:0">Total sales ${fmt(e.revenue)} = parents ${fmt(e.reimburse)} + kids ${fmt(e.profit)}.
    Kids have been paid ${fmt(e.paid)} in cash so far.</p></div>`;
  return h;
}

function viewReport(): string {
  const m = salesByMethod(S);
  const total = m.cash.total + m.venmo.total;
  const rows = itemReport(S);
  let h = `<div class="stats">
    <div class="stat hero"><div class="l">Total sales · ${m.cash.count + m.venmo.count} orders</div><div class="v num">${fmt(total)}</div></div>
    <div class="stat"><div class="l">💵 Cash · ${m.cash.count}</div><div class="v num">${fmt(m.cash.total)}</div></div>
    <div class="stat"><div class="l">Venmo · ${m.venmo.count}</div><div class="v num">${fmt(m.venmo.total)}</div></div>
  </div>`;
  h += `<div class="card"><h2>By item</h2>${rows.length ? rows.map((r) => `<div class="row"><span class="grow">${esc(r.name)}</span><span class="sub">×${r.qty}</span><b class="num">${fmt(r.revenue)}</b></div>`).join('') : '<p class="sub">No sales yet.</p>'}</div>`;
  h += `<div class="btns" style="margin-bottom:12px"><button class="btn ghost" data-act="sharesummary">Share summary</button><button class="btn ghost" data-act="exportcsv">Export CSV</button></div>`;
  if (S.sales.length) {
    h += `<div class="card"><h2>All sales</h2>${[...S.sales].reverse().map((s) => `<div class="row"><div class="grow">
      <div>${esc(s.lines.map((l) => (l.qty > 1 ? `${l.qty}× ` : '') + l.name).join(', '))}</div>
      <div class="sub">${time(s.ts)} <span class="pill ${s.method === 'venmo' ? 'venmo' : ''}">${s.method === 'cash' ? 'Cash' : 'Venmo'}</span></div></div>
      <b class="num">${fmt(s.total)}</b><button class="link red" data-act="delsale" data-id="${esc(s.id)}">Undo</button></div>`).join('')}</div>`;
  }
  return h;
}

function viewSetup(): string {
  const standalone = (navigator as any).standalone || matchMedia('(display-mode: standalone)').matches;
  let h = '';
  if (!standalone && /iPhone|iPad/.test(navigator.userAgent)) {
    h += `<div class="note"><b>Install it first:</b> tap Share → <b>Add to Home Screen</b>, then open it from the home screen and set up your items there. On iPhone the home screen app keeps its own data, separate from Safari, and it works offline.</div>`;
  }
  h += `<div class="card"><h2>Event</h2>
    <label class="field"><span>Event name</span><input data-field="eventName" value="${esc(S.eventName)}"></label>
    <label class="field"><span>Starting cash in the bag (for making change)</span><input data-field="startingCash" inputmode="decimal" placeholder="0.00" value="${S.startingCash ? plain(S.startingCash) : ''}"></label></div>`;

  h += `<div class="card"><h2>Items for sale</h2>`;
  S.items.forEach((it, i) => {
    const tags = [
      it.cost ? `cost ${fmt(it.cost)}` : '',
      S.kids.length ? kidName(it.kidId) : '',
    ].filter(Boolean).join(' · ');
    h += `<div class="row"><div class="grow"><div>${esc(it.name)} ${it.hidden ? '<span class="pill gray">hidden</span>' : ''}</div>
      <div class="sub num">${fmt(it.price)}${tags ? ' · ' + esc(tags) : ''}</div></div>
      <button class="mini" data-act="moveitem" data-id="${esc(it.id)}" data-dir="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button>
      <button class="mini" data-act="moveitem" data-id="${esc(it.id)}" data-dir="1" ${i === S.items.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button>
      <button class="link" data-act="edititem" data-id="${esc(it.id)}">Edit</button></div>`;
  });
  h += `<button class="btn block" data-act="additem">+ Add item</button></div>`;

  h += `<div class="card"><h2>Kids</h2><p class="sub" style="margin-top:-6px">Profit is split evenly between everyone listed here, except items or expenses marked for one child.</p>
    ${S.kids.map((k) => `<div class="row"><span class="grow">${esc(k.name)}</span><button class="link" data-act="editkid" data-id="${esc(k.id)}">Edit</button></div>`).join('')}
    <button class="btn ghost block" data-act="addkid">+ Add kid</button></div>`;

  h += `<div class="card"><h2>Data</h2><p class="sub" style="margin-top:-6px">Everything is saved on this phone only. Make a backup before resetting.</p>
    <div class="btns"><button class="btn ghost" data-act="backup">Backup</button><button class="btn ghost" data-act="restore">Restore</button></div>
    <button class="btn danger block" data-act="newevent">Start new event (clear sales, keep items)</button>
    <button class="btn danger block" data-act="eraseall">Erase everything</button></div>`;
  return h;
}

// ---------- modals ----------

function itemModal(id?: string): void {
  const it = S.items.find((i) => i.id === id);
  openModal(`<h2>${it ? 'Edit item' : 'New item'}</h2>
    <label class="field"><span>Name</span><input id="iName" value="${esc(it?.name ?? '')}" placeholder="e.g. Sourdough loaf"></label>
    ${moneyField('iPrice', 'Price', it ? it.price : null)}
    ${moneyField('iCost', 'Materials cost per item (optional, paid back to parents)', it?.cost || null)}
    ${kidSelect('iKid', it?.kidId ?? null)}
    <label class="check"><input type="checkbox" id="iShow" ${it?.hidden ? '' : 'checked'}> Show on sell screen</label>
    <div class="btns">${it ? `<button class="btn danger" data-act="delitem" data-id="${esc(it.id)}">Delete</button>` : ''}
      <button class="btn ghost" data-act="close">Cancel</button><button class="btn" data-act="saveitem" data-id="${esc(id ?? '')}">Save</button></div>`, it ? undefined : '#iName');
}

function saveItem(id: string): void {
  const name = val('#iName');
  const price = parseMoney(val('#iPrice'));
  const cost = val('#iCost') ? parseMoney(val('#iCost')) : 0;
  if (!name) return toast('Enter a name');
  if (price == null || price < 0) return toast('Enter a valid price');
  if (cost == null || cost < 0) return toast('Enter a valid materials cost');
  const data = { name, price, cost, kidId: val('#iKid') || null, hidden: !$<HTMLInputElement>('#iShow').checked };
  const existing = S.items.find((i) => i.id === id);
  if (existing) Object.assign(existing, data);
  else S.items.push({ id: uid(), ...data } satisfies Item);
  closeModal();
  commit();
}

function kidModal(id?: string): void {
  const k = S.kids.find((x) => x.id === id);
  openModal(`<h2>${k ? 'Edit kid' : 'Add kid'}</h2>
    <label class="field"><span>Name</span><input id="kName" value="${esc(k?.name ?? '')}"></label>
    <div class="btns">${k ? `<button class="btn danger" data-act="delkid" data-id="${esc(k.id)}">Remove</button>` : ''}
    <button class="btn ghost" data-act="close">Cancel</button><button class="btn" data-act="savekid" data-id="${esc(id ?? '')}">Save</button></div>`, '#kName');
}

function customModal(): void {
  openModal(`<h2>Custom amount</h2>
    ${moneyField('cAmt', 'Amount', null)}
    <label class="field"><span>Description</span><input id="cDesc" placeholder="e.g. Donation, discount bundle"></label>
    ${kidSelect('cKid', null)}
    <div class="btns"><button class="btn ghost" data-act="close">Cancel</button><button class="btn" data-act="addcustom">Add to order</button></div>`, '#cAmt');
}

let tendered: Cents = 0;
function cashModal(): void {
  const total = linesTotal(cart);
  tendered = total;
  openModal(`<h2>Cash payment</h2><div class="big num">${fmt(total)}</div>
    <p class="sub" style="margin-bottom:0">How much did they hand you?</p>
    <div class="chips">${tenderSuggestions(total).map((v) => `<button class="chip" data-act="tender" data-v="${v}">${v === total ? 'Exact' : fmt(v)}</button>`).join('')}</div>
    <label class="field"><input id="tendered" inputmode="decimal" placeholder="Other amount"></label>
    <div id="change"></div>
    <div class="btns"><button class="btn ghost" data-act="close">Cancel</button><button class="btn" id="completeCash" data-act="completecash">Complete sale</button></div>`);
  updateChange();
}

function updateChange(): void {
  const total = linesTotal(cart);
  const c = changeDue(total, tendered);
  document.querySelectorAll<HTMLElement>('.chip').forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === tendered && !val('#tendered')));
  $('#change').innerHTML = c < 0
    ? `<div class="change status short">Still need ${fmt(-c)}</div>`
    : `<div class="change status ok">Give back: <span class="num" style="font-size:30px">${fmt(c)}</span></div>`;
  $<HTMLButtonElement>('#completeCash').disabled = c < 0;
}

function venmoModal(): void {
  openModal(`<h2>Venmo payment</h2><div class="big num">${fmt(linesTotal(cart))}</div>
    <p class="sub" style="text-align:center">Check that the payment came through in Venmo before completing.</p>
    <div class="btns"><button class="btn ghost" data-act="close">Cancel</button><button class="btn venmo" data-act="completevenmo">Payment received</button></div>`);
}

function recordSale(method: Method, tenderedAmt: Cents | null): void {
  const total = linesTotal(cart);
  S.sales.push({
    id: uid(), ts: Date.now(), method, total, tendered: tenderedAmt,
    lines: cart.map(({ itemId, name, price, cost, kidId, qty }) => ({ itemId, name, price, cost, kidId, qty })),
  });
  cart = [];
  closeModal();
  commit();
  if (method === 'cash' && tenderedAmt != null && tenderedAmt > total) toast(`Sale saved. Give back ${fmt(tenderedAmt - total)}`, 4000);
  else toast(`${method === 'cash' ? 'Cash' : 'Venmo'} sale saved: ${fmt(total)}`);
}

let payKid: string | null = null;
function payoutModal(kidId?: string): void {
  const e = earnings(S);
  payKid = kidId ?? (S.kids.length === 1 ? S.kids[0]!.id : null);
  const owed = (id: string | null) => e.kids.find((k) => k.kid.id === id)?.owed ?? 0;
  const inBag = drawer(S).expected;
  openModal(`<h2>Pay a kid from the cash bag</h2>
    <div class="chips" id="kidChips">${e.kids.map((k) => `<button class="chip ${k.kid.id === payKid ? 'on' : ''}" data-act="pickkid" data-id="${esc(k.kid.id)}">${esc(k.kid.name)} · owed ${fmt(k.owed)}</button>`).join('')}</div>
    ${moneyField('pAmt', 'Amount handed over', payKid && owed(payKid) > 0 ? Math.min(owed(payKid), Math.max(inBag, 0)) : null)}
    <label class="field"><span>Note (optional)</span><input id="pNote" placeholder="e.g. lunch, toy booth"></label>
    <p class="sub">Cash bag has ${fmt(inBag)}. A kid can be paid more than they've earned so far (it shows as a negative balance).</p>
    <div class="btns"><button class="btn ghost" data-act="close">Cancel</button><button class="btn" data-act="savepayout">Record payout</button></div>`);
}

function adjustModal(dir: 1 | -1): void {
  openModal(`<h2>${dir < 0 ? 'Take cash out of the bag' : 'Add cash to the bag'}</h2>
    ${moneyField('aAmt', 'Amount', null)}
    <label class="field"><span>Note</span><input id="aNote" placeholder="${dir < 0 ? 'e.g. lunch, deposit' : 'e.g. more change'}"></label>
    <p class="sub">${dir < 0 ? 'To pay a child their earnings, use "Pay a kid" so it counts toward what they’re owed.' : ''}</p>
    <div class="btns"><button class="btn ghost" data-act="close">Cancel</button><button class="btn" data-act="saveadjust" data-dir="${dir}">Save</button></div>`, '#aAmt');
}

function expenseModal(id?: string): void {
  const x = S.expenses.find((e) => e.id === id);
  openModal(`<h2>${x ? 'Edit expense' : 'Add expense'}</h2>
    <label class="field"><span>What was it?</span><input id="eDesc" value="${esc(x?.desc ?? '')}" placeholder="e.g. Flour, sugar, butter"></label>
    ${moneyField('eAmt', 'Amount (paid back to parents)', x ? x.amount : null)}
    ${kidSelect('eKid', x?.kidId ?? null)}
    <div class="btns">${x ? `<button class="btn danger" data-act="delexpense" data-id="${esc(x.id)}">Delete</button>` : ''}
    <button class="btn ghost" data-act="close">Cancel</button><button class="btn" data-act="saveexpense" data-id="${esc(id ?? '')}">Save</button></div>`, x ? undefined : '#eDesc');
}

// ---------- export ----------

const fileStamp = () => new Date().toISOString().slice(0, 10);
const slug = () => (S.eventName || 'market').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

async function shareFile(text: string, name: string, type: string): Promise<void> {
  const file = new File([text], name, { type });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; }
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
  const d = drawer(S);
  const lines = [
    `${S.eventName}: ${new Date().toLocaleDateString()}`,
    `Total sales: ${fmt(m.cash.total + m.venmo.total)} (${m.cash.count + m.venmo.count} orders)`,
    `  Cash ${fmt(m.cash.total)} · Venmo ${fmt(m.venmo.total)}`,
    '',
    ...itemReport(S).map((r) => `${r.name}: ${r.qty} sold, ${fmt(r.revenue)}`),
    '',
    `Owed to parents (materials + expenses): ${fmt(e.reimburse)}`,
    `Kids' profit: ${fmt(e.profit)}`,
    ...e.kids.map((k) => `  ${k.kid.name}: earned ${fmt(k.earned)}, paid ${fmt(k.paid)}, still owed ${fmt(k.owed)}`),
    '',
    `Cash bag should hold: ${fmt(d.expected)}`,
  ];
  return lines.join('\n');
}

// ---------- actions ----------

function findCart(key?: string) { return cart.find((l) => l.key === key); }

const actions: Record<string, (el: HTMLElement) => void | Promise<void>> = {
  tab: (el) => { tab = el.dataset.tab as Tab; localStorage.setItem(TAB_KEY, tab); render(); scrollTo(0, 0); },
  close: () => closeModal(),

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
  custom: () => customModal(),
  addcustom: () => {
    const amt = parseMoney(val('#cAmt'));
    if (amt == null || amt <= 0) return toast('Enter an amount');
    cart.push({ key: uid(), itemId: null, name: val('#cDesc') || 'Custom', price: amt, cost: 0, kidId: val('#cKid') || null, qty: 1 });
    closeModal();
    render();
  },

  paycash: () => cashModal(),
  payvenmo: () => venmoModal(),
  tender: (el) => { $<HTMLInputElement>('#tendered').value = ''; tendered = Number(el.dataset.v); updateChange(); },
  completecash: () => { if (tendered >= linesTotal(cart)) recordSale('cash', tendered); },
  completevenmo: () => recordSale('venmo', null),
  delsale: (el) => {
    const s = S.sales.find((x) => x.id === el.dataset.id);
    if (s && confirm(`Undo this ${s.method} sale of ${fmt(s.total)}?`)) { S.sales = S.sales.filter((x) => x !== s); commit(); toast('Sale removed'); }
  },

  editstart: () => openModal(`<h2>Starting cash</h2>${moneyField('sAmt', 'Cash in the bag before the first sale', S.startingCash || null)}
    <div class="btns"><button class="btn ghost" data-act="close">Cancel</button><button class="btn" data-act="savestart">Save</button></div>`, '#sAmt'),
  savestart: () => { const v = parseMoney(val('#sAmt') || '0'); if (v == null || v < 0) return toast('Enter an amount'); S.startingCash = v; closeModal(); commit(); },
  payout: (el) => payoutModal(el.dataset.kid),
  pickkid: (el) => {
    payKid = el.dataset.id ?? null;
    document.querySelectorAll<HTMLElement>('#kidChips .chip').forEach((c) => c.classList.toggle('on', c.dataset.id === payKid));
    const owed = earnings(S).kids.find((k) => k.kid.id === payKid)?.owed ?? 0;
    const inp = $<HTMLInputElement>('#pAmt');
    inp.value = owed > 0 ? plain(Math.min(owed, Math.max(drawer(S).expected, 0))) : '';
  },
  savepayout: () => {
    if (!payKid) return toast('Pick a kid');
    const amt = parseMoney(val('#pAmt'));
    if (amt == null || amt <= 0) return toast('Enter an amount');
    S.payouts.push({ id: uid(), ts: Date.now(), kidId: payKid, amount: amt, note: val('#pNote') });
    closeModal();
    commit();
    toast(`Paid ${kidName(payKid)} ${fmt(amt)} from the bag`);
  },
  delpayout: (el) => { if (confirm('Undo this payout?')) { S.payouts = S.payouts.filter((p) => p.id !== el.dataset.id); commit(); } },
  adjust: (el) => adjustModal(Number(el.dataset.dir) < 0 ? -1 : 1),
  saveadjust: (el) => {
    const amt = parseMoney(val('#aAmt'));
    if (amt == null || amt <= 0) return toast('Enter an amount');
    S.adjustments.push({ id: uid(), ts: Date.now(), amount: amt * Number(el.dataset.dir), note: val('#aNote') });
    closeModal();
    commit();
  },
  deladj: (el) => { if (confirm('Undo this cash in/out?')) { S.adjustments = S.adjustments.filter((a) => a.id !== el.dataset.id); commit(); } },
  clearcount: () => { S.count = { bills: {}, coins: 0 }; commit(); },

  addexpense: () => expenseModal(),
  editexpense: (el) => expenseModal(el.dataset.id),
  saveexpense: (el) => {
    const amt = parseMoney(val('#eAmt'));
    if (amt == null || amt <= 0) return toast('Enter an amount');
    const data = { desc: val('#eDesc') || 'Expense', amount: amt, kidId: val('#eKid') || null };
    const x = S.expenses.find((e) => e.id === el.dataset.id);
    if (x) Object.assign(x, data);
    else S.expenses.push({ id: uid(), ts: Date.now(), ...data });
    closeModal();
    commit();
  },
  delexpense: (el) => { if (confirm('Delete this expense?')) { S.expenses = S.expenses.filter((e) => e.id !== el.dataset.id); closeModal(); commit(); } },

  additem: () => itemModal(),
  edititem: (el) => itemModal(el.dataset.id),
  saveitem: (el) => saveItem(el.dataset.id ?? ''),
  delitem: (el) => {
    const it = S.items.find((i) => i.id === el.dataset.id);
    if (it && confirm(`Delete "${it.name}"? Past sales stay in the report.`)) { S.items = S.items.filter((i) => i !== it); closeModal(); commit(); }
  },
  moveitem: (el) => {
    const i = S.items.findIndex((x) => x.id === el.dataset.id);
    const j = i + Number(el.dataset.dir);
    if (i < 0 || j < 0 || j >= S.items.length) return;
    [S.items[i], S.items[j]] = [S.items[j]!, S.items[i]!];
    commit();
  },

  addkid: () => kidModal(),
  editkid: (el) => kidModal(el.dataset.id),
  savekid: (el) => {
    const name = val('#kName');
    if (!name) return toast('Enter a name');
    const k = S.kids.find((x) => x.id === el.dataset.id);
    if (k) k.name = name;
    else S.kids.push({ id: uid(), name } satisfies Kid);
    closeModal();
    commit();
  },
  delkid: (el) => {
    const id = el.dataset.id!;
    if (S.payouts.some((p) => p.kidId === id)) return toast('This kid has payouts recorded. Undo those first.', 3500);
    if (!confirm('Remove this kid? Their items and expenses become shared.')) return;
    S.kids = S.kids.filter((k) => k.id !== id);
    S.items.forEach((i) => { if (i.kidId === id) i.kidId = null; });
    S.expenses.forEach((e) => { if (e.kidId === id) e.kidId = null; });
    closeModal();
    commit();
  },

  exportcsv: () => shareFile(csv(), `${slug()}-sales-${fileStamp()}.csv`, 'text/csv'),
  sharesummary: async () => {
    const text = summaryText();
    if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(text); toast('Summary copied'); } catch { alert(text); }
  },
  backup: () => shareFile(JSON.stringify(S, null, 2), `${slug()}-backup-${fileStamp()}.json`, 'application/json'),
  restore: () => $<HTMLInputElement>('#restoreFile').click(),
  newevent: () => {
    if (!confirm('Clear all sales, payouts, expenses and cash moves? Items and kids are kept. Make a backup first if you need it.')) return;
    S = { ...S, sales: [], payouts: [], expenses: [], adjustments: [], count: { bills: {}, coins: 0 } };
    cart = [];
    commit();
    toast('Ready for a new event');
  },
  eraseall: () => {
    if (!confirm('Erase EVERYTHING, including items and kids?')) return;
    S = defaultState();
    cart = [];
    commit();
  },
};

document.addEventListener('click', (e) => {
  const target = e.target as HTMLElement;
  if (target.id === 'modal') return closeModal();
  const el = target.closest<HTMLElement>('[data-act]');
  if (!el || (el as HTMLButtonElement).disabled) return;
  actions[el.dataset.act!]?.(el);
});

// Live-updating inputs (no full re-render while typing).
document.addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.id === 'tendered') {
    const v = parseMoney(el.value);
    tendered = v ?? linesTotal(cart);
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
  if (el.dataset.field === 'eventName') { S.eventName = el.value.trim() || 'Makers Market'; commit(); }
  if (el.dataset.field === 'startingCash') {
    const v = parseMoney(el.value || '0');
    if (v == null || v < 0) { toast('Enter a valid amount'); el.value = plain(S.startingCash); return; }
    S.startingCash = v;
    commit();
  }
  if (el.id === 'restoreFile' && el.files?.[0]) {
    el.files[0].text().then((txt) => {
      try {
        const data = JSON.parse(txt);
        if (!Array.isArray(data.items) || !Array.isArray(data.sales)) throw new Error('Not a register backup');
        if (!confirm(`Restore backup with ${data.items.length} items and ${data.sales.length} sales? This replaces what's on this phone.`)) return;
        S = normalize(data);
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

// Enter key submits the open modal's primary button.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || $('#modal').hidden) return;
  const primary = $('#sheet').querySelector<HTMLButtonElement>('.btns .btn:last-child');
  if (primary && !primary.disabled) { e.preventDefault(); primary.click(); }
});

// Ask the browser not to evict our storage, and enable offline use.
navigator.storage?.persist?.().catch(() => {});
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

render();
