// history: trace the commits that touched specific lines, and compute mechanical facts about them.
// Only ancestors of `ref` are read: a later commit (such as the fix) must not colour the explanation.
import { execFileSync } from 'node:child_process';

export interface TracedCommit {
  hash: string;
  author: string;
  date: string;
  subject: string;
  message: string;
  /** Patch restricted to the traced lines (git log -L). */
  diff: string;
}

const git = (repoPath: string, ...args: string[]) =>
  execFileSync('git', ['-C', repoPath, ...args], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });

export function parseLocation(loc: string): { file: string; start: number; end: number } | null {
  const m = /^(.+?):(\d+)(?:-(\d+))?$/.exec(loc.trim().replace(/`/g, ''));
  return m ? { file: m[1], start: Number(m[2]), end: Number(m[3] ?? m[2]) } : null;
}

const MAX_DIFF_CHARS = 6000;

/** Commits (oldest first) that changed lines start..end of `file` as of `ref`. */
export function traceLines(repoPath: string, ref: string, file: string, start: number, end: number): TracedCommit[] {
  const lines = git(repoPath, 'show', `${ref}:${file}`).split('\n').length - 1;
  const s = Math.max(1, Math.min(start, lines));
  const e = Math.max(s, Math.min(end, lines));
  const out = git(repoPath, 'log', `-L${s},${e}:${file}`, '--format=<<<COMMIT>>>%H%x1f%an%x1f%aI%x1f%s%x1f%b<<<HEADER_END>>>', ref);
  const commits: TracedCommit[] = [];
  for (const chunk of out.split('<<<COMMIT>>>').slice(1)) {
    const [head, ...rest] = chunk.split('<<<HEADER_END>>>');
    const [hash, author, date, subject, body] = head.split('\x1f');
    if (!hash || hash.length < 40) continue;
    commits.push({ hash, author, date, subject, message: `${subject}\n\n${body ?? ''}`.trim(), diff: rest.join('').trim().slice(0, MAX_DIFF_CHARS) });
  }
  return commits.reverse();
}

/** Terms whose presence or absence in a change is a mechanical fact, not an opinion. */
export const SAFETY_TERMS = ['cancel', 'abort', 'signal', 'idempotency', 'dedup'];

export interface CommitFacts {
  hash: string;
  /** Terms in the commit's message or diff (case-insensitive). */
  mentioned: string[];
  absent: string[];
  /** Terms that already existed in the tree at the commit's parent: capability present but unused by the change. */
  existedBeforeInTree: { term: string; files: string[] }[];
}

export function commitFacts(repoPath: string, c: TracedCommit, terms = SAFETY_TERMS): CommitFacts {
  const hay = `${c.message}\n${c.diff}`.toLowerCase();
  const mentioned = terms.filter((t) => hay.includes(t));
  const absent = terms.filter((t) => !hay.includes(t));
  let parent: string | null = null;
  try {
    parent = git(repoPath, 'rev-parse', '--verify', `${c.hash}^`).trim();
  } catch {
    parent = null; // root commit
  }
  const existedBeforeInTree: CommitFacts['existedBeforeInTree'] = [];
  if (parent) {
    for (const term of terms) {
      try {
        const files = git(repoPath, 'grep', '-il', term, parent, '--', 'src').split('\n').filter(Boolean).map((l) => l.replace(`${parent}:`, ''));
        if (files.length) existedBeforeInTree.push({ term, files });
      } catch {
        /* git grep exits 1 with no match */
      }
    }
  }
  return { hash: c.hash, mentioned, absent, existedBeforeInTree };
}
