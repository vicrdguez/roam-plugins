# Technical writing

Write and edit designs, reports, documentation and consequential replies so a tired engineer understands on the first read.

Three rules sit above the rest:

- **Cut every word that does no work.** If the sentence survives without a word, the word goes. "In order to" is "to". "It is important to note that" is nothing.
- **Use the short, everyday word.** "Use", not "utilize". "Help", not "facilitate". A long word has to buy its length with precision.
- **When a rule makes a sentence worse, fix the sentence another way or leave it alone.** A sentence that follows every rule and sounds like a machine wrote it has failed.

## Start with the reader

Name who will read this and what they need to do next. Put the conclusion and its consequence first. A bug report needs the cause, the fix and the failing example. A product choice needs the consequence of each option. Neither needs a tour of the repository.

For a consequential design or report, use the parts that help:

1. The recommendation, what users or maintainers will notice, and what important thing stays the same.
2. One representative use traced from start to finish. Include the failure path when it changes what someone sees or who owns the result.
3. The responsibilities and interfaces that change. Start with an example call, then say what it hides from callers and which invariant it protects.
4. The credible alternative and the cost that decided against it.
5. Choices the reader may want to change, each with a default and its consequence.
6. What was observed, what is inferred and what remains untested.

A small fix needs about 100 to 200 words. A feature design often fits in 500, and a major one in 1,000. Spend more on a boundary that would be easy to get wrong.

Show an example call and what it means:

```ts
const checked = check(definitions);
const sweep = checked.bind(requests);
```

> The caller checks definitions once and can bind many requests. A sweep keeps the checked program and its ordered results together, so callers cannot pair results with the wrong program. They do not need to know the order of validation passes.

Use a diagram when it explains a flow faster than prose. For a visual decision, show the current and proposed versions at the same size and say what to compare. Label a mockup as a mockup. Only a capture shows what ran.

## Give a document one job

Ask whether it supports doing or understanding, and whether the reader is learning or working.

| | Learning | Working |
| --- | --- | --- |
| **Doing** | Tutorial: a guided path where every step shows a result | How-to: the steps to a goal, for a competent reader |
| **Understanding** | Explanation: why it is this way, with trade-offs and opinion | Reference: complete, dry facts for lookup |

Do not put a reference table inside a tutorial or an argument inside a how-to. Split and link. See [document modes](document-modes.md) (`skiff:document-modes`) when writing documentation of more than a few paragraphs.

## Write sentences that load one at a time

- Say who does what. "The compiler checks the types", not "types are checked". Passive is fine when the actor is unknown or beside the point.
- Put one thought in a sentence. Split instructions longer than about 20 words and other sentences longer than about 25.
- Put the condition before the instruction. "To delete the document, click Delete."
- Put the common case first and the exceptions after.
- Keep "only" and "not" next to the word they change. "Only fails on growth" and "fails only on growth" say different things.
- Make every "it", "they" and "this" point at one obvious thing. Repeat the noun when in doubt.
- Call each thing by one name. A doc that says "the gate", "the ratchet" and "the budget check" for one thing teaches three things.
- Write the real symbol, file, flag or command from the codebase. Do not invent jargon. Say "move" or "delete", not "evacuate".

Mix sentence lengths on purpose. Short sentences land a point. Longer ones carry a fact with its condition or consequence. One thought per sentence does not mean one length per sentence.

See [sentence clarity](sentence-clarity.md) (`skiff:sentence-clarity`) for the full set of rules on ambiguity, procedures, headings and lists.

## Be specific and have a view

- Not "schema changes can cause issues" but "a column rename fails the build".
- Not "significantly faster" but "41 ms to 33 ms, median of 7 runs".
- Not "SQL you can read" but "`.toSQL()` returns the exact string sent to the database".

If a sentence could appear unchanged in another project's docs, it says nothing about this one. Cut it. When you explain a trade-off, say what you make of it instead of listing pros and cons.

## Worked example

Before:

> Configuration of the proto import ratchet budget script parameters is performed via budget.json. Note that it's important to remember that running with --write, which updates the committed budget to reflect the current count, should only be done when lowering it. If exceeded, CI fails.

After:

> `budget.mjs` reads the committed budget from `budget.json` and counts the files that import protos. If the count exceeds the budget, CI fails. Run `budget.mjs --write` only to lower the budget.

The rewrite names the actor in each sentence, puts the consequence where the reader needs it and drops the warning phrases. Every fact survives.

## Edit before you send

1. Read only the headings and first sentences. The argument should survive.
2. Check each claim, count, path and command against the current source. If you give a count, include the command that produces it.
3. Remove machine-written habits: em dashes, forced groups of three, "not just X, but Y", vague attributions, inflated words, mannered metaphors and clipped fragments. The [editing patterns](editing-patterns.md) (`skiff:editing-patterns`) list each one with its fix.
4. Restore anything important you compressed away, especially limits and uncertainty. Short is not the goal. Easy to understand is.
