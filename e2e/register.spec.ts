// End-to-end: drive the real built app like a person would at the market.
import { test, expect, type Page } from '@playwright/test';

const KEY = 'makers-market-register-v1';
const saved = (page: Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), KEY);
const tab = (page: Page, name: string) => page.locator(`nav [data-tab="${name}"]`).click();
const cell = (page: Page, label: string | RegExp) => page.locator('#view .cell', { hasText: label });
const sheet = (page: Page) => page.locator('.sheet.show');
const hero = (page: Page) => page.locator('.hero .amount');
const product = (page: Page, name: string) => page.locator('.product', { hasText: name });

/** Tap keys on the in-app number pad ("<" is delete). */
async function tapPad(page: Page, keys: string) {
  for (const k of keys) await page.locator(`.keypad.show [data-key="${k === '<' ? 'del' : k}"]`).click();
}
const padDone = async (page: Page) => {
  await page.locator('.keypad.show .keypad-done').click();
  await expect(page.locator('.keypad.show')).toHaveCount(0);
};

async function save(page: Page, label = 'Save') {
  await sheet(page).locator('.sheet-head .done', { hasText: label }).click();
  await expect(page.locator('.sheet')).toHaveCount(0);
}

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept());
  await page.goto('./');
});

async function setUp(page: Page) {
  await tab(page, 'setup');
  await page.locator('[data-field="startingCash"]').fill('50');
  await page.locator('[data-field="startingCash"]').blur();
  for (const name of ['Ann', 'Ben']) {
    await page.getByRole('button', { name: 'Add Kid' }).click();
    await page.locator('#kName').fill(name);
    await save(page);
  }
  for (const [name, price, cost] of [['Bread', '8', '2.50'], ['Fudge', '3.50', '']] as const) {
    await page.getByRole('button', { name: 'Add Item' }).click();
    await page.locator('#iName').fill(name);
    await page.locator('#iPrice').fill(price);
    if (cost) await page.locator('#iCost').fill(cost);
    await save(page);
  }
  await tab(page, 'sell');
}

test('a full market day: sell, make change, pay a kid, count the bag', async ({ page }) => {
  await setUp(page);

  // 2 bread + 1 fudge, customer pays with a $20
  await product(page, 'Bread').click();
  await product(page, 'Bread').click();
  await product(page, 'Fudge').click();
  await expect(product(page, 'Bread').locator('.badge')).toHaveText('2');
  await expect(page.locator('.checkout .sum b')).toHaveText('$19.50');
  await page.getByRole('button', { name: 'Cash', exact: true }).click();
  await sheet(page).getByRole('button', { name: '$20', exact: true }).click();
  await expect(page.locator('#change')).toContainText('Change to give back$0.50');
  await page.getByRole('button', { name: 'Complete Sale' }).click();
  await expect(page.locator('#toast')).toContainText('give back $0.50');
  await expect(page.locator('.checkout .sum b')).toHaveText('$0.00');

  // Not enough cash typed in -> can't complete
  await product(page, 'Fudge').click();
  await page.getByRole('button', { name: 'Cash', exact: true }).click();
  await page.locator('#tendered').click();
  await tapPad(page, '3');
  await expect(page.locator('#change')).toContainText('Still need$0.50');
  await expect(page.getByRole('button', { name: 'Complete Sale' })).toBeDisabled();
  await sheet(page).getByRole('button', { name: 'Cancel' }).click();

  // Same fudge on Venmo instead
  await page.getByRole('button', { name: 'Venmo' }).click();
  await page.getByRole('button', { name: 'Payment Received' }).click();
  expect((await saved(page)).sales).toHaveLength(2);

  // Bag = 50 + 19.50 (Venmo not included)
  await tab(page, 'bag');
  await expect(hero(page)).toHaveText('$69.50');
  await expect(cell(page, 'Expected in bag')).toContainText('$69.50');

  // Earnings: revenue 23.00 − materials 5.00 = 18.00 → 9.00 each
  await tab(page, 'kids');
  await expect(hero(page)).toHaveText('$18.00');
  await expect(cell(page, 'Owed to parents')).toContainText('$5.00');
  await expect(cell(page, 'Ann')).toContainText('Earned $9.00');

  // Pay Ann what she's owed
  await cell(page, 'Ann').getByRole('button', { name: 'Pay' }).click();
  await expect(page.locator('#pAmt')).toHaveValue('9.00');
  await expect(page.locator('#payInfo')).toContainText('Ann is owed $9.00');
  await save(page, 'Pay');
  await expect(cell(page, 'Ann')).toContainText('Paid $9.00');
  await expect(cell(page, 'Ann')).toContainText('Owed$0.00');

  // Bag is now 60.50: count three $20s and 50¢
  await tab(page, 'bag');
  await expect(hero(page)).toHaveText('$60.50');
  // Counted on the in-app number pad, like at the table (no iPad keyboard).
  await page.locator('#den20').click();
  await expect(page.locator('.keypad.show .keypad-label')).toHaveText('$20');
  await expect(page.locator('.keypad.show [data-key="."]')).toBeHidden(); // bill counts are whole numbers
  await tapPad(page, '3');
  await page.locator('#coins').click();
  await tapPad(page, '.5');
  await expect(page.locator('#coins')).toHaveValue('0.5');
  await expect(page.locator('#countStatus')).toHaveText('Bag matches exactly');
  await tapPad(page, '<<<');
  await expect(page.locator('#countStatus')).toHaveText('Short by $0.50');
  await page.locator('#den5').click();
  await tapPad(page, '1');
  await expect(page.locator('#countStatus')).toHaveText('Over by $4.50');
  await padDone(page);
  expect((await saved(page)).count.bills).toMatchObject({ '20': 3, '5': 1 });

  // Report, then undo the Venmo sale
  await tab(page, 'report');
  await expect(hero(page)).toHaveText('$23.00');
  await expect(page.locator('#byItem .cell', { hasText: 'Fudge' })).toContainText('×2');
  await cell(page, 'Venmo').click();
  await sheet(page).getByRole('button', { name: 'Undo Sale' }).click();
  await expect(hero(page)).toHaveText('$19.50');
});

test('items for one child and shared expenses split correctly', async ({ page }) => {
  await setUp(page);
  await tab(page, 'setup');
  await page.getByRole('button', { name: 'Add Item' }).click();
  await page.locator('#iName').fill('Bracelet');
  await page.locator('#iPrice').fill('5');
  await page.locator('#iKid').selectOption({ label: 'Ben' });
  await save(page);

  await tab(page, 'sell');
  await expect(product(page, 'Bracelet')).toContainText('Ben');
  await product(page, 'Bracelet').click();
  await product(page, 'Fudge').click();
  await page.getByRole('button', { name: 'Venmo' }).click();
  await page.getByRole('button', { name: 'Payment Received' }).click();

  await tab(page, 'kids');
  await page.getByRole('button', { name: 'Add Expense' }).click();
  await page.locator('#eDesc').fill('Sugar');
  await page.locator('#eAmt').fill('1.50');
  await save(page);

  // Shared: fudge 3.50 − sugar 1.50 = 2.00 → 1.00 each. Ben also gets the bracelet 5.00.
  await expect(cell(page, 'Ann')).toContainText('Earned $1.00');
  await expect(cell(page, 'Ben')).toContainText('Earned $6.00');
});

test('custom amounts and cash taken out', async ({ page }) => {
  await setUp(page);
  await page.locator('.product.custom').click();
  await page.locator('#cAmt').fill('5');
  await page.locator('#cDesc').fill('Donation');
  await save(page, 'Add');
  await page.getByRole('button', { name: 'Cash', exact: true }).click();
  await sheet(page).getByRole('button', { name: 'Exact' }).click();
  await page.getByRole('button', { name: 'Complete Sale' }).click();

  await tab(page, 'bag');
  await page.getByRole('button', { name: 'Take cash out' }).click();
  await page.locator('#aAmt').fill('10');
  await page.locator('#aNote').fill('Lunch');
  await save(page);
  await expect(hero(page)).toHaveText('$45.00');
  await expect(page.locator('#view .cell', { has: page.locator('.title', { hasText: /^Cash out$/ }) })).toContainText('-$10.00');
  // Undo it
  await page.locator('#view .cell', { has: page.locator('.title', { hasText: /^Cash out$/ }) }).click();
  await sheet(page).getByRole('button', { name: 'Undo' }).click();
  await expect(hero(page)).toHaveText('$55.00');
});

test('editing an item does not change past sales', async ({ page }) => {
  await setUp(page);
  await product(page, 'Bread').click();
  await page.getByRole('button', { name: 'Venmo' }).click();
  await page.getByRole('button', { name: 'Payment Received' }).click();
  await tab(page, 'setup');
  await cell(page, 'Bread').click();
  // The price is already filled in: the first key on the pad replaces it, like a calculator.
  await page.locator('#iPrice').click();
  await expect(page.locator('#iPrice')).toHaveValue('8.00');
  await tapPad(page, '10');
  await expect(page.locator('#iPrice')).toHaveValue('10');
  await save(page);
  expect((await saved(page)).items.find((i: { name: string }) => i.name === 'Bread').price).toBe(1000);
  await tab(page, 'report');
  await expect(hero(page)).toHaveText('$8.00');
});

test('everything survives closing and reopening the app', async ({ page }) => {
  await setUp(page);
  await product(page, 'Bread').click();
  await page.getByRole('button', { name: 'Venmo' }).click();
  await page.getByRole('button', { name: 'Payment Received' }).click();
  await page.reload();
  await tab(page, 'report');
  await expect(hero(page)).toHaveText('$8.00');
  await tab(page, 'sell');
  await expect(product(page, 'Fudge')).toBeVisible();
});

test('works offline after the first visit', async ({ page, context, browserName }) => {
  test.skip(browserName === 'webkit', 'Playwright WebKit does not support service workers; covered by Chromium.');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('nav [data-tab="sell"]')).toBeVisible();
  await context.setOffline(false);
});
