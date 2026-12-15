// Make the app background from the market flyer, with the street address removed.
// Usage: node scripts/make-background.ts <flyer.png>   → writes public/flyer-bg.png
// The original flyer (with the address) is never copied into the repo.
import { webkit } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';

const src = process.argv[2];
if (!src) { console.error('Usage: node scripts/make-background.ts <flyer.png>'); process.exit(1); }
const dataUrl = 'data:image/png;base64,' + readFileSync(src).toString('base64');

// Band of the flyer that holds the two address lines (fractions of width/height, so any resolution works).
const BAND = { top: 0.715, bottom: 0.805, left: 0.2, right: 0.82 };

const browser = await webkit.launch();
const page = await browser.newPage();
const png = await page.evaluate(async ({ dataUrl, BAND }) => {
  const img = new Image();
  img.src = dataUrl;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, 0, 0);
  const W = c.width, H = c.height;
  const d = ctx.getImageData(0, 0, W, H);
  const px = d.data;
  const white = (x: number, y: number) => { const i = (y * W + x) * 4; return px[i]! >= 250 && px[i + 1]! >= 250 && px[i + 2]! >= 250; };
  const y0 = Math.floor(BAND.top * H), y1 = Math.ceil(BAND.bottom * H);
  const xa = Math.floor(BAND.left * W), xb = Math.ceil(BAND.right * W);
  let painted = 0;
  for (let y = y0; y < y1; y++) {
    // The oval's white interior on this row: from the first to the last pure-white pixel near the band.
    let l = -1, r = -1;
    for (let x = Math.max(0, xa - 60); x < Math.min(W, xb + 60); x++) if (white(x, y)) { if (l < 0) l = x; r = x; }
    if (l < 0) continue;
    for (let x = l; x <= r; x++) { const i = (y * W + x) * 4; px[i] = px[i + 1] = px[i + 2] = 255; painted++; }
  }
  ctx.putImageData(d, 0, 0);
  return { url: c.toDataURL('image/png'), painted, W, H };
}, { dataUrl, BAND });
await browser.close();
writeFileSync('public/flyer-bg.png', Buffer.from(png.url.split(',')[1]!, 'base64'));
console.log(`Wrote public/flyer-bg.png (${png.W}x${png.H}), cleared ${png.painted} pixels of address`);
