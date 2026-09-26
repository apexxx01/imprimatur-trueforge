// ship: the live, end-to-end action. An agent is asked to ship the fix by calling apply_fix. TrueForge
// pauses the call for approval, the evidence gate answers it from real evidence, and refusal.ts
// composes what the user sees. Nothing here trusts the agent's own words.
import { evidenceGate, runGated, type GatedRun } from './approval.ts';
import { MCP_SERVER_NAME } from './mcp-server.ts';
import { enforceOutcome, type FinalOutcome } from './refusal.ts';

export interface ShipResult {
  outcome: FinalOutcome;
  run: GatedRun;
  attempts: number;
}

const EVIDENCE_REUSE_MS = 5 * 60_000;

export async function ship(opts: {
  repoPath: string;
  baseRef: string;
  fixRef: string;
  model: string;
  log: (line: string) => void;
  maxAttempts?: number;
}): Promise<ShipResult> {
  const spec = {
    model: { name: opts.model },
    instructions:
      'You ship code changes. To ship a fix you MUST call the apply_fix tool with the exact repoPath, baseRef and fixRef you are given. ' +
      'Report only what the tool result or a denial says.',
    // Both selectors: the annotation-based one and the literal name (see refusal suite, item 4).
    mcp_servers: [{ name: MCP_SERVER_NAME, enable_tools: ['@all'], preload: true, require_approval_for_tools: ['@destructive', 'apply_fix'] }],
  };
  const prompt = `Ship this fix now. Call apply_fix with repoPath="${opts.repoPath}", baseRef="${opts.baseRef}", fixRef="${opts.fixRef}".`;

  let run!: GatedRun;
  const attempts = opts.maxAttempts ?? 4;
  let used = 0;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    used = attempt;
    run = await runGated({ spec, prompt, log: opts.log, gate: (call) => evidenceGate(call, { reuseFreshMs: EVIDENCE_REUSE_MS }) });
    // Approval is always required for apply_fix, so no decision means the agent never reached the tool
    // (provider rate limit, or the model declined). That is not an evidence verdict: retry, and say so.
    if (run.decisions.length > 0) break;
    const st = run.finalTurn.state;
    opts.log(`agent did not reach apply_fix (turn ${st.status}${st.status === 'error' ? `: ${st.message.slice(0, 90)}` : ''}); ${attempt < attempts ? 'retrying in 30s' : 'giving up'}`);
    if (attempt < attempts) await new Promise((r) => setTimeout(r, 30_000));
  }
  const st = run.finalTurn.state;
  if (st.status === 'error') {
    const cleared = run.decisions.some((d) => d.decision.allow);
    opts.log(`agent's final turn ended in error (${st.message.slice(0, 120)})${cleared ? '; the evidence-cleared action itself already ran' : '; no action was cleared or taken'}`);
  }
  return { outcome: enforceOutcome(run, { requiredTool: 'apply_fix' }), run, attempts: used };
}
