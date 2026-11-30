#!/usr/bin/env node
// Card School MCP server: composition root for AI agents (the website's root is src/main.js).
// Runs over stdio: the MCP client (e.g. Claude Desktop) starts this process and talks JSON-RPC
// on stdin/stdout. Never write to stdout here; diagnostics go to stderr.
//
// Analysis mode (CARDSCHOOL_MCP_ANALYSIS=1): deals can be repeated by seed. Seeds reveal whole
// deals, so this mode is for testing and replays only, never for fair play.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { randomInt } from 'node:crypto';
import { LEVELS } from '../src/content/levels.js';
import { heuristicBot } from '../src/domain/bots/heuristic.js';
import { createTableService } from '../src/application/tableService.js';
import { createCardSchoolServer } from '../src/adapters/mcp/cardSchoolServer.js';

const allowSeeds = process.env.CARDSCHOOL_MCP_ANALYSIS === '1';
const service = createTableService({
  bot: heuristicBot,
  random: () => randomInt(2 ** 47) / 2 ** 47, // cryptographically secure, no seed to recover (randomInt needs a range < 2^48)
  now: () => Date.now(),
  allowSeeds,
});
const server = createCardSchoolServer({ service, levels: LEVELS });
await server.connect(new StdioServerTransport());
console.error(`card-school MCP server running on stdio${allowSeeds ? ' (analysis mode: seeds enabled)' : ''}`);
