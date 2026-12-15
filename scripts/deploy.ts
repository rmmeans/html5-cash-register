// Publish: run every test, build, and push dist/ to the gh-pages branch (served by GitHub Pages).
// Usage: npm run deploy
import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const run = (cmd: string, args: string[], cwd?: string) => execFileSync(cmd, args, { cwd, stdio: 'inherit' });
const out = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: 'utf8' }).trim();

if (out('git', ['status', '--porcelain'])) {
  console.error('Commit or stash your changes first, so the published site matches a commit.');
  process.exit(1);
}

run('npm', ['run', 'check']);
const sha = out('git', ['rev-parse', '--short', 'HEAD']);
const dir = mkdtempSync(join(tmpdir(), 'gh-pages-'));
try {
  run('git', ['fetch', 'origin', 'gh-pages']);
  run('git', ['worktree', 'add', '--detach', dir, 'origin/gh-pages']);
  for (const f of readdirSync(dir)) if (f !== '.git') rmSync(join(dir, f), { recursive: true, force: true });
  cpSync('dist', dir, { recursive: true });
  writeFileSync(join(dir, '.nojekyll'), '');
  run('git', ['add', '-A'], dir);
  if (!out('git', ['-C', dir, 'status', '--porcelain'])) {
    console.log('Site already up to date.');
  } else {
    run('git', ['commit', '-q', '-m', `Built site from ${sha}`], dir);
    run('git', ['push', 'origin', 'HEAD:gh-pages'], dir);
    console.log(`Published ${sha}. Live in about a minute at https://rmmeans.github.io/html5-cash-register/`);
  }
} finally {
  run('git', ['worktree', 'remove', '--force', dir]);
}
