# Card School: architecture

Technical reference for the code in `src/` and `mcp/`. Keep this file in sync with the code: update it in the same commit as any change to layers, ports, state shape, actions or events.

## 1. Layers and the dependency rule

```
src/
├─ domain/        pure game rules (no DOM, timers, storage, Math.random, globals)
├─ application/   use cases + ports (interfaces the outside world implements)
├─ adapters/      implementations of ports: browser (storage, audio, timers) and MCP
├─ content/       data only: levels (lesson text) and soundtrack
├─ ui/            website screens, components, narrator
└─ main.js        composition root of the website
mcp/server.js     composition root of the MCP server (AI agents)
```

Dependencies point inward only:

```
ui ──────────┐
             ├──▶ application ──▶ domain
adapters ────┘         ▲
   (implement ports)───┘
main.js / mcp/server.js: build and connect everything
```

| Layer | May import | Must not import |
|---|---|---|
| `domain/` | `domain/` | anything else, packages, globals |
| `application/` | `domain/`, `application/` | `adapters/`, `ui/`, `content/` |
| `adapters/` | `application/`, `domain/`, packages | `ui/`, `content/` |
| `content/` | nothing | everything |
| `ui/` | `application/`, `domain/`, `ui/` | `adapters/` |
| `main.js`, `mcp/server.js` | everything | (nothing imports them) |

Enforced by:
- `npm run check:deps`: dependency-cruiser rules in `.dependency-cruiser.cjs` (imports);
- `test/purity.test.js`: scans `domain/` and `application/` for globals (`Math.random`, `Date.now`, `document`, `window`, `localStorage`, `setTimeout`, `structuredClone`, `globalThis`, …).

## 2. Domain

| Module | Responsibility |
|---|---|
| `cards.js` | `Card {s, r}` (r 2..14; 11 J, 12 Q, 13 K, 14 A), decks (52 / 32), `isInDeck(card, mode)`, card power (`std` or `29` order), 29 points, `sortHand` |
| `notation.js` | Vocabulary: suit symbols, English and Bangla names, `cname` ("Q♥"), `longName`, `fmt` for scores |
| `random.js` | `mulberry32(seed)`, `rnd`, `pick`, `shuffle`. Randomness is always injected as `rand: () => number` |
| `trick.js` | `beats`, `winnerIdx`, `trickPoints`, `describeTrick` (winner, led suit, trumped?, points) |
| `scoring.js` | Call Bridge round score (tenths), 29 `madeBid29` / `madeBid`, `gamePoint29` (±1), teams |
| `handEval.js` | `estimateTricks` (Call Bridge call), `suitScore29`, `maxBid29`, `bestSuit29` |
| `games/game.js` | The table game as a state machine (below) |
| `games/visible.js` | Information hiding: `visibleState(state, seat)`, `knownTrump` |
| `bots/heuristic.js` | `Strategy` interface and the computer players |
| `analysis/evaluate.js` | Monte Carlo move evaluation: `evaluateMoves`, `sampleWorld`, `playOut`, `inferVoids` |

### 2.1 Table game state machine (`games/game.js`)

`reduce(state, action) → { state, events }`. Pure: the input state is never changed (deep copy by JSON round-trip, since state is plain JSON). Invalid actions throw `RuleError(code, detail)`.

**State** (field names match v1.0 saves, so old saves load):

| Field | Meaning |
|---|---|
| `mode` | `'practice' \| 'cb' \| '29'` |
| `round`, `maxRounds`, `dealer` | Round number (1-based), rounds in the level (1 or 3), dealer seat |
| `phase` | `'deal' \| 'bid' \| 'trump' \| 'play' \| 'summary'` |
| `hands[4]`, `deck` | Cards per seat (0 = you, 1 West, 2 North, 3 East); 29's undealt cards |
| `trick[]`, `won` | `{p, c}` in play order; winner seat after `RESOLVE_TRICK`, until `CLEAR_TRICK` |
| `tricksWon[4]`, `teamPts[2]` | Tricks per seat; 29 points per team (0+2, 1+3) |
| `turn` | Seat to play |
| `trump`, `trumpRevealed`, `mustTrump` | Trump suit; 29 hidden-trump flag; seat that must trump after revealing |
| `bids[4]`, `bidTurn`, `bidCount` | Call Bridge calls |
| `auction`, `bidder`, `bidValue` | 29 auction `{high, holder, passed[4], turn}`, its winner and bid |
| `scores10[4]`, `game[2]` | Call Bridge totals in tenths; 29 game points |

**Actions → events**

| Action | Precondition | Events |
|---|---|---|
| `START_DEAL {deck}` | phase `deal` | `dealStarted {mode, perSeat, turn?}` |
| `NEXT_ROUND {deck}` | `summary`, not last round | `dealStarted` |
| `CALL {seat, n}` | Call Bridge, seat's call | `called`, then `callsDone` after 4 calls |
| `BID {seat, value}` / `PASS {seat}` | 29 auction, seat's turn | `bid` / `passed`, maybe `forcedBid`, `auctionWon` |
| `CHOOSE_TRUMP {seat, suit}` | 29, auction winner | `trumpChosen`, `dealt {perSeat: 4}` |
| `REVEAL {seat}` | 29, seat cannot follow, trump hidden | `revealed {seat, suit, led, hasTrump}` |
| `PLAY {seat, card}` | seat's turn, legal card | `played {seat, card}` |
| `RESOLVE_TRICK` | 4 cards in trick | `trickWon {winner, card, led, trumped, points}` |
| `CLEAR_TRICK` | trick resolved | `trickCleared {winner}` |
| `END_DEAL` | hands empty | `dealEnded {final}` |

**Limits:** `CALL_RANGE` (Call Bridge calls 1-8) and `bidRange(state)` (29: above the high bid, 16-28) are the single source for the domain checks, the website buttons and the MCP tools. Range errors carry `{min, max}`.

**Queries:** `pending(state)` (what the game waits for: `deal`, `call`, `bid`, `trump`, `play` with a seat, or `resolve`, `clear`, `endDeal`, `summary`), `legalMoves`, `isLegal`, `illegalReason`, `canReveal`, `bidOptions`, `dealOutcome`, `effectiveTrump`, `onYourSide`.

### 2.2 Information hiding (`games/visible.js`)

`visibleState(state, seat)` returns only what that seat may know: its own hand, the other hands' sizes, the trick, scores, calls and auction, whose turn it is, and, on its turn, `legalMoves` / `canRevealTrump` / `bidOptions`. The trump is `null` in 29 while it is hidden, unless the seat is the bidder. Used for AI agents (MCP) so they can never see hidden cards.

### 2.3 Move evaluation (`analysis/evaluate.js`)

`evaluateMoves(state, seat, {rand, bot, samples = 200, voids})` (determinized Monte Carlo):
1. `sampleWorld`: deal the cards the seat cannot see to the other seats at random. Each hand keeps its size, and known voids are respected. Voids come from `inferVoids`, applied to this round's earlier tricks (passed in as `voids`) and the current trick:
   - a seat that did not follow the led suit has none of it;
   - in Call Bridge, a seat that did not follow and did not play a spade has no spades;
   - in 29, a seat that asked to reveal trump and then did not play trump has none.

   In 29, a hidden trump the seat doesn't know is guessed uniformly per world.

   If a deal satisfying all voids isn't found within 40 tries, only the current trick's voids (which are certain) are kept for 9 more tries, then none. This happens in about 0.1% of worlds.
2. In each world, every legal card is played and `playOut` lets the bot finish the deal.
3. The result per card is the mean ± standard error of tricks won (Call Bridge, practice) or team points (29) from now to the end of the deal.

All cards are tried in the same worlds with the same bot randomness (common random numbers), so differences between cards are not just luck. Deterministic for a given `rand`. Cost: about 2 s for 13 cards × 200 samples on one CPU core.

Known approximations: the hidden 29 trump guess ignores the auction (a bidder usually picks their longest suit); in the website session no history is passed, so only the current trick's voids are used there. `tableService` derives earlier tricks from its move log.

Fairness: the output depends only on information the seat may know. `test/analysis.test.js` changes the hidden hands and the hidden trump and checks that the result stays identical.

## 3. Application

| Module | Responsibility |
|---|---|
| `ports.js` | JSDoc shapes of the ports: `StoragePort`, `SchedulerPort`, `TablePresenter`, `Narrator`, `MoveLogPort`, `CoachPort`, `RandPort`, `ClockPort` |
| `gameSession.js` | Use case "play a table level": turn loop, bot moves, pauses (`TIMING`), deal / collect effects, saving, stars. Human is seat 0 |
| `tableService.js` | Use case for AI agents: many games by id, `GameSession` with headless ports, structured events (bots' secret trump hidden), `visibleState`, evaluation with voids from the move log, public move log. Normal mode uses an unpredictable `random` (required) and never accepts or returns seeds; `allowSeeds` (analysis mode) enables repeatable seeded deals |
| `quiz.js` | Question generators (data, not HTML) and a quiz run |
| `progress.js` | Stars, unlocks, stats, settings (`localStorage` key `cardschool.v1`) |
| `saves.js` | Saved table game (`cardschool.game.v2`; migrates v1.0 saves) |
| `rewards.js` | Stars for table levels and quizzes, level-done check |

### 3.1 GameSession turn loop

`start()` deals, then `run()` repeats until the game waits for you:
- `resolve`: wait 650 ms → `RESOLVE_TRICK` → `trickWon` effect → wait 1000 ms → wait for the `collect` effect → `CLEAR_TRICK`;
- `endDeal`: wait 700 ms → `END_DEAL` → stars, stats, save;
- bot turn: wait (call 600, bid 650, trump 800, play 700 ms) → `bot.decide` → apply (a 29 `REVEAL` is followed at once by the play);
- your turn or summary: render, save, stop.

Your actions (`call`, `bid`, `pass`, `chooseTrump`, `play(index)`, `reveal`, `nextRound`) are accepted only when the session is idle (not running, not dealing, not disposed). `dispose()` stops the loop when you leave the table.

### 3.2 Ports and their adapters

| Port | Website (`main.js`) | MCP (`tableService`) | Tests |
|---|---|---|---|
| storage | `adapters/localStore.js` (localStorage) | none | `createMemoryStore` |
| scheduler | `timerScheduler` (setTimeout) | instant | instant / recording |
| presenter | `ui/screens/table.js` (render, sounds, animations) | collects events | stub |
| narrator | `ui/narrator.js` (English messages) | silent (agents get events) | `ui/narrator.js` |
| saves / progress | `saves.js` / `progress.js` | no-op | memory |
| moveLog | `createMemoryMoveLog` | per-game log (public view via `log()`) | memory |
| rand | `Math.random` | crypto random (normal) / `mulberry32(seed)` (analysis mode) | `mulberry32(seed)` |

## 4. Adapters

| Module | Responsibility |
|---|---|
| `localStore.js` | `StoragePort` over localStorage (never throws) + in-memory store |
| `system.js` | timers, clock, `Math.random`, memory move log, coach stub |
| `webAudio.js` | Synthesized sound effects (per-channel gain for music / effects) |
| `jukebox.js` | Live-composed background music (moved unchanged from v1.0) |
| `mcp/cardSchoolServer.js` | MCP tools, resources and prompts. See [MCP.md](MCP.md) |

## 5. UI (website)

`ui/app.js` owns the current screen, navigation, page-wide listeners (focus trap, ghost-tap guard, audio unlock) and creates game sessions through the factory from `main.js`. Screens in `ui/screens/` render HTML strings from read models (`session.view()`, progress) and call application methods. `ui/narrator.js` turns domain events into the table's message and explanation lines.

## 6. Build and outputs

- `npm run build`: `scripts/bundle.mjs` bundles `src/main.js` (esbuild, IIFE, ES2020, minified) and `src/ui/styles.css` into `src/index.html` and writes one self-contained `index.html`. Used by GitHub Pages, works from `file://`, and is copied by the portfolio sync (which copies only `index.html`).
- `npm run check:build`: fails if the committed `index.html` is not the build of the current `src/`.
- `CARDSCHOOL_DEBUG=1 npm run build`: unminified build.
- `npm run mcp`: starts the MCP server on stdio. Not part of the website bundle.

## 7. Tests

| File | What it proves |
|---|---|
| `rules.test.js` | Lesson rules as executable specs (follow suit, trump, 29 order/points, scoring, auction, reducer purity) |
| `session.test.js` | Saving, resuming, v1 save migration, progress safety, illegal plays, dispose, no `structuredClone` needed |
| `parity.test.js` | 120 seeded games equal v1.0: tricks, calls, bids, messages, explanations, pauses, scores, stars |
| `content.test.js` | Lessons and 1,400 quiz questions equal v1.0 |
| `e2e.test.js` | Built game vs v1.0 in jsdom by DOM clicks: screen HTML, saved progress, timer delays (animations on and off) |
| `purity.test.js` | No globals in `domain/` and `application/` |
| `analysis.test.js` | Information hiding, sampled worlds, void inference, playout, move evaluation, evaluation ignores hidden info, 29 errors never reveal a hidden trump |
| `mcp.test.js` | MCP client plays whole levels with tools only; no seeds in normal mode (no cloning); hiding; domain ranges; input checks; errors; resources; stdio startup |

`npm test` runs all (about 2.5 min). `npm run test:fast` for the dev loop. `npm run ci` = boundaries + tests + build check (also in GitHub Actions).
