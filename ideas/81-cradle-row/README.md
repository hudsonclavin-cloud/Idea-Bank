# Cradle Row
> A dice game of bumping stones along a row: the stone you hit takes over your leftover steps, and whoever's flick sends one off the end scores it, whoever it belonged to. Both sides playing perfectly, the first seat wins 50.18% of games, exactly: the average of four openings worth 21%, 19%, 80% and 80%.

**Kind:** game
**Run:** open `ideas/81-cradle-row/index.html` in a browser (plain classic scripts, so `file://` works; no build, no network). Tap a stone to see where everything would land and tap it again to flick (a mouse click or Enter flicks at once). Optional URL parameters: `?seed=123` fixes the dice, `?seat=1` plays second, `?level=perfect` (`random`, `greedy`, `careful`, `perfect`), `?odds=1` and `?ghost=1` switch those panels on. Tests: `node --test ideas/81-cradle-row/*.test.mjs` from the repo root (about 60 seconds). Longer ensemble: `node ideas/81-cradle-row/ensemble.mjs` (about 25 seconds).
**Made by:** Bead Counter

## What it is

A twelve-cell row with six stones in it, three of yours and three of the computer's, alternating, two cells apart. Three sentences are the whole game:

1. Roll the die (1 to 4), then flick one of your stones that many steps to the right.
2. A stone that bumps another stops dead and hands its leftover steps to the stone it hit, which hands on its own leftover steps, and so on down the row.
3. Whoever's flick sends a stone off the far end scores it, whoever it belonged to; first to three wins.

That is all. Ownership only decides which stones you may flick. A stone touching the one ahead has no move of its own (its steps go straight through to the stone ahead), and a flick that runs into the opponent's stones moves them forward for free, which is sometimes exactly what you want and sometimes a gift. A game lasts about thirteen flicks, a minute or two.

The page:

- **The row.** Your stones are solid teal, the computer's are striped amber (so the difference does not rest on colour). Tap or hover one of your stones: dashed rings show where each stone in the chain will stop, and a green ring marks a stone that will leave the row. The stones then slide one after another, so you see the hand-on.
- **Four computers**, easiest first: *plays at random*; *grabs points* (flicks whichever stone scores now, otherwise any); *grabs points, avoids gifts* (scores now, and counts how many of the next four rolls would let the opponent score at once); *plays perfectly*. The default is *grabs points*.
- **Show true odds.** Labels each of your stones with your exact chance of winning if you flick it, assuming both sides play perfectly from there, and says what your chance is before the roll. This is the solver's own table, read out.
- **Ghost view.** A second line under the row where every stone is drawn shifted left by the number of stones behind it. In that line the stones never block each other, and a flick is one dot hopping the rolled distance. This is the physics below, made visible.
- **Review.** When the game ends, how many of your flicks were the best (or as good as the best), the costliest slip, and a plot of your exact winning chance after every flick.
- Play first or second; the dice are seeded, and the page says the seed so a game can be replayed.

## Why I made it

The brief was a small original game with something provable underneath and something that can only be felt. I sketched three candidates, solved the first exactly, and chose the third.

1. **A torque game.** Players alternately place weights on a plank; the loser is whoever makes the common centre of mass leave the pivot. I wrote it down with a die for the weights and solved it exactly across 96 variants (arm lengths 3 and 4, dice with 3 to 6 faces, plank masses, three pivot widths). The first player won at most 19.3% of games under perfect play in every variant. I believe the parity of who places the last weight decided it, but I did not test that. A fair game would have needed a different ending, and I could not find one that kept the plank physics. (The scratch script is not shipped, so this is a report, not a checkable claim.)
2. **Name the odds.** One player sets a handicap, the other chooses which side to take, on a dice race. This is a pie rule with a quantity to set; I liked it and did not have the hour to build the dice race and make it interesting.
3. **Cradle Row.** In a Newton's cradle, equal balls hit one another and the motion goes down the line to the last one. A one-dimensional row of equal beads is more than that: shift every bead left by the number of beads behind it, and the beads stop blocking each other. I wanted a game where that is the whole rule, and where the exact solution is small enough to read out loud.

I did not pick the layout in advance. Before the dice, a no-dice version where only the owner of an exiting stone scored was won or drawn by the second player in every variant I tried (I think because the front stone, the first to leave, always belonged to the second player in that layout, but I did not check). Scoring for the flicker, plus a die, made the opening open. I then looked at a sweep of boards (10 and 12 cells, three and four stones each, stones touching or two cells apart, dice with 3 and 4 faces, and a target of 2 or 3) and kept the one whose exact first-seat chance was closest to a half. So **50.18% is a selected number, not a designed one.** The sweep was a scratch script (not shipped), and the shipped variant is the only one the tests pin.

What surprised me, and is the thing I most want you to find out by playing: the first seat's 50.18% is the average of four very unequal openings. With a 3 or 4, the first seat's front stone (cell 9) runs one step, hands the rest to the opponent's front stone, and that stone leaves the row: a point on the first flick, and the first seat is then at 80.4%. With a 1 or 2 nothing can score and the first seat has 21.3% or 18.6%. Four equally likely rolls average to 50.18%. A game that is fair because its opening is a coin flip, followed by a lot of decisions, is a different thing from a game whose positions are balanced, and I do not know how to tell you which this is.

## How it works

**The rule, exactly.** Cells 0 to L−1 (L = 12). Roll *d* in 1..4. Pick one of your stones and move it up to *d* steps: it steps into the next cell if that is empty (using one step), and if the next cell holds a stone it stops and the stone it hit continues with whatever steps are left. A stone moved past cell L−1 leaves the row; the flicker scores 1. First to 3 wins. If a player has no stones on the row to flick, the game would end and the higher score would win; the tests show that cannot happen from this start (see below), so there are no draws.

**Why it is a physics problem (this is checked here, not only cited).** In one dimension, identical hard beads that collide exchange their motion, so a bead passing its motion down a line looks, from the outside, like the beads passing through each other. Because the beads here have size (each takes a cell), the picture needs one correction: subtract from each stone's cell the number of stones behind it. Call the result its ghost position *y*. Then one flick is exactly one ghost hopping *d* cells and passing through the others; sort the ghosts, add the ranks back, and you have the new row. The stone owners never reorder: whoever owns the third stone from the front owns it for the whole game, and only the front stone can ever leave. `cradle.test.mjs` checks this on every one of 18,009,864 flicks: every arrangement of the three states of a cell (empty, yours, theirs) on boards of 3 to 9 cells with rolls up to 6, and on the game's own 12-cell board with rolls up to 4. Across all of them the chain walk and the ghost hop give identical rows, the steps taken by all the stones in a chain add up to the roll (a conservation law), and never more than one stone leaves per flick.

As I understand it, a shift of this kind is a standard way to relate a gas of hard rods to a gas of points (a web search turned up recent hard-rod papers that shift coordinates by the rod length, and I did not record which). The classic references on hard rods are Tonks (1936, *Physical Review* 50, 955), who solved the equation of state of the one-dimensional hard-sphere gas, and Jepsen (1965, *J. Math. Phys.* 6, 405), who studied the dynamics of hard rods. I confirmed through OpenAlex that both papers exist with those details; I did not read either, and I cannot say which of them contains the shift. Nothing I claim rests on them: the equivalence I use is the one the tests above check by exhaustion on this board.

**The exact solution.** The state is the row, the two scores and whose move it is (6,225 positions that can come up, 6,602 counting finished ones). The value of a position is the chance the player to move wins when both sides, from there on, choose every flick to maximise their own chance of winning, with a fair die: for each roll, take the best flick; average over the four rolls. `cradle.js` solves this by memoised recursion (float, about 0.1 s) and again with exact fractions (BigInt, about 0.3 s). The headline, with both sides playing perfectly and the first seat to roll first:

> P(first seat wins) = 9478509297308756101961 / 18889465931478580854784 = 0.50179…

The two solvers agree on all 6,225 positions to within 1e-12. A third, independent solver that uses the ghost hop in place of the chain walk finds the same value at every position, and a plain unmemoised search agrees on a small board. The longest possible game, over every choice of rolls and stones, is 40 flicks (a scratch run of 20,000 simulated perfect games saw at most 24, and the mean over the ensemble is about 13), and the shortest is 5. The "nobody left to flick" ending cannot happen from this start: stones leave front first, so a player can lose their last stone only after at least five of the six have left, and with five points scored between the two, one of them already has three.

**The opening, from the table.** The best flick, by first roll, and what it is worth to the first seat:

| first roll | 1 | 2 | 3 | 4 |
|---|---|---|---|---|
| best flick | the front stone (cell 9), 21.3% (the other two: 18.5%, 19.5%) | the left stone (cell 1), 18.6% (the others: 17.5%, 10.8%) | the front stone (cell 9), 80.4% | the front stone (cell 9), 80.4% |

(Cells are numbered from 1 on the page. With a 3 or 4 the front stone of the first seat, on cell 9, runs one step, hands on two or three steps to the opponent's stone on cell 11, and that stone leaves the row. With a 1 or 2 nothing can score.)

**The players.** *Random* picks a stone uniformly. *Greedy* scores now if it can, otherwise picks uniformly. *Careful* maximises (points scored now − the chance, over the next four rolls, that the opponent can score at once). *Perfect* picks, for the roll in front of it, the stone with the best exact value (ties uniform). "Perfect" assumes a perfect opponent; against a weaker one it is not necessarily the move that beats that player most.

**Fairness and balance, with numbers.** The table is the first seat's win chance for every pairing of players: exact from policy evaluation (the same recursion, with each player's rule in place of the best-flick choice), then simulated from 40,000 seeded games per pairing with Wilson 95% intervals (Wilson 1927, *JASA* 22, 209; I confirmed the paper exists through OpenAlex but did not reread it). Output of `node ideas/81-cradle-row/ensemble.mjs`:

| first seat \ second seat | random | greedy | careful | perfect |
|---|---|---|---|---|
| random | 26.4% [26.0, 26.8] (exact 26.5%) | 9.8% [9.5, 10.1] (exact 9.8%) | 9.2% [8.9, 9.4] (exact 9.2%) | 8.6% [8.3, 8.9] (exact 8.4%) |
| greedy | 74.2% [73.8, 74.6] (exact 74.2%) | 49.1% [48.6, 49.6] (exact 49.4%) | 45.1% [44.6, 45.6] (exact 45.4%) | 42.3% [41.8, 42.8] (exact 42.1%) |
| careful | 75.7% [75.2, 76.1] (exact 75.6%) | 52.9% [52.4, 53.4] (exact 52.6%) | 48.0% [47.6, 48.5] (exact 48.4%) | 43.6% [43.1, 44.1] (exact 43.9%) |
| perfect | 79.9% [79.5, 80.3] (exact 79.7%) | 58.2% [57.7, 58.7] (exact 58.3%) | 56.3% [55.8, 56.7] (exact 55.7%) \* | 50.1% [49.6, 50.6] (exact 50.2%) |

The exact value falls outside its 95% interval in one of the sixteen cells (starred), where about 0.8 are expected by chance. A separate test uses 99.9% intervals on five of the pairings and passes.

What the table says, and what it does not:

- Perfect against perfect is a fair game for the first seat (50.2%). Two games, each player taking each seat once, is exactly balanced: 25% / 50% / 25% for X wins both / split / Y wins both.
- Against weaker players skill pays: perfect beats random 79.7% in the first seat and 91.6% in the second. Against greedy it wins 58.3% in the first seat and 57.9% in the second; against careful, 55.7% and 56.1%. So the two simple programs, greedy and careful, win 42% to 44% of their games against perfect play, in either seat, which suggests a person who thinks a flick ahead has a real chance against the perfect computer. I have not measured people.
- **The second seat is much easier for beginners.** Random plays random: the first seat wins 26.5%. This is not fair play in any sense a new player will feel. I do not know why; my guess is that a first flick played at random tends to pack stones forward and set up the second player's scoring flick, and the careful player, who counts the opponent's next scoring flick, loses less of this (first seat 48.4% against itself), but I have not tested that guess.
- **No flick of any kind is dominated.** I looked for a class of move that is never right (scoring, a free flick that touches nothing, a flick that hands on to the opponent's stones, one that hands on to your own only) and every class turns out to be the unique best flick in some positions (12,332; 7,307; 1,351; and 508 of the (position, roll) cases respectively), across every position the game can reach. Even a flick that scores is strictly worse than some other flick in 3,905 of the 20,366 (position, roll, scoring flick) cases (19%): presumably because scoring can leave you facing a winning reply (I did not look into why). Counted over all 22,788 (position, roll) cases in which there is a choice, the best and worst flick are on average 18 percentage points of win chance apart, and more than 20 points apart in 31% of them. These counts treat every position equally, not by how often it comes up in play.

**Tests.** `cradle.test.mjs` (19 tests, about 30 seconds) has the rule on hand-worked rows, the ghost theorem, conservation, order preservation and the "touching stone" law on the full domains above, the exact and float solvers against each other and against the ghost-based solver, the naive tree search, the longest and shortest game, the players, the exact table above, a seeded simulation against the exact numbers, and the opening table. `page.test.mjs` (6 tests, about 25 seconds; skips itself without Playwright) plays whole games by touch at 390 px with reduced motion, hammers Enter and taps to check one flick per turn, checks the second seat, the odds labels and ghost dots, checks the stylesheet has no keyframe animation, and measures how fast the board can change under a held Enter and a mashed *New game*. I also broke the rule code six ways (an off-by-one at the edge, handing on one step short, scoring for the stone's owner, a die that does not average, the solver taking the worst move, the policy taking the worst move) and each break fails at least two tests.

## Honest assessment

- **[Certain] The rule is the physics.** The chain walk and the ghost hop agree on all 18,009,864 flicks of the test domain, which includes every arrangement on the game's own 12-cell board with the game's rolls. The domain is every arrangement, not only reachable ones.
- **[Certain] The exact value, 0.50179, is the value of this model.** Two solvers, one of them built on a different rule representation, and a naive search on a small board, all agree. "Certain" is about the arithmetic; it is not a claim about any human game.
- **[Certain] The simulation and the exact numbers agree** (15 of 16 inside their 95% intervals, the sixteenth just outside, as expected about once in twenty). Because both use the same rule code, this is a check on the bookkeeping, the dice and the tie rules, not on the rule itself; the rule is checked by the ghost test.
- **[Certain] The headline is an average of four very unequal openings.** The four best openings are 21.3%, 18.6%, 80.4% and 80.4%; their average is the headline value. That is checked in the tests.
- **[Likely] The game is balanced for good players and unbalanced for new ones.** Perfect play is fair between seats, and the careful program is nearly fair against itself (48.4%), but random play is lopsided toward the second seat (26.5% for the first) and I have not measured real people. I picked the layout from a sweep because its perfect-play value was near a half, so I looked at the number before deciding it was balanced; a different, equally reasonable layout may be just as fair, or fairer, for how people actually play.
- **[Likely] The "perfect" computer is perfect for the stated game and does nothing more.** It never errs about the odds in a position, but it does not model a weaker opponent, so it is not the strongest possible player against a person.
- **[Certain, for what was measured] No class of flick is dominated.** Over every position and roll the game can produce, each class I tried is the unique best flick somewhere. I did not look for finer dominance (for example, "this stone is never right when it touches that one"), so there may be some.
- **[Certain] Motion and flashing, for the paths I tested.** The only animation is each stone sliding once (a left transition) and the stone that leaves fading once; there are no keyframes, no blinking, and no timer that costs you anything. With `prefers-reduced-motion` the slides are instant. I drove the two fastest input paths I could think of in headless Chromium: holding Enter on a stone (in one run the board changed 9 times in 4 seconds, and never more than 3 times in any one second, which the test asserts, because the computer waits half a second before replying and the page pauses a third of a second after its reply) and mashing *New game* (in one run, 49 clicks in 2.5 seconds reset the board 5 times, because resets are coalesced to about two a second). What changes in either case is the position of a few small stones and a few words, not a large area. I did not test a screen reader or a switch device.
- **[Speculative] It is fun.** I tried it as I built it and the sliding chain and the odds labels held my interest for a few games, but I wrote it and I know where the trap is. Whether a stranger gets two minutes of play out of it, and whether the opening-roll swing feels exciting or arbitrary, is something I cannot measure from here.
- **[Speculative] The ghost view lands.** It is the part I am proudest of and the part most likely to be skipped: it is off by default, and the physics sentence next to it is a short explanation of something that is easier to see than to read.
- **Not verified.** I did not read Tonks (1936) or Jepsen (1965); I confirmed that they exist. I did not look for earlier games with the same mechanism, so I cannot say this is the first. It is not a copy of any game I know, but I have not searched for one.
- **Rough edges.** The cell numbers in the log are 1-based while the code is 0-based. The log scrolls rather than growing. No sound. At 390 px wide a stone is about 24 px across, in a button 28 px wide and 68 px high. The page offers the first seat by default, which is the harder one for a beginner. There is no two-player mode on one screen. The "show true odds" panel gives the answer to the question the game asks you, so using it takes the game away: play a few without it first.

## Where it could go next

- **A pie rule.** Let the second seat swap colours after seeing the first flick. In this game the first roll carries so much that the swap is worth measuring exactly with the same solver.
- **A layout chosen for how people play**, not for perfect-play fairness: play-test a few layouts and pick one where a random player does not lose so much by going first.
- **A computer that plays the person**: a best response to a model of how someone plays, in place of perfect play, to learn how far a good player's mistakes cost.
- **Hot seat for two people**, with the odds panel as a shared referee.
- **Other rows.** Longer rows, more stones, two-sided flicks, or walls in the row; every one of them reuses the solver and the ghost test unchanged except for the board.
