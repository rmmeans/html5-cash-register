// On-screen number pad for money and count fields.
// iPadOS has no number-only keyboard, so these fields use inputmode="none" (no system keyboard)
// and this pad types into them instead. A hardware keyboard still works as usual.
//
// Mark a field with data-pad="money" (digits and one decimal point, 2 places) or data-pad="count" (digits only).

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '.', '0', 'del'];

let pad: HTMLDivElement | null = null;
let active: HTMLInputElement | null = null;
let startValue = '';
/** A field that already had a number when the pad opened: the first key replaces it, like a calculator. */
let fresh = false;
const setFresh = (on: boolean) => { fresh = on; active?.classList.toggle('pad-fresh', on); };

function build(): HTMLDivElement {
  const el = document.createElement('div');
  el.className = 'keypad';
  el.setAttribute('aria-label', 'Number pad');
  el.innerHTML = `<div class="keypad-inner">
    <div class="keypad-bar"><span class="keypad-label"></span><button type="button" class="keypad-done" data-key="done">Done</button></div>
    <div class="keypad-keys">${KEYS.map((k) =>
      `<button type="button" class="key${k === 'del' ? ' fn' : ''}" data-key="${k}" aria-label="${k === 'del' ? 'Delete' : k}">${
        k === 'del' ? '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="M9 5h11a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H9l-6-7z"/><path d="m12 9 6 6m0-6-6 6"/></svg>' : k
      }</button>`).join('')}</div></div>`;
  // pointerdown + preventDefault keeps focus (and the caret) in the field while tapping keys.
  el.addEventListener('pointerdown', (e) => {
    const key = (e.target as HTMLElement).closest<HTMLElement>('[data-key]')?.dataset.key;
    e.preventDefault();
    if (key) press(key);
  });
  // Swallow the click that follows, so it can't reach anything underneath.
  el.addEventListener('click', (e) => e.stopPropagation());
  document.body.append(el);
  return el;
}

/** Apply one key to a field's text. Exported for tests. */
export function applyKey(value: string, key: string, kind: 'money' | 'count'): string {
  if (key === 'del') return value.slice(0, -1);
  if (key === '.') {
    if (kind === 'count' || value.includes('.')) return value;
    return (value || '0') + '.';
  }
  if (!/^[0-9]$/.test(key)) return value;
  const dot = value.indexOf('.');
  if (dot >= 0 && value.length - dot > 2) return value; // max 2 decimal places
  if (value === '0') return key; // no leading zeros
  if (value.replace('.', '').length >= 7) return value; // $99,999.99 is plenty
  return value + key;
}

function press(key: string): void {
  if (!active) return;
  if (key === 'done') { active.blur(); return; }
  const kind = active.dataset.pad === 'count' ? 'count' : 'money';
  const next = fresh ? (key === 'del' ? '' : applyKey('', key, kind)) : applyKey(active.value, key, kind);
  setFresh(false);
  if (next === active.value) return;
  active.value = next;
  active.dispatchEvent(new Event('input', { bubbles: true }));
}

function show(input: HTMLInputElement): void {
  pad ??= build();
  active = input;
  startValue = input.value;
  setFresh(input.value !== '');
  input.closest('.field, .cell')?.classList.add('pad-target');
  const kind = input.dataset.pad === 'count' ? 'count' : 'money';
  pad.querySelector<HTMLButtonElement>('[data-key="."]')!.disabled = kind === 'count';
  const label = input.closest('label')?.querySelector('span')?.textContent?.trim() ?? '';
  pad.querySelector('.keypad-label')!.textContent = label;
  pad.classList.add('show');
  document.body.classList.add('pad-open');
  document.documentElement.style.setProperty('--padh', `${pad.offsetHeight}px`);
  // Keep the field visible above the pad. Inside a sheet the sheet scrolls; on a page, the page does.
  requestAnimationFrame(() => {
    if (input.closest('.sheet')) return input.scrollIntoView({ block: 'nearest' });
    const r = input.closest('.field, .cell')?.getBoundingClientRect() ?? input.getBoundingClientRect();
    const padTop = innerHeight - (pad?.offsetHeight ?? 0);
    if (r.bottom > padTop - 16) scrollBy({ top: r.bottom - padTop + 24, behavior: 'smooth' });
    else if (r.top < 70) scrollBy({ top: r.top - 90, behavior: 'smooth' });
  });
}

function hide(): void {
  const input = active;
  setFresh(false);
  input?.classList.remove('pad-fresh');
  input?.closest('.field, .cell')?.classList.remove('pad-target');
  active = null;
  // Values set by the pad don't fire "change" on their own; do it so saving works the same as typing.
  if (input && input.value !== startValue) input.dispatchEvent(new Event('change', { bubbles: true }));
  if (!pad) return;
  pad.classList.remove('show');
  document.body.classList.remove('pad-open');
}

/** Close the pad (before a re-render or when a sheet closes), committing the field's value. */
export function closeKeypad(): void {
  if (active) hide();
}

export function initKeypad(): void {
  // Opening or closing the pad moves the sheet, so never do either while a finger (or mouse button) is
  // still down: wait for the release, so every tap lands on what was under the finger when it went down.
  let pointerDown = false;
  document.addEventListener('pointerdown', () => { pointerDown = true; }, true);
  document.addEventListener('pointerup', () => { setTimeout(() => { pointerDown = false; }, 0); }, true);
  document.addEventListener('pointercancel', () => { pointerDown = false; }, true);
  const afterRelease = (fn: () => void) => {
    if (!pointerDown) return void setTimeout(fn, 0);
    document.addEventListener('pointerup', () => setTimeout(() => setTimeout(fn, 0), 0), { once: true, capture: true });
  };
  const sync = () => {
    const f = document.activeElement;
    if (f instanceof HTMLInputElement && f.dataset.pad) {
      if (f !== active) { if (active) hide(); show(f); }
    } else if (active) {
      hide();
    }
  };
  document.addEventListener('focusin', () => afterRelease(sync));
  document.addEventListener('focusout', () => afterRelease(sync));

  // iOS doesn't move focus when you tap a button, so a tap anywhere outside the pad and its field closes the pad.
  document.addEventListener('click', (e) => {
    if (!active) return;
    const t = e.target as HTMLElement;
    if (t === active || (t instanceof HTMLInputElement && t.dataset.pad) || t.closest?.('.keypad')) return;
    setTimeout(() => { if (active && document.activeElement === active) active.blur(); }, 0);
  });
}
