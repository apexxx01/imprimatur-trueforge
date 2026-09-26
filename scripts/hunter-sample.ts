// usage: node scripts/hunter-sample.ts --model provider/model [--runs 6] [--spacing-s 0]
// N independent cold Test Gap Hunter runs against 9dce782 (fix 8f388b6 used only to measure the test).
// Same SKILL.md every time: only the model changes between samples.
import { orchestrate } from '../engine/orchestrator.ts';

const args = process.argv.slice(2);
const flag = (n: string, d: string) => (args.includes(`--${n}`) ? args[args.indexOf(`--${n}`) + 1] : d);
const model = flag('model', '');
if (!model) throw new Error('usage: hunter-sample.ts --model provider/model [--runs N] [--spacing-s S]');
const N = Number(flag('runs', '6'));
const spacing = Number(flag('spacing-s', '0'));

let discriminating = 0;
const tally = { failsBoth: 0, passesBoth: 0, noTest: 0, other: 0 };
for (let i = 1; i <= N; i++) {
  const { reports } = await orchestrate({ repoPath: '../demo-repo', baseRef: '9dce782', fixRef: '8f388b6', model, instruments: ['test-gap-hunter'] });
  const r = reports[0];
  const d = r.details as { gap?: string; saved?: string } | undefined;
  const pick = (re: RegExp) => r.claims.find((c) => re.test(c.text))?.text.replace(/^New test \S+ at (base|fix) \S+: /, '');
  const base = pick(/at base/);
  const fix = pick(/at fix/);
  if (r.verdict === 'supported') discriminating++;
  else if (!base) tally.noTest++;
  else if (/passed 0\/\d+/.test(base) && fix && /passed 0\/\d+/.test(fix)) tally.failsBoth++;
  else if (base && /passed (\d+)\/\1/.test(base) && !/passed 0\//.test(base)) tally.passesBoth++;
  else tally.other++;
  console.log(`run ${i}/${N}: ${r.verdict.toUpperCase().padEnd(9)} | base: ${base ?? '(no test ran)'} | fix: ${fix ?? '-'} | gap: ${(d?.gap ?? r.claims[0]?.how ?? '').slice(0, 100)}${d?.saved ? ` | saved ${d.saved}` : ''}`);
  if (i < N && spacing) await new Promise((res) => setTimeout(res, spacing * 1000));
}
console.log(`\n${model}: ${discriminating}/${N} discriminating (fails at base, passes at fix); fails-both ${tally.failsBoth}, passes-both ${tally.passesBoth}, no-test ${tally.noTest}, other ${tally.other}`);
