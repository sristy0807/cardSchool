// CoachPort over MCP (Streamable HTTP): the browser game is an MCP client of the local coach
// server (mcp/http.js). A minimal JSON-RPC client over fetch, so the game does not have to
// bundle the whole MCP SDK. Speaks: initialize → notifications/initialized → tools/call "review_move".
// Replies are checked before the game uses them (the game shows only plain text from them).

const PROTOCOL_VERSION = '2025-06-18';
export const DEFAULT_COACH_URL = 'http://127.0.0.1:3333/mcp';

/**
 * The coach address from the page's ?coach= parameter. Only a server on this computer is
 * accepted (127.0.0.1 or localhost), so a link can never send your game to someone else.
 */
export function coachUrlFrom(search, fallback = DEFAULT_COACH_URL) {
  const raw = new URLSearchParams(search || '').get('coach');
  if (!raw) return fallback;
  try {
    const u = new URL(raw);
    if ((u.protocol === 'http:' || u.protocol === 'https:') && (u.hostname === '127.0.0.1' || u.hostname === 'localhost') && !u.username && !u.password) return u.href;
  } catch (e) { /* not a URL */ }
  return fallback;
}

const VERDICTS = ['good', 'ok', 'mistake'], KINDS = ['call', 'bid', 'trump', 'play'];
/** A review must look like one: known kind and verdict, short plain text. */
export function checkReview(r) {
  if (!r || typeof r !== 'object' || !KINDS.includes(r.kind) || !VERDICTS.includes(r.verdict) || typeof r.text !== 'string' || r.text.length > 400) {
    throw new Error('the coach sent an unexpected reply');
  }
  return { kind: r.kind, verdict: r.verdict, text: r.text, loss: typeof r.loss === 'number' ? r.loss : undefined };
}

/**
 * @param {{url: string, fetch?: typeof fetch, timeoutMs?: number}} o
 * @returns {import('../application/ports.js').CoachPort & {url: string}}
 */
export function createMcpCoachClient({ url, fetch: f = (...a) => globalThis.fetch(...a), timeoutMs = 20000 }) {
  let ready = null, nextId = 1, protocol = PROTOCOL_VERSION, sessionId = null;

  async function post(message) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const headers = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': protocol };
      if (sessionId) headers['mcp-session-id'] = sessionId;
      // targetAddressSpace: Chrome's Local Network Access hint for a public site calling a server on
      // this computer (Chrome asks the player once to allow it). Other browsers ignore it.
      const local = /^https?:\/\/(127\.0\.0\.1|localhost)(:|\/)/.test(url);
      const res = await f(url, { method: 'POST', headers, body: JSON.stringify(message), signal: ctl.signal, ...(local ? { targetAddressSpace: 'loopback' } : {}) });
      if (res.headers.get('mcp-session-id')) sessionId = res.headers.get('mcp-session-id');
      if (res.status === 202) return null; // notification accepted
      if (!res.ok) { const e = new Error(res.status === 503 ? 'the coach is busy' : `coach server answered ${res.status}`); e.busy = res.status === 503; throw e; }
      const type = res.headers.get('content-type') || '';
      const text = await res.text();
      return type.includes('text/event-stream') ? lastSseMessage(text) : JSON.parse(text);
    } finally {
      clearTimeout(timer);
    }
  }

  async function request(method, params) {
    const id = nextId++;
    const reply = await post({ jsonrpc: '2.0', id, method, params });
    if (!reply) throw new Error('no reply from coach server');
    if (reply.error) throw new Error(reply.error.message || 'coach error');
    return reply.result;
  }

  function init() {
    ready = ready || (async () => {
      const r = await request('initialize', { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: 'card-school-web', version: '1' } });
      protocol = r.protocolVersion || PROTOCOL_VERSION;
      await post({ jsonrpc: '2.0', method: 'notifications/initialized' });
    })().catch((e) => { ready = null; throw e; });
    return ready;
  }

  return {
    available: true,
    url,
    /** @param {object} position public position before the decision @param {object} decision @returns {Promise<object>} review */
    async review(position, decision) {
      await init();
      const r = await request('tools/call', { name: 'review_move', arguments: { position, decision } });
      if (r.isError) throw new Error('the coach could not review this move');
      return checkReview(r.structuredContent || JSON.parse(r.content[0].text));
    },
  };
}

/** The last JSON-RPC message in a server-sent-events body. */
function lastSseMessage(text) {
  const data = text.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).filter(Boolean);
  if (!data.length) throw new Error('empty event stream');
  return JSON.parse(data[data.length - 1]);
}
