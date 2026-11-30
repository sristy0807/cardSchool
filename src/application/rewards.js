// Stars and results: the game's reward rules.
import { isFinalRound } from '../domain/games/game.js';

/** Is the level over (practice hand done, or the last round played)? */
export const isLevelDone = (s) => s.phase === 'summary' && (s.mode === 'practice' || isFinalRound(s));

/** Stars for a finished table level (0 if not finished). */
export function tableStars(s) {
  if (!isLevelDone(s)) return 0;
  if (s.mode === 'practice') { const t = s.tricksWon[0]; return t >= 4 ? 3 : t >= 2 ? 2 : 1; }
  if (s.mode === 'cb') { const r = callBridgeRank(s); return r === 1 ? 3 : r === 2 ? 2 : 1; }
  const d = s.game[0] - s.game[1];
  return d > 0 ? 3 : d === 0 ? 2 : 1;
}

/** Your place in Call Bridge (1 = first). */
export const callBridgeRank = (s) => 1 + s.scores10.filter((v, p) => p && v > s.scores10[0]).length;

/** Quiz stars: all right ★★★, one wrong ★★, else ★. */
export const quizStars = (correct, n) => (correct === n ? 3 : correct >= n - 1 ? 2 : 1);
