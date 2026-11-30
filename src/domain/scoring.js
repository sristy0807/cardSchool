// Scoring rules. Pure. Call Bridge scores are kept in tenths to avoid float drift.

/** Call Bridge round score in tenths: made → call*10 + extra tricks; missed → −call*10. */
export const callBridgeRound10 = (call, won) => (won >= call ? call * 10 + (won - call) : -call * 10);

/** Call Bridge round score as shown to players (e.g. call 4, won 6 → 4.2). */
export const callBridgeScore = (call, won) =>
  won >= call ? Math.round((call + 0.1 * (won - call)) * 10) / 10 : -call;

/** 29: did the bidding team collect at least its bid? */
export const madeBid29 = (teamPts, bidder, bidValue) => teamPts[bidder % 2] >= bidValue;
/** 29: the same check from the bidding team's points. */
export const madeBid = (points, bid) => points >= bid;
/** 29: game point for the bidding team: +1 if it made its bid, −1 if not. */
export const gamePoint29 = (made) => (made ? 1 : -1);

/** Partner seats in 29: 0+2 vs 1+3. */
export const team = (seat) => seat % 2;
export const partnerOf = (seat) => (seat + 2) % 4;
