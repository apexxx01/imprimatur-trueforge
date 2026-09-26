// Minimal client for the TrueForge HTTP API (/api/v1). Shapes verified against
// the live spec at GET /api/v1/openapi.json (TrueForge v0.2.1).

export const TRUEFORGE_URL = process.env.TRUEFORGE_URL ?? 'http://localhost:8790';

export interface AgentSpec {
  model: { name: string; params?: Record<string, unknown> };
  instructions?: string;
  response_format?: unknown;
  mcp_servers?: unknown[];
  [key: string]: unknown;
}

export interface TurnUsage {
  total_input_tokens?: number;
  total_output_tokens?: number;
  total_tokens?: number;
}

export interface Turn {
  id: string;
  session_id: string;
  state:
    | { status: 'running' }
    | {
        status: 'done';
        output: { content: string; finish_reason?: string } | null;
        required_actions: unknown[];
        metrics?: TurnUsage;
      }
    | { status: 'error'; message: string }
    | { status: 'cancelled' };
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${TRUEFORGE_URL}/api/v1${path}`, {
    method,
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`TrueForge ${method} ${path} -> ${res.status}: ${text.slice(0, 500)}`);
  return (JSON.parse(text) as { data: T }).data;
}

export async function createSession(spec: AgentSpec): Promise<string> {
  const session = await call<{ id: string }>('POST', '/sessions', { agent: { spec } });
  return session.id;
}

export type TurnInput =
  | { type: 'user.message'; content: string }
  | { type: 'user.tool_approval'; thread_id: string; tool_call_id: string; approval: { status: 'allow' } | { status: 'deny'; reason?: string } };

/** Start a turn without streaming, then poll until it leaves `running`. */
export async function runTurnInput(
  sessionId: string,
  input: TurnInput[],
  { pollMs = 500, timeoutMs = 300_000 } = {},
): Promise<Turn> {
  const started = await call<Turn>('POST', `/sessions/${sessionId}/turns`, { stream: false, input });
  const deadline = Date.now() + timeoutMs;
  let turn = started;
  while (turn.state.status === 'running') {
    if (Date.now() > deadline) throw new Error(`turn ${turn.id} still running after ${timeoutMs}ms`);
    await new Promise((r) => setTimeout(r, pollMs));
    turn = await call<Turn>('GET', `/sessions/${sessionId}/turns/${turn.id}`);
  }
  return turn;
}

export const runTurn = (sessionId: string, content: string, o?: { pollMs?: number; timeoutMs?: number }) =>
  runTurnInput(sessionId, [{ type: 'user.message', content }], o);

/** All events of a turn (model messages incl. tool calls, tool results, ...). */
export const listTurnEvents = (sessionId: string, turnId: string) =>
  call<Record<string, any>[]>('GET', `/sessions/${sessionId}/turns/${turnId}/events`);

/** One-shot, tool-less completion: fresh session, one turn, text out. */
export async function complete(spec: AgentSpec, prompt: string, { attempts = 6 } = {}) {
  for (let attempt = 1; ; attempt++) {
    const sessionId = await createSession(spec);
    const turn = await runTurn(sessionId, prompt);
    if (turn.state.status === 'done') {
      if (!turn.state.output) throw new Error('turn finished with no output');
      return { text: turn.state.output.content, usage: turn.state.metrics, sessionId, turnId: turn.id };
    }
    const message = turn.state.status === 'error' ? turn.state.message : turn.state.status;
    // Upstream provider overload (5xx) is transient; anything else is a real failure.
    // A model emitting a bogus tool call ("attempted to call tool 'json'") is sampling noise, also retryable.
    const transient = /\b(429|5\d\d)\b/.test(message) || /tool call validation failed/i.test(message);
    if (!transient || attempt >= attempts) throw new Error(`turn ended ${turn.state.status}: ${message}`);
    // Rate-limit responses say how long to wait ("retry in 59.7s" / "try again in 7.5s"); honour it.
    const hinted = /(?:retry|try again) in ([\d.]+)s/i.exec(message);
    const waitMs = hinted ? Math.min(Number(hinted[1]) * 1000 + 2000, 120_000) : 4000 * attempt;
    await new Promise((r) => setTimeout(r, waitMs));
  }
}
