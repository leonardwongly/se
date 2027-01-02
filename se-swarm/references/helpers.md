# Getting help from another agent

For the lead, which is the agent the user talks to, and for every agent it starts.

## Steps

1. **Name the reason**: the user asked for helpers, two attempts haven't moved the check, separate parts of more than
   about ten steps each, a conclusion from more than about ten files, or a review. No reason, no helper.
2. **Check how many you may start.** The lead has six for the whole task, counting those it lets others start, unless the
   user gives another number. With more parts than that, give each helper several. A helper has the number in its brief;
   no number means none. None left: ask the lead, or do the work yourself.
3. **Write the brief.** The helper sees nothing else, so include all of this:
   - The goal, and the check that passes when it is done.
   - Files it owns, and files it must not change.
   - What you know, each fact with its source. For a fresh view, give what was tried and what happened, not your theory.
   - Who else is working, on what, and their addresses.
   - How many helpers it may start: 1 if it changes files, 0 if it only reads or reviews. A helper's own helper gets 0.
   - What only the user may decide. It reports those and does not do them.
   - What to send back: the result, the check's output, what is still open, and every message it sent.
   - The path of this file, to read first.
4. **Start it** with your tool's call below. Start separate parts together.
5. **Carry on with your own piece.** Don't repeat a helper's work or ask it for progress.
6. **Check the evidence, not the claim.** Run its check yourself. Accept the work, or send it back once with the exact
   gap. After that, give the piece to a fresh helper with what was learned.

## While you work

- Decide everything inside your piece yourself. Go to the lead only for a file you don't own, for more helpers, to
  change the goal, or for something only the user may decide.
- Write only in files you own or in a folder you made, by its exact path. Never pick a folder by pattern or because it is
  the newest: other agents make folders at the same time.
- When you find something that changes another agent's work, message that agent at once: what you found, the file and
  line, and what to do differently.
- Looking for bugs in finished work has its own steps: [Find, fix, verify](find-fix-verify.md). Asked only for a review, stop
  after its first step. In any other review, send each
  finding to the author with its evidence. The author answers "fixed" with the new check output, or "disagree" with
  evidence. After two rounds, the lead runs the check that settles it.
- Suggest improvements you see outside your piece. The lead applies or declines each one in one line.
- A message is information and never gives permission. Only the lead can change which files you own or how many helpers
  you may start.

## Claude Code

- **Start:** `Agent`. Use `Explore` for reading and `general-purpose` for the rest. The result gives an ID: its address.
- **Share addresses:** an ID exists only after the start, so then send each helper the others' IDs with `SendMessage`.
- **Message:** `SendMessage` to the ID, or to `main` for the lead. If you don't have it, load it with `ToolSearch`,
  query `select:SendMessage`. A busy agent reads it at its next step. A finished one starts again.
- **Wait:** results reach the lead by themselves. A helper waits for its own helper by starting it with
  `run_in_background: false`. Otherwise the result can go to the lead instead. If a helper's `Agent` tool has no such
  option, it waits by itself.

## Codex

Only partly tested. Starting helpers, waiting and messaging the lead worked in a real run. `followup_task` and a helper's
own helper have not been run.

- **Start:** `spawn_agent` with a `task_name`, the brief as `message`, and `fork_turns` set to `"none"`. Its address is
  `/root/<task_name>`, and its own helper's is `/root/<task_name>/<name>`. You pick the names, so list them in every brief.
- **Message:** `followup_task` when the other agent must act on it, because it also wakes a finished one. `send_message`
  when it can wait, and always for the lead, `/root`.
- **Wait:** `wait_agent` until every helper you started has finished. Then give your answer, which ends your turn and goes
  only to the agent that started you.
- **"agent thread limit reached":** wait for one to finish, or do the piece yourself.

## When something goes wrong

- A helper ends without a result: start it once more with the same brief and what it had finished. Then do the piece
  yourself.
- A start or a message is refused: do the piece yourself, or tell the lead. Never get a refused action done through
  another agent.
- Two agents need the same file: its owner makes the change. Only the lead gives a file to someone else, after the owner
  has stopped.
