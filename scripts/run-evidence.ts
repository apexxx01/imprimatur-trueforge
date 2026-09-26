// usage: node scripts/run-evidence.ts <reconJson> <executionJson>
// Builds evidence from saved real runs (recon ensemble + before/after execution).
import { readFileSync, writeFileSync } from 'node:fs';
import { buildEvidence, formatEvidence } from '../engine/evidence.ts';

const [reconPath, execPath] = process.argv.slice(2);
if (!reconPath || !execPath) throw new Error('usage: run-evidence.ts <reconJson> <executionJson>');

const recon = JSON.parse(readFileSync(reconPath, 'utf8'));
const { before, after } = JSON.parse(readFileSync(execPath, 'utf8'));
const evidence = buildEvidence({ repoPath: recon.repoPath, recon, before, after });

const out = `.run/evidence-${before.commit.slice(0, 7)}-vs-${after.commit.slice(0, 7)}.json`;
writeFileSync(out, JSON.stringify(evidence, null, 2));
console.log(formatEvidence(evidence));
console.log(`\n-> ${out}`);
