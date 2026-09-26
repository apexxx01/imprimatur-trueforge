// Instrument kind "testgen": Test Gap Hunter. Self-directed: the model reads the code and its existing tests
// COLD (no recon, no hints, no harness), picks a coverage gap, and writes one new test. The test is then run for
// real at the base commit and at the fixed commit to MEASURE whether it detects the defect. The model's opinion
// about its own test is never reported: only the measured outcomes are.
import { mkdirSync, writeFileSync } from 'node:fs';
import { runTestFileAtRef, type TestRun, type TestRunsResult } from '../execution-env.ts';
import { readTree } from '../recon.ts';
import { fill } from '../skills.ts';
import { complete } from '../tf-client.ts';
import type { Claim, Runner } from '../orchestrator.ts';

const REPEATS = 5;
const MAX_REPAIRS = 2;
const MAX_TEST_CHARS = 20_000;

interface Generated {
  gap: string;
  rationale: string;
  file: string;
  code: string;
}

export function parseGenerated(text: string): Generated {
  const gap = /^GAP:\s*(.+)$/m.exec(text)?.[1]?.trim();
  const rationale = /^RATIONALE:\s*([\s\S]*?)^FILE:/m.exec(text)?.[1]?.trim();
  const file = /^FILE:\s*(\S+)\s*$/m.exec(text)?.[1]?.trim().replace(/`/g, '');
  const code = /```(?:js|javascript)?\n([\s\S]*?)```/.exec(text)?.[1];
  if (!gap || !rationale || !file || !code) throw new Error('reply did not follow the GAP / RATIONALE / FILE / code-fence format');
  if (!/^test\/[\w.-]+\.test\.js$/.test(file)) throw new Error(`FILE must be test/<name>.test.js, got "${file}"`);
  if (code.length > MAX_TEST_CHARS) throw new Error('test file is too large');
  return { gap, rationale, file, code };
}

const count = (runs: TestRun[], f: (r: TestRun) => boolean) => runs.filter(f).length;

export const runTestgenInstrument: Runner = async (ctx) => {
  // Cold read: the same view recon gets. The harness under scripts/ is withheld because it names the failure metric.
  const { commit, files } = readTree(ctx.repoPath, ctx.baseRef);
  const source = files.map((f) => `=== ${f.path} ===\n${f.content}`).join('\n\n');
  const prompt = fill(ctx.skill.body, { source });
  // The cap exists only for Groq's free-tier per-minute token budget (input + output). Other providers use their model's own limits.
  const spec = {
    model: { name: ctx.model, params: ctx.model.startsWith('groq/') ? { max_tokens: 4500 } : {} },
    instructions: 'You are a careful test engineer. Follow the reply format exactly.',
  };

  // 1. Generate. A test that CRASHES (syntax error, bad import) is not a test yet, so the model may repair it,
  //    up to MAX_REPAIRS times. A test that runs and passes is never regenerated: no cherry-picking.
  let text = (await complete(spec, prompt)).text;
  let gen = parseGenerated(text);
  let atBase: TestRunsResult = await runTestFileAtRef({ repoPath: ctx.repoPath, ref: ctx.baseRef, file: { path: gen.file, content: gen.code }, repeats: REPEATS });
  let repairs = 0;
  while (repairs < MAX_REPAIRS && atBase.runs.every((r) => !r.passed && !r.assertionFailure)) {
    repairs++;
    const err = atBase.runs[0].output;
    text = (await complete(spec, `${prompt}\n\nYour previous attempt crashed before it could assert anything (it is broken, not failing):\n${err}\n\nPrevious attempt:\n${text}\n\nFix it and reply in the same format.`)).text;
    gen = parseGenerated(text);
    atBase = await runTestFileAtRef({ repoPath: ctx.repoPath, ref: ctx.baseRef, file: { path: gen.file, content: gen.code }, repeats: REPEATS });
  }

  // 2. Validate against the fixed commit. The fix is used only here, to measure the test; the model never saw it.
  const atFix = await runTestFileAtRef({ repoPath: ctx.repoPath, ref: ctx.fixRef, file: { path: gen.file, content: gen.code }, repeats: REPEATS });

  mkdirSync('.run/testgap', { recursive: true });
  const saved = `.run/testgap/${commit.slice(0, 7)}-${gen.file.split('/').pop()}`;
  writeFileSync(saved, gen.code);

  // 3. Claims: only measured outcomes.
  const b = atBase.runs;
  const f = atFix.runs;
  const bFailAssert = count(b, (r) => !r.passed && r.assertionFailure);
  const bCrash = count(b, (r) => !r.passed && !r.assertionFailure);
  const bPass = count(b, (r) => r.passed);
  const fPass = count(f, (r) => r.passed);
  const ex = atBase.existing;
  const claims: Claim[] = [];
  if (ex) {
    claims.push({
      text: `Existing suite at ${commit.slice(0, 7)} (${atBase.existingFiles.join(', ')}): ${ex.tests} test(s), ${ex.fail === 0 && ex.passed ? 'all pass' : `${ex.fail} failing`}`,
      verified: true,
      how: `measured: node --test in a throwaway worktree, exit code ${ex.exitCode}`,
    });
  }
  claims.push({
    text: `New test ${gen.file} at base ${commit.slice(0, 7)}: passed ${bPass}/${REPEATS}, failed on an assertion ${bFailAssert}/${REPEATS}, crashed ${bCrash}/${REPEATS}`,
    verified: true,
    how: `measured: ${REPEATS} runs in a throwaway worktree (${repairs} crash-repair attempt(s) used)`,
  });
  claims.push({
    text: `New test ${gen.file} at fix ${atFix.commit.slice(0, 7)}: passed ${fPass}/${REPEATS}`,
    verified: true,
    how: `measured: ${REPEATS} runs in a throwaway worktree`,
  });
  const detects = bFailAssert === REPEATS && fPass === REPEATS;
  claims.push({
    text: `The new test closes the coverage gap: it fails on the buggy commit and passes on the fixed one`,
    verified: detects,
    how: detects
      ? `fails by assertion ${bFailAssert}/${REPEATS} at base, passes ${fPass}/${REPEATS} at fix`
      : bPass > 0
        ? `the test PASSED on the buggy commit in ${bPass}/${REPEATS} runs, so it does not catch the defect; the gap it chose: "${gen.gap}"`
        : bCrash > 0
          ? `the test crashed in ${bCrash}/${REPEATS} runs at base: it is broken, not detecting anything`
          : `fails at base ${bFailAssert}/${REPEATS} but passes at fix only ${fPass}/${REPEATS}: not a clean discriminator`,
  });

  const summary = [`gap chosen (cold, by ${ctx.model}): ${gen.gap}`, `rationale: ${gen.rationale}`, `test saved to ${saved}`, ...claims.filter((c) => c.verified).map((c) => `- ${c.text}`)].join('\n');
  return { claims, dropped: [], summary, details: { gap: gen.gap, rationale: gen.rationale, file: gen.file, saved, repairs, base: summarize(atBase), fix: summarize(atFix) } };
};

function summarize(r: TestRunsResult) {
  return { commit: r.commit, existing: r.existing && { tests: r.existing.tests, pass: r.existing.pass, fail: r.existing.fail }, runs: r.runs.map((x) => ({ passed: x.passed, assertionFailure: x.assertionFailure, ms: x.ms })), lastOutputTail: r.runs[0]?.output.slice(-600) };
}
