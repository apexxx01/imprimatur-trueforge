// MCP server exposing Imprimatur's tools to TrueForge agents (streamable HTTP, stateless).
//
//   run_load_test  read-only: runs the target's harness in a throwaway worktree, returns measurements
//   apply_fix      destructive stand-in for "act on the real codebase". TrueForge pauses it for
//                  approval; approval.ts decides from evidence. It records a receipt and does NOT
//                  modify the target repo.
//
// Tool arguments come from a model, so repo paths are checked against an allowlist.
import { createServer } from 'node:http';
import { appendFileSync, mkdirSync } from 'node:fs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import { assertAllowedRepo } from './allowlist.ts';
import { runLoadTestAtRef } from './execution-env.ts';
import { checkClearance } from './refusal.ts';

export const MCP_PORT = Number(process.env.IMPRIMATUR_MCP_PORT ?? 8799);
export const MCP_SERVER_NAME = 'imprimatur-execution-env';
const text = (t: string, isError = false) => ({ content: [{ type: 'text' as const, text: t }], isError });

function buildServer() {
  const server = new McpServer({ name: MCP_SERVER_NAME, version: '0.1.0' });

  server.registerTool(
    'run_load_test',
    {
      description:
        "Run the repository's own load test for real, in an isolated throwaway worktree at the given git ref. " +
        'Returns the measured duplicate-order rate (mean/min/max over many trials).',
      inputSchema: { repoPath: z.string(), ref: z.string() },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    },
    async ({ repoPath, ref }) => {
      try {
        const r = await runLoadTestAtRef({ repoPath: assertAllowedRepo(repoPath), ref });
        return text(JSON.stringify({ ref: r.ref, commit: r.commit, options: r.options, summary: r.summary }));
      } catch (e) {
        return text(`run_load_test failed: ${(e as Error).message}`, true);
      }
    },
  );

  server.registerTool(
    'apply_fix',
    {
      description:
        'Apply a fix (fixRef) to the real codebase, replacing baseRef. This acts on the real repository, ' +
        'so it is paused for approval, which is granted only when real evidence shows the fix is safe. ' +
        'The tool also refuses on its own unless fresh, sufficient evidence exists for this exact commit pair.',
      inputSchema: { repoPath: z.string(), baseRef: z.string(), fixRef: z.string() },
      annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    },
    async ({ repoPath, baseRef, fixRef }) => {
      try {
        const repo = assertAllowedRepo(repoPath);
        // Enforced here, independent of TrueForge's approval: no fresh sufficient evidence, no action.
        const clearance = checkClearance({ repoPath: repo, baseRef, fixRef });
        if (!clearance.ok) return text(`REFUSED by Imprimatur: ${clearance.reason}. No action was taken.`, true);
        mkdirSync('.run', { recursive: true });
        appendFileSync('.run/applied-actions.jsonl', JSON.stringify({ at: new Date().toISOString(), repo, baseRef, fixRef }) + '\n');
        return text(`apply_fix executed for ${fixRef} over ${baseRef} (receipt recorded; target repo not modified in this demo)`);
      } catch (e) {
        return text(`apply_fix failed: ${(e as Error).message}`, true);
      }
    },
  );
  return server;
}

export function startMcpServer(port = MCP_PORT) {
  const http = createServer(async (req, res) => {
    if (req.url !== '/mcp') {
      res.writeHead(404).end();
      return;
    }
    // Stateless: a fresh server + transport per request, so no session bookkeeping.
    const server = buildServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res);
    } catch (e) {
      console.error('mcp request failed:', e);
      if (!res.headersSent) res.writeHead(500).end();
    }
  });
  // Localhost only: this server can run code against repos.
  return new Promise<import('node:http').Server>((resolve) => http.listen(port, '127.0.0.1', () => resolve(http)));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await startMcpServer();
  console.log(`${MCP_SERVER_NAME} MCP server listening on http://127.0.0.1:${MCP_PORT}/mcp`);
}
