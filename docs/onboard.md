# Prepare a project for Skiff

Give a fresh engineer a reliable way to run the project, observe it and prove a change. Repair setup guidance and project skills that have drifted.

The outcome is a working feedback loop, not a set of documents. A fresh engineer should be able to change one behavior, see the effect and know whether it is right. Write down only what they could not discover quickly on their own.

## See what is already there

Read `AGENTS.md`, the README, contributor docs, architecture notes, CI workflows, package scripts, task runners and existing skills. CI is often the most reliable account of how the project builds and tests, because something runs it.

Note where these disagree. Run the documented commands and record what happens. A failure here is your first finding, not an obstacle to work around in private.

If the project already has a loop that works, use it. Repair the part that drifted and stop there.

## Exercise one real behavior

Pick one behavior that a user or caller can observe and that could plausibly break. "An uploaded file survives a server restart" is useful. "The project compiles" is not.

Run it end to end in a disposable environment, with temporary data, free ports and its own home directory. Never point an experiment at the owner's real data, credentials or running services. Then establish four things:

1. **Start.** What brings the system to a state where the behavior can happen?
2. **Observe.** Where do you see the real result, such as a response, a row, a screen or a log line?
3. **Break.** Introduce the plausible failure in a scratch copy. Does your observation show it?
4. **Clean up.** What did the run leave behind, and can you prove that it belongs to the run before deleting it?

If you cannot make the check fail, you have not found the loop yet.

## Remove friction before describing it

Each time you hesitate, guess or repeat yourself, look for the cause. Prefer fixing it to documenting it:

- Four commands in the right order become one launcher that picks free ports and prints its address.
- Hand-made test data becomes a small fixture.
- A silent failure gets an error that names the missing setting.
- A wait for "a few seconds" becomes a check for readiness.

Keep these as small as the need. Use the project's own language and task runner. Do not add a framework, a second way to run tests or tooling for problems nobody has met.

## Record what remains

Put each fact in the one place where the next engineer will look:

| Fact | Home |
| --- | --- |
| How to run, observe, reproduce and clean up one kind of work | A project skill at `.pi/skills/<name>/SKILL.md` in the working folder |
| Rules for every change, and links to the entry points | `AGENTS.md` at the project root |
| Why a component has its shape, when the code does not show it | `ARCHITECTURE.md` beside that component |
| What a component may own or depend on, where people get it wrong | `ADMISSION.md` beside that component |

Create an architecture or admission note only for a real decision or a limit that has mattered. Never fill in a template. Ask the owner about intent you cannot establish from the record, and do not present a guess as their decision.

A project skill is a directory whose name matches the `name` in its frontmatter:

```markdown
---
name: run-server
description: Start a disposable server and observe an upload. Use when changing upload, storage or restart behavior.
---

# Run a disposable server

Run `./scripts/dev-server` from the project root. It uses a temporary data directory and prints its address.

To check that an upload survives a restart, run `./scripts/check-restart`. It prints `restored 1 file` on success. If it prints `no manifest`, the server stopped before it saved.

Press Ctrl-C to stop the server. It removes only the directory it created.
```

Use lowercase letters, digits and single hyphens for the name. Say what the skill does and when to use it in the description. An engineer sees that before loading the file. Keep the instructions short and move long material to `references/` or `scripts/`.

Pi Roam offers project skills from `.pi/skills/` in the working folder when Project skills is on. Check the Skills list in Settings for skipped files and name clashes. A native skill loads from the file path in the prompt. Skiff's own guides have separate doc IDs, such as `skiff:verify`.

With working folder instructions enabled, Pi Roam looks for `AGENTS.md` in the working folder and its parents. An `AGENTS.override.md` takes precedence in the same folder. Link to anything else that must be found.

## Prove that it transfers

You now know too much to judge the result. Give a fresh engineer a representative task, such as "Change the restart message and show that uploads still survive." Tell them to use only the project's guidance, and do not pass on what you learned. If you can delegate, use a new Pi Roam subagent with `context: "fresh"`. Give it the task and its limits, not your solution.

Watch where they guess, ask or fail. Fix the project first and the text second, then try again with someone fresh if the correction was significant.

Never write that a command works unless you ran it in this project and saw the result. Mark anything you could not test, and say why.

## Repair instead of regenerating

When you return to a prepared project, run its loop before editing its guidance. Correct the statement that is wrong, delete what no longer applies and leave the rest alone. A rewrite discards corrections that people made for reasons you cannot see.

Report the behavior you exercised, the friction you removed, the files you added or changed, the result of the transfer test and what remains untested.
