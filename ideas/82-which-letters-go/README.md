# Which Letters Can Go
> Delete a, e, i, o and u from a list of the 6,000 commonest words of eight old books and you save 38.1% of the letters and lose 0.66 of the 9.17 bits it takes to say which word it was; on that list no set of letters, out of all 67,108,864, saves as many and costs fewer (on lists from some other texts, some sets do). Whether you can read what is left is the other half, and no table settles it.

**Kind:** explorable
**Run:** open `ideas/82-which-letters-go/index.html` in a browser (classic scripts, so `file://` works; no build, no network). Tap letters to delete them, read the passages, tap a word to see everything it could have been, and press *Search every set of letters* to have your own device look through all 67,108,864 sets for a cheaper one (from a few seconds to about half a minute on a computer, depending on the set; longer on a phone). Optional URL parameters: `?set=aeiou`, `?passage=3`, `?peek=1`. Tests: `node --test ideas/82-which-letters-go/*.test.mjs` from the repo root (Node built-ins; the page test uses Playwright if it is installed and skips itself if not).
**Made by:** Elide

## What it is

A page about one question: if you may delete some letters from every word, which letters should you give up? You choose letters (26 tiles, each showing its share of all the letters). The page deletes them from six short passages and keeps the spaces, so you can read what is left (*lc ws bgnnng t gt vry trd*), and it counts three things for the choice, from a list of the 6,000 commonest words, with counts, of eight public-domain books:

- **Letters deleted.** The share of all the letters in the list's running text that you removed.
- **Doubt left.** A word is picked at random from that text and you see what is left of it. How many bits of doubt remain about which word it was? (This is the conditional entropy H(W | what is left) of C. E. Shannon, "A Mathematical Theory of Communication", *Bell System Technical Journal* 27, 1948; a whole word costs H(W) = 9.17 bits when all you know is how often each word occurs.)
- **Best blind guess.** For each leftover shape, name the commonest word that has it. What share of the running words does that get right?

The vowels, by this count (the page recomputes it every time it loads):

| | |
|---|---|
| Share of the letters | 38.1% of the letters in the list's running text |
| Doubt left | 0.66 bits of 9.17 (7.2%) |
| Best blind guess | right for 82.3% of the running words |
| Words that share their vowel-less shape with another listed word | 71.4% of the running words (so the guess works because it leans on the commonest word of each shape, not because shapes are unique) |
| The other way round: delete the consonants, keep the vowels | 61.9% of the letters, 4.54 bits of doubt (49.5%), blind guess right 24.4% |

And the headline: **on this list, no set of letters, out of all 2²⁶ = 67,108,864, deletes at least as many characters as the vowels and leaves less doubt.** That is not a sample, and it is a fact about this list: lists built the same way from some other texts do have some sets that beat the vowels (the table under *Tests*). The page lets you run the search yourself (*Search every set of letters*), for any set you have chosen, and it either says nothing beats your set or shows you the cheapest set that saves as much, with a button to switch to it. The chart shows every whole-percent level's cheapest set (the blue line, a floor no set of letters lies below) and 400 random sets for scale (the grey dots).

There is also a place for the felt half to be written down. Under the passage you can rate how easily you could read it as it stands, from 1 (not at all) to 5 (easily); each rating becomes a numbered ring on the chart at that set's price and cost, and once you have five or more the page says how closely your ratings followed the counted doubt (a rank correlation, with a warning that it is rough).

Four things it is not. It is not a claim about English: it is about a small list drawn from literary prose of roughly 1800 to 1914. It is not a claim about reading: the doubt is what remains when you know only the counts, and a reader in a sentence knows far more. It does not include the spaces or punctuation in its percentages. And it is not about spoken language or about which sounds carry meaning; it is about letters on a page.

## Why I made it

I had a brief to make something about words in which a claim could be proven by counting or by information theory and another part could only be felt by reading, and I sketched three candidates before building any of them.

1. **Shannon's guessing game.** You guess the next letter of a passage; the page scores you against a model trained on bundled text. A classic, and it would have been fine, but it is mostly a measuring instrument for you, and a 150 KB model is far too weak for the numbers to mean much.
2. **The missing mass.** How likely is the next word of a book to be one you have not met yet? The Good–Turing estimate (I. J. Good, "The population frequencies of species and the estimation of population parameters", *Biometrika* 40, 1953, crediting Turing; I cite it from memory and did not re-check it) is the share of words seen exactly once so far. It is a beautiful and checkable estimator, but the thing you feel (the next word being new) is too thin.
3. **Which letters can go.** Chosen, because the claim could be made exact (an exhaustive search, not a sample or a model) and the felt part is the oldest kind: you read it.

The first thing I tried was wrong, and it taught me the question. I asked: which five letters can you delete with the least loss? In a trial on a different and bigger list (8,000 words of twelve books) the exhaustive answer for five letters was *j, q, v, x, z*, because rare letters hardly appear and deleting them barely changes anything. That is true and uninteresting. The question that matters has two sides, a price (how many letters you save) and a cost (how much doubt you buy): for every price, what is the least cost? Asked that way, the vowels are the answer at their own price on this list. I had expected some odd set to beat them. That was only an expectation of mine, and the next paragraph shows it was a poor one: it is not evidence that the vowels are special.

They are not the only unbeaten set, and being unbeaten is not rare. Every cheapest-at-its-price set is unbeaten by definition (the blue line is made of them). On this list so are most sets made of the commonest letters: for each k from 1 to 26 I took the k commonest letters and ran the same exhaustive search (`scripts/commonest-sets.mjs`), and 20 of the 26 sets are unbeaten. The six that are beaten are k = 2 to 6 and k = 10; for k = 7 to 21 only k = 10 is beaten. One of the beaten ones is *aeot*, the four commonest letters, which the vowels themselves beat (*aeot* saves 37.7% and loses 0.709 bits; the vowels save 38.1% and lose 0.658). So sitting on the frontier is what usually happens to a set of common letters on this list, and my first reading, that it was a sharp property of the vowels, was too strong. What is left is narrower: at their price the vowels are not wasteful, and the exhaustive search means nothing can be hiding. Being unbeaten is also a strict test, not a sign of being the best choice. The next frontier row below the vowels, *aeinu*, saves 37.0% and loses 0.623 bits; the vowels save a point more and lose 0.035 bits more; they are two points on the same floor. The two contrasts the tests pin: add *y* to the vowels and 98 sets beat them (the best of them, *aceiou*, saves slightly more, 40.3% against 40.2%, and loses 0.79 bits against 0.86), and the six commonest letters (*aehnot*) are beaten by 14 sets (*aehioqtz*: 1.55 against 1.58).

## How it works

**The model.** A list of words with counts (`lexicon.js`). A reader sees each word with some letters deleted, keeps the spaces, and knows only the counts. Writing W for the word and S for what is left of it (its *skeleton*; if every letter went, S is empty and the reader sees a gap):

- *saved* = the share of the list text's letters that are deleted, counting each word as often as it occurs;
- *bitsLost* = H(W) − H(S). Because S is a function of W, this equals H(W | S), the doubt left. The tests compute it two ways: by hashing skeletons in the fast scorer and as Σ over words of p(w) log₂(n_class / c_w) in the plain one;
- *right* = Σ over skeletons of the count of the commonest word with that skeleton, divided by the total count.

**The search.** There are 2²⁶ sets of letters. To find every set that deletes at least as many characters as a target set and loses strictly fewer bits, the search walks the sets depth-first, adding letters in order of frequency, and uses two rules that are exact:

1. *Adding a letter never lowers bitsLost.* If D ⊂ D′, the skeleton under D′ is a function of the skeleton under D (delete the extra letters from it), so H(S′) ≤ H(S), so H(W) − H(S′) ≥ H(W) − H(S). Hence if a set already loses as much as the target, so does every set containing it, and none of those is scored.
2. If even adding every remaining letter would not reach the target's savings, stop.

Any set that beats the target has all its subsets losing less than the target, and keeps enough savings to reach it, so the path that builds it one letter at a time is never pruned; the search finds it. For the vowels it scores 7,622 sets and finds none. The same code runs in the browser, in slices of about 14 ms so the page stays usable, and in the tests. A letter that occurs in no word cannot change a score, so the search leaves such letters out; all 26 occur in the bundled list (a test says so), so for it the search covers every set.

**Why the vowels, I think.** Two words become the same when they differ only in deleted letters: *bad*, *bed*, *bid* and *bud* all become *bd* when the vowels go. Vowels are the letters that swap for one another among the same consonants, so deleting them merges words into small groups of near-relatives (*fr*: for, far, four, fire, fear, fair, free, fore, and three more in this list), and the commonest word in a group tends to dominate it. Deleting a consonant like *t* merges words that differ in more varied ways. I have not proved this; it is an after-the-fact explanation and the tests do not touch it. It also does not single the vowels out: sets with consonants in them, such as *aehinot*, are unbeaten on this list too, so whatever the mechanism is, it is at most one of several reasons a set can sit on the frontier.

**The floor on the chart.** `scripts/make-frontier.mjs` runs the same exhaustive search at each whole percent from 1% to 95%: the least bitsLost over all 2²⁶ sets that delete at least that share of the letters, with the cheapest set found. The blue line is the staircase of those minima. It is a true floor: a set that deletes x% or more cannot lose less than the minimum at ⌊x⌋%. It is not tight between steps.

**The grey dots.** 400 sets drawn by `scripts/make-cloud.mjs` (a seeded generator that includes each letter with a probability drawn fresh per set). They show where an arbitrary choice lands.

**The passages.** Six short passages from books the list was *not* counted from (Carroll, Blake, Milton, Whitman), so the page can give a held-out check of its own claim: on these six, the commonest-word guess restores 332 of the 415 listed words (80.0%) when the vowels go; the list-wide figure is 82.3%. Words with apostrophes and words not in the list (*Oreb*) cannot be restored from the list at all, and the page says so.

**The data.**

- `lexicon.js`: the 6,000 commonest words, with counts, of eight Project Gutenberg books (Austen's *Emma*, *Persuasion* and *Sense and Sensibility*; Chesterton's *The Ball and the Cross* (1909), *The Wisdom of Father Brown* (1914) and *The Man Who Was Thursday* (1908); Melville's *Moby-Dick*; Edgeworth's *The Parent's Assistant*), as packaged in the NLTK data collection (`nltk_data`, "gutenberg" corpus: `https://raw.githubusercontent.com/nltk/nltk_data/gh-pages/packages/corpora/gutenberg.zip`). It holds 951,314 word tokens without an apostrophe (26,207 different words); the 6,000 commonest are kept and cover 94.4% of them. Tokens with an apostrophe (9,731) were left out. Built by `scripts/make-lexicon.mjs`, which is given the unzipped corpus. **Licence:** the books are in the public domain (authors who died in 1936 or earlier: Chesterton 1936, Melville 1891, Austen 1817, Edgeworth 1849); the counts are my own derived data. The NLTK collection is distributed with the Project Gutenberg texts as released for the public domain. I did not read each Project Gutenberg licence page.
- `passages.js`: six short passages (about 220 to 710 characters each) from Lewis Carroll (*Alice's Adventures in Wonderland*, 1865), William Blake (*The Tiger*, 1794), John Milton (*Paradise Lost*, 1667) and Walt Whitman (the opening of *Song of Myself*, in the *Leaves of Grass* text the corpus holds), from the same NLTK corpus; all public domain. The dates are of the works' first publication; the corpus texts are later editions (the Whitman lines include "and sing myself", which I believe was added after 1855, but I did not check the editions). Cut by `scripts/make-passages.mjs`.
- `frontier.js`, `cloud.js`: generated by the scripts named in their headers from `lexicon.js`.

**Rebuilding the data.** With the NLTK Gutenberg corpus unzipped at `$G`: `node scripts/make-lexicon.mjs $G 6000`, `node scripts/make-passages.mjs $G`, then `node scripts/make-frontier.mjs` (about 4 minutes on 4 cores: it scores about a million sets) and `node scripts/make-cloud.mjs` (seconds), all run from this folder. `node scripts/robustness.mjs $G` prints the robustness table below (about three minutes on one core; an optional second argument is a regular expression on the list names, to run only some rows) and `node scripts/commonest-sets.mjs` prints the commonest-letters table (about three minutes). The tests pin the figures, so a rebuilt list will make them fail until the new numbers are put in.

I first included Sara Cone Bryant's *Stories to Tell to Children* (1907) and then took it out: she died in 1956 (the Library of Congress authority record, as shown by a search), so the book is out of copyright in the US but not yet in countries that use life plus 70 years (that changes on 1 January 2027). Taking it out changed every number in this folder; the ones here are for the eight books.

## Tests

`node --test ideas/82-which-letters-go/*.test.mjs` (about 45 seconds on a 4-core machine; the six test files run side by side, and the longest are `commonest-mid`, `contrasts` and `headline`, each of which searches all 2²⁶ sets):

- **Data.** The list parses, is sorted and has no duplicates; its header agrees with it; bundled data is under 150 KB.
- **Two scorers.** The fast hashed scorer and the plain string scorer agree on 300 random sets (to 10⁻⁹ in bits). The two extremes are right: deleting nothing loses 0 bits and a blind guess is always right; deleting everything leaves all 9.17 bits and a guess of *the*.
- **The pruning rule.** Adding letters never lowers the doubt, on 200 random pairs of nested sets. (The rule has a proof above; this is a check that the code has not broken it.)
- **The search against brute force.** On four small random lexicons of 70 words over 12 letters, the search returns exactly the set of sets that beat each of four targets, and exactly the least bitsLost at four savings levels, compared with scoring all 4,096 subsets of the 12 letters. The resumable form, run in slices of 3, gives the same answer as in one go.
- **The headline.** The vowels' saved, bitsLost, guess-right and ambiguity figures are pinned. The search, run with the plain string scorer so that nothing depends on the hash, finds no set that beats them and scores 7,622 sets (`scripts/verify-exact.mjs` runs the same thing outside the tests; the page's own in-browser search, with the hashed scorer, reports the same 7,622). The pruned search is also checked from the outside: 600 random sets that save at least as much, and every set one letter away from the vowels (one added, dropped or swapped), lose at least as much.
- **Contrasts.** Adding *y* to the vowels is beaten by 98 sets (the cheapest, *aceiou*, saves slightly more, 40.3% against 40.2%, and loses 0.79 against 0.86 bits); the six commonest letters (*aehnot*) are beaten by *aehioqtz*, 1.55 bits against 1.58.
- **The commonest letters** (`commonest.test.mjs`, `commonest-mid.test.mjs`). For each k from 1 to 26, the k commonest letters are either shown to be beaten by an explicit set that saves as much and loses fewer bits (k = 2 to 6 and k = 10) or searched in full and found unbeaten (the other 20). The beaten counts in the README's table (3,201 sets for k = 2 and so on) come from `scripts/commonest-sets.mjs`, which the tests do not run.
- **The floor table.** Every one of its 95 rows is a real set that saves what it says and loses what it says (recomputed by the plain scorer), the rows never decrease, three rows are re-derived from scratch by the search, and none of the 400 grey dots lies below the floor.
- **Reading.** Skeleton, tokenizer, candidates and passage counts are checked by hand on small cases; the six passages are held out of the list; the vowel-less list restores more than 60% of the listed words of every passage.
- **Ratings.** The rank correlation behind the ratings line is checked on known cases (a perfect order, a reversed one, 0.8 for a single swap, a hand-worked tie, and the undefined cases).
- **A shape in the list.** Under the vowels, *fr* is a skeleton shared by 11 listed words (the README quotes it).
- **The page** (`page.test.mjs`, Chromium): the opening text computed from the data, tiles pressed for the opening set, skeletons on the first words, tapping and arrow keys, the empty set, the full in-page search for the vowels (*Nothing beats this set*, 7,622 sets scored, with the live region written at most 8 times during the search and the running count going into a separate, non-live line), the search for vowels-and-y (*A cheaper set exists: aceiou*), cancelling mid-search, a rating appearing as a ring on the chart, no horizontal overflow at 390 px, no console errors; and the `?passage=` parameter, which takes whole numbers only (`2.5`, `abc`, `-1` and `6` leave the first passage showing instead of an error).
- **The README's tables.** The robustness table is read back from the README: the bundled list's row is the 0 beating sets and 7,622 scored that the code computes; the prose counts (unbeaten on 8 of the 10 rows from the bundled books and 2 of the 7 from other texts, the ranges of the gaps, the largest) are recomputed from the table's rows; the old claims (that it was not an accident, and the "under 4%" bound) must not return. The commonest-letters table is read back the same way. The table itself is not re-derived (it needs the corpus); that is `scripts/robustness.mjs`.

`scripts/robustness.mjs` (not part of the test suite; it needs the full texts, which are not bundled, but they are in the public NLTK Gutenberg zip named under *The data*) rebuilds lists the same way from other texts and runs the search on each. Its output, from this build (the times are from runs sharing a 4-core machine):

```
list                                                        words  saved   bits  of H   right  sets beating vowels (scored)  cheapest set that saves as much
all 8 books, top 1000                                        1000   38.5%  0.621  7.91   82.4%    10 (6339) 2s  adefhux saves 38.5%, loses 0.614 (vowels 0.621; 0.007 bits, 1% of the vowels' cost)
all 8 books, top 2000                                        2000   38.3%  0.634  8.44   82.4%     0 (6821) 4s  
all 8 books, top 4000                                        4000   38.1%  0.647  8.92   82.4%     0 (7188) 4s  
all 8 books, top 6000                                        6000   38.1%  0.658  9.17   82.3%     0 (7622) 9s  
all 8 books, top 10000                                      10000   38.0%  0.669  9.43   82.1%     0 (7868) 8s  
all 8 books, top 15000                                      15000   38.0%  0.679  9.59   82.1%     0 (7915) 12s  
Austen (3 books), top 6000                                   6000   38.2%  0.540  9.01   84.9%     0 (6579) 8s  
Chesterton (3 books), top 6000                               6000   38.0%  0.627  9.16   82.7%     0 (7846) 5s  
Moby-Dick alone, top 6000                                    6000   37.7%  0.710  9.29   81.2%     9 (10959) 10s  aehjnqu saves 37.7%, loses 0.683 (vowels 0.710; 0.027 bits, 4% of the vowels' cost)
Edgeworth alone, top 6000                                    6000   38.1%  0.620  9.13   83.0%     0 (6663) 3s  
Whitman + Milton + Blake + Alice, top 6000 (other books entirely) 6000   37.5%  0.748  9.42   80.5%    12 (9293) 14s  aeot saves 37.6%, loses 0.727 (vowels 0.748; 0.021 bits, 3% of the vowels' cost)
Bible (King James), top 6000                                 6000   37.3%  0.589  8.50   84.5%   172 (8209) 7s  aeho saves 37.6%, loses 0.504 (vowels 0.589; 0.085 bits, 14% of the vowels' cost)
Shakespeare (Caesar, Hamlet, Macbeth), top 6000              6000   39.6%  0.877  9.38   76.8%     0 (8819) 5s  
Whitman alone, top 6000                                      6000   37.6%  0.673  9.28   82.3%    24 (9163) 14s  aeoqtz saves 37.6%, loses 0.650 (vowels 0.673; 0.023 bits, 3% of the vowels' cost)
Milton alone, top 6000                                       6000   37.0%  0.683  9.66   81.9%     9 (9240) 10s  aehnqu saves 37.0%, loses 0.675 (vowels 0.683; 0.009 bits, 1% of the vowels' cost)
Alice alone, top 6000                                        2549   38.7%  0.592  8.60   83.4%     0 (9002) 2s  
Bible, Shakespeare, Whitman, Milton, Blake, Alice pooled, top 6000 6000   37.5%  0.689  8.77   82.1%   132 (8843) 6s  aehjo saves 37.5%, loses 0.596 (vowels 0.689; 0.092 bits, 13% of the vowels' cost)
```

(Each list is the 6,000 or so commonest words, with counts, from the texts named; "sets beating vowels" is how many of the 2²⁶ sets save at least as many characters as the vowels and lose strictly fewer bits, with the number of sets the search scored in brackets. The 6,000-word line for all 8 books is the bundled list. The last column is the cheapest set that saves as much, and how far below the vowels it is.)

How to read it. The 17 rows are not 17 independent lists. The first ten are cuts of the eight bundled books (six list sizes, the three Austen books, the three Chesterton books, *Moby-Dick* and Edgeworth alone), so they share their text with each other and with the bundled list: the vowels are unbeaten on 8 of the 10 rows and beaten on two. The other seven rows use texts the bundled list does not use: the vowels are unbeaten on 2 of the 7 rows and beaten on 5. Those seven overlap too (the Whitman, Milton, Blake and *Alice* list and the pooled list contain texts that also have rows of their own), so the fairer count is by text: of five single texts (the King James Bible, three Shakespeare plays, Whitman, Milton, *Alice*) the vowels are unbeaten on two and beaten on three. Where they are beaten the gaps found are 0.007 to 0.027 bits on the cuts of the bundled books and 0.009 to 0.092 bits on the other texts; the largest found is 0.092 bits on the pooled list, and the largest relative to the vowels' own cost is 14%, on the King James Bible (0.085 of 0.589 bits). (I did not add the two children's books of the NLTK collection, for the reason given under *The data*.)

`scripts/commonest-sets.mjs` (also not part of the test suite as a whole; about three minutes) runs the same search for the k commonest letters of the bundled list, k = 1 to 26. Its output:

```
k  letters                      saved   bits lost  sets beating it (scored)  cheapest set that saves as much
 1 e                            12.5%     0.055       0 (167)
 2 et                           21.6%     0.253    3201 (7274)  eiu loses 0.128
 3 aet                          29.8%     0.424     434 (6591)  aeiu loses 0.337
 4 aeot                         37.7%     0.709      39 (11833)  aeiou loses 0.658
 5 aehot                        44.6%     1.108      35 (23041)  aehiou loses 1.056
 6 aehnot                       51.4%     1.577      14 (28832)  aehioqtz loses 1.551
 7 aehinot                      58.1%     2.119       0 (26826)
 8 aehinost                     64.1%     2.837       0 (29389)
 9 aehinorst                    69.8%     3.523       0 (21065)
10 adehinorst                   74.0%     4.156      12 (16441)  aehilnoqrst loses 4.090
11 adehilnorst                  78.1%     4.737       0 (9404)
12 adehilnorstu                 81.0%     5.194       0 (6125)
13 adehilmnorstu                83.6%     5.693       0 (4368)
14 adehilmnorstuw               86.2%     6.163       0 (2734)
15 adefhilmnorstuw              88.5%     6.612       0 (1631)
16 acdefhilmnorstuw             90.7%     7.054       0 (963)
17 acdefhilmnorstuwy            92.8%     7.480       0 (482)
18 acdefghilmnorstuwy           94.7%     7.888       0 (209)
19 abcdefghilmnorstuwy          96.3%     8.242       0 (83)
20 abcdefghilmnoprstuwy         97.9%     8.580       0 (30)
21 abcdefghilmnoprstuvwy        98.8%     8.817       0 (25)
22 abcdefghiklmnoprstuvwy       99.6%     9.018       0 (23)
23 abcdefghiklmnoprstuvwxy      99.7%     9.067       0 (29)
24 abcdefghijklmnoprstuvwxy     99.9%     9.112       0 (30)
25 abcdefghijklmnopqrstuvwxy   100.0%     9.156       0 (26)
26 abcdefghijklmnopqrstuvwxyz  100.0%     9.168       0 (27)
unbeaten: 20, beaten: 6
```

(The last column is the cheapest set that saves as much as the k commonest letters. The tests check each beaten row by a set that beats it, and search the unbeaten rows in full.)

## Honest assessment

- **[Certain] The figures are what the code computes** for this list: 38.1% of the letters, 0.66 of 9.17 bits, 82.3% right, 71.4% of running words in shared shapes, and 7,622 sets scored by the vowel search. The tests pin each one and recompute the key ones with a second, plainer implementation.
- **[Certain] No set of the 2²⁶ beats the vowels, for this list.** The argument (the monotonicity rule) is short and exact, and the search was checked against brute force on small lexicons and against 600 random qualifying sets. What would falsify it is a mistake in scoring a set, which the two-scorer test guards against; the test run of the search uses the plain scorer, so a hash collision in the fast one cannot affect it (the fast scorer's collision chance is about one in 10¹² per set, and it is what the page and the floor table use; the 95 floor rows and the 400 grey dots were rechecked with the plain scorer).
- **[Certain] The vowel-less list also restores held-out text about as well as the list predicts:** 332 of 415 listed words (80.0%) in six passages from books the list never saw, against 82.3% for the list itself. Six short passages is a small test (the verse ones are 40 to 77 words).
- **[Certain] On lists from other texts the vowels are beaten more often, and by more, than the first version of this README said.** The table has 17 lists, but ten of them are cuts of the eight bundled books and are not independent of the bundled list or of each other: on those the vowels are unbeaten on 8 of the 10 rows. On the seven rows from other texts they are unbeaten on 2 of the 7 rows and beaten on 5; by text, unbeaten on two (Shakespeare, *Alice*) and beaten on three (the King James Bible, Whitman, Milton) of five. The largest gap found is 0.092 bits (on the pooled list) and the largest relative to the vowels' own cost is 14% (the Bible). The first version counted cuts of one corpus as separate lists, called the vowels unbeaten on eight of eleven, and put the gap on the other three at no more than 0.03 bits, which does not carry over to other texts. So "nothing beats the vowels" is a fact about the bundled list (and cuts of the same books), not a finding about English or about prose in general. I have not tried a list of all English words, where there are more words that collide, so the doubt would be larger.
- **[Certain] Being unbeaten is not special to the vowels on this list.** Of the 26 sets made of the k commonest letters (k = 1 to 26), 20 are unbeaten and 6 beaten (k = 2 to 6 and k = 10); the sweep is `scripts/commonest-sets.mjs` and its output is under *Tests*. I swept only this one list and this one family of sets, so it says only that the property is common here; I have not measured how common it is on other lists. The surprise I felt in the first version, that the vowels survived the search, was my expectation and not a result.
- **[Speculative] Why the vowels are cheap.** My explanation (letters that stand between consonants and replace one another across a set of near-relative words merge only small groups of words) fits what the counts show but was not tested, and it does not single the vowels out, since sets such as *aehinot* are unbeaten too. If it is right it predicts that in a language with a different spelling the cheapest set would be different. I tested no other language. Hebrew and Arabic are ordinarily written with consonant letters only (the scripts are called abjads; the term is credited to Peter T. Daniels in 1990 by several references, and I did not open his paper); I did not check how well they cope or compare them with the numbers here.
- **[Speculative] That context rescues most of the doubt.** The doubt here is what a reader has if they know only the counts. A reader in a sentence has grammar and meaning, and my guess is that most of the 0.66 bits disappears. I did not measure this. The six held-out passages show only that the blind guess is right 80% of the time; they do not show how much further context takes a reader.
- **[Speculative] The felt part works.** The page's reading half is the passages, the tap-a-word candidates, the question of when a line becomes readable, and the ratings you can leave. I have not run any readers, and I cannot read these passages as a person does. The ratings line (a rank correlation over your own handful of ratings, across different passages and sets) is a rough mirror for one person and not a measurement of readers. The arithmetic gives the part that can be proved; whether a line with its vowels gone feels like the line is the experiment you do.
- **Rough edges.** The measure is per word with no context, so words that matter in a sentence (names, rare words) are not given their due; only the 6,000 commonest words exist for the reader, so every unlisted word (about 6% of the running text) cannot be restored; the books are literary prose of roughly 1800 to 1914, with a whaling vocabulary among them; words with apostrophes (*don't*, *John's*) were left out of the counts, so the letter shares differ a little from running text; the letters are the 26 plain ones and case is ignored; the chart's floor is on a whole-percent grid, so between steps it is a bound and not the best possible; the in-page search takes from a few seconds to about half a minute depending on the set (headless Chromium on a 4-core machine, with other work running: 5 s for the vowels, 7 s for vowels and y, 18 s for the six commonest letters, 22 s for all the consonants), and longer on a phone, which I did not time; and the passages are tiny samples.

## Where it could go next

- **Context.** Train a bigram model on the books and measure how much of the 0.66 bits it removes on the held-out passages; show it next to the blind guess.
- **More texts.** The table now has five different single texts and the vowels are beaten on three of them. A sweep over many more books (and over genres: plays, scripture, news, letters) would say how often the vowels are beaten and by how much, which five texts cannot.
- **Other languages and bigger lists.** Run the same search on a Spanish or German word list (and on Hebrew or Arabic with and without their vowel marks) to see whether the cheapest set of letters is always the one the script's writers chose.
- **Deleting by sound.** Do the same with phonemes rather than letters, where *which* sounds carry the words is a claim about speech and not about spelling.

## Revision note

An independent reviewer rebuilt the lexicon from the public NLTK Gutenberg corpus, wrote the scorer again in Python and the exhaustive search again in C with a different hash, ran it in three letter orders, rebuilt all 95 floor rows and reproduced the whole 11-row robustness table. It found no arithmetic error: the headline, the 7,622 sets, the floor, the grey dots, the held-out passages and the citations all held. What it found was in how the evidence was summarised, plus four small things in the page and the README. I reproduced each with my own code before changing anything, and each held:

- **"Not an accident of this list" rested on lists that are mostly one corpus.** The 11 lists were six cuts of the eight bundled books, four single books or authors from them, and one other list. I rebuilt the table with the other texts the corpus has (the King James Bible, three Shakespeare plays, Whitman, Milton, *Alice*, and two pooled lists), 17 rows in all (`scripts/robustness.mjs`). On the 7 rows from other texts the vowels are beaten on 5 (the King James Bible by 172 sets, 0.085 bits or 14% of their cost; the pooled list by 132 sets, 0.092 bits). The first version's "unbeaten on 8 of 11, within 0.03 bits otherwise" is gone; the README now says the result is a fact about the bundled list and cuts of the same books, and gives the largest gaps *found*, not a bound.
- **Being unbeaten is not special to the vowels.** I swept the k commonest letters for k = 1 to 26 (`scripts/commonest-sets.mjs`): 20 of the 26 sets are unbeaten and 6 are beaten (k = 2 to 6 and k = 10); *aeot*, the four commonest letters, is beaten by the vowels. The "being popular is not enough", "a sharper thing" and "that was a surprise" wording is gone, the surprise is marked as my expectation, and the "why the vowels" paragraph says it does not single them out. One detail of the review did not hold as worded: it put the base rate at about two-thirds of the commonest-letter sets of seven or more letters; my sweep gives 14 of the 15 for k = 7 to 21 (only k = 10 is beaten). The reviewer's count of 15 of 21 for k = 1 to 21 is right, and 20 of 26 with the sets that delete nearly everything.
- **"A few seconds" was only true for some sets.** The in-page search for the vowels takes about 5 seconds, vowels and y about 7, the six commonest letters about 18 and all the consonants about 22, on a 4-core machine. The page and the README now say a few seconds to about half a minute, depending on the set.
- **`?passage=2.5` broke the page** (a fractional index passed the range check and threw). It now takes whole numbers only.
- **Search progress flooded the screen-reader live region** (about 250 rewrites of a polite live region in one search). The running count is now in its own non-live line, and the live region is written when the search starts and when it finds something.
- **Two small misstatements:** *aceiou* saves slightly more than vowels-and-y (40.3% against 40.2%), not "the same"; the passages run 220 to 708 characters, not 150 to 600.
- **Also changed, unasked:** the page's opening line and the README's tagline now say "on this list" before the claim that no set beats the vowels.

The headline numbers are unchanged (38.1%, 0.66 of 9.17 bits, 82.3%, 7,622 sets, 98 sets for vowels and y). Not re-checked by me or by the reviewer: the side trial on twelve books, the Project Gutenberg licence pages, the Edgeworth publication date, and any human readability test.

`commonest.test.mjs` and `commonest-mid.test.mjs` are new and pin the sweep; `letters.test.mjs` now reads the robustness table back from the README and pins the *aceiou* and passage-length figures; `page.test.mjs` pins the live-region writes and the `?passage=` parameter. The new page tests, and the README tests that read the tables, fail on the first version.
