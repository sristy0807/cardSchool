// Composition root: the only place that knows every layer. Builds adapters and services,
// wires them into the UI, starts the app.
import { LEVELS, TABLE_MODE } from './content/levels.js';
import { TRACKS_CARD } from './content/tracks.js';
import { heuristicBot } from './domain/bots/heuristic.js';
import { createProgress } from './application/progress.js';
import { createSaves } from './application/saves.js';
import { createGameSession } from './application/gameSession.js';
import { createLocalStore } from './adapters/localStore.js';
import { createWebAudio } from './adapters/webAudio.js';
import { Jukebox } from './adapters/jukebox.js';
import { timerScheduler, systemClock, mathRandom, createMemoryMoveLog } from './adapters/system.js';
import { createMcpCoachClient } from './adapters/mcpCoachClient.js';
import { createUI } from './ui/app.js';
import { createTablePresenter } from './ui/screens/table.js';
import { narrator } from './ui/narrator.js';
import { nowPlaying } from './ui/components/banner.js';

const storage = createLocalStore();
const progress = createProgress({ storage, levelCount: LEVELS.length });
const saves = createSaves({ storage, now: systemClock, levelCount: LEVELS.length });
const audio = createWebAudio({ prefs: () => progress.audio() });
const music = Jukebox({ tracks: TRACKS_CARD, volume: 0.24, reverb: 0.3, onTrack: (t) => nowPlaying(t, () => music.next()) });
const moveLog = createMemoryMoveLog();
const bots = [null, heuristicBot, heuristicBot, heuristicBot];
// Coach mode: MCP client of the local coach server (npm run coach). Override with ?coach=<url>.
const coachUrl = new URLSearchParams(location.search).get('coach') || 'http://127.0.0.1:3333/mcp';
const coach = createMcpCoachClient({ url: coachUrl });

const newSession = (ui, level, restore) => createGameSession({
  level: { id: level.id, mode: TABLE_MODE[level.type] },
  rand: mathRandom, scheduler: timerScheduler, presenter: createTablePresenter(ui), narrator,
  saves, progress, moveLog, now: systemClock, bots, restore,
  coach: progress.data.coach ? coach : null, // "With coach" mode
});

createUI({ el: document.getElementById('app'), levels: LEVELS, tableMode: TABLE_MODE, progress, saves, audio, music, rand: mathRandom, newSession }).start();
