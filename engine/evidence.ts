// evidence: turn a recon result and two real load-test runs into reportable evidence.
//
// Two quantities, deliberately never blended into one number:
//   prior      - "N of R independent cold reads" found the top hypothesis. An agreement
//                count, not a probability, and it does not feed the sufficiency checks.
//   execution  - measured duplicate-order rates before/after, with any statistical bound
//                stated together with its confidence level and its assumptions.
import type { Cluster, ReconResult } from './recon.ts';
import type { ExecutionResult, LoadTestSummary } from './execution-env.ts';

export const CONFIDENCE = 0.95;

// ---- statistics -------------------------------------------------------------------

/** Two-sided 95% Student-t critical values by degrees of freedom. */
const T95: Record<number, number> = {
  1: 12.706, 2: 4.303, 3: 3.182, 4: 2.776, 5: 2.571, 6: 2.447, 7: 2.365, 8: 2.306, 9: 2.262, 10: 2.228,
  11: 2.201, 12: 2.179, 13: 2.16, 14: 2.145, 15: 2.131, 16: 2.12, 17: 2.11, 18: 2.101, 19: 2.093, 20: 2.086,
  21: 2.08, 22: 2.074, 23: 2.069, 24: 2.064, 25: 2.06, 26: 2.056, 27: 2.052, 28: 2.048, 29: 2.045, 30: 2.042,
};

/** 95% t-interval for the mean of per-trial rates (trials use different seeds, so they are the replicates). */
export function meanInterval95(values: number[]) {
  const n = values.length;
  const mean = values.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1));
  const t = T95[n - 1] ?? 1.96;
  const half = (t * sd) / Math.sqrt(n);
  return { mean, lower: Math.max(0, mean - half), upper: mean + half, n };
}

/**
 * Exact one-sided upper confidence bound on a probability after observing 0 events
 * in n independent trials: solves (1 - p)^n = 1 - confidence. ("Rule of three" is the
 * approximation 3/n at 95%.)
 */
export function zeroEventUpperBound(n: number, confidence = CONFIDENCE) {
  return 1 - (1 - confidence) ** (1 / n);
}

// ---- prior: tie sensitivity -------------------------------------------------------

export interface TieSensitivity {
  /** Top two clusters have the same score, so their order rests on tie-breaking. */
  tied: boolean;
  candidates: {
    hypothesis: string;
    location: string;
    run: number;
    filedIn: number;
    spans: number;
    ifAlsoCountedInOther: { cluster: number; score: string }[];
  }[];
  note: string;
}

const fileOf = (loc: string) => loc.split(':')[0];
const modalFile = (c: Cluster) => {
  const counts = new Map<string, number>();
  for (const m of c.members) counts.set(fileOf(m.location), (counts.get(fileOf(m.location)) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
};

/**
 * The clusterer must file each hypothesis in exactly one cluster. A hypothesis located in the
 * other top cluster's usual file may span both. Report how each score would move if it were
 * counted in both. Location-based, so it flags candidates and does not decide anything.
 */
export function tieSensitivity(clusters: Cluster[], runs: number): TieSensitivity | null {
  if (clusters.length < 2) return null;
  const [a, b] = clusters;
  const tied = a.score.found === b.score.found;
  const pair: [Cluster, Cluster][] = [[a, b], [b, a]];
  const candidates: TieSensitivity['candidates'] = [];
  for (const [own, other] of pair) {
    for (const m of own.members) {
      if (fileOf(m.location) === modalFile(own) || fileOf(m.location) !== modalFile(other)) continue;
      const otherRuns = new Set([...other.runsFound, m.run]);
      candidates.push({
        hypothesis: m.id,
        location: m.location,
        run: m.run,
        filedIn: own.rank,
        spans: other.rank,
        ifAlsoCountedInOther: [
          { cluster: other.rank, score: `${otherRuns.size} of ${runs}` },
          { cluster: own.rank, score: `${own.runsFound.length} of ${runs} (unchanged)` },
        ],
      });
    }
  }
  const note = tied
    ? `Top two clusters tie at ${a.score.found} of ${runs}. Their order is decided by a tie-break, and the ` +
      `clusterer's forced single-cluster assignment can move a score by one read` +
      (candidates.length
        ? ` (${candidates.map((c) => `${c.hypothesis} at ${c.location} is filed in cluster ${c.filedIn} but sits in cluster ${c.spans}'s file`).join('; ')}).`
        : '.')
    : `Top two clusters differ (${a.score.found} vs ${b.score.found} of ${runs}); a forced single-cluster assignment could still move a score by one read.`;
  return { tied, candidates, note };
}

// ---- assembling the evidence ------------------------------------------------------

export interface SufficiencyCheck {
  name: string;
  pass: boolean;
  detail: string;
}

export interface Evidence {
  subject: { repoPath: string; baseRef: string; baseCommit: string; fixRef: string; fixCommit: string };
  /** null when no recon exists for this base commit; never invented. */
  prior: {
    /** Not fed into `sufficiency`: agreement across reads is not a probability. */
    gating: false;
    model: string;
    statement: string;
    topCluster: { title: string; found: number; of: number };
    runnerUp: { title: string; found: number; of: number } | null;
    tieSensitivity: TieSensitivity | null;
  } | null;
  execution: {
    options: ExecutionResult['options'];
    before: LoadTestSummary & { commit: string; trials: number; meanInterval95: { lower: number; upper: number } };
    after: LoadTestSummary & { commit: string; trials: number };
    /** after.mean - before.mean, in percentage points. */
    deltaMeanPctPoints: number;
    harnessIdentical: boolean;
    bounds: {
      afterZeroEvents: {
        confidence: number;
        perRequestUpper: number;
        perRequestN: number;
        perTrialUpper: number;
        perTrialN: number;
        assumptions: string;
      } | null;
    };
    statement: string;
  };
  sufficiency: { met: boolean; checks: SufficiencyCheck[] };
}

const pct = (x: number, d = 2) => `${(x * 100).toFixed(d)}%`;
const level = `${CONFIDENCE * 100}%`;

export function buildEvidence(input: {
  repoPath: string;
  recon?: ReconResult | null;
  before: ExecutionResult;
  after: ExecutionResult;
}): Evidence {
  const { recon, before, after } = input;
  const [top, second] = recon?.clusters ?? [];
  const bRates = before.trials.map((t) => t.duplicateRate);
  const aRates = after.trials.map((t) => t.duplicateRate);
  const bCi = meanInterval95(bRates);

  const harnessIdentical =
    before.harnessSha256 === after.harnessSha256 && JSON.stringify(before.options) === JSON.stringify(after.options);
  const afterZero = after.summary.totalDuplicateOrders === 0;
  const zero = afterZero
    ? {
        confidence: CONFIDENCE,
        perRequestN: after.summary.totalRequests,
        perRequestUpper: zeroEventUpperBound(after.summary.totalRequests),
        perTrialN: after.trials.length,
        perTrialUpper: zeroEventUpperBound(after.trials.length),
        assumptions:
          'Exact one-sided bound for 0 events in n independent trials. Per-request treats the requests as independent ' +
          '(they share a gateway and a concurrency pool, so this is an approximation). Per-trial is the more conservative ' +
          'unit. Both describe only the sampled conditions (seeds, 10% slow-call rate, concurrency 50), not production.',
      }
    : null;

  const deltaPP = (after.summary.mean - before.summary.mean) * 100;
  const statement =
    `Mean duplicate-order rate ${pct(before.summary.mean)} before (${before.summary.totalDuplicateOrders} duplicate orders in ` +
    `${before.summary.totalRequests} requests, ${before.trials.length} trials) vs ${pct(after.summary.mean)} after ` +
    `(${after.summary.totalDuplicateOrders} in ${after.summary.totalRequests} requests, ${after.trials.length} trials). ` +
    `Before range ${pct(before.summary.min)}-${pct(before.summary.max)}; ${level} interval for the before mean ` +
    `${pct(bCi.lower)}-${pct(bCi.upper)} (t-interval over trials). ` +
    (zero
      ? `After: 0 duplicates in ${zero.perRequestN} requests, so the true per-request rate is below ${pct(zero.perRequestUpper, 3)} ` +
        `at ${level} confidence (one-sided, independence assumed); per 200-request trial, the chance of any duplicate is below ` +
        `${pct(zero.perTrialUpper, 1)} at ${level} confidence (n=${zero.perTrialN} trials).`
      : `After: ${pct(after.summary.mean)} observed; no zero-event bound applies.`);

  const checks: SufficiencyCheck[] = [
    {
      name: 'same-harness-and-options',
      pass: harnessIdentical,
      detail: `harness sha256 ${before.harnessSha256 === after.harnessSha256 ? 'identical' : 'DIFFERS'}; options ${JSON.stringify(before.options) === JSON.stringify(after.options) ? 'identical' : 'DIFFER'}`,
    },
    {
      name: 'failure-reproduced-before',
      pass: bCi.lower > 0,
      detail: `${level} interval for before mean is ${pct(bCi.lower)}-${pct(bCi.upper)}; passes if the lower bound is above 0`,
    },
    {
      name: 'every-after-trial-below-every-before-trial',
      pass: Math.max(...aRates) < Math.min(...bRates),
      detail: `max after-trial rate ${pct(Math.max(...aRates))} vs min before-trial rate ${pct(Math.min(...bRates))} (distribution-free)`,
    },
    {
      name: 'after-bound-tight-enough',
      pass: zero !== null && zero.perRequestUpper < 0.01,
      detail: zero
        ? `zero-event upper bound ${pct(zero.perRequestUpper, 3)} at ${level} confidence; passes if below 1%`
        : 'duplicates were observed after the change, so no zero-event bound exists',
    },
  ];

  return {
    subject: {
      repoPath: input.repoPath,
      baseRef: before.ref,
      baseCommit: before.commit,
      fixRef: after.ref,
      fixCommit: after.commit,
    },
    prior: !recon || !top ? null : {
      gating: false,
      model: recon.model,
      statement: `top hypothesis: ${top.score.label}`,
      topCluster: { title: top.title, found: top.score.found, of: top.score.of },
      runnerUp: second ? { title: second.title, found: second.score.found, of: second.score.of } : null,
      tieSensitivity: tieSensitivity(recon.clusters, recon.runs),
    },
    execution: {
      options: before.options,
      before: {
        ...before.summary,
        commit: before.commit,
        trials: before.trials.length,
        meanInterval95: { lower: bCi.lower, upper: bCi.upper },
      },
      after: { ...after.summary, commit: after.commit, trials: after.trials.length },
      deltaMeanPctPoints: deltaPP,
      harnessIdentical,
      bounds: { afterZeroEvents: zero },
      statement,
    },
    sufficiency: { met: checks.every((c) => c.pass), checks },
  };
}

export function formatEvidence(e: Evidence): string {
  const p = e.prior;
  const priorLines = p
    ? [
        `    ${p.statement}   (${p.model})`,
        `    #1 ${p.topCluster.found} of ${p.topCluster.of}: ${p.topCluster.title}`,
        ...(p.runnerUp ? [`    #2 ${p.runnerUp.found} of ${p.runnerUp.of}: ${p.runnerUp.title}`] : []),
        ...(p.tieSensitivity ? [`    tie-sensitivity: ${p.tieSensitivity.note}`] : []),
        ...(p.tieSensitivity?.candidates.map(
          (c) =>
            `      ${c.hypothesis} (${c.location}) counted also in cluster ${c.ifAlsoCountedInOther[0].cluster} -> ${c.ifAlsoCountedInOther[0].score}`,
        ) ?? []),
      ]
    : ['    none: no recon exists for this base commit'];
  const lines = [
    `EVIDENCE  ${e.subject.baseCommit.slice(0, 7)} -> ${e.subject.fixCommit.slice(0, 7)}`,
    '',
    '(1) RECON PRIOR  [agreement count, not a probability; not used in the sufficiency checks]',
    ...priorLines,
    '',
    '(2) EXECUTION DELTA  [measured]',
    `    ${e.execution.statement}`,
    `    delta of means: ${e.execution.deltaMeanPctPoints.toFixed(2)} percentage points`,
    ...(e.execution.bounds.afterZeroEvents ? [`    bound assumptions: ${e.execution.bounds.afterZeroEvents.assumptions}`] : []),
    '',
    `SUFFICIENCY  ${e.sufficiency.met ? 'MET' : 'NOT MET'}`,
    ...e.sufficiency.checks.map((c) => `    [${c.pass ? 'pass' : 'FAIL'}] ${c.name}: ${c.detail}`),
  ];
  return lines.join('\n');
}
