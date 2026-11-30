// Level content: data only (no imports). Lessons are HTML templates; the screen passes
// in C(rank, suit) to draw a small card and row(...cards) to lay them out.
// type: quiz | practice | callbridge | g29.  quiz: generator id (see application/quiz.js).
// This text is also the future RAG corpus for the AI tutor.
/* eslint-disable */
export const LEVELS=[
 {id:1,group:'Basics',title:'Meet the deck',type:'quiz',quiz:'suit',n:8,pass:6,lesson:({C,row})=>`
  <p>A deck has <b>52 cards</b> in <b>4 suits</b>. Each suit has a symbol and a colour:</p>
  <table class="suits"><tr><td class="big">♠︎</td><td>Spades</td><td class="bn">ইস্কাপন</td><td>black</td></tr>
  <tr><td class="big redt">♥︎</td><td>Hearts</td><td class="bn">হরতন</td><td>red</td></tr>
  <tr><td class="big redt">♦︎</td><td>Diamonds</td><td class="bn">রুইতন</td><td>red</td></tr>
  <tr><td class="big">♣︎</td><td>Clubs</td><td class="bn">চিড়িতন</td><td>black</td></tr></table>
  <p>Every suit has 13 cards: <b>2 to 10</b>, plus four letter cards:</p>
  ${row(C(11,'C'),C(12,'D'),C(13,'H'),C(14,'S'))}
  <p><b>J</b> Jack <span class="bn">(গোলাম)</span> · <b>Q</b> Queen <span class="bn">(বিবি)</span> · <b>K</b> King <span class="bn">(সাহেব)</span> · <b>A</b> Ace <span class="bn">(টেক্কা)</span></p>
  <p class="tip">Goal: recognise any suit and card at a glance. Get 6 of 8 right to pass.</p>`},
 {id:2,group:'Basics',title:'Who is bigger?',type:'quiz',quiz:'rank',n:8,pass:6,lesson:({C,row})=>`
  <p>Inside one suit, cards go from low to high like this:</p>
  ${row(...[2,3,4,5,6,7,8,9,10,11,12,13,14].map(r=>C(r,'H')))}
  <p><b>2 is the lowest, Ace is the highest.</b> Then King, Queen, Jack, 10 and so on down.</p>
  <p class="tip">For now, compare only cards of the same suit. Different suits come next.</p>`},
 {id:3,group:'Tricks',title:'Follow the suit',type:'quiz',quiz:'follow',n:8,pass:6,lesson:({C,row})=>`
  <p>Call Bridge and 29 are <b>trick-taking</b> games. In a <b>trick</b>, each of the 4 players plays one card, going round the table. The first card is the <b>lead</b>.</p>
  <p><b>Rule 1 — follow suit.</b> If you have a card of the led suit, you <i>must</i> play one. If you don't, you may play any card.</p>
  <p>West leads ${C(7,'H')} and you hold:</p>${row(C(13,'H'),C(3,'H'),C(14,'S'),C(9,'C'))}
  <p>You must play K♥︎ or 3♥︎ — not the A♠︎, even though it's your best card.</p>`},
 {id:4,group:'Tricks',title:'Win the trick',type:'quiz',quiz:'trick',n:8,pass:6,lesson:({C,row})=>`
  <p><b>Rule 2 — the highest card of the led suit wins.</b> Cards of other suits cannot win, however big they are.</p>
  ${row(C(7,'H'),C(2,'H'),C(14,'C'),C(10,'H'))}
  <p>Hearts were led. A♣︎ is a different suit, so it doesn't count. <b>10♥︎ wins.</b></p>
  <p class="tip">Whoever wins a trick leads the next one.</p>`},
 {id:5,group:'Tricks',title:'The power of trump',type:'quiz',quiz:'trump',n:8,pass:6,lesson:({C,row})=>`
  <p><b>Trump</b> is one special suit that beats all the others. Any trump beats any non-trump card. If several trumps are played, the highest trump wins.</p>
  <p>In <b>Call Bridge, Spades ♠︎ are always trump</b>.</p>
  ${row(C(13,'H'),C(14,'H'),C(2,'S'),C(12,'H'))}
  <p>Hearts led, but the tiny <b>2♠︎ wins</b>, because it's a trump.</p>
  <p class="tip">You can only play a trump on another suit when you have none of the led suit. In Call Bridge, if you're out of the led suit and hold a spade, you must play it.</p>`},
 {id:6,group:'Tricks',title:'Your first full hand',type:'practice',lesson:({C,row})=>`
  <p>Time to play a real hand against three computer players. Everyone gets <b>13 cards</b>, so there are <b>13 tricks</b>. Spades are trump.</p>
  <p>When it's your turn, the cards you're allowed to play <b>lift up and glow</b>. Tap one to play it. After each trick, a line explains who won and why.</p>
  <p class="tip">Tips: keep your Aces and spades to win tricks. When you can't win, throw your smallest card.</p>
  <p>Win 2+ tricks for ★★, 4+ for ★★★.</p>`},
 {id:7,group:'Call Bridge',title:'Calls and scores',type:'quiz',quiz:'callbridge',n:8,pass:6,lesson:({C,row})=>`
  <p><b>Call Bridge</b> (কল ব্রিজ): 4 players, everyone plays alone. 13 cards each, <b>Spades always trump</b>.</p>
  <p>Before playing, each player <b>calls</b> how many tricks they think they'll win (at least 1).</p>
  <p><b>Scoring each round</b></p>
  <p>• Win at least your call → <b>+call</b>, plus <b>0.1</b> for each extra trick. Call 4, win 6 → <b>4.2</b><br>
  • Win fewer → <b>−call</b>. Call 4, win 3 → <b>−4</b></p>
  <p>Usually 5 rounds are played; the highest total wins.</p>
  <p class="tip">How to guess your call: count each Ace as 1 trick, a King with another card of its suit as about 1, and each spade beyond your third as roughly 1. Calling too high hurts more than calling a bit low.</p>`},
 {id:8,group:'Call Bridge',title:'Play Call Bridge',type:'callbridge',lesson:({C,row})=>`
  <p>Play <b>3 rounds</b> of Call Bridge against three computer players. When it's your turn to call, you'll see a suggested call — you can take it or choose your own.</p>
  <p>Your call and tricks won are shown under your name. Finish 1st for ★★★, 2nd for ★★.</p>`},
 {id:9,group:'Twenty-Nine',title:'29: new order, points',type:'quiz',quiz:'29',n:8,pass:6,lesson:({C,row})=>`
  <p><b>29</b> (টুয়েন্টি নাইন) uses only <b>32 cards</b>: 7 up to Ace in each suit. Card order is different:</p>
  ${row(C(11,'S'),C(9,'S'),C(14,'S'),C(10,'S'),C(13,'S'),C(12,'S'),C(8,'S'),C(7,'S'))}
  <p>High → low: <b>J 9 A 10 K Q 8 7</b>. The Jack is the boss.</p>
  <p><b>Points:</b> J = 3, 9 = 2, A = 1, 10 = 1. Total in the deck = <b>28</b>.</p>
  <p>You play in <b>teams</b>: you and the player opposite (North) are partners. You get 4 cards, then <b>bid</b> (16 to 28) for how many points your team will collect. The highest bidder <b>secretly picks trump</b>, then everyone gets 4 more cards.</p>
  <p>Trump stays hidden until a player who can't follow suit <b>asks to reveal it</b>. That player must then play a trump if they have one.</p>
  <p class="tip">The bidding team needs points ≥ their bid. Each trick's points go to the team that wins it.</p>`},
 {id:10,group:'Twenty-Nine',title:'Play 29',type:'g29',lesson:({C,row})=>`
  <p>Play <b>3 deals</b> of 29 with North as your partner against West and East.</p>
  <p>The bidding team gets <b>+1 game point</b> if it makes its bid, <b>−1</b> if it fails. When you're out of the led suit and trump is still hidden, a <b>Reveal trump</b> button appears.</p>
  <p class="tip">When your partner is winning a trick, give them your point cards (J, 9, A, 10).</p>
  <p>Finish with your team ahead for ★★★.</p>`},
];

/** Table mode for each table level type. */
export const TABLE_MODE={practice:'practice',callbridge:'cb',g29:'29'};
