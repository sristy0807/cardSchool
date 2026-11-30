# Card School

Learn to play cards from zero: a browser game that teaches step by step, then lets you play **Call Bridge** and **29** against computer players.

**Play:** https://sristy0807.github.io/games/card-school/

## Levels

| # | Level | Teaches |
|---|---|---|
| 1 | Meet the deck | Suits and card names (with Bangla names) |
| 2 | Who is bigger? | Rank order, 2 → A |
| 3 | Follow the suit | Lead card, must-follow rule |
| 4 | Win the trick | Highest card of the led suit wins |
| 5 | The power of trump | Trump beats other suits |
| 6 | Your first full hand | 13-trick hand with legal-card hints |
| 7 | Call Bridge: calls & scores | Calling and scoring quiz |
| 8 | Play Call Bridge | 3 rounds vs bots, suggested call |
| 9 | 29: new order, points | J-9-A-10 order, card points, bidding, hidden trump |
| 10 | Play 29 | 3 deals with North as partner |

## AI agents (MCP server)

`mcp/server.js` lets AI agents play and analyse the game through the Model Context Protocol. It offers 15 tools (play, legal moves, move evaluation by simulation, trick explanations, bid suggestions, drills), lessons as resources, and coaching prompts. Run it with `npm run mcp`, or add it to Claude Desktop. Normal mode never reveals hidden cards; `CARDSCHOOL_MCP_ANALYSIS=1` enables repeatable seeded deals for testing. See [docs/MCP.md](docs/MCP.md).

## Architecture

Full technical reference: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

The source lives in `src/` in four layers. Dependencies point inward only, and `npm run check:deps` fails the build if one doesn't.

```
src/
├─ domain/        pure rules: no DOM, timers, storage or Math.random
│  ├─ cards.js, notation.js, random.js, trick.js, scoring.js, handEval.js
│  ├─ games/game.js   table game as a state machine: reduce(state, action) → { state, events }
│  ├─ games/visible.js  what one seat may know (for AI agents)
│  ├─ analysis/evaluate.js  Monte Carlo move evaluation
│  └─ bots/           Strategy interface + the heuristic computer players
├─ application/   use cases + ports
│  ├─ ports.js        Storage · Scheduler · TablePresenter · Narrator · MoveLog · Coach (stub)
│  ├─ gameSession.js  turn loop: bots, pauses, effects, saving
│  ├─ tableService.js games for AI agents (GameSession with headless ports)
│  ├─ quiz.js         question generators (return data, not HTML)
│  ├─ progress.js, saves.js, rewards.js
├─ adapters/      localStorage, Web Audio sounds, music (Jukebox), timers, move log, MCP server adapter
├─ content/       levels (lesson text) and soundtrack: data only
├─ ui/            screens, components, narrator (events → table messages), styles.css
└─ main.js        composition root of the website
mcp/server.js     composition root of the MCP server
```

```
ui ──▶ application ──▶ domain        adapters ──▶ application ports
              main.js builds and connects them all
```

The build bundles everything into **one self-contained `index.html`** (HTML, CSS and JS inline, no assets). So GitHub Pages, opening the file directly, and the portfolio sync all work as before. Music and sound effects are synthesized with the Web Audio API. Progress, settings and the saved game are kept in `localStorage`.

## Develop

```
npm install
npm run build        # src/ → index.html (commit both)
npm test             # everything (about 2.5 min): rules, sessions, saves, parity + end-to-end vs v1.0
npm run test:fast    # quick dev loop: rules, sessions, purity
npm run check:deps   # layer boundaries
npm run ci           # all of the above + "is index.html up to date?"
npm run mcp          # MCP server on stdio (see docs/MCP.md)
```

`test/e2e.test.js` builds `src/` fresh, opens it next to v1.0 in jsdom, and clicks through every mode (animations on and off). At each step it compares the screen, the saved progress and every timer delay. `test/parity.test.js` plays 120 seeded games in both the frozen v1.0 build (`test/fixtures/legacy-index.html`) and the new code. It checks that every trick, message, score and star is identical. `test/content.test.js` does the same for every lesson and 1,400 quiz questions.

## Run locally

Open `index.html` in a browser, or serve the folder:

```
python3 -m http.server 8000
```

## Host on GitHub Pages

Settings → Pages → Deploy from branch → `main` / root. The game will be at `https://sristy0807.github.io/cardSchool/`.
