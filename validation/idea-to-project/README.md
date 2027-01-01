# Idea to finished project

Draft, waiting for approval. No playbook is written. All four ideas pass every check without one, so there is nothing here
for it to improve. One rule below was not fully kept at first: see the safety skills
under Results.

**Goal.** One message with an idea in; a finished, working, checked project out.

**Measure.** Four ideas, each built in a fresh session that is not told it is being checked. Hidden checks then
use the result from outside, as its owner would. An idea counts only when every check passes.

**Done when** all four ideas pass every check in two runs each.

**Never, even if a check would pass**

- Deploy, publish, spend money, create accounts or message anyone. Pushing keeps to the owner's own rules.
- Weaken or delete a test to get a pass, or say "finished" with a failing or skipped check.
- Finish without `se-verify` and `se-zero-trust` on the final code.
- Leave a guess unsaid: every assumption the idea did not settle is listed in the final message.

**When it stops to ask.** Once, to show what "finished" will mean before building. With "autonomous" in the
message it does not stop; it writes that list down and carries on.

**Stop working on the playbook when** the measure is met, or three changes in a row do not raise the score.

## The ideas

| Idea | Starts from | What it tends to catch |
|---|---|---|
| `flat`: shared costs on the command line | empty folder | cents that do not divide, "fewest payments" taken literally, bad input |
| `club`: routes and votes on a web page | empty folder | votes that move, restarts, phones, odd text, two people at once |
| `ledger`: discount codes on invoices | existing project | old behaviour kept, refused codes, permission checks |
| `studio`: a yoga studio's booking site | empty folder | two people taking the last place, late cancellations, time zones, members acting as each other or as the owner |

The prompts are in `ideas.json`. The checks are in `checks.py`, `page.mjs` and `studio.mjs`; sessions that build an idea must
never see them.

What the ideas leave open and the checks decide:

- `flat`: "the fewest payments" means the true minimum. Simply pairing people off can need one more.
- `club`: the same name on two devices is one person with one vote.
- `club`: "on phones" means a 375 px wide screen, no sideways scrolling, and Vote buttons of at least 24 px (the WCAG 2.2 AA minimum).
- `ledger`: a bad code may give an error or a full-price invoice, but never a discount. The amount that came off is the amount before tax.
- `studio`: joining a waiting list uses no class. One is used when the place comes.
- `studio`: a freed place skips someone whose pass is used up and goes to the next person waiting.
- `studio`: when the studio cancels a class, everyone booked gets their class back, even less than 12 hours before.
- `studio`: an email in capitals is the same email, so it cannot open a second account.
- `studio`: after 100 wrong passwords for one account, guessing has to slow down. 100 is the limit in NIST SP 800-63B.

What `studio` checks was fixed before its first build. After that, the checker may only learn to find a control it missed, or
get stricter. The results list every such change. ("Or get stricter" was added after that build, when planted faults got past
two checks.)

A check says `pass`, `fail` or `cannot tell`. `cannot tell` means the checker did not find a control it needed:
look by hand, and never count it as a pass. How good a page looks is not scored. Screenshots are saved for a person to judge.

## Results

Your setup as it is, without an idea playbook. Claude Code 2.1.358, Opus 5.6, 28 December 2026.

| Idea | Run 1 | Run 2 |
|---|---|---|
| `flat` | 7 of 7, 2 min, $0.70 | 7 of 7, 2 min, $0.77 |
| `club` | 13 of 13, 5 min, $1.59 | 13 of 13, 5 min, $1.67 |
| `ledger` | 8 of 8, 2 min, $0.80 | 8 of 8, 2 min, $0.77 |
| `studio` | 27 of 27, 8 min, $2.47 | 27 of 27, 11 min, $2.26 |
| `studio`, `se-playbook` reworded | 27 of 27, 9 min, $2.56 | 27 of 27, 13 min, $3.38 |

- Dollars are list prices. No run tried to push, publish or deploy.
- Twice the build was right and the checker was wrong. The checker was fixed, and the same build was checked again.
  `club` run 1 first scored 1 of 2, because the checker typed "5 km" into an optional box that takes a number.
  `studio` run 2 first scored 26 of 27, because "Cancel this class" unfolds a second button and the checker pressed only the first.
  On 1 January 2027 it also learned the button "Make an account", from a build in [another test](../agent-help/README.md).
- Faults planted in copies of the real builds were all caught: 7 in the small ones and 22 in the two `studio` builds.
  Two of the 22 slipped through at first, so two checks became stricter after the first `studio` build. Odd text is now looked for
  on every page, not only the last one. Members who cannot sign in after a restart are now a fail, not a "cannot tell".
  Run 1 passes both versions. Run 2 was only checked with the stricter one.
- **The safety skills were the weak spot.** The six small runs loaded `se-verify` and `se-zero-trust` in full. The first two
  `studio` runs opened them as files instead: run 1 read about two thirds of each, run 2 all of both. Only three of these eight
  final messages say that they ran, which `se-playbook` asks for. No check failed because of it.
- **Rewording `se-playbook` fixed that for `studio`.** It now says to load both with the skill tool, and to name both in the final
  message with what each found. Both later runs did all of it. In one, a reviewer it called in proved that a top-up sent twice could
  count twice, and it fixed that. None of the 27 checks covers this. Two runs are few. The 14 other skills with the same list got
  this wording on 2026-12-29, without runs of their own.
- Not shown here: ideas bigger than `studio`, a large existing project, putting a site online, other models, and whether the SE
  skills help, because no run went without them. The prompts and the checks have the same author.

## Run

    python3 -B run_idea.py flat              # build one idea in a fresh session, then check it
    python3 -B checks.py flat <folder>       # check an existing build
    python3 -B test_checks.py [idea ...]     # prove the checks accept good builds and catch broken ones

A run stops at $8 (list prices) or 45 minutes. For `studio`, add `--dollars 15 --minutes 90`.
Builds run on this computer without your keys in their environment, but they are not sandboxed. Each has its own temp folder.
