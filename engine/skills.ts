// Instruments are defined by skills/<name>/SKILL.md: frontmatter (name, kind, description) plus a body
// that is the instrument's prompt/hypothesis template. A new instrument of an existing kind needs only a file.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export interface Skill {
  name: string;
  kind: string;
  description: string;
  body: string;
  path: string;
}

export function parseSkill(path: string, text: string): Skill {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  if (!m) throw new Error(`${path}: missing frontmatter`);
  const meta: Record<string, string> = {};
  for (const line of m[1].split('\n')) {
    const i = line.indexOf(':');
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  for (const k of ['name', 'kind', 'description']) if (!meta[k]) throw new Error(`${path}: frontmatter missing "${k}"`);
  return { name: meta.name, kind: meta.kind, description: meta.description, body: m[2].trim(), path };
}

export function loadSkills(dir = 'skills'): Skill[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(dir, d.name, 'SKILL.md')))
    .map((d) => parseSkill(join(dir, d.name, 'SKILL.md'), readFileSync(join(dir, d.name, 'SKILL.md'), 'utf8')));
}

export const fill = (template: string, vars: Record<string, string>) =>
  template.replace(/\{\{(\w+)\}\}/g, (_, k: string) => {
    if (!(k in vars)) throw new Error(`template variable {{${k}}} not provided`);
    return vars[k];
  });
