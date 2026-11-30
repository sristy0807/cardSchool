# Card School MCP server

Lets AI agents (Claude Desktop, the LangGraph coach planned for P3, or any MCP client) play and analyse Card School through the Model Context Protocol. All rules come from the game engine (`src/domain/`), so an agent can never play an illegal card or see hidden cards.

## Run

```
npm install
npm run mcp            # stdio server (an MCP client starts it; it is not meant to be run by hand)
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
MCP client ──JSON-RPC (stdio)──▶ mcp/server.js            composition root
                                  └─ adapters/mcp/cardSchoolServer.js   tools/resources/prompts (translation only)
                                       ├─ application/tableService.js   games by id, GameSession with headless ports
                                       └─ domain/                       rules, visibleState, evaluateMoves
```

- The agent always sits in **seat 0**. Seats 1-3 (West, North, East) are bots. In 29, North is the agent's partner.
- After each of the agent's actions, bots play until it is the agent's turn again. The result contains the `events` that happened and the agent's updated `table` (`visibleState`).
- Inputs are validated with zod schemas. Rule violations come back as tool errors (`isError: true`, `{"error": code, "detail": …}`) so the agent can correct itself.
- Results are JSON text plus `structuredContent`. Every card gets a readable `label` (e.g. `"Q♥︎"`).
- Games live in memory (up to 20; the oldest are dropped). The same `seed` always gives the same game.
- stdout carries the protocol: the server logs only to stderr.

### Cards

`{"s": "S"|"H"|"D"|"C", "r": 2-14}` (11 J, 12 Q, 13 K, 14 A), or text such as `"QH"`, `"10S"`, `"AS"`.

## Tools

### Playing

| Tool | Input | Result |
|---|---|---|
| `new_deal` | `mode: "cb"\|"29"\|"practice"`, `seed?` | `gameId`, `seed`, `events`, `table` |
| `get_state` | `gameId` | `table` (read-only) |
| `legal_moves` | `gameId` | `legalMoves`, `canRevealTrump`, `trick` (error if not your turn) |
| `play_card` | `gameId`, `card` | `events`, `table` |
| `make_call` | `gameId`, `tricks: 1-8` | Call Bridge call |
| `make_bid` | `gameId`, `bid: 16-28 \| "pass"` | 29 auction |
| `choose_trump` | `gameId`, `suit` | 29, after winning the auction |
| `reveal_trump` | `gameId` | 29, when you cannot follow and trump is hidden |
| `next_round` | `gameId` | Next deal after a summary |
| `list_games` | none | Running games |

`table` fields: `mode`, `round`, `maxRounds`, `phase`, `seat`, `dealer`, `waitingFor {kind, seat?}`, `yourTurn`, `hand`, `handSizes`, `trick [{seat, card}]`, `trickWinner`, `tricksWon`, `trump` (null while hidden from you), `trumpRevealed`. Call Bridge adds `calls` and `totals`. 29 adds `teamPoints`, `gamePoints`, `bidder`, `bidValue` and `auction`. On your turn: `legalMoves`, `canRevealTrump`, `bidOptions`.

`events` (the domain events, as seat 0 may see them): `dealStarted`, `called`, `callsDone`, `bid`, `passed`, `forcedBid`, `auctionWon`, `trumpChosen`, `dealt`, `revealed`, `played`, `trickWon`, `trickCleared`, `dealEnded`. When a bot picks the 29 trump, its `trumpChosen` event has `"suit": "hidden"` (filtered in `tableService.publicEvent`). You learn the suit when it is revealed (`revealed` event, `table.trump`).

### Analysis and teaching

| Tool | Input | Result |
|---|---|---|
| `evaluate_move` | `gameId`, `samples? 10-1000 (200)`, `seed? (1)` | `metric` (`tricks` or `points`), `moves [{card, expected, stderr}]` best first, `best` |
| `explain_trick` | `cards[2-4]` in play order, `mode: "cb"\|"29"\|"none"`, `trump?` | `winnerIndex`, `winner`, `reason`, `points29` |
| `suggest_bid` | `hand`, `mode` | Call Bridge `call` + rule; 29 `maxBid`, `trump` + rule |
| `score_round` | `mode`, Call Bridge `call`/`won` or 29 `bid`/`points` | `score` and `made`, or `made` and `gamePoint` |
| `make_drill` | `topic: suit\|rank\|follow\|trick\|trump\|callbridge\|29`, `seed?` | `prompt`, `show`, `choices` with `correct`, `explain` |

`evaluate_move` is described in [ARCHITECTURE.md §2.3](ARCHITECTURE.md#23-move-evaluation-analysisevaluatejs). It uses only information the agent may know.

## Resources

| URI | Content |
|---|---|
| `cardschool://lessons` | Index of all lessons (JSON) |
| `cardschool://lessons/{id}` | One lesson as plain text (rules and tips) |
| `cardschool://games/{gameId}/log` | Public move history (no deck, bots' trump hidden) |

## Prompts

| Prompt | Argument | Purpose |
|---|---|---|
| `play_a_hand` | `mode` | Play a full level with the tools, explaining each move |
| `coach_review` | `gameId` | Beginner-friendly advice for the current decision, using `get_state` + `evaluate_move` |

## Tests

`test/mcp.test.js` connects a real MCP client: in memory for most tests, and over stdio once to cover `mcp/server.js`. It plays whole levels in all modes using only the tools, and checks reproducibility, information hiding, errors and teaching tools.
