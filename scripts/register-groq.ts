// usage: GROQ_API_KEY=... [GROQ_MODEL=openai/gpt-oss-120b] node scripts/register-groq.ts
// Registers Groq as a `custom` model provider, then sends one probe turn.
// Payload verified against the live spec (CustomModelProvider): name, base_url,
// models[] required; auth optional; model names match ^[a-z][a-z0-9-]{0,62}[a-z0-9]$
// (so an upstream id like "openai/gpt-oss-120b" needs a hyphenated name, "gpt-oss-120b").
// Check what the key can actually use: GET https://api.groq.com/openai/v1/models
import { TRUEFORGE_URL, createSession, runTurn } from '../engine/tf-client.ts';

const apiKey = process.env.GROQ_API_KEY;
if (!apiKey) throw new Error('set GROQ_API_KEY');

const modelId = process.env.GROQ_MODEL ?? 'openai/gpt-oss-120b';
const modelName = modelId.split('/').pop()!.replace(/[^a-z0-9-]/g, '-');

const manifest = {
  type: 'custom',
  name: 'groq',
  base_url: 'https://api.groq.com/openai/v1',
  auth: { api_key: apiKey },
  models: [{ model_id: modelId, name: modelName, properties: {} }],
};

// PUT = create or replace, so re-running with a rotated key is safe.
const res = await fetch(`${TRUEFORGE_URL}/api/v1/settings/model-providers`, {
  method: 'PUT',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ manifest }),
});
console.log('register:', res.status, (await res.text()).replace(apiKey, '***').slice(0, 400));
if (!res.ok) process.exit(1);

const sid = await createSession({ model: { name: `groq/${modelName}` } });
const turn = await runTurn(sid, 'Say PONG.');
console.log('probe:', JSON.stringify(turn.state).slice(0, 600));
