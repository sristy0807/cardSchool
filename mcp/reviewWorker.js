// Worker thread of the coach server (mcp/http.js): runs reviews off the main thread, so the HTTP
// server stays responsive and can count and limit waiting requests. Composition root of the worker.
// Messages in: {id, position, decision, opts}. Out: {id, result} or {id, error}.
import { parentPort } from 'node:worker_threads';
import { randomInt } from 'node:crypto';
import { heuristicBot } from '../src/domain/bots/heuristic.js';
import { RuleError } from '../src/domain/games/game.js';
import { createTableService } from '../src/application/tableService.js';

const tables = createTableService({ bot: heuristicBot, random: () => randomInt(2 ** 47) / 2 ** 47, now: () => Date.now() });

parentPort.on('message', ({ id, position, decision, opts }) => {
  try {
    parentPort.postMessage({ id, result: tables.review(position, decision, opts) });
  } catch (e) {
    parentPort.postMessage({ id, error: e instanceof RuleError ? { rule: true, code: e.code, detail: e.detail } : { message: String((e && e.message) || e) } });
  }
});
