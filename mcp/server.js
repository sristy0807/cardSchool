#!/usr/bin/env node
// Card School MCP server: composition root for AI agents (the website's root is src/main.js).
// Runs over stdio: the MCP client (e.g. Claude Desktop) starts this process and talks JSON-RPC
// on stdin/stdout. Never write to stdout here; diagnostics go to stderr.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { LEVELS } from '../src/content/levels.js';
import { heuristicBot } from '../src/domain/bots/heuristic.js';
import { createTableService } from '../src/application/tableService.js';
import { createCardSchoolServer } from '../src/adapters/mcp/cardSchoolServer.js';

const service = createTableService({
  bot: heuristicBot,
  newSeed: () => Math.floor(Math.random() * 2 ** 31),
  now: () => Date.now(),
});
const server = createCardSchoolServer({ service, levels: LEVELS });
await server.connect(new StdioServerTransport());
console.error('card-school MCP server running on stdio');
