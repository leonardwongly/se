---
name: se-design
description: "Sketch types, function signatures and module structure before writing code, then stay in the loop while implementation fills them in. Use when a change crosses a function or module boundary, for 'design this' or 'architect this', or when jumping to code would lock in the wrong shape. For competing implementations judged side by side use se-contest; for a plan of a large migration use se-blueprint; for requirements use se-what."
---

# SE Design

Before writing code, trace every system the change touches, then sketch two different shapes for it (types, signatures, module boundaries) and pick the one where each piece of state has one owner, each task has one way to do it, and callers need to know least. Redesign instead of patching if workarounds repeat.

For a large or contested design, run the **se-contest** skill instead of sketching alone.


## SE change baseline

Code, configuration, tests, CI, dependencies and behaviour-affecting prompts that this skill creates or changes follow SE's mandatory change baseline. Depth follows risk, and a small diff does not skip it.

- **Ground.** Confirm the actual project, source state, local instructions, maintained contracts and the real test and CI commands before you change anything.
- **Review trust.** Load **se-zero-trust** and review the change with it: untrusted inputs, authoritative identity, the enforcement boundary, and permitted and denied behaviour.
- **Verify.** Load **se-verify** and apply it: run the applicable project checks against the final source state, and keep failures, blockers and limits in the report.
- Load both with your skill tool. Opening their files doesn't count, because long files come back cut short. Without a skill tool, read each file to its last line.
- Checks you run yourself don't replace either skill. Your final message names both skills and says what each one found.

Install **se-zero-trust** and **se-verify** with this skill.
