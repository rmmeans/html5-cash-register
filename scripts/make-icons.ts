// Render the home screen icons from the flyer artwork (tree pattern, white oval, script "Christmas", bow).
// Usage: node scripts/make-icons.ts   → writes public/icon-180.png, icon-192.png, icon-512.png
// Inputs: public/flyer-bg.png (the flyer, address already removed) and public/bow.png.
import { webkit } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';

const b64 = (f: string) => 'data:image/png;base64,' + readFileSync(f).toString('base64');
const flyer = b64('public/flyer-bg.png');
const bow = b64('public/bow.png');

const browser = await webkit.launch();
const page = await browser.newPage({ viewport: { width: 512, height: 512 }, deviceScaleFactor: 1 });

// 1. Empty the flyer's oval: on each row, paint white between the oval's first and last white pixel.
const blank = await page.evaluate(async (src) => {
  const img = new Image(); img.src = src; await img.decode();
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const ctx = c.getContext('2d')!; ctx.drawImage(img, 0, 0);
  const W = c.width, H = c.height, d = ctx.getImageData(0, 0, W, H), p = d.data;
  const white = (x: number, y: number) => { const i = (y * W + x) * 4; return p[i]! > 250 && p[i + 1]! > 250 && p[i + 2]! > 250; };
  // Find the oval's edge on each row by walking out from the centre line through white pixels and text.
  for (let y = 0; y < H; y++) {
    const mid = Math.round(W / 2);
    let l = -1, r = -1;
    for (let x = Math.round(W * 0.13); x < mid; x++) if (white(x, y)) { l = x; break; }
    for (let x = Math.round(W * 0.87); x > mid; x--) if (white(x, y)) { r = x; break; }
    if (l < 0 || r < 0) continue;
    for (let x = l; x <= r; x++) { const i = (y * W + x) * 4; p[i] = p[i + 1] = p[i + 2] = 255; }
  }
  ctx.putImageData(d, 0, 0);
  return c.toDataURL('image/png');
}, flyer);

// 2. Lay out the icon: flyer (oval centred), then the lettering and bow from the flyer.
await page.setContent(`<!doctype html><html><body style="margin:0">
<div id="icon" style="width:512px;height:512px;position:relative;overflow:hidden;background:#eae9e3 url(${blank}) center 47% / 500px auto no-repeat;">
  <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:0;padding-top:6px">
    <div style="font:600 22px 'Avenir Next';letter-spacing:.22em;color:#a3805a;margin-left:.22em">MINI MAKER'S</div>
    <div style="font:400 100px/1 'Snell Roundhand';color:#6f8a4f;margin:4px 0 0">Christmas</div>
    <div style="font:600 36px 'Avenir Next';letter-spacing:.2em;color:#a3805a;margin:10px 0 0 .2em">MARKET</div>
    <img src="${bow}" style="width:260px;margin-top:14px">
  </div>
</div></body></html>`);
await page.waitForLoadState('load');
const png512 = await page.locator('#icon').screenshot();
writeFileSync('public/icon-512.png', png512);

// 3. Smaller sizes: resample the 512 render in the browser (high-quality downscale).
for (const size of [192, 180]) {
  const url = await page.evaluate(async ({ src, size }) => {
    const img = new Image(); img.src = src; await img.decode();
    const c = document.createElement('canvas'); c.width = c.height = size;
    const ctx = c.getContext('2d')!; ctx.imageSmoothingQuality = 'high'; ctx.drawImage(img, 0, 0, size, size);
    return c.toDataURL('image/png');
  }, { src: 'data:image/png;base64,' + png512.toString('base64'), size });
  writeFileSync(`public/icon-${size}.png`, Buffer.from(url.split(',')[1]!, 'base64'));
}
await browser.close();
console.log('Wrote public/icon-512.png, icon-192.png, icon-180.png');
