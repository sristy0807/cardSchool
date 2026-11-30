#!/usr/bin/env node
// Card School coach server: the MCP server over Streamable HTTP, so the browser game can use it
// (coach mode). Composition root, like mcp/server.js (stdio) and src/main.js (website).
//
//   npm run coach                       http://127.0.0.1:3333/mcp
//   PORT=4000 npm run coach             another port
//   CARDSCHOOL_COACH_ORIGINS=https://example.com npm run coach   allow another website origin
//
// Security: listens on 127.0.0.1 only; checks the Host header (DNS rebinding protection) and the
// Origin header (only the Card School website, local pages and file:// may call it from a browser).
// Stateless: every request gets a fresh MCP server; games for the play tools live in one shared
// table service, the coach tool needs no state at all.
import { createServer } from 'node:http';
import { randomInt } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { LEVELS } from '../src/content/levels.js';
import { heuristicBot } from '../src/domain/bots/heuristic.js';
import { createTableService } from '../src/application/tableService.js';
import { createCardSchoolServer } from '../src/adapters/mcp/cardSchoolServer.js';

export const DEFAULT_ORIGINS = ['https://sristy0807.github.io', 'null'];
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
const MAX_BODY = 256 * 1024;

/**
 * @param {{port?: number, host?: string, origins?: string[], service?: object}} [o]
 * @returns {Promise<import('node:http').Server>}
 */
export async function startCoachServer({ port = 3333, host = '127.0.0.1', origins = DEFAULT_ORIGINS, service } = {}) {
  const tables = service || createTableService({ bot: heuristicBot, random: () => randomInt(2 ** 47) / 2 ** 47, now: () => Date.now() });
  const originOk = (o) => o === undefined || origins.includes(o) || LOCAL_ORIGIN.test(o);

  const http = createServer(async (req, res) => {
    const origin = req.headers.origin;
    if (!originOk(origin)) { res.writeHead(403, { 'content-type': 'text/plain' }).end('origin not allowed'); return; }
    if (origin !== undefined) {
      res.setHeader('access-control-allow-origin', origin);
      res.setHeader('vary', 'Origin');
      res.setHeader('access-control-expose-headers', 'mcp-session-id, mcp-protocol-version');
    }
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname !== '/mcp') { res.writeHead(404, { 'content-type': 'text/plain' }).end('not found: use /mcp'); return; }

    if (req.method === 'OPTIONS') { // CORS preflight (+ Chrome's Private Network Access for public sites → localhost)
      res.setHeader('access-control-allow-methods', 'POST, OPTIONS');
      res.setHeader('access-control-allow-headers', 'content-type, accept, mcp-session-id, mcp-protocol-version, last-event-id');
      res.setHeader('access-control-max-age', '600');
      if (req.headers['access-control-request-private-network'] === 'true') res.setHeader('access-control-allow-private-network', 'true');
      res.writeHead(204).end();
      return;
    }
    if (req.method !== 'POST') { res.writeHead(405, { allow: 'POST, OPTIONS', 'content-type': 'text/plain' }).end('stateless server: POST only'); return; }

    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) {
      res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32700, message: 'Parse error' }, id: null }));
      return;
    }
    const server = createCardSchoolServer({ service: tables, levels: LEVELS });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined, // stateless
      enableJsonResponse: true,
      enableDnsRebindingProtection: true,
      allowedHosts: [`127.0.0.1:${http.address().port}`, `localhost:${http.address().port}`],
    });
    res.on('close', () => { transport.close(); server.close(); });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch (e) {
      console.error('coach server error:', e);
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal error' }, id: null }));
    }
  });

  await new Promise((resolve) => http.listen(port, host, resolve));
  return http;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(new Error('body too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const extra = (process.env.CARDSCHOOL_COACH_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const http = await startCoachServer({ port: Number(process.env.PORT) || 3333, origins: [...DEFAULT_ORIGINS, ...extra] });
  const { port } = http.address();
  console.error(`Card School coach (MCP over HTTP) on http://127.0.0.1:${port}/mcp`);
  console.error('Open the game, choose "With coach", and play. Stop with Ctrl+C.');
}
