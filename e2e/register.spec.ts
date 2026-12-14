// End-to-end: drive the real built app like a person would at the market.
import { test, expect, type Page } from '@playwright/test';

const KEY = 'makers-market-register-v1';
const saved = (page: Page) => page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), KEY);
const view = (page: Page) => page.locator('#view');
const tab = (page: Page, name: string) => page.locator(`nav [data-tab="${name}"]`).click();
const row = (page: Page, label: string | RegExp) => page.locator('.row', { hasText: label });

test.beforeEach(async ({ page }) => {
  page.on('dialog', (d) => d.accept()); // confirm() prompts
  await page.goto('/');
});

async function setUp(page: Page) {
  await tab(page, 'setup');
  await page.locator('[data-field="startingCash"]').fill('50');
  await page.locator('[data-field="startingCash"]').blur();
  for (const name of ['Ann', 'Ben']) {
    await page.getByRole('button', { name: '+ Add kid' }).click();
    await page.locator('#kName').fill(name);
    await page.getByRole('button', { name: 'Save' }).click();
  }
  await page.getByRole('button', { name: '+ Add item' }).click();
  await page.locator('#iName').fill('Bread');
  await page.locator('#iPrice').fill('8');
  await page.locator('#iCost').fill('2.50');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: '+ Add item' }).click();
  await page.locator('#iName').fill('Fudge');
  await page.locator('#iPrice').fill('3.50');
  await page.getByRole('button', { name: 'Save' }).click();
  await tab(page, 'sell');
}

const item = (page: Page, name: string) => page.locator('.item', { hasText: name });

test('a full market day: sell, make change, pay a kid, count the bag', async ({ page }) => {
  await setUp(page);

  // 2 bread + 1 fudge, customer pays with a $20
  await item(page, 'Bread').click();
  await item(page, 'Bread').click();
  await item(page, 'Fudge').click();
  await expect(item(page, 'Bread').locator('.badge')).toHaveText('2');
  await expect(page.locator('#checkout')).toContainText('$19.50');
  await page.getByRole('button', { name: '💵 Cash', exact: true }).click();
  await page.getByRole('button', { name: '$20.00' }).click();
  await expect(page.locator('#change')).toContainText('Give back: $0.50');
  await page.getByRole('button', { name: 'Complete sale' }).click();
  await expect(page.locator('#toast')).toContainText('Give back $0.50');

  // Not enough cash typed in -> can't complete
  await item(page, 'Fudge').click();
  await page.getByRole('button', { name: '💵 Cash', exact: true }).click();
  await page.locator('#tendered').fill('3');
  await expect(page.locator('#change')).toContainText('Still need $0.50');
  await expect(page.getByRole('button', { name: 'Complete sale' })).toBeDisabled();
  await page.getByRole('button', { name: 'Cancel' }).click();

  // Same fudge on Venmo instead
  await page.getByRole('button', { name: 'Venmo' }).click();
  await page.getByRole('button', { name: 'Payment received' }).click();
  expect((await saved(page)).sales).toHaveLength(2);

  // Bag = 50 + 19.50 (Venmo not included)
  await tab(page, 'drawer');
  await expect(row(page, 'Expected in bag')).toContainText('$69.50');
  await expect(view(page)).toContainText('Venmo: $3.50');

  // Earnings: revenue 23.00 − materials 5.00 = 18.00 → 9.00 each
  await tab(page, 'earn');
  await expect(page.locator('.stat.hero')).toContainText('$18.00');
  await expect(row(page, 'Total owed to parents')).toContainText('$5.00');
  const ann = row(page, 'Ann');
  await expect(ann).toContainText('Earned $9.00');

  // Pay Ann what she's owed from the bag
  await ann.getByRole('button', { name: 'Pay' }).click();
  await expect(page.locator('#pAmt')).toHaveValue('9.00');
  await page.getByRole('button', { name: 'Record payout' }).click();
  await expect(row(page, 'Ann')).toContainText('Paid $9.00');
  await expect(row(page, 'Ann')).toContainText('Still owed$0.00');

  // Bag is now 60.50: count three $20s and 50¢
  await tab(page, 'drawer');
  await expect(row(page, 'Expected in bag')).toContainText('$60.50');
  await page.locator('#den20').fill('3');
  await page.locator('#coins').fill('0.50');
  await expect(page.locator('#countStatus')).toContainText('Bag matches exactly');
  await page.locator('#coins').fill('');
  await expect(page.locator('#countStatus')).toContainText('Short by $0.50');
  await page.locator('#den5').fill('1');
  await expect(page.locator('#countStatus')).toContainText('Over by $4.50');

  // Report, then undo the Venmo sale
  await tab(page, 'report');
  await expect(page.locator('.stat.hero')).toContainText('$23.00');
  await expect(page.locator('.card', { hasText: 'By item' }).locator('.row', { hasText: 'Fudge' })).toContainText('×2');
  await page.locator('.row', { hasText: 'Venmo' }).getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('.stat.hero')).toContainText('$19.50');
});

test('items for one child and shared expenses split correctly', async ({ page }) => {
  await setUp(page);
  await tab(page, 'setup');
  await page.getByRole('button', { name: '+ Add item' }).click();
  await page.locator('#iName').fill('Bracelet');
  await page.locator('#iPrice').fill('5');
  await page.locator('#iKid').selectOption({ label: 'Ben only' });
  await page.getByRole('button', { name: 'Save' }).click();

  await tab(page, 'sell');
  await item(page, 'Bracelet').click();
  await item(page, 'Fudge').click();
  await page.getByRole('button', { name: 'Venmo' }).click();
  await page.getByRole('button', { name: 'Payment received' }).click();

  await tab(page, 'earn');
  await page.getByRole('button', { name: '+ Add expense' }).click();
  await page.locator('#eDesc').fill('Sugar');
  await page.locator('#eAmt').fill('1.50');
  await page.getByRole('button', { name: 'Save' }).click();

  // Shared pool: fudge 3.50 − sugar 1.50 = 2.00 → 1.00 each. Ben + bracelet 5.00.
  await expect(row(page, 'Ann')).toContainText('Earned $1.00');
  await expect(row(page, 'Ben')).toContainText('Earned $6.00');
});

test('custom amounts and cash taken out', async ({ page }) => {
  await setUp(page);
  await page.getByRole('button', { name: /Custom amount/ }).click();
  await page.locator('#cAmt').fill('5');
  await page.locator('#cDesc').fill('Donation');
  await page.getByRole('button', { name: 'Add to order' }).click();
  await page.getByRole('button', { name: '💵 Cash', exact: true }).click();
  await page.getByRole('button', { name: 'Exact' }).click();
  await page.getByRole('button', { name: 'Complete sale' }).click();

  await tab(page, 'drawer');
  await page.getByRole('button', { name: 'Take cash out' }).click();
  await page.locator('#aAmt').fill('10');
  await page.locator('#aNote').fill('Lunch');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(row(page, 'Expected in bag')).toContainText('$45.00');
  await expect(row(page, 'Lunch')).toContainText('-$10.00');
});

test('everything survives closing and reopening the app', async ({ page }) => {
  await setUp(page);
  await item(page, 'Bread').click();
  await page.getByRole('button', { name: 'Venmo' }).click();
  await page.getByRole('button', { name: 'Payment received' }).click();
  await page.reload();
  await tab(page, 'report');
  await expect(page.locator('.stat.hero')).toContainText('$8.00');
  await tab(page, 'sell');
  await expect(item(page, 'Fudge')).toBeVisible();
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
