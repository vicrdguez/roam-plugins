# Diagnose a failure

Find the cause of a defect, flaky failure, regression or slowdown and prove the fix, especially when earlier fixes have not held.

Tie every line you ship to runtime evidence. A change that "might help" is a hypothesis, not a fix. When evidence refutes a hypothesis, undo your experimental changes.

## Reproduce it where it happens

Trigger the failure through the interface where it was reported. Read the actual error and the actual state before reading the code for theories.

If it will not reproduce, change the conditions: data size, timing, concurrency, restart, configuration, version or a cold cache. Instrument until it fires. For an intermittent failure, run it in a loop and record the rate, because "it passed twice" means little against a one-in-twenty failure.

Then shrink the reproduction until removing anything else makes the failure disappear. What remains often names the cause. Keep it as one command. You will use it to prove the fix.

Instrument and experiment in a scratch copy unless you have been asked to change the checkout.

## Divide the search

List hypotheses that would explain everything you observed, including what still works. Choose the observation that eliminates the most of them, make it and repeat.

- **Across history.** If it used to work, `git bisect run <command>` finds the change. Use a command that fails only for this failure, and return 125 for commits that cannot be tested.
- **Across the path.** Check the state halfway between the input and the symptom. It is either already wrong or still right, and half the path is excluded.
- **Across the difference.** When one environment or input works and another does not, move one difference at a time.
- **After a restart.** If it fails only then, inspect persisted state first: configuration, caches, lock files and serialized data.

Git records can explain why the code has its shape. `git log -S '<exact text>' -- <file>` finds the commits that added or removed it, and `git blame -L <start>,<end> <file>` finds who changed the lines last. A commit message is evidence of what its author intended, not of what the code does.

Do not stop at the first plausible story. Confirm the mechanism by predicting something you have not yet observed, then check it. You should be able to turn the failure on and off.

## Find the cause

Ask "why" until the answer is a wrong decision in the code and not the consequence of an earlier one. Then ask whether the state that triggered the symptom is legitimate.

- If the system may be in that state, the code that broke on it is at fault. Handle the state there.
- If the state should never exist, a check where it broke hides the defect. Find what produced it.

For example, a page crashes because an order has no customer. If guest orders are allowed, the page must handle them. If they are not, a null check makes the crash disappear and leaves the import job writing broken orders.

Guards, retries, swallowed errors, clamped values and longer timeouts are the usual ways to hide a cause. If a workaround needs a paragraph to justify it, keep looking.

## Test the premise after repeated failures

When two or more fixes have failed the same way, suspect what they had in common.

1. Write down the one sentence that every failed fix assumed.
2. Find an observation that would come out differently if the sentence were false, and make it.
3. Look at how the failures are distributed, not only how many there are. Which worker, which hour, which input, which position in the run?

For example, three fixes to a flaky test each assumed that the server was slow to start. Logging the port on each run shows that every failure used a port another test had just released. The server was never slow.

If the evidence confirms the premise, the earlier fixes probably treated a consequence. Ask the next "why". If it contradicts the premise, the cause is elsewhere. Prefer removing the condition to compensating for it. A cleanup job behind a component that always leaves a mess runs forever.

## Prove the fix

Make the smallest change that the evidence justifies. Run the same reproduction: it fails without the change and passes with it. For an intermittent failure, run it enough times that the old rate would almost certainly have shown.

Keep the reproduction as a test when it is cheap and exercises the real failure. If it would be expensive or fragile, say so and describe how you checked instead. Search for the same fault elsewhere.

If the deciding fact took a long search, propose the log line, metric or error message that would have shown it at first look.

Report the cause, the evidence for it, the fix and the before-and-after output. Say what you ruled out, and what you could not reproduce.

## Slowdowns

Measure before reading the code for suspects, and tie each fix to a measurement. Read [Performance investigation](performance.md) (`skiff:performance`) before producing or trusting a performance number.
