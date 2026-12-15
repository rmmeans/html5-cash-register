// Screenshot every screen on iPhone 16 Pro and iPad (landscape + portrait), with a realistic day of data.
// Usage: node scripts/screenshots.ts <outDir>   (expects the app served at http://localhost:8080)
import { webkit, devices } from '@playwright/test';

const out = process.argv[2] ?? 'screenshots';
const url = process.env.URL ?? 'http://localhost:8080/';
const t = Date.now() - 3 * 3600_000;
const line = (itemId: string, name: string, price: number, qty: number, cost = 0, kidId: string | null = null) => ({ itemId, name, price, cost, kidId, qty });
const seed = {
  version: 2, eventId: 'ev1', eventStartedAt: 0,
  eventName: { value: "Mini Maker's Christmas Market", updatedAt: 1 },
  startingCash: { value: 5000, updatedAt: 1 }, register: { value: '', updatedAt: 0 }, devices: {},
  kids: [{ id: 'a', name: 'Abigail', updatedAt: 1 }, { id: 'e', name: 'Ella', updatedAt: 1 }, { id: 'g', name: 'Grace', updatedAt: 1 }],
  items: [
    { id: 'sd', name: 'Sourdough Loaf', price: 1000, cost: 250, kidId: null, hidden: false, updatedAt: 1 },
    { id: 'cb', name: 'Cinnamon Swirl Bread', price: 1200, cost: 350, kidId: null, hidden: false, updatedAt: 1 },
    { id: 'cf', name: 'Chocolate Fudge', price: 600, cost: 150, kidId: null, hidden: false, updatedAt: 1 },
    { id: 'pf', name: 'Peanut Butter Fudge', price: 600, cost: 150, kidId: null, hidden: false, updatedAt: 1 },
    { id: 'bm', name: 'Bookmarks', price: 300, cost: 25, kidId: 'g', hidden: false, updatedAt: 1 },
    { id: 'st', name: 'Stickers', price: 100, cost: 0, kidId: 'e', hidden: false, updatedAt: 1 },
  ],
  sales: [
    { id: 's1', ts: t, device: 'x', method: 'cash', total: 2600, tendered: 3000, lines: [line('sd', 'Sourdough Loaf', 1000, 2, 250), line('cf', 'Chocolate Fudge', 600, 1, 150)] },
    { id: 's2', ts: t + 600_000, device: 'x', method: 'venmo', total: 1800, tendered: null, lines: [line('cb', 'Cinnamon Swirl Bread', 1200, 1, 350), line('pf', 'Peanut Butter Fudge', 600, 1, 150)] },
    { id: 's3', ts: t + 1_500_000, device: 'x', method: 'cash', total: 600, tendered: 1000, lines: [line('bm', 'Bookmarks', 300, 2, 25, 'g')] },
    { id: 's4', ts: t + 2_800_000, device: 'x', method: 'cash', total: 1200, tendered: 2000, lines: [line('cf', 'Chocolate Fudge', 600, 2, 150)] },
  ],
  expenses: [{ id: 'x1', ts: t, device: 'x', desc: 'Flour, sugar, butter', amount: 1500, kidId: null, updatedAt: 1 }],
  payouts: [{ id: 'p1', ts: t + 3_000_000, device: 'x', kidId: 'a', amount: 500, note: 'Snack' }],
  adjustments: [], deleted: {}, count: { bills: { '20': 3, '10': 1, '5': 4, '1': 3 }, coins: 0 },
};

const browser = await webkit.launch();
const targets = [
  { name: 'iphone', device: devices['iPhone 16 Pro'] },
  { name: 'ipad9-land', device: devices['iPad (gen 7) landscape'] },
  { name: 'ipad9-port', device: devices['iPad (gen 7)'] },
];
for (const target of targets) for (const scheme of ['light'] as const) {
  const ctx = await browser.newContext({ ...target.device, colorScheme: scheme });
  await ctx.addInitScript((s) => {
    if (!localStorage.getItem('makers-market-register-v1')) localStorage.setItem('makers-market-register-v1', s);
  }, JSON.stringify(seed));
  const page = await ctx.newPage();
  await page.goto(url);
  const shot = async (name: string) => { await page.waitForTimeout(400); await page.screenshot({ path: `${out}/${target.name}-${scheme}-${name}.png` }); };
  const tab = (n: string) => page.locator(`nav [data-tab="${n}"]`).click();

  await tab('sell');
  await page.locator('.product', { hasText: 'Sourdough' }).click();
  await page.locator('.product', { hasText: 'Sourdough' }).click();
  await page.locator('.product', { hasText: 'Chocolate' }).click();
  await shot('1-sell');
  await page.getByRole('button', { name: 'Cash', exact: true }).click();
  await page.locator('.chip').nth(2).click();
  await shot('2-cash-sheet');
  await page.locator('#tendered').click();
  for (const k of ['4', '0']) await page.locator(`.keypad.show [data-key="${k}"]`).click();
  await shot('2b-cash-pad');
  await page.locator('.sheet .cancel').click();
  await tab('bag'); await shot('3-bag');
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight)); await shot('3b-bag-count');
  await page.locator('#den1').click(); await shot('3c-bag-count-pad');
  await page.locator('.keypad.show .keypad-done').click();
  await tab('kids'); await shot('4-kids');
  await tab('report'); await shot('5-report');
  await tab('setup'); await shot('6-setup');
  await page.locator('.cell', { hasText: 'Sourdough' }).click(); await shot('7-item-sheet');
  await page.locator('#iPrice').click(); await shot('7b-item-price-pad');
  await ctx.close();
}
await browser.close();
console.log(`Saved screenshots to ${out}`);
