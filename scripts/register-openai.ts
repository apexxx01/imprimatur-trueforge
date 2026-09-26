// usage:  OPENAI_API_KEY=... node scripts/register-openai.ts
//    or:  put the key alone in ~/.imprimatur/openai.key (chmod 600); then just run the script.
// The file route keeps the key out of chat and shell history.
// Payload verified against the live spec (OpenAIModelProvider): type, auth.api_key, models[] required;
// base_url defaults to https://api.openai.com/v1. Models come from TrueForge's own catalog so their
// properties (context length, output limit, supported reasoning efforts) are correct.
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { TRUEFORGE_URL, createSession, runTurn } from '../engine/tf-client.ts';

const keyFile = join(homedir(), '.imprimatur', 'openai.key');
const apiKey = process.env.OPENAI_API_KEY ?? (existsSync(keyFile) ? readFileSync(keyFile, 'utf8').trim() : undefined);
if (!apiKey) throw new Error(`no key: set OPENAI_API_KEY or write it to ${keyFile}`);

const api = (path: string, init?: RequestInit) => fetch(`${TRUEFORGE_URL}/api/v1${path}`, init);
const catalog = (await (await api('/catalogs/model-providers')).json()) as { data: { type: string; models: { model_id: string; name: string; properties: object }[] }[] };
const models = catalog.data.find((p) => p.type === 'openai')?.models;
if (!models?.length) throw new Error('TrueForge catalog has no openai models');

const manifest = { type: 'openai', auth: { api_key: apiKey }, models };
const res = await api('/settings/model-providers', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ manifest }) });
console.log('register:', res.status, (await res.text()).replaceAll(apiKey, '***').slice(0, 200));
if (!res.ok) process.exit(1);

// Which of the catalog models does THIS key actually have access to?
for (const m of models) {
  const t0 = Date.now();
  try {
    const sid = await createSession({ model: { name: `openai/${m.name}` } });
    const turn = await runTurn(sid, 'Say PONG.', { timeoutMs: 60_000 });
    const st = turn.state;
    console.log(`  openai/${m.name.padEnd(14)} ${st.status === 'done' ? `OK   "${(st.output?.content ?? '').toString().slice(0, 20)}"` : `FAIL ${st.status === 'error' ? st.message.slice(0, 110) : st.status}`}  ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  } catch (e) {
    console.log(`  openai/${m.name.padEnd(14)} FAIL ${(e as Error).message.slice(0, 110)}`);
  }
}
