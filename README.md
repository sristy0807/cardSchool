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

## Two game modes

| Mode | What you get |
|---|---|
| **Without coach** | The game as always. Works anywhere, offline |
| **With coach** | You play as usual, with no hints. After each decision (call, bid, trump, card) the coach reviews it: good, okay or mistake, what would have been better, and why. At the end of each deal it sums up your call and your biggest mistakes. The coach is the Card School MCP server running on your computer |

To play with the coach:

```
npm install
npm run coach          # leave it running
```

Then open the game, choose **With coach** on the home screen, and play. If the coach isn't running, the game says so and plays normally. From the public website, Chrome may ask once to allow access to this device: choose Allow. Details: [docs/MCP.md](docs/MCP.md#coach-mode-website).

## Versions and rollback

The version is shown on the home screen and in Settings (e.g. `Version 1.3.0`). Every version:
- is listed in [CHANGELOG.md](CHANGELOG.md);
- has an archived copy in `releases/vX.Y.Z/index.html`, playable directly, e.g. `…/cardSchool/releases/v1.1.0/`;
- gets a GitHub Release with tag `vX.Y.Z` and the game file attached, created automatically after it reaches `main`.

**Roll back to any version:** GitHub → Actions → **Roll back** → Run workflow → enter the version (e.g. `v1.2.0`). The workflow commits that version's files to `main`, keeping `.github/`, and GitHub Pages and the portfolio site follow. To come back, run it again with the newer version. Nothing is deleted from history.

**Make a new version:** bump `version` in `package.json`, add a section at the top of `CHANGELOG.md`, run `npm run build`, and commit (the build also writes `releases/vX.Y.Z/`).

## AI agents (MCP server)

`mcp/server.js` lets AI agents play and analyse the game through the Model Context Protocol. It offers 16 tools (play, legal moves, move evaluation by simulation, move reviews, trick explanations, bid suggestions, drills), lessons as resources, and coaching prompts. Run it with `npm run mcp` (stdio, e.g. for Claude Desktop). `npm run coach` starts the coach server for the website's coach mode: MCP over HTTP with one tool, `review_move`. Normal mode never reveals hidden cards; `CARDSCHOOL_MCP_ANALYSIS=1` enables repeatable seeded deals for testing. See [docs/MCP.md](docs/MCP.md).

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
│  ├─ analysis/position.js  public positions (what one seat knows) for the coach
│  └─ bots/           Strategy interface + the heuristic computer players
├─ application/   use cases + ports
│  ├─ ports.js        Storage · Scheduler · TablePresenter · Narrator · MoveLog · Coach
│  ├─ gameSession.js  turn loop: bots, pauses, effects, saving
│  ├─ tableService.js games for AI agents (GameSession with headless ports)
│  ├─ coach.js        coach: reviews your decisions and each deal
│  ├─ quiz.js         question generators (return data, not HTML)
│  ├─ progress.js, saves.js, rewards.js
├─ adapters/      localStorage, Web Audio sounds, music (Jukebox), timers, move log, MCP server, coach client
├─ content/       levels (lesson text) and soundtrack: data only
├─ ui/            screens, components, narrator (events → table messages), styles.css
└─ main.js        composition root of the website
mcp/server.js     composition root of the MCP server (stdio)
mcp/http.js       composition root of the coach server (MCP over HTTP)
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
npm run coach        # MCP server over HTTP for "With coach" mode
```

`test/e2e.test.js` builds `src/` fresh, opens it next to v1.0 in jsdom, and clicks through every mode (animations on and off). At each step it compares the screen, the saved progress and every timer delay. `test/parity.test.js` plays 120 seeded games in both the frozen v1.0 build (`test/fixtures/legacy-index.html`) and the new code. It checks that every trick, message, score and star is identical. `test/content.test.js` does the same for every lesson and 1,400 quiz questions.

## Run locally

Open `index.html` in a browser, or serve the folder:

```
python3 -m http.server 8000
```

## Host on GitHub Pages

Settings → Pages → Deploy from branch → `main` / root. The game will be at `https://sristy0807.github.io/cardSchool/`.
