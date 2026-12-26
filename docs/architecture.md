# Preserve the owner's judgment without prescribing the engineer's method

Skiff keeps the agreement between a person and one engineer. Roam owns the project, access rules, model, runtime, conversations, messaging and UI. A better model should do better work without a workflow change. Nothing checks for a particular engineering sequence, number of agents, or wording of an answer.

## What is durable

`skiff.work` is an inherited setting, seeded off. It stores one boolean, never a project's working history. `worker.ts` contributes tools, hooks and role-specific prompt sections where Use and the live switch allow them. The tools check again at execution. Committed delivery tasks remain installed independently, as Roam's subagent carriers do.

`work.ts` keeps the current agreement on the lead conversation. A fork gets its own agreement; it never owns the parent's work. A direct human input supplies the objective. Roam's `INPUT_ENTRY`, `inputAuthor` and `saidParts` separate the person's words from a widget action, chat digest, mention expansion, subagent report or plugin message. The prompt keeps a bounded excerpt and entry address; the transcript is the full record. First enablement in an old conversation starts with the current run.

```text
person's instruction → open ── deliver ──→ offered ── accept/cancel ──→ closed
                         ↑                     │                         │
                         └── revision owed ────┘                         │
                         └──────────── next human instruction ──────────┘
```

An escalation is a question about open work, not a new work state. Continue returns the problem and the Admin's guidance without discharging anything. Cancel closes the objective. No decision expands the engineer's authority.

## Peers own their blockers

A conversation ending its turn and a peer completing its assignment are different facts. Roam provides the first. For the second, Skiff records only the exception: a peer explicitly says it needs an answer. There is no second team registry or assignment scheduler.

`peers.ts` binds a blocker to its owning conversation, its lead's current objective entry and a unique tool-task key. The peer asks in its native report. The lead sends a normal message. Only the same peer can resolve the matching live key. The server needn't interpret correspondence, and the user can still help from a peer's tab. Native archive abandons the question; Stop alone does not. An archived question is retired rather than merely hidden. A stale question can't count under another objective. Tool receipts cover replay of both operations.

The lead's delivery commit checks the actual child conversations and their queued work, recorded blockers, and the lead's unread steering inputs. The last check catches a report already admitted while the lead was generating. A follow-up must wait for the turn to end, so it doesn't prevent delivery. No check can see a carrier not yet admitted or recall commands already in flight. The tool hook stops further actions during formal review and after closure. An owner Stop pauses the lead's tools, not the native carriers: a report can still cost a generation.

Use native async reports and transcript entry references for collaboration. For independent surveys prefer bounded Code Mode batches with `wait` or `once`, keeping selected evidence with `store`/`load` if appropriate. They hold the lead's turn open and are not for peers that need interaction. [The experiments](delegation.md) explain this trade-off.

## One reminder, then a person

`commitments.ts` considers a revision or an unresolved blocker when the lead voluntarily finishes, not when a person presses Stop. Outstanding work that will wake the lead, a pending input, an open request in this conversation, a stopped lead or an existing escalation suppresses a reminder. A person in the current run can get a plain answer instead of a revision reminder. A blocked peer still needs help.

The reminder names the outstanding keys. Only the exact continuation placed by Durable in this run counts; a proposed continuation can be dropped when other input wins. An unchanged second miss rechecks the facts and reserves one Admin request. Progress invalidates an obsolete question and signals its durable task to withdraw it. A direct human message intervening in an escalation asks the server to withdraw it: if a reviewer already answered, the server returns that outcome instead. An ordinary Roam Question could involve Participants; it cannot substitute for this Admin decision.

## Decisions and recovery

`contract.ts` declares immutable review and stalled-work requests. `web.tsx` provides their transcript and Inbox forms. A shared live Markdown document is a draft, not a stable basis for acceptance. A normal plugin request starts a turn even on acceptance and tells the agent the status, not the checked answer. Parking the tool would leave the conversation busy. Instead `review.ts` uses a conversation-owned background task and Roam's `notice: false` settlement signal:

1. Reserve the item and create the task in one commit. A repeated tool call reads its receipt. The server call happens outside the commit.
2. Raise the request under the task's stable invocation. Roam stores the card; an early settlement waits for its signal key. There is no timer while waiting for the person.
3. Match the task and request against the agreement before applying the checked answer. Admission of any continuation, the state change and completion of the task are one local commit. Revision returns the exact artifact and notes; Continue supplies guidance. Accept and Cancel do not start a generation. Expiry, decline or withdrawal grants nothing. Progress that overtakes a remote raise withdraws the obsolete receipt instead of letting it decide later work.

**The close boundary is what the lead saw, not the transcript tail at settlement.** After a cold start, the server can acknowledge Cancel and place a new instruction before the session worker receives Cancel. `guard.ts` checks an outstanding request before the lead prepares its next prompt. If the server has already settled it, the worker waits outside the transaction for the local delivery, not for the person. This is bounded to five seconds. On timeout the lead is told not to act and the observed entry boundary stays put. Subsequent input retries the check. The worker never fabricates a verdict from a status or compares clocks.

Roam closes requests on session archive without waking the departing worker. On restore Skiff reconciles closed requests without inventing a verdict. If publication repeatedly fails, the lead receives an explicit failure; a failed escalation is a passive notice, not another automatic turn. A server write and a worker commit are not a distributed transaction: if all receipts are lost, check the Inbox before resubmitting.
