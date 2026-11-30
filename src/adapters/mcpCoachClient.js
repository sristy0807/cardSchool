// CoachPort over MCP (Streamable HTTP): the browser game is an MCP client of the local coach
// server (mcp/http.js). A minimal JSON-RPC client over fetch, so the game does not have to
// bundle the whole MCP SDK. Speaks: initialize → notifications/initialized → tools/call "coach".

const PROTOCOL_VERSION = '2025-06-18';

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
      if (!res.ok) throw new Error(`coach server answered ${res.status}`);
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
    /** @param {object} position public position @returns {Promise<object>} advice */
    async ask(position) {
      await init();
      const r = await request('tools/call', { name: 'coach', arguments: { position } });
      const payload = r.structuredContent || JSON.parse(r.content[0].text);
      if (r.isError) throw new Error((payload && payload.error) || 'coach could not advise');
      return payload;
    },
  };
}

/** The last JSON-RPC message in a server-sent-events body. */
function lastSseMessage(text) {
  const data = text.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).filter(Boolean);
  if (!data.length) throw new Error('empty event stream');
  return JSON.parse(data[data.length - 1]);
}
