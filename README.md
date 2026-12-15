# Makers Market Register

A cash register for a kids' market table. It runs as a web app on iPhone, works offline, and saves everything on the phone.

- **Sell:** tap items to build an order, then take **Cash** (it shows the change to give back) or **Venmo**.
- **Cash Bag:** what should be in the bag (starting cash + cash sales − payouts ± other cash in/out), plus a bill-by-bill count that shows if you're over or short.
- **Kids:** profit = sales − materials − expenses. Shared profit splits evenly between the kids. Items or expenses can be marked for one child. **Pay** hands a kid cash from the bag and tracks what they're still owed.
- **Report:** totals by payment type and by item, every sale (tap one to undo it), and a CSV or text summary to share.
- **Setup:** items (price, materials cost, which kid), kids, starting cash, backup and restore, start a new event.

## Use it on an iPhone

1. Open the GitHub Pages URL in Safari.
2. Tap **Share → Add to Home Screen**.
3. Open it from the home screen and set it up *there*. On iPhone, the home screen app keeps its own data, separate from Safari.

After the first open it works with no signal.

## Develop

Everything is TypeScript. Money is stored as integer cents.

```sh
npm install
npx playwright install webkit chromium   # once, for end-to-end tests
npm run check      # type check + unit tests + build + Playwright (iPhone 16 Pro WebKit, Chromium)
npm run serve      # build and serve dist/ at http://localhost:8080
node scripts/screenshots.ts out/   # screenshot every screen on iPhone 16 Pro and iPad 9th gen
node scripts/make-background.ts flyer.png   # rebuild public/flyer-bg.png from the flyer, address removed
node scripts/make-icons.ts                 # rebuild the home screen icons from flyer-bg.png + bow.png
node scripts/make-bow.ts flyer.png         # cut the bow garland from the flyer with a transparent background
```

| Path | What it is |
| --- | --- |
| `src/calc.ts` | All money math: change, drawer, item report, even split, kid earnings |
| `src/merge.ts` | Merging two phones' data (for future sync): no double counting, undo is kept, newest edit wins |
| `src/store.ts` | localStorage persistence and upgrades of older saves |
| `src/main.ts` | The interface |
| `tests/` | Unit tests (`node --test`) |
| `e2e/` | Playwright end-to-end tests |

## Deploy

```sh
npm run deploy     # runs every test, builds, and pushes dist/ to the gh-pages branch
npm run e2e:live   # runs the end-to-end tests against the live site
```

GitHub Pages serves the `gh-pages` branch (Settings → Pages → Deploy from a branch → `gh-pages`, `/ (root)`).
Each push to `main` also runs every test in GitHub Actions (free for public repos).
