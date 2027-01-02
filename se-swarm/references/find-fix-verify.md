# Find, fix, verify

For the lead, once the work is built and its own checks pass. Agents look for bugs by using the work, another agent repairs
them, and whoever found a bug checks that it is gone. Skip this only for a small change that doesn't touch payments,
sign-in or saved data. If the user asked only for a review, do step 1, report, and change nothing.

It is slow and expensive. In tests, a big job went from about 12 to 46 minutes and from $3 to $15, and a small website from
3 minutes to between 23 and 90, and from $1 to between $4 and $8. Tell the user so in one line when you start. That is a notice, not a question.

[Getting help from another agent](helpers.md) has the calls for starting and messaging. Three things differ here:

- **Only the lead starts agents.** Everyone else asks the lead.
- **No fixed number.** Start an agent only for a job nobody has. A limit from the user wins. Before going above seven,
  you included, ask the user, and go on with the seven meanwhile.
- **A check-in note is not a failed helper.** Continue the same agent by message, as often as the steps below need.

## Check in, don't cut off

A finder or fixer that isn't done after about ten minutes stops at a safe point, keeps its work, and ends its turn with a
short note: what is confirmed, what is left, and what is new since its last note. The lead answers by message, and it goes
on from there. Put this in every brief. Nobody else waits for it. A helper can't feel time pass: it runs `date` when it
starts, after each message from the lead, and between steps. A command that could run past the ten minutes goes in
the background, or is split.

**New** is a bug proven, a repair shown to work or to fail, a case nobody had tried, or the reason something fails. **Not new**
is the same case with the same result, more timings or sizes that all agree, work on the test script itself, or "still
running".

The lead first looks for a matching rule under "Carry on or set aside" in the bug list. Without one:

- Something new: carry on.
- Useful but slow: carry on with a smaller test, such as only the case that failed.
- Nothing new in two notes in a row: set that one check aside and go on with everything else. No rule overrides this. A
  third failed repair of the same bug, or a third note in a row with new cases but no bug, counts as this too.

Never set aside a check on payments, sign-in or saved data, whatever a rule says. Try it another way. If that gets stuck
too, ask the user and go on with the rest meanwhile. Without an answer by the end, finish, and put it first in the report.

## Don't wait for what isn't needed

Most of the time in this loop goes to waiting for commands, not to thinking. Every brief has these rules:

- Scripts and test files that don't need each other run at the same time, each with its own port, data and folder, up to
  the number of fast cores. Time a check alone when it measures speed.
- Never `sleep` until something is probably done. Wait for the event itself: the line in the log, the answer, the exit.
  Give each wait a time limit that stops the command and says which one hung. While a long command runs in the
  background, do the next thing.
- A pause the product makes on purpose, such as after wrong passwords, is a setting or uses a clock the test can move.
  The builder or the fixer adds that, never a finder, and it can't be changed from outside the server. Scripts shorten the
  pause. One script proves the real length.
- A test command that stays open after its last test has something left running, such as a timer. Close that.
- Before running a slow script a second time, find out what it waits for, and remove that.

## 1. Find

Start at least two finders together, each with a job of its own: one kind of user, or one part of the work. Payments,
sign-in and saved data get two finders. Run one finder on another model than yours. Each brief has:

- The user's request and the project's own requirements, word for word.
- Its job, how to start the work, and a copy of the project in a folder and on a port of its own.
- Made-up data and test keys only. Take real keys, such as those in `.env`, and real customer data out of every copy,
  also the later versions, before you hand it over, and point it at no live service: no real payment, message or shared database. What can't run that
  way is reported as not tried. The same goes for the fixer's tests.
- The path of this file, and of the bug list if your rules name one.
- Not your explanation, your tests or where you expect trouble. Say that you left them out.

A finder:

1. **Predicts.** From the request alone, it writes down what should happen in each case before it tries any.
2. **Uses it like its users.** A page in a real browser at phone size, a tool from the command line. Sending requests to the
   server is not enough, because a person presses what is on the screen at that moment. It tries:
   - every button twice at the same spot: fast, one second later and two seconds later, also on a slow connection
   - Back, reload, two windows, two people at once, and Back after signing out. Playwright and Puppeteer turn off the
     browser's memory of earlier pages, so Back looks safe when it isn't: start Chrome without their
     `--disable-back-forward-cache` switch (`ignore_default_args` or `ignoreDefaultArgs`)
   - odd, long, empty and wrong input, and the edges of every rule in the request
   - stopping it halfway and starting it again
3. **Then reads the bug list**, and tries each kind that could apply. Not earlier, or it only finds what it already knows.
4. **Proves each bug** with a script it keeps: the requirement it breaks, the steps, what it expected, what it saw, and how
   serious it is. What may be on purpose is a question for the user, not a bug.
5. **Reports** the bugs, the questions, what it tried, and what it could not try. It changes nothing in the project.

## 2. Fix

Before the first repair, commit the built work to a new branch, without secrets, real data or changes of the user's that
aren't part of it. Repairs go there too, never to the user's main branch. Without Git, do this in a copy of the project.

Start one new agent, the fixer, as soon as the first finder reports a bug. Its brief has the path of this file. Don't
wait for the other finders: send it each later report when it comes. It merges double reports and always takes the most
serious open bug next. Small bugs stay on the list. Add a second fixer only for bugs in separate files, in a worktree
and on a branch of its own. Then you merge the two and hand over the copies in step 3, so no finder gets half of the
repairs.

For each bug, the fixer runs the finder's script, repairs the cause (a short delay only hides it), adds a check that
failed before, and answers "repaired" or "not a bug" with proof. Finders may question each other's bugs the same way.
The requirement decides, not the number of votes. If a finder still disagrees after the second answer, the user gets
both sides in the report.

## 3. Verify

The fixer commits each repair on its own. When all bugs of one finder are answered, it makes a fresh copy of that commit,
cleaned as in step 1, messages that finder the folder, the commit and the answers, and goes on with the next. The finder
runs its own scripts again and tries what is around each repair. It sends what is still broken, or new, to the fixer and
to you.

The last check starts when every finder has reported, has checked every repair sent to it, and no bug is left that will
still be repaired. Send every finder a clean copy of the final commit. Each runs all its scripts once more, because a
later repair can break an earlier one. Only then is a bug gone. The fixer's word, or yours, doesn't count. Any change
after that, however small and whoever makes it, needs a new last check. If the rounds are used up, make no more changes,
or report them as "not confirmed".

## 4. Again, or stop

- Bugs that are still there, and new ones, go back to step 2. A round is the fixer's answers to one finder's bugs and
  that finder's check of them. After three rounds with the same finder, stop repairing its bugs, add no more finders, do
  the last check, and report what is open or untried. This wins over the next line.
- Nobody tried some part, or the newest finder still found something that matters: add a finder with a new job.
- The newest finder found nothing new and no bug is open: do the last check, then stop.
- A check that was set aside doesn't hold up the end. It is reported as "not confirmed", never as fixed. A
  proven bug whose repair was set aside is "still broken".

## 5. Report and learn

- Never say that no bugs are left. Say what was tried and that nothing more was found: bugs did remain after every test run.
- Tell the user first what is still broken and how to see it, and what is "not confirmed" and why. Then the questions, each
  with a recommendation, what nobody could try, and how many agents worked on it and what each one found.
- Say where the repairs are, the branch or the folder, and that the user's own version doesn't have them until they are merged.
- If your rules name a bug list, add each kind of bug that was proven: one line with the month, how often it was found, the
  kind, and how to set it off. No project names, people, code or data. Merge lines that say the same. Above 30 lines, drop
  the ones that were found longest ago.
- In the same file, under "Carry on or set aside", add what the check-ins taught, in the same form: "2027-01, once: carry on
  when <what the note showed>. <What came of it.>" Write a rule only from what happened next: carrying on did or didn't
  show something new, or a check set aside did hide a bug. Correct a rule that turned out wrong. Keep 15 at most.
