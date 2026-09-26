// recon: cold static reads of a repo at a fixed ref -> clustered hypotheses,
// scored by how many independent cold reads found them.
//
// The model's self-reported confidence is neither requested nor stored: it was
// measured to be uncalibrated (0.85-0.95 for everything). The only score is
// agreement: "N of R independent cold reads".
import { execFileSync } from 'node:child_process';
import { extractJson } from './json.ts';
import { complete, type AgentSpec } from './tf-client.ts';

/** Paths withheld from the cold read: they name the metric under test. */
const DEFAULT_EXCLUDE = [/^scripts\//, /^\.git/];
const READABLE = /\.(js|mjs|cjs|ts|json|md)$/;
const MAX_FILE_BYTES = 40_000;

export interface Hypothesis {
  /** Unique across the pool, e.g. "r3h2" = run 3, hypothesis 2 (in that run's order). */
  id: string;
  run: number;
  positionInRun: number;
  title: string;
  location: string;
  mechanism: string;
  failureScenario: string;
  whyMightBeWrong: string;
  howToConfirm: string;
}

export interface Cluster {
  rank: number;
  title: string;
  /** Distinct runs (1-based) in which this cluster appeared at all. */
  runsFound: number[];
  /** Score: number of distinct runs that found it. Not a probability. */
  score: { found: number; of: number; label: string };
  members: Hypothesis[];
}

export interface ReconResult {
  repoPath: string;
  ref: string;
  commit: string;
  filesRead: string[];
  model: string;
  runs: number;
  clusters: Cluster[];
  tokens: { reads: number; clustering: number };
}

const git = (repoPath: string, ...args: string[]) =>
  execFileSync('git', ['-C', repoPath, ...args], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });

/** Read the tree at `ref` straight from the object store: no checkout, no history. */
export function readTree(repoPath: string, ref: string, exclude = DEFAULT_EXCLUDE) {
  const commit = git(repoPath, 'rev-parse', '--verify', `${ref}^{commit}`).trim();
  const names = git(repoPath, 'ls-tree', '-r', '--name-only', commit).split('\n').filter(Boolean);
  const files = names
    .filter((n) => READABLE.test(n) && !exclude.some((re) => re.test(n)))
    .map((path) => ({ path, content: git(repoPath, 'show', `${commit}:${path}`) }))
    .filter((f) => f.content.length <= MAX_FILE_BYTES);
  return { commit, files };
}

const READ_SYSTEM = `You are a careful senior engineer doing a cold read of a codebase you have never seen.
You cannot run anything. Look for defects that read correctly, would pass code review, and only fail under real execution.
List your hypotheses, most likely first. For each, say concretely how you could be wrong and what experiment would confirm or refute it.
Only cite files and lines that appear in the source you were given.`;

const READ_SCHEMA = {
  type: 'object',
  properties: {
    hypotheses: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          location: { type: 'string', description: 'file:line-range' },
          mechanism: { type: 'string' },
          failureScenario: { type: 'string' },
          whyMightBeWrong: { type: 'string' },
          howToConfirm: { type: 'string' },
        },
        required: ['title', 'location', 'mechanism', 'failureScenario', 'whyMightBeWrong', 'howToConfirm'],
      },
    },
  },
  required: ['hypotheses'],
};

const CLUSTER_SYSTEM = `You merge duplicate bug hypotheses from several independent code reviews of the same repository.
Two hypotheses belong in one cluster only if they describe the same underlying defect mechanism at the same place in the code. Different symptoms of one mechanism merge. Hypotheses that merely touch the same file, or that are related but describe different mechanisms, stay separate.
Every hypothesis id must appear in exactly one cluster. Do not invent ids. Do not judge which is more likely and do not score anything.`;

const CLUSTER_SCHEMA = {
  type: 'object',
  properties: {
    clusters: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: { type: 'string', description: 'neutral one-line name of the shared defect' },
          memberIds: { type: 'array', items: { type: 'string' } },
        },
        required: ['title', 'memberIds'],
      },
    },
  },
  required: ['clusters'],
};

function parseReadOutput(text: string, run: number): Hypothesis[] {
  const parsed = extractJson(text) as { hypotheses?: unknown };
  if (!Array.isArray(parsed.hypotheses) || parsed.hypotheses.length === 0) {
    throw new Error(`recon run ${run}: model returned no hypotheses`);
  }
  return parsed.hypotheses.map((h, i) => {
    const o = h as Record<string, unknown>;
    for (const k of ['title', 'location', 'mechanism', 'failureScenario', 'whyMightBeWrong', 'howToConfirm']) {
      if (typeof o[k] !== 'string' || !o[k]) throw new Error(`recon run ${run}: hypothesis ${i} missing "${k}"`);
    }
    return {
      id: `r${run}h${i + 1}`,
      run,
      positionInRun: i + 1,
      title: o.title as string,
      location: o.location as string,
      mechanism: o.mechanism as string,
      failureScenario: o.failureScenario as string,
      whyMightBeWrong: o.whyMightBeWrong as string,
      howToConfirm: o.howToConfirm as string,
    };
  });
}

/**
 * Structured output is requested in the prompt, not via `response_format`:
 * TrueForge's harness attaches built-in tools to every turn, and some providers
 * (Groq: "json mode cannot be combined with tool/function calling") reject that
 * combination. The reply is parsed and validated in code either way.
 */
function spec(model: string, instructions: string, schema: unknown): AgentSpec {
  return {
    model: { name: model },
    instructions: `${instructions}\n\nDo not call any tools. Write your answer as plain message text: a single JSON object inside a \`\`\`json code fence, nothing else, matching this JSON Schema:\n${JSON.stringify(schema)}`,
  };
}

/** One independent cold read: fresh session, no shared context with other runs. */
async function coldRead(source: string, model: string, run: number) {
  const { text, usage } = await complete(
    spec(model, READ_SYSTEM, READ_SCHEMA),
    `Source of the repository:\n\n${source}\n\nReturn your hypotheses as JSON.`,
  );
  return { hypotheses: parseReadOutput(text, run), tokens: usage?.total_tokens ?? 0 };
}

/** Ask the model to group pooled hypotheses; validate that the grouping is a true partition. */
async function clusterPool(pool: Hypothesis[], model: string) {
  const listing = pool
    .map((h) => `[${h.id}] ${h.title}\n  where: ${h.location}\n  mechanism: ${h.mechanism}`)
    .join('\n\n');
  const { text, usage } = await complete(
    spec(model, CLUSTER_SYSTEM, CLUSTER_SCHEMA),
    `Hypotheses pooled from independent reviews:\n\n${listing}\n\nReturn the clusters as JSON.`,
  );
  const parsed = extractJson(text) as { clusters?: { title: string; memberIds: string[] }[] };
  if (!Array.isArray(parsed.clusters)) throw new Error('recon: clustering returned no clusters');

  const known = new Set(pool.map((h) => h.id));
  const seen = new Set<string>();
  for (const c of parsed.clusters) {
    for (const id of c.memberIds) {
      if (!known.has(id)) throw new Error(`recon: clustering invented id "${id}"`);
      if (seen.has(id)) throw new Error(`recon: clustering put "${id}" in two clusters`);
      seen.add(id);
    }
  }
  const missing = pool.filter((h) => !seen.has(h.id));
  if (missing.length) throw new Error(`recon: clustering dropped ${missing.map((h) => h.id).join(', ')}`);
  return { clusters: parsed.clusters.filter((c) => c.memberIds.length > 0), tokens: usage?.total_tokens ?? 0 };
}

/** Run `tasks` with at most `limit` in flight; results keep task order. */
async function pooled<T>(tasks: (() => Promise<T>)[], limit: number): Promise<T[]> {
  const results = new Array<T>(tasks.length);
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const i = next++;
      results[i] = await tasks[i]();
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return results;
}

/**
 * `concurrency` only affects scheduling. Every read is a fresh session with no
 * shared context, so runs are independent whether or not they overlap in time.
 * Default is fully parallel; lower it for providers with tight token-per-minute limits.
 */
export async function recon(opts: {
  repoPath: string;
  ref: string;
  model: string;
  runs?: number;
  concurrency?: number;
}): Promise<ReconResult> {
  const runs = opts.runs ?? 5;
  const { commit, files } = readTree(opts.repoPath, opts.ref);
  const source = files.map((f) => `=== ${f.path} ===\n${f.content}`).join('\n\n');

  const reads = await pooled(
    Array.from({ length: runs }, (_, i) => () => coldRead(source, opts.model, i + 1)),
    opts.concurrency ?? runs,
  );
  const pool = reads.flatMap((r) => r.hypotheses);
  const byId = new Map(pool.map((h) => [h.id, h]));
  const grouped = await clusterPool(pool, opts.model);

  const clusters = grouped.clusters
    .map((c) => {
      const members = c.memberIds.map((id) => byId.get(id)!);
      const runsFound = [...new Set(members.map((m) => m.run))].sort((a, b) => a - b);
      const meanPosition = members.reduce((s, m) => s + m.positionInRun, 0) / members.length;
      return { title: c.title, members, runsFound, meanPosition };
    })
    // Score is distinct runs found in. Ties broken by earlier average position within a run.
    .sort((a, b) => b.runsFound.length - a.runsFound.length || a.meanPosition - b.meanPosition)
    .map(
      ({ title, members, runsFound }, i): Cluster => ({
        rank: i + 1,
        title,
        runsFound,
        score: { found: runsFound.length, of: runs, label: `${runsFound.length} of ${runs} independent cold reads` },
        members,
      }),
    );

  return {
    repoPath: opts.repoPath,
    ref: opts.ref,
    commit,
    filesRead: files.map((f) => f.path),
    model: opts.model,
    runs,
    clusters,
    tokens: { reads: reads.reduce((s, r) => s + r.tokens, 0), clustering: grouped.tokens },
  };
}
