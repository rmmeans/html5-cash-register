// Cut the bow garland out of the market flyer with a truly transparent background (white → alpha),
// so it sits crisply on any color without blend-mode tricks.
// Usage: node scripts/make-bow.ts <flyer.png>   → writes public/bow.png
import { webkit } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';

const src = process.argv[2];
if (!src) { console.error('Usage: node scripts/make-bow.ts <flyer.png>'); process.exit(1); }
const dataUrl = 'data:image/png;base64,' + readFileSync(src).toString('base64');
// Where the garland sits on the flyer, as fractions of width/height.
const BOX = { left: 0.29, top: 0.455, right: 0.68, bottom: 0.54 };

const browser = await webkit.launch();
const page = await browser.newPage();
const out = await page.evaluate(async ({ dataUrl, BOX }) => {
  const img = new Image(); img.src = dataUrl; await img.decode();
  const W = img.naturalWidth, H = img.naturalHeight;
  const x0 = Math.round(BOX.left * W), y0 = Math.round(BOX.top * H);
  const w = Math.round((BOX.right - BOX.left) * W), h = Math.round((BOX.bottom - BOX.top) * H);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.drawImage(img, x0, y0, w, h, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h), p = d.data;
  // "Color to alpha" against white: the least amount of opacity that reproduces the pixel over white.
  let minX = w, minY = h, maxX = 0, maxY = 0;
  for (let i = 0; i < p.length; i += 4) {
    const r = p[i]!, g = p[i + 1]!, b = p[i + 2]!;
    let a = Math.max((255 - r), (255 - g), (255 - b)) / 255;
    if (a < 0.04) a = 0; // paper noise
    if (a > 0) {
      p[i] = Math.round(255 - (255 - r) / a);
      p[i + 1] = Math.round(255 - (255 - g) / a);
      p[i + 2] = Math.round(255 - (255 - b) / a);
      const px = (i / 4) % w, py = Math.floor(i / 4 / w);
      minX = Math.min(minX, px); maxX = Math.max(maxX, px); minY = Math.min(minY, py); maxY = Math.max(maxY, py);
    }
    p[i + 3] = Math.round(a * 255);
  }
  ctx.putImageData(d, 0, 0);
  // Trim to the garland itself, with a 2px margin.
  const tx = Math.max(0, minX - 2), ty = Math.max(0, minY - 2);
  const tw = Math.min(w, maxX + 3) - tx, th = Math.min(h, maxY + 3) - ty;
  const t = document.createElement('canvas'); t.width = tw; t.height = th;
  t.getContext('2d')!.drawImage(c, tx, ty, tw, th, 0, 0, tw, th);
  return { url: t.toDataURL('image/png'), tw, th };
}, { dataUrl, BOX });
await browser.close();
writeFileSync('public/bow.png', Buffer.from(out.url.split(',')[1]!, 'base64'));
console.log(`Wrote public/bow.png (${out.tw}x${out.th}, transparent)`);
