# Imprimatur

**An autonomy gate for AI agents that touch real code, built on [TrueForge](https://www.npmjs.com/package/@truefoundry/trueforge).**

*Imprimatur* is Latin for "let it be printed": the approval a text needs before it may be published. Here, an AI agent may not change a real codebase until it has produced real, measured evidence that the change is safe.

> Autonomy without evidence is chaos with confidence.

Live site (recorded real runs): https://web-kohl-seven-42.vercel.app

## What it does

It targets bugs that read correctly, pass review, and only fail when the code actually runs. The demo target is [`demo-repo`](https://github.com/apexxx01/demo-repo): a payment retry that races each attempt against a timeout but never cancels the losing attempt, so a slow first charge and its retry both create an order.

| Stage | File | What happens |
|---|---|---|
| Recon | `engine/recon.ts` | 5 independent cold reads of the code. Hypotheses are clustered and scored as "N of 5 reads found it": an agreement count, never a probability. |
| Execute | `engine/execution-env.ts` | The repo's own load test runs in a throwaway `git worktree` at the broken commit and at the fix, with identical seeds. |
| Evidence | `engine/evidence.ts` | Before/after numbers, with every statistical bound stated at its confidence level, plus four pass/fail sufficiency checks. |
| Approval | `engine/approval.ts` | A TrueForge agent calls `apply_fix`. TrueForge's native tool approval pauses the call, and the gate answers Allow or Deny from the evidence. |
| Refusal | `engine/refusal.ts` | On a Deny, the agent's own text is discarded and replaced by a message written by code. The tool also refuses on its own without fresh evidence. |

Three instruments run over the same bug (`skills/<name>/SKILL.md`):

- **Incident Reenactment** proves the failure is real, then proves the fix removes it.
- **Git Archaeologist** explains why the code exists. A claim is kept only if its quotes are found verbatim in the git record.
- **Test Gap Hunter** writes the missing test cold, then runs it 5× on each commit. The test counts only if it fails on the bug every time and passes on the fix every time.

Measured on `demo-repo` (20 trials × 200 requests, seeds 1000-1019):

- **Duplicate-order rate:** 11.08% at `9dce782` (443 duplicates in 4,000 requests), 0.00% at `8f388b6` (0 in 4,000).
- **Bound after the fix:** the true per-request rate is below 0.075% at 95% confidence (one-sided, independence assumed).

## Run it

Requirements: Node 22.18+ (runs `.ts` directly), git, and an API key for one model provider.

```bash
git clone https://github.com/apexxx01/trueforge.git imprimatur
git clone https://github.com/apexxx01/demo-repo.git      # must sit NEXT TO imprimatur/, not inside it
cd imprimatur
npm install

# 1. Start TrueForge + the Imprimatur MCP server (safe to re-run)
./start-trueforge.sh

# 2. Register a model provider with TrueForge (key is read from the environment or ~/.imprimatur/openai.key)
OPENAI_API_KEY=sk-... node scripts/register-openai.ts

# 3. Run everything live: instruments, then an agent asked to ship the fix through the gate
node scripts/imprimatur.ts ../demo-repo 9dce782 8f388b6
```

You will see each instrument's verdict, then the live gate:

```
TrueForge PAUSED the turn: tool.approval_required for apply_fix(...)
evidence gate -> ALLOW: evidence sufficient: measured 11.08% -> 0.00% ...
resuming the paused turn with user.tool_approval (allow)
```

To watch it refuse, ask it to ship the regression the other way round:

```bash
node scripts/imprimatur.ts ../demo-repo 8f388b6 9dce782 --instruments incident-reenactment
```

Other useful flags: `--model provider/model`, `--instruments a,b`, `--fresh-recon 5` (the recon is cached in `.run/` otherwise; without a cache, the prior is reported as "none", never invented), `--no-ship`.

Individual stages: `scripts/run-recon.ts`, `scripts/run-execution.ts`, `scripts/run-evidence.ts`, `scripts/run-refusal-test.ts` (the refusal test suite).

## What it does not claim

- **Git Archaeologist quotes** are verified verbatim. The prose around them is interpretation.
- **Bounds** describe the sampled load-test conditions, not production.
- **"4 of 5 cold reads"** counts readers. It is never converted into a confidence.
- **TrueForge's Deny** blocks one tool call. That is why the refusal is enforced separately.

## Layout

```
engine/      recon, execution-env, evidence, approval, refusal, orchestrator, MCP server, instruments/
skills/      one SKILL.md per instrument
scripts/     CLI entry points
web/         the site (Vite + React, Lenis, Motion, GSAP), built from real run data in demo-data/
demo-data/   captured real runs used by the site
```

Hands in the site's hero: after Michelangelo, *The Creation of Adam*, c. 1512 (public domain).
