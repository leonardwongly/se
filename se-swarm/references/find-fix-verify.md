# Find, fix, verify

For the lead, once the work is built and its own checks pass. Agents look for bugs by using the work, another agent repairs
them, and whoever found a bug checks that it is gone. Skip this only for a small change that doesn't touch payments,
sign-in or saved data.

[Getting help from another agent](helpers.md) has the calls for starting and messaging. Two things differ here:

- **Only the lead starts agents.** Everyone else asks the lead.
- **No fixed number.** Start an agent only for a job nobody has. A limit from the user wins. Before going above seven,
  you included, ask the user, and go on with the seven meanwhile.

## 1. Find

Start at least two finders together, each with a job of its own: one kind of user, or one part of the work. Payments,
sign-in and saved data get two finders. Run one finder on another model than yours. Each brief has:

- The user's request and the project's own requirements, word for word.
- Its job, how to start the work, and a copy of the project in a folder and on a port of its own.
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

Merge double reports and give the whole list to one new agent, the fixer, most serious first. Small bugs stay on the
list. Add a second fixer only for bugs in separate files. For each bug, the fixer runs the finder's script, repairs
the cause (a short delay only hides it), adds a check that failed before, and answers "repaired" or "not a bug" with
proof. Finders may question each other's bugs the same way. The requirement decides, not the number of votes.

## 3. Verify

Send each finder the new version and the answers to its bugs. It runs its own scripts again and tries what is around each
repair. Only then is a bug gone. The fixer's word, or yours, doesn't count. A change you make after that, however small, goes
back to a finder too.

## 4. Again, or stop

- Bugs that are still there, and new ones, go back to step 2. Stop after three rounds.
- Nobody tried some part, or the newest finder still found something that matters: add a finder with a new job.
- The newest finder found nothing new and no bug is open: stop.

## 5. Report and learn

- Tell the user first what is still broken and how to see it. Then the questions, each with a recommendation, what nobody
  could try, and how many agents worked on it and what each one found.
- If your rules name a bug list, add each kind of bug that was proven: one line with the month, how often it was found, the
  kind, and how to set it off. No project names, people, code or data. Merge lines that say the same. Above 30 lines, drop
  the ones that were found longest ago.
