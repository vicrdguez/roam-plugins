# Verify a claim

Choose checks that exercise the real failure. Evaluate the evidence before calling work done or relying on someone else's result.

Start from the claim, not the checks you happen to have. Write one sentence saying what should be true for whom. Then ask what you would see if it were false, and go and look there.

## Know which kind of evidence you have

| Kind | What it answers | What it cannot show |
| --- | --- | --- |
| Exploration | "Is this idea workable? What does the system do here?" | That the finished change works |
| Behavioral evidence | "Does this change do what it promises, including when it fails?" | That nothing else broke |
| Acceptance | "Does this exact version pass the project's agreed checks?" | Behavior those checks never exercise |

Each is useful, and none substitutes for another. A prototype that worked is a reason to build. A green suite says little about a button that no test presses. A manual run shows the behavior today and protects nothing tomorrow.

Use fast, focused checks while you work. Run the project's full gate on the final version, because evidence belongs to the version it ran on. A pass on an earlier commit, another branch or a tree with other edits in it does not carry over.

## Choose the check that can fail

For each important claim, name the failure and find the cheapest check that could really produce it.

| Claim | Weak evidence | Evidence that can fail |
| --- | --- | --- |
| The command works once installed | Unit tests of its parser | Run the installed command from another directory |
| An interrupted import resumes | A test that calls `resume()` | Kill the process midway, restart it and compare the rows |
| The button saves the form | The handler's test passes | Click it in the real client, reload and read the value |
| Two writers cannot corrupt the file | Reading the lock code | Run both at once, repeatedly, and check the contents |
| The migration preserves data | It exits with status 0 | Compare counts and contents before and after |

See the check fail at least once. Run it against the old code, or break the behavior on purpose in a scratch copy. A check that has never failed may be testing nothing.

Read the actual value and not something derived from it. Look at the process, the row or the rendered page instead of a cached status, a file's timestamp or a report. When a check fails, consider that the observation may be wrong before you conclude that the system is.

## Cover the path around the change

Follow the change to its callers and to the state it touches. Include the failure path, a repeated run and a restart where the change makes them relevant. Widen the checks when a change crosses a boundary or alters something shared. Do not run every expensive suite by reflex.

Script a comparison you may need again. A command that a reviewer can rerun is stronger than your account of what you saw.

## Review someone else's evidence

1. Read the goal and the diff before the author's explanation.
2. Confirm which version their evidence came from.
3. Rerun the check that matters most. Do not accept "tests pass" for behavior the tests never reach.
4. Look for a lowered bar: a skipped test, a looser assertion, a longer timeout or a changed check script. A command can stay the same while the script behind it checks less.
5. Compare changes in ownership or dependencies with the rules as they were before the change. An edit to a rule is not evidence that its owner agreed.

To challenge a design or a change, try to find a counterexample in a disposable test environment. Keep a finding only when a run shows it. "No findings" is a valid result.

## Report what you know

Say what you expected, what you observed and how to repeat it. Include the version and the command. List what you did not check and why it matters.

> Resuming works for a process killed during upload: I killed it at 40% five times, and each restart finished with matching checksums (`scripts/kill-resume.sh`, commit `3f2a91c`). I did not test a full disk. The full suite has not run on this commit.

"Inconclusive" is an honest result and not a pass. If you could not run a required check or reach the real interface, say what remains unproven.
