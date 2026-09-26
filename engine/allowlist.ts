// Tool arguments come from a model, so any repo path it supplies is checked here first.
import { realpathSync } from 'node:fs';

const ALLOWED_REPOS = (process.env.IMPRIMATUR_ALLOWED_REPOS ?? '../demo-repo').split(',').map((p) => realpathSync(p));

export function assertAllowedRepo(repoPath: string): string {
  let real: string;
  try {
    real = realpathSync(repoPath);
  } catch {
    throw new Error(`repo path does not exist: ${repoPath}`);
  }
  if (!ALLOWED_REPOS.includes(real)) throw new Error(`repo not on the allowlist: ${repoPath}`);
  return real;
}
