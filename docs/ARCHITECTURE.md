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
mcp/server.js     composition root of the MCP server over stdio (AI agents, Claude Desktop)
mcp/http.js       composition root of the MCP server over HTTP (the coach for the website)
mcp/reviewWorker.js  worker thread of mcp/http.js: runs the reviews off the main thread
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
| `main.js`, `mcp/server.js`, `mcp/http.js`, `mcp/reviewWorker.js` | everything | (nothing imports them) |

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
| `analysis/position.js` | Public positions (what one seat knows, as JSON): `publicPosition`, `stateFromPosition`, `roundTricks` |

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

### 2.3 Public positions (`analysis/position.js`)

A public position is what one seat can see at its turn, as plain JSON. The website sends the position from just before each of your decisions to the coach for review. Fields:
- `mode`, `phase`, `seat`, `round`;
- `hand` and `handSizes`;
- `trick` (current) and `played` (all cards played earlier this round);
- `tricks`: this round's completed tricks (split where the game cleared each trick), with who played each card and who asked to reveal trump. Used to deduce voids. Empty when the round's start isn't in the history (e.g. after resuming a save mid-deal), so no wrongly grouped tricks are ever sent;
- `trump` (null while hidden from this seat), `trumpRevealed`, `trumpHidden`, `mustTrump`;
- scores, calls or bidder, and the auction during 29 bidding.

`stateFromPosition(pos)` rebuilds a full table for simulation. The unknown cards are dealt to the other seats in a fixed order, and a hidden 29 trump gets a placeholder. `evaluateMoves` re-deals both in every simulated world, so the filler never changes the result. A test checks this: evaluating from the position equals evaluating from the real table. Invalid positions (duplicate cards, sizes that don't add up, not your turn, cards outside the mode's deck, a completed trick without one card from each seat) throw `RuleError('bad_position', {why})`.

### 2.4 Move evaluation (`analysis/evaluate.js`)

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
| `coach.js` | Use case "coach". It never advises beforehand. `reviewDecision(position, decision, {bot, rand, samples = 120})` reviews a decision from the position just before it:<br>• call: against the hand estimate;<br>• 29 bid or pass: against `maxBid29`;<br>• trump: against `bestSuit29`;<br>• card: by Monte Carlo loss against the best card, at most 0.15 tricks / 1 point for good and 0.5 / 3 for okay.<br>It returns `{kind, verdict: good \| ok \| mistake, text, better?, loss?}` with a short reason (e.g. "it wins this trick", "your partner was already winning"). `dealReview(reviews, state)` gives the end-of-deal summary: call result, tally, up to 3 biggest mistakes. Asking to reveal trump in 29 is not reviewed |
| `tableService.js` | Use case for AI agents: many games by id, `GameSession` with headless ports, structured events (bots' secret trump hidden), `visibleState`, evaluation with voids from the move log, public move log, and `review(position, decision)` for the coach. Normal mode uses an unpredictable `random` (required) and never accepts or returns seeds; `allowSeeds` (analysis mode) enables repeatable seeded deals |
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

### 3.2 Coach mode in the session

With a `coach` port (the "With coach" game mode), the session works like this:
- It keeps the public history of its actions (without the deck).
- For each of your decisions (`call`, `bid`, `pass`, `chooseTrump`, `play`), it takes `publicPosition(state, 0, roundTricks(history, round))` just before applying it. After applying it, it sends that position and the decision to `coach.review()`, and the bots play on meanwhile.
- Reviews of the current deal are kept in order; a new deal clears them, and late replies for an earlier deal are ignored.
- `view().coach` is `{last, pending, offline, busy, failed, summary}`. `last` is the latest review entry `{decision, status: loading | ready | offline, review?}`. `offline` and `busy` describe only the latest entry (busy = the server answered 503), so one failed review never hides later ones. `failed` counts reviews of this deal that failed. `summary` is `dealReview(...)` at the end of a deal.
- When a review arrives, failed reviews of the deal are sent again (the coach is evidently back). `retryCoach()` re-sends them on demand (the Retry button).
- Without a coach port, `view().coach` is `null` and nothing changes.

### 3.3 Ports and their adapters

| Port | Website (`main.js`) | MCP (`tableService`) | Tests |
|---|---|---|---|
| storage | `adapters/localStore.js` (localStorage) | none | `createMemoryStore` |
| scheduler | `timerScheduler` (setTimeout) | instant | instant / recording |
| presenter | `ui/screens/table.js` (render, sounds, animations) | collects events | stub |
| narrator | `ui/narrator.js` (English messages) | silent (agents get events) | `ui/narrator.js` |
| saves / progress | `saves.js` / `progress.js` | no-op | memory |
| moveLog | `createMemoryMoveLog` | per-game log (public view via `log()`) | memory |
| rand | `Math.random` | crypto random (normal) / `mulberry32(seed)` (analysis mode) | `mulberry32(seed)` |
| coach | `adapters/mcpCoachClient.js` (MCP over HTTP to `npm run coach`), only in "With coach" mode | n/a | fake port / real HTTP server |

## 4. Adapters

| Module | Responsibility |
|---|---|
| `localStore.js` | `StoragePort` over localStorage (never throws) + in-memory store |
| `system.js` | timers, clock, `Math.random`, memory move log, coach stub (`nullCoach`) |
| `webAudio.js` | Synthesized sound effects (per-channel gain for music / effects) |
| `jukebox.js` | Live-composed background music (moved unchanged from v1.0) |
| `mcp/cardSchoolServer.js` | MCP tools (incl. `review_move`), resources and prompts. `toolset: 'coach'` offers only `review_move`, and `maxSamples` caps simulations. See [MCP.md](MCP.md) |
| `mcpCoachClient.js` | `CoachPort` for the browser: a minimal MCP client over Streamable HTTP (`initialize` → `tools/call review_move`) using `fetch`. Reads JSON or event-stream replies; 20 s timeout; sends Chrome's `targetAddressSpace: 'loopback'` hint. `coachUrlFrom()` accepts `?coach=` only for `127.0.0.1` / `localhost`. `checkReview()` rejects replies that don't look like a review (kind, verdict, text of at most 400 characters). The UI shows coach text escaped (`ui/components/escape.js`), never as HTML |

## 5. UI (website)

Two game modes (a setting kept in progress as `coach: true|false`, switched on the home screen): **Without coach** (as before) and **With coach**. In coach mode the table shows a coach panel with the review of your last decision (verdict and reason), and the deal summary adds the coach's review. Nothing is suggested before you act. UI added after v1.0 carries a `data-since` attribute; the end-to-end parity test leaves those elements out when comparing with v1.0.

`ui/app.js` owns the current screen, navigation, page-wide listeners (focus trap, ghost-tap guard, audio unlock) and creates game sessions through the factory from `main.js`. Screens in `ui/screens/` render HTML strings from read models (`session.view()`, progress) and call application methods. `ui/narrator.js` turns domain events into the table's message and explanation lines.

## 6. Build, versions and outputs

- `npm run build`: `scripts/bundle.mjs` bundles `src/main.js` (esbuild, IIFE, ES2020, minified) and `src/ui/styles.css` into `src/index.html`. It writes one self-contained `index.html` and an identical archive `releases/v<version>/index.html`. The version comes from `package.json`. It is injected as `__APP_VERSION__` (shown on the home screen and in Settings by `ui/version.js`) and as `<meta name="app-version">`.
- `npm run check:build`: fails if the committed `index.html` or the current release archive is not the build of the current `src/`.
- **Versions:** `CHANGELOG.md` lists every version. `releases/vX.Y.Z/index.html` keeps each version's game, and `releases/commits.json` pins the commits of versions released before the automation. `test/versions.test.js` checks that the changelog, archives and version agree.
- **Release workflow** (`.github/workflows/release.yml` + `.github/scripts/release.mjs`, on every push to `main`): creates the GitHub Release and its tag `vX.Y.Z` for each version in `releases/` without one, attaching the archived game file. The tag goes on the pinned commit, else on the newest `main` commit whose `package.json` has that version.
- **Rollback workflow** (`.github/workflows/rollback.yml`, manual): restores every file except `.github/` from tag `vX.Y.Z` as a new commit on `main`, then asks the portfolio site to sync. Rolling forward is the same workflow with the newer version. History is never rewritten. CI skips its steps for versions without `package.json` (v1.0.0).
- `CARDSCHOOL_DEBUG=1 npm run build`: unminified build.
- `npm run mcp`: MCP server on stdio. `npm run coach`: MCP server over HTTP for coach mode. Neither is part of the website bundle (only the small coach client is).

## 7. Tests

| File | What it proves |
|---|---|
| `rules.test.js` | Lesson rules as executable specs (follow suit, trump, 29 order/points, scoring, auction, reducer purity) |
| `session.test.js` | Saving, resuming, v1 save migration, progress safety, illegal plays, dispose, no `structuredClone` needed |
| `parity.test.js` | 120 seeded games equal v1.0: tricks, calls, bids, messages, explanations, pauses, scores, stars |
| `content.test.js` | Lessons and 1,400 quiz questions equal v1.0 |
| `e2e.test.js` | Built game vs v1.0 in jsdom by DOM clicks: screen HTML, saved progress, timer delays (animations on and off; UI marked `data-since` excluded). Coach mode against a real local coach server (no hints, every decision reviewed, deal review in the summary), coach replies shown as text only, and with the coach offline |
| `purity.test.js` | No globals in `domain/` and `application/` |
| `analysis.test.js` | Information hiding, sampled worlds, void inference, playout, move evaluation, evaluation ignores hidden info, 29 errors never reveal a hidden trump |
| `coach.test.js` | Public positions (no hidden info, same evaluation as the real table, validation, trick grouping, resume mid-trick sends no tricks), reviews per decision and per deal, session in coach mode (no advice beforehand, review from the position before the decision, whole deal → summary, offline + retry, busy, automatic re-send after a failure), browser client (coach address on this computer only, reply checks, event-stream), HTTP server (only `review_move`, sample cap, 413, load limit with reviews in a worker, origins, private-network preflight, host check) |
| `versions.test.js` | Version in the built game, changelog ↔ archives, old archives are the real old games, release script dry run |
| `mcp.test.js` | MCP client plays whole levels with tools only; no seeds in normal mode (no cloning); hiding; domain ranges; input checks; errors; resources; stdio startup |

`npm test` runs all (about 2.5 min). `npm run test:fast` for the dev loop. `npm run ci` = boundaries + tests + build check (also in GitHub Actions).
