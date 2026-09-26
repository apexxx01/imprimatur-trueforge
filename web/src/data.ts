// Every number on the site comes from here, and everything here comes from real runs (scripts/sync-data.mjs).
import execution from './data/execution.json';
import evidence from './data/evidence.json';
import reportAllow from './data/report-allow.json';
import reportDeny from './data/report-deny.json';
import hunter from './data/hunter.json';
import commits from './data/commits.json';
import allowLog from './data/live-allow.log?raw';
import denyLog from './data/live-deny.log?raw';
import retrySource from './data/retry.js.txt?raw';

export interface Claim { text: string; verified: boolean; how: string }
export interface Report { instrument: string; kind: string; verdict: 'supported' | 'refused'; claims: Claim[]; details?: any }

export const pct = (x: number, d = 2) => `${(x * 100).toFixed(d)}%`;

export const before = {
  commit: execution.before.commit.slice(0, 7),
  mean: execution.before.summary.mean,
  min: execution.before.summary.min,
  max: execution.before.summary.max,
  dups: execution.before.summary.totalDuplicateOrders,
  requests: execution.before.summary.totalRequests,
  rates: execution.before.trials.map((t: { duplicateRate: number }) => t.duplicateRate),
};
export const after = {
  commit: execution.after.commit.slice(0, 7),
  mean: execution.after.summary.mean,
  dups: execution.after.summary.totalDuplicateOrders,
  requests: execution.after.summary.totalRequests,
  rates: execution.after.trials.map((t: { duplicateRate: number }) => t.duplicateRate),
};
export const options = execution.before.options as { trials: number; requests: number; concurrency: number; slowRate: number; seed: number };

export const ev = evidence as any;
export const prior = ev.prior as {
  model: string; statement: string;
  topCluster: { title: string; found: number; of: number };
  runnerUp: { title: string; found: number; of: number } | null;
  tieSensitivity: { note: string } | null;
};
export const ci = ev.execution.before.meanInterval95 as { lower: number; upper: number };
export const zero = ev.execution.bounds.afterZeroEvents as { confidence: number; perRequestN: number; perRequestUpper: number; perTrialN: number; perTrialUpper: number; assumptions: string };
export const checks = ev.sufficiency.checks as { name: string; pass: boolean; detail: string }[];

export const allowReports = (reportAllow as any).reports as Report[];
export const denyReports = (reportDeny as any).reports as Report[];
export const hunterModels = (hunter as any).models as { model: string; runs: number; discriminating: number; failsBoth: number; passesBoth: number; noTest: number }[];
export const history = commits as { hash: string; author: string; date: string; subject: string; body: string }[];
export const retryJs = retrySource;

export interface LogLine { t: string; text: string; tone: 'plain' | 'pause' | 'allow' | 'deny' | 'meta' }
function parseLog(raw: string) {
  const lines: LogLine[] = raw.split('\n').filter((l) => /^\[\+\s*\d+s\]/.test(l)).map((l) => {
    const m = /^\[\+\s*(\d+)s\]\s(.*)$/.exec(l)!;
    const text = m[2];
    const tone: LogLine['tone'] = /PAUSED/.test(text) ? 'pause' : /-> ALLOW|SUPPORTED/.test(text) ? 'allow' : /-> DENY|REFUSED/.test(text) ? 'deny' : /^(turn|TrueForge session|receipts)/.test(text) ? 'meta' : 'plain';
    return { t: `+${m[1].padStart(2, '0')}s`, text: text.replace(/TrueForge session \w+/, 'TrueForge session'), tone };
  });
  const block = raw.split('\n');
  const i = block.findIndex((l) => /^REFUSED\. No action|^\[Imprimatur\] cleared/.test(l));
  const verdict: string[] = [];
  if (i >= 0) for (let j = i; j < block.length && block[j].trim() !== ''; j++) verdict.push(block[j]);
  const receipts = /receipts: (\d+) -> (\d+)/.exec(raw);
  return { lines, verdict, receipts: receipts ? [Number(receipts[1]), Number(receipts[2])] : null };
}
export const allowRun = parseLog(allowLog);
export const denyRun = parseLog(denyLog);

/** The raw run artifacts, for hashing into the certificate. */
export const raw = { evidence, execution, reportAllow, reportDeny };
