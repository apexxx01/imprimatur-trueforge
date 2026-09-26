// Copies REAL run output into src/data so the site renders measured numbers, never mock data.
// Prefers the freshest live run in ../.run, falls back to the snapshot in ../demo-data.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const root = resolve(web, '..');
const demoRepo = resolve(root, '..', 'demo-repo');
const out = (f) => resolve(web, 'src/data', f);
const pick = (...cands) => cands.map((c) => resolve(root, c)).find(existsSync);

const files = {
  'report-allow.json': pick('.run/report-9dce782-8f388b6.json', 'demo-data/report-allow.json'),
  'report-deny.json': pick('.run/report-8f388b6-9dce782.json', 'demo-data/report-deny.json'),
  'evidence.json': pick('.run/gate-evidence-9dce782-vs-8f388b6.json', 'demo-data/evidence.json'),
  'execution.json': pick('demo-data/execution.json', '.run/execution-9dce782-vs-8f388b6.json'),
  'hunter.json': pick('demo-data/hunter.json'),
  'live-allow.log': pick('demo-data/live-allow.log'),
  'live-deny.log': pick('demo-data/live-deny.log'),
};
// Everything copied here ships on a public site: strip absolute local paths, and refuse anything key-shaped.
const LOCAL = resolve(root, '..') + '/';
const SECRET = /sk-proj-|sk-[A-Za-z0-9]{20,}|gsk_[A-Za-z0-9]{10,}|AIza[A-Za-z0-9_-]{16,}|"api_key"/;
for (const [name, src] of Object.entries(files)) {
  if (!src) throw new Error(`sync-data: no source for ${name}`);
  const text = readFileSync(src, 'utf8').replaceAll(LOCAL, '');
  if (SECRET.test(text)) throw new Error(`sync-data: ${name} contains something key-shaped; refusing to ship it`);
  writeFileSync(out(name), text);
  console.log(`sync-data: ${name} <- ${src.replace(root + '/', '')}`);
}

const git = (...a) => execFileSync('git', ['-C', demoRepo, ...a], { encoding: 'utf8' });
const commits = git('log', '--reverse', '--format=%h%x1f%an%x1f%aI%x1f%s%x1f%b%x1e', 'main')
  .split('\x1e').map((s) => s.trim()).filter(Boolean)
  .map((s) => { const [hash, author, date, subject, body] = s.split('\x1f'); return { hash, author, date, subject, body: body.trim() }; });
writeFileSync(out('commits.json'), JSON.stringify(commits, null, 1));
writeFileSync(out('retry.js.txt'), git('show', '6c0a980:src/retry.js'));
console.log(`sync-data: commits.json (${commits.length}) + retry.js @ 6c0a980 from demo-repo`);
