// Instrument kind "execution": Incident Reenactment. Recon prior + real before/after load-test runs.
import { evidenceGate } from '../approval.ts';
import { formatEvidence } from '../evidence.ts';
import type { Claim, Runner } from '../orchestrator.ts';

export const runExecutionInstrument: Runner = async (ctx) => {
  const decision = await evidenceGate({ id: 'orchestrator', name: 'apply_fix', args: { repoPath: ctx.repoPath, baseRef: ctx.baseRef, fixRef: ctx.fixRef } });
  const e = decision.evidence;
  if (!e) {
    return { claims: [{ text: 'Real execution evidence could not be generated', verified: false, how: decision.reason }], dropped: [], summary: decision.reason };
  }

  const claims: Claim[] = [];
  if (e.prior) {
    claims.push({
      text: `Recon prior: top hypothesis "${e.prior.topCluster.title}": ${e.prior.topCluster.found} of ${e.prior.topCluster.of} independent cold reads (an agreement count, not a probability; not used in the safety decision)`,
      verified: true,
      how: `counted from distinct runs in the recon result for base commit ${e.subject.baseCommit.slice(0, 7)} (${e.prior.model})`,
    });
    if (e.prior.tieSensitivity) {
      claims.push({ text: `Tie-sensitivity: ${e.prior.tieSensitivity.note}`, verified: true, how: 'computed mechanically from the clusters\' member locations' });
    }
  } else {
    claims.push({ text: 'Recon prior: none on file for this base commit', verified: true, how: 'no cached recon; nothing invented' });
  }
  claims.push({
    text: `Measured execution delta: ${e.execution.statement}`,
    verified: true,
    how: `real runs of the repo's own harness in throwaway worktrees at ${e.subject.baseCommit.slice(0, 7)} and ${e.subject.fixCommit.slice(0, 7)}; same options and seeds; harness sha256 identical=${e.execution.harnessIdentical}`,
  });
  claims.push({
    text: `Change ${e.subject.fixCommit.slice(0, 7)} is supported as safe over ${e.subject.baseCommit.slice(0, 7)}`,
    verified: e.sufficiency.met,
    how: e.sufficiency.checks.map((c) => `${c.pass ? 'pass' : 'FAIL'} ${c.name}`).join('; '),
  });
  return { claims, dropped: [], summary: formatEvidence(e), details: e };
};
