// Narrator: domain events → the message line and the explanation line at the table.
import { SYM, SNAME, SEATN, cname } from '../domain/notation.js';

const SPADE = '♠︎';

/** @type {import('../application/ports.js').Narrator} */
export const narrator = {
  narrate(e) {
    const you = e.seat === 0, who = SEATN[e.seat];
    switch (e.type) {
      case 'dealStarted':
        if (e.mode === '29') return { msg: 'Bidding on your first 4 cards. Lowest bid is 16.', explain: '' };
        if (e.mode === 'practice') return { msg: e.turn === 0 ? 'You lead the first trick. Play any card.' : `${SEATN[e.turn]} leads first.`, explain: '' };
        return { msg: 'Everyone calls how many tricks they will win.', explain: '' };
      case 'called': return { msg: you ? `You call ${e.n}.` : `${who} calls ${e.n}.` };
      case 'callsDone': return { msg: `Calls done — Spades ${SPADE} are trump. Play!` };
      case 'bid': return { msg: you ? `You bid ${e.value}.` : `${who} bids ${e.value}.` };
      case 'passed': return { msg: you ? 'You pass.' : `${who} passes.` };
      case 'forcedBid': return { msg: `Everyone else passed — ${who} must take the bid at 16.` };
      case 'auctionWon': return you ? { msg: `You won the bid at ${e.value}. Pick a trump suit — only you will know it.` } : null;
      case 'trumpChosen': return { msg: you ? `Your secret trump is ${SYM[e.suit]} ${SNAME[e.suit]}.` : `${who} won the bid at ${e.value} and secretly chose trump.` };
      case 'revealed':
        return {
          msg: you
            ? `Trump is ${SYM[e.suit]} ${SNAME[e.suit]}! ${e.hasTrump ? 'You must play one now.' : 'You have none, so play any card.'}`
            : `${who} has no ${SYM[e.led]} and asks to reveal trump: it's ${SYM[e.suit]} ${SNAME[e.suit]}!`,
        };
      case 'played': return you ? { msg: '' } : null;
      case 'trickWon': {
        let ex = `${SEATN[e.winner]} won with ${cname(e.card)} — ` + (e.trumped ? 'a trump beats the other suits.' : `highest ${SNAME[e.led]}, the led suit.`);
        if (e.points !== null) ex += ` Worth ${e.points} point${e.points === 1 ? '' : 's'}.`;
        return { explain: ex };
      }
      default: return null;
    }
  },
  illegal(r) {
    return r.code === 'follow'
      ? `You must follow suit — play a ${SYM[r.suit]} ${SNAME[r.suit]} card.`
      : `You have no ${SNAME[r.led]}, so you must play a trump ${SYM[r.suit]}.`;
  },
};
