# Card School MCP server

Lets AI agents (Claude Desktop, the LangGraph coach planned for P3, or any MCP client) play and analyse Card School through the Model Context Protocol. All rules come from the game engine (`src/domain/`). In normal mode an agent can't play an illegal card or learn hidden cards (see [Fair play and analysis mode](#fair-play-and-analysis-mode)).

## Run

```
npm install
npm run coach          # HTTP server for the website's "With coach" mode: http://127.0.0.1:3333/mcp
npm run mcp            # stdio server (an MCP client starts it; it is not meant to be run by hand)
CARDSCHOOL_MCP_ANALYSIS=1 npm run mcp   # analysis mode: repeatable seeded deals (not fair play)
npm run mcp:inspect    # MCP Inspector web UI
npx @modelcontextprotocol/inspector --cli node mcp/server.js --method tools/list
```

### Claude Desktop

Add to `claude_desktop_config.json`, then restart Claude Desktop:

```json
{
  "mcpServers": {
    "card-school": { "command": "node", "args": ["/absolute/path/to/cardSchool/mcp/server.js"] }
  }
}
```

Then ask, for example: "Play a Call Bridge hand with card-school and explain each move."

Requires Node.js 22.22 or later.

## Design

```
MCP client ──JSON-RPC (stdio)──▶ mcp/server.js            composition root (Claude Desktop, agents)
Website ────JSON-RPC (HTTP)───▶ mcp/http.js              composition root (coach mode)
                                  └─ adapters/mcp/cardSchoolServer.js   tools/resources/prompts (translation only)
                                       ├─ application/tableService.js   games by id, GameSession with headless ports
                                       └─ domain/                       rules, visibleState, evaluateMoves
```

- The agent always sits in **seat 0**. Seats 1-3 (West, North, East) are bots. In 29, North is the agent's partner.
- After each of the agent's actions, bots play until it is the agent's turn again. The result contains the `events` that happened and the agent's updated `table` (`visibleState`).
- Inputs are validated with zod schemas. Rule violations come back as tool errors (`isError: true`, `{"error": code, "detail": …}`) so the agent can correct itself.
- Results are JSON text plus `structuredContent`. Every card gets a readable `label` (e.g. `"Q♥︎"`).
- Games live in memory (up to 20; the oldest are dropped).
- stdout carries the protocol: the server logs only to stderr.

### Fair play and analysis mode

| | Normal (default) | Analysis (`CARDSCHOOL_MCP_ANALYSIS=1`) |
|---|---|---|
| Randomness | Cryptographic (`node:crypto`); no seed exists | `mulberry32(seed)` |
| `new_deal` `seed` | Not offered (not in the input schema; the service rejects it with `seeds_disabled`) | Accepted; returned in the result |
| `list_games` | No seeds | Shows seeds |
| Hidden information | Never revealed | Anyone with a seed can rebuild the whole deal (the code is public) |

Why: if a seed is known, an agent can start an exact copy of a running game, play the copy out, and learn every bot card and the hidden 29 trump. (A review found this; `test/mcp.test.js` now checks for it.) Use analysis mode only for tests, replays and debugging.

### Cards

`{"s": "S"|"H"|"D"|"C", "r": 2-14}` (11 J, 12 Q, 13 K, 14 A), or text such as `"QH"`, `"10S"`, `"AS"`.

## Coach mode (website)

The website is an MCP client of the HTTP server (`src/adapters/mcpCoachClient.js`). In the "With coach" game mode you play without hints. After each of your decisions it sends `tools/call review_move` with your **public position from just before the decision** (what you could see; see [ARCHITECTURE.md §2.3](ARCHITECTURE.md#23-public-positions-analysispositionjs)) and the decision. It shows the verdict and the reason, and at the end of the deal a summary. Other players' cards are never sent. Replies are checked and shown as plain text.

Start it with `npm run coach`, then choose "With coach" on the home screen. Default URL `http://127.0.0.1:3333/mcp`. `?coach=<url>` on the game's address can change it, but only to a server on this computer (`127.0.0.1` or `localhost`); anything else is ignored. Change the port with `PORT`.

**HTTP server (`mcp/http.js`)**
- Offers **only `review_move`** (all the website needs).
- Listens on `127.0.0.1` only. Stateless: each POST gets a fresh MCP server (`enableJsonResponse`).
- **Origin check:** browsers may call it only from `https://sristy0807.github.io`, `http(s)://localhost:*`, `http(s)://127.0.0.1:*` and `file://` (origin `null`). Add more with `CARDSCHOOL_COACH_ORIGINS=a,b`. Other origins get 403. Requests without an Origin header (non-browser tools) are allowed. Note that a sandboxed frame on any site also sends `null`. That's acceptable only because the server offers nothing but reviews of positions the caller supplies, under the limits below: such a page can at most keep one CPU core busy while the coach server runs (stop it with Ctrl+C when you are not playing).
- **Host check:** the SDK's DNS-rebinding protection allows only `127.0.0.1:<port>` and `localhost:<port>`.
- **Limits:**
  - simulations capped at 200 samples (about 2 s at most per review);
  - reviews run in a **worker thread** (`mcp/reviewWorker.js`), one at a time, so the HTTP server stays responsive while it reviews; a crashed worker is replaced on the next review;
  - at most 4 requests in flight (one review running, three waiting); more get 503 with `Retry-After`, which the game shows as "The coach is busy";
  - bodies over 256 KB get 413.
- **CORS preflight** answers `POST, OPTIONS` with the MCP headers. It also answers Chrome's Private Network Access preflight (`Access-Control-Allow-Private-Network: true`). POST only (`GET` → 405).

**Browsers.** Opening the game from a local file or a local server works in any browser. From the public website (https), recent Chrome asks the player once to allow access to apps on this device ("Local Network Access"); the client sends the `targetAddressSpace: 'loopback'` hint for it. This was tested in Chromium 158: denied → the game shows "Coach is offline…" and keeps playing; allowed → reviews work. Browsers that block an https page from calling `http://127.0.0.1` need the game opened locally (file or `python3 -m http.server`).

### `review_move` tool

| Input | Result |
|---|---|
| `position`: public position from just before the decision (`mode`, `phase` (`bid`, `trump` or `play`), `seat`, `hand`, plus for play `handSizes`, `trick`, `played`, `tricks`, `trump`, `trumpRevealed`, `trumpHidden`, `mustTrump`, `bidder`, `bidValue`, `tricksWon`, `teamPoints`; for 29 bidding `auction.high`)<br>`decision`: `{kind: "call", tricks}`, `{kind: "bid", bid: number \| "pass"}`, `{kind: "trump", suit}` or `{kind: "play", card}`<br>`samples?`, `seed?` | `kind`, `verdict` (`good`, `ok` or `mistake`), `text` (short English reason), `better?` (the better call, bid, suit or card), `loss?` (tricks or 29 points given away), `metric?` |

How it judges each decision:
- **call:** against the hand estimate;
- **29 bid or pass:** against what the 4 cards are worth;
- **trump:** against the strongest suit;
- **card:** by Monte Carlo, comparing with the best legal card. Good means within 0.15 tricks / 1 point; okay means within 0.5 tricks / 3 points.

Asking to reveal trump in 29 is not reviewed.

## Tools

### Playing

| Tool | Input | Result |
|---|---|---|
| `new_deal` | `mode: "cb"\|"29"\|"practice"`, `seed?` (analysis mode only) | `gameId`, `events`, `table` (+ `seed` in analysis mode) |
| `get_state` | `gameId` | `table` (read-only) |
| `legal_moves` | `gameId` | `legalMoves`, `canRevealTrump`, `trick` (error if not your turn) |
| `play_card` | `gameId`, `card` | `events`, `table` |
| `make_call` | `gameId`, `tricks` | Call Bridge call. Range from the domain (`CALL_RANGE`, 1-8); out of range → `bad_call {min, max}` |
| `make_bid` | `gameId`, `bid: number \| "pass"` | 29 auction. Range from the domain (`bidRange`: above the high bid, 16-28); out of range → `bad_bid {min, max}` |
| `choose_trump` | `gameId`, `suit` | 29, after winning the auction |
| `reveal_trump` | `gameId` | 29, when you cannot follow and trump is hidden |
| `next_round` | `gameId` | Next deal after a summary |
| `list_games` | none | Running games |

`table` fields: `mode`, `round`, `maxRounds`, `phase`, `seat`, `dealer`, `waitingFor {kind, seat?}`, `yourTurn`, `hand`, `handSizes`, `trick [{seat, card}]`, `trickWinner`, `tricksWon`, `trump` (null while hidden from you), `trumpRevealed`. Call Bridge adds `calls` and `totals`. 29 adds `teamPoints`, `gamePoints`, `bidder`, `bidValue` and `auction`. On your turn: `legalMoves`, `canRevealTrump`, `bidOptions`.

`events` (the domain events, as seat 0 may see them): `dealStarted`, `called`, `callsDone`, `bid`, `passed`, `forcedBid`, `auctionWon`, `trumpChosen`, `dealt`, `revealed`, `played`, `trickWon`, `trickCleared`, `dealEnded`. When a bot picks the 29 trump, its `trumpChosen` event has `"suit": "hidden"` (filtered in `tableService.publicEvent`). You learn the suit when it is revealed (`revealed` event, `table.trump`).

### Analysis and teaching

| Tool | Input | Result |
|---|---|---|
| `review_move` | `position`, `decision`, `samples?`, `seed?` | See [Coach mode](#coach-mode-website) |
| `evaluate_move` | `gameId`, `samples? 10-500 (200)`, `seed? (1, simulation only)` | `metric` (`tricks` or `points`), `moves [{card, expected, stderr}]` best first, `best`. ~2 s per 200 samples; the server is busy meanwhile |
| `explain_trick` | `cards[2-4]` in play order, `mode: "cb"\|"29"\|"none"`, `trump?` | `winnerIndex`, `winner`, `reason`, `points29`. Cards must belong to the mode's deck (29: 7-A), no duplicates; `trump` not allowed with `"none"` (`bad_cards` / `bad_input`) |
| `suggest_bid` | `hand` (Call Bridge: 13 cards; 29: the first 4), `mode` | Call Bridge `call` + `rule`; 29 `suggestion` (`"bid up to N"` or `"pass"`), `maxBid` (null when below 16), `trump`, `rule`. The `rule` text describes the exact weights in `handEval.js` |
| `score_round` | `mode`, Call Bridge `call` (`CALL_RANGE`) / `won`, or 29 `bid` / `points` | `score` and `made`, or `made` and `gamePoint` |
| `make_drill` | `topic: suit\|rank\|follow\|trick\|trump\|callbridge\|29`, `seed?` | `prompt`, `show`, `choices` with `correct`, `explain` |

`evaluate_move` is described in [ARCHITECTURE.md §2.3](ARCHITECTURE.md#23-move-evaluation-analysisevaluatejs). It uses only information the agent may know: its hand, public plays, and voids deduced from this round's tricks. A test checks that its output doesn't change when the hidden hands or a hidden trump change.

## Resources

| URI | Content |
|---|---|
| `cardschool://lessons` | Index of all lessons (JSON) |
| `cardschool://lessons/{id}` | One lesson as plain text (rules and tips) |
| `cardschool://games/{gameId}/log` | Public move history (no deck, bots' trump hidden) |

Unknown lessons or games return MCP error `-32002` (resource not found).

## Prompts

| Prompt | Argument | Purpose |
|---|---|---|
| `play_a_hand` | `mode` | Play a full level with the tools, explaining each move |
| `coach_review` | `gameId` | Beginner-friendly advice for the current decision, using `get_state` + `evaluate_move` |

## Tests

`test/coach.test.js` covers reviews, the HTTP server (only `review_move`, limits, security checks) and the browser client (address and reply checks). `test/e2e.test.js` runs the built website in coach mode against a real local coach server, and checks that coach text is never rendered as HTML.

`test/mcp.test.js` connects a real MCP client: in memory for most tests, and over stdio once to cover `mcp/server.js`. It plays whole levels in all modes using only the tools (analysis mode, so the games are repeatable). It also checks:
- normal mode: no seeds in or out, so games can't be cloned;
- information hiding;
- call and bid ranges coming from the domain;
- input checks, errors, teaching tools and resources.
