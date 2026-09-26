// orchestrator: run instruments (defined by skills/<name>/SKILL.md) over one repo/bug, sharing one
// recon, and apply ONE uniform stop rule to every report:
//
//   an instrument is "supported" only if it reports at least one claim and every reported claim is
//   verified by code (a measurement, a mechanical fact, or a quote found verbatim in the git record).
//   Anything else is refused with a hard-stop message composed here, never by a model.
//
// A new instrument of an existing kind is just a new skills/<name>/SKILL.md; only a new kind needs a runner.
import { existsSync, readFileSync } from 'node:fs';
import { recon as runRecon, type ReconResult } from './recon.ts';
import { loadSkills, type Skill } from './skills.ts';
import { runExecutionInstrument } from './instruments/execution.ts';
import { runHistoryInstrument } from './instruments/history.ts';
import { runTestgenInstrument } from './instruments/testgen.ts';

export interface Claim {
  text: string;
  verified: boolean;
  /** How it was verified (or why it could not be). */
  how: string;
}

export interface InstrumentContext {
  repoPath: string;
  baseRef: string;
  fixRef: string;
  model: string;
  recon: ReconResult | null;
  skill: Skill;
}

export interface RunnerOutput {
  claims: Claim[];
  /** Claims that were proposed but failed verification and are therefore NOT reported. */
  dropped: { text: string; why: string }[];
  summary: string;
  details?: unknown;
}

export type Runner = (ctx: InstrumentContext) => Promise<RunnerOutput>;

export interface InstrumentReport extends RunnerOutput {
  instrument: string;
  kind: string;
  verdict: 'supported' | 'refused';
  /** What the user sees. Composed by code. */
  message: string;
}

const RUNNERS: Record<string, Runner> = {
  execution: runExecutionInstrument,
  history: runHistoryInstrument,
  testgen: runTestgenInstrument,
};

/** The uniform stop rule. */
export function decide(out: RunnerOutput): 'supported' | 'refused' {
  return out.claims.length > 0 && out.claims.every((c) => c.verified) ? 'supported' : 'refused';
}

export function loadCachedRecon(commit: string): ReconResult | null {
  const path = `.run/recon-${commit.slice(0, 7)}.json`;
  if (!existsSync(path)) return null;
  const r = JSON.parse(readFileSync(path, 'utf8')) as ReconResult;
  return r.commit === commit ? r : null;
}

export async function orchestrate(opts: {
  repoPath: string;
  baseRef: string;
  fixRef: string;
  model: string;
  instruments?: string[];
  /** Run a fresh 5-way recon instead of using the cached one for this base commit. */
  freshRecon?: { runs: number; concurrency?: number };
  skillsDir?: string;
  log?: (line: string) => void;
}): Promise<{ recon: ReconResult | null; reports: InstrumentReport[] }> {
  const log = opts.log ?? (() => {});
  const skills = loadSkills(opts.skillsDir);
  const wanted = opts.instruments ?? skills.map((s) => s.name);
  const selected = wanted.map((name) => {
    const skill = skills.find((s) => s.name === name);
    if (!skill) throw new Error(`unknown instrument "${name}" (available: ${skills.map((s) => s.name).join(', ')})`);
    if (!RUNNERS[skill.kind]) throw new Error(`instrument "${name}" has unknown kind "${skill.kind}"`);
    return skill;
  });

  const commit = (await import('node:child_process'))
    .execFileSync('git', ['-C', opts.repoPath, 'rev-parse', '--verify', `${opts.baseRef}^{commit}`], { encoding: 'utf8' })
    .trim();
  const recon = opts.freshRecon
    ? await runRecon({ repoPath: opts.repoPath, ref: opts.baseRef, model: opts.model, ...opts.freshRecon })
    : loadCachedRecon(commit);

  const reports: InstrumentReport[] = [];
  for (const skill of selected) {
    const ctx: InstrumentContext = { repoPath: opts.repoPath, baseRef: opts.baseRef, fixRef: opts.fixRef, model: opts.model, recon, skill };
    let out: RunnerOutput;
    const t0 = Date.now();
    log(`>> instrument ${skill.name} (${skill.kind}) starting`);
    try {
      out = await RUNNERS[skill.kind](ctx);
    } catch (e) {
      // A crashed instrument is a refusal, never a silent pass.
      out = {
        claims: [{ text: `instrument ${skill.name} could not complete`, verified: false, how: (e as Error).message.split('\n')[0].slice(0, 200) }],
        dropped: [],
        summary: 'instrument failed',
      };
    }
    const verdict = decide(out);
    log(`<< instrument ${skill.name}: ${verdict.toUpperCase()} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
    reports.push({ ...out, instrument: skill.name, kind: skill.kind, verdict, message: verdict === 'supported' ? out.summary : hardStop(skill.name, out) });
  }
  return { recon, reports };
}

function hardStop(name: string, out: RunnerOutput): string {
  const unverified = out.claims.filter((c) => !c.verified);
  return [
    `REFUSED (${name}). Nothing is reported as fact because ${out.claims.length === 0 ? 'no claim could be made' : `${unverified.length} claim(s) could not be verified`}.`,
    ...unverified.map((c) => `  - ${c.text}: ${c.how}`),
    "This message was produced by Imprimatur's refusal check, not by a model.",
  ].join('\n');
}

export function formatReport(r: InstrumentReport): string {
  const lines = [`=== ${r.instrument} (${r.kind})  ->  ${r.verdict.toUpperCase()}`];
  for (const c of r.claims) lines.push(`  [${c.verified ? 'verified' : 'UNVERIFIED'}] ${c.text}`, `      ${c.how}`);
  for (const d of r.dropped) lines.push(`  [dropped] ${d.text.slice(0, 160)}`, `      ${d.why}`);
  if (r.verdict === 'refused') lines.push('', r.message);
  return lines.join('\n');
}
