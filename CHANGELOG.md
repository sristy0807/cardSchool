# Changelog

Every version is tagged (`vX.Y.Z`), has a GitHub Release with its single-file game attached, and an archived copy in `releases/vX.Y.Z/index.html` that you can open directly. To go back to any version, see [Versions and rollback](README.md#versions-and-rollback).

Version numbers: major = big change for players, minor = new feature, patch = fixes.

## [1.3.0]
- **Two game modes:** "Without coach" (as before) and "With coach". In coach mode you play without hints. After each of your decisions (call, bid, trump, card), the Card School MCP coach (`npm run coach`, running on your computer) reviews it: good, okay or mistake, what would have been better, and why. At the end of a deal it sums up your call and your biggest mistakes. The game sends only what you could see.
- **Version shown in the game:** on the home screen and in Settings, and as `<meta name="app-version">`.
- **Rollback:** archived builds in `releases/`, automatic GitHub Releases, and a "Roll back" workflow.
- MCP server: new `review_move` tool; an HTTP transport (`mcp/http.js`, only `review_move`) with origin and host checks and load limits; reviews run in a worker thread.

## [1.2.0]
- MCP server for AI agents (`npm run mcp`): 15 tools to play and analyse the game (incl. Monte Carlo `evaluate_move`), lessons as resources, coaching prompts. Fair play: hidden cards are never revealed; seeds only in analysis mode.
- Game unchanged for players.

## [1.1.0]
- Code restructured into clean architecture (domain / application / adapters / ui), built into one `index.html`.
- Saved games move to `cardschool.game.v2` (v1.0 saves are migrated); progress is untouched.
- Game unchanged for players (verified against v1.0).

## [1.0.0]
- The original single-file game: 10 levels from suits to Call Bridge and 29.
