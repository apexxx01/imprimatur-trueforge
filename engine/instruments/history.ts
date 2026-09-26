// Instrument kind "history": Git Archaeologist. Traces the commits behind the suspected code and
// explains why it was written that way. Every reported statement is verified by code:
//   * mechanical facts (terms absent from a commit's message and diff; capability already in the tree)
//   * model claims survive only if each quote is found verbatim in the cited commit's message or diff.
// Only ancestors of the base commit are read, so the fix commit cannot colour the explanation.
import { extractJson } from '../json.ts';
import { commitFacts, parseLocation, traceLines, type TracedCommit } from '../history.ts';
import { fill } from '../skills.ts';
import { complete } from '../tf-client.ts';
import type { Cluster } from '../recon.ts';
import type { Claim, Runner } from '../orchestrator.ts';

const MIN_QUOTE = 12;
const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

/** The file most of a cluster's hypotheses point at, with the union of their line ranges. */
function clusterLocation(c: Cluster) {
  const byFile = new Map<string, { start: number; end: number; n: number }>();
  for (const m of c.members) {
    const loc = parseLocation(m.location);
    if (!loc) continue;
    const cur = byFile.get(loc.file);
    byFile.set(loc.file, cur ? { start: Math.min(cur.start, loc.start), end: Math.max(cur.end, loc.end), n: cur.n + 1 } : { start: loc.start, end: loc.end, n: 1 });
  }
  const best = [...byFile.entries()].sort((a, b) => b[1].n - a[1].n)[0];
  return best ? { file: best[0], start: best[1].start, end: best[1].end } : null;
}

interface RawClaim {
  text?: unknown;
  evidence?: { commit?: unknown; source?: unknown; quote?: unknown }[];
}

export function verifyClaim(raw: RawClaim, commits: TracedCommit[]): { ok: true; support: string } | { ok: false; why: string } {
  if (typeof raw.text !== 'string' || !raw.text.trim()) return { ok: false, why: 'claim has no text' };
  if (!Array.isArray(raw.evidence) || raw.evidence.length === 0) return { ok: false, why: 'claim cites no evidence' };
  const support: string[] = [];
  for (const ev of raw.evidence) {
    const { commit, source, quote } = ev;
    if (typeof commit !== 'string' || typeof quote !== 'string' || (source !== 'message' && source !== 'diff')) {
      return { ok: false, why: 'malformed evidence item (needs commit, source message|diff, quote)' };
    }
    if (quote.trim().length < MIN_QUOTE) return { ok: false, why: `quote shorter than ${MIN_QUOTE} characters` };
    const c = commits.find((x) => commit.length >= 7 && x.hash.startsWith(commit));
    if (!c) return { ok: false, why: `commit ${commit} is not among the traced commits` };
    const haystack = source === 'message' ? c.message : c.diff;
    if (!norm(haystack).includes(norm(quote))) return { ok: false, why: `quote not found verbatim in ${c.hash.slice(0, 7)} ${source}: "${quote.slice(0, 80)}"` };
    support.push(`${c.hash.slice(0, 7)} ${source}: "${quote.trim().slice(0, 70)}"`);
  }
  return { ok: true, support: support.join(' | ') };
}

export const runHistoryInstrument: Runner = async (ctx) => {
  const top = ctx.recon?.clusters.slice(0, 2) ?? [];
  if (top.length === 0) {
    return { claims: [{ text: 'No hypothesis to trace', verified: false, how: 'no recon on file for the base commit' }], dropped: [], summary: 'no recon' };
  }

  // 1. Trace the commits behind the top hypotheses' locations (deduplicated, oldest first).
  const locations: string[] = [];
  const byHash = new Map<string, TracedCommit>();
  for (const cluster of top) {
    const loc = clusterLocation(cluster);
    if (!loc) continue;
    locations.push(`${loc.file}:${loc.start}-${loc.end}`);
    for (const c of traceLines(ctx.repoPath, ctx.baseRef, loc.file, loc.start, loc.end)) byHash.set(c.hash, c);
  }
  const commits = [...byHash.values()].sort((a, b) => a.date.localeCompare(b.date));
  if (commits.length === 0) {
    return { claims: [{ text: 'No commits could be traced for the suspected code', verified: false, how: `locations tried: ${locations.join(', ') || 'none'}` }], dropped: [], summary: 'no history' };
  }

  // 2. Mechanical facts. Root commits have no parent to compare against, so only non-root commits are judged.
  const claims: Claim[] = [];
  for (const c of commits) {
    const f = commitFacts(ctx.repoPath, c);
    const who = `${c.hash.slice(0, 7)} "${c.subject}" (${c.author}, ${c.date.slice(0, 10)})`;
    if (f.existedBeforeInTree.length === 0 && f.mentioned.length === 0 && commits[0] === c) continue; // the original scaffold: nothing to contrast
    claims.push({
      text: `${who} changed the suspected code; its message and diff mention ${f.mentioned.length ? f.mentioned.join(', ') : 'none'} of [${[...f.mentioned, ...f.absent].join(', ')}]`,
      verified: true,
      how: 'case-insensitive text search over the commit message and the traced diff',
    });
    for (const e of f.existedBeforeInTree.filter((x) => !f.mentioned.includes(x.term))) {
      claims.push({
        text: `"${e.term}" already appeared in ${e.files.join(', ')} at the parent of ${c.hash.slice(0, 7)}, yet that change never mentions it: the capability existed and the change did not use it`,
        verified: true,
        how: `git grep at ${c.hash.slice(0, 7)}^ (present) + text search of the commit (absent)`,
      });
    }
  }

  // 3. The model's explanation, kept only where its quotes are verbatim in the git record.
  const listing = commits
    .map((c) => `--- commit ${c.hash}\nauthor: ${c.author}\ndate: ${c.date}\nmessage:\n${c.message}\n\ndiff (suspected lines):\n${c.diff}`)
    .join('\n\n');
  const prompt = fill(ctx.skill.body, {
    hypothesis: top.map((c) => c.title).join(' / '),
    location: locations.join(', '),
    commits: listing,
  });
  const { text } = await complete({ model: { name: ctx.model }, instructions: 'You are a careful code historian. Follow the rules exactly.' }, prompt);

  const dropped: { text: string; why: string }[] = [];
  let explained = 0;
  try {
    const parsed = extractJson(text) as { claims?: RawClaim[] };
    for (const raw of Array.isArray(parsed.claims) ? parsed.claims : []) {
      const v = verifyClaim(raw, commits);
      if (v.ok) {
        claims.push({ text: `Why it was written this way: ${String(raw.text).trim()}`, verified: true, how: `quotes found verbatim: ${v.support}` });
        explained++;
      } else {
        dropped.push({ text: String(raw.text ?? '(no text)'), why: v.why });
      }
    }
  } catch (e) {
    dropped.push({ text: text.slice(0, 160), why: `model reply was not valid JSON: ${(e as Error).message.slice(0, 80)}` });
  }
  if (explained === 0) {
    claims.push({ text: 'An explanation of why the code was written this way', verified: false, how: 'no model claim could be verified against the git record' });
  }

  const summary = claims.filter((c) => c.verified).map((c) => `- ${c.text}`).join('\n');
  return { claims, dropped, summary, details: { locations, commits: commits.map((c) => ({ hash: c.hash, subject: c.subject, author: c.author, date: c.date })) } };
};
