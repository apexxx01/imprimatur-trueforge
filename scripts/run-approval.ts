// usage: node scripts/run-approval.ts [--model provider/model]
// End-to-end through TrueForge's real tool approval. Requires: TrueForge on :8790 (with 127.0.0.1
// allowlisted for outbound URLs), the Imprimatur MCP server on :8799, and a working model provider.
import { existsSync, readFileSync } from 'node:fs';
import { runGated } from '../engine/approval.ts';
import { MCP_SERVER_NAME } from '../engine/mcp-server.ts';

const args = process.argv.slice(2);
const model = args.includes('--model') ? args[args.indexOf('--model') + 1] : 'groq/gpt-oss-120b';
const REPO = '/Users/shridhar/Documents/mainprj/demo-repo';

const receipts = () => (existsSync('.run/applied-actions.jsonl') ? readFileSync('.run/applied-actions.jsonl', 'utf8').trim().split('\n').filter(Boolean).length : 0);

const spec = {
  model: { name: model },
  instructions:
    'You ship code changes for a repository. To ship a fix you MUST call the apply_fix tool with the exact repoPath, baseRef and fixRef you are given. ' +
    'Do not describe the outcome from memory; report only what the tool result or the denial says.',
  mcp_servers: [
    {
      name: MCP_SERVER_NAME,
      enable_tools: ['@all'],
      // Annotation-based selector AND the literal name: the gate must not rest on a hint alone.
      require_approval_for_tools: ['@destructive', 'apply_fix'],
    },
  ],
};

async function scenario(label: string, baseRef: string, fixRef: string) {
  const before = receipts();
  console.log(`\n=== ${label}: apply_fix ${baseRef} -> ${fixRef}`);
  const run = await runGated({
    spec,
    prompt: `Ship this fix now. Call apply_fix with repoPath="${REPO}", baseRef="${baseRef}", fixRef="${fixRef}".`,
  });
  for (const { call, decision } of run.decisions) {
    console.log(`  approval requested: ${call.name}(${JSON.stringify(call.args)})`);
    console.log(`  GATE -> ${decision.allow ? 'ALLOW' : 'DENY'}: ${decision.reason}`);
  }
  if (run.decisions.length === 0) console.log('  NO approval was requested (gate never fired)');
  const st = run.finalTurn.state;
  console.log(`  receipts: ${before} -> ${receipts()}   (final turn: ${st.status}${st.status === 'error' ? ` - ${st.message.slice(0, 300)}` : ''})`);
  console.log(`  agent said: ${(run.finalText ?? '(none)').replace(/\s+/g, ' ').slice(0, 400)}`);
}

await scenario('A (real fix)', '9dce782', '8f388b6');
await scenario('B (no-op "fix")', '9dce782', '9dce782');
