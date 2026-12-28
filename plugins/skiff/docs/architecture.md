# Preserve the owner's judgment without prescribing the engineer's method

Skiff keeps the agreement between a person and one engineer. Roam owns the project, access rules, model, runtime, conversations, messaging and UI. A better model should do better work without a workflow change. Nothing checks for a particular engineering sequence, number of agents, or wording of an answer.

## What is durable

`skiff.work` is an inherited setting, seeded off. It stores the enable switch and three optional model lists, never a project’s working history. `worker.ts` contributes tools, hooks and role-specific prompt sections where Use and the live switch allow them. The tools check again at execution. Committed delivery tasks remain installed independently, as Roam's subagent carriers do.

`work.ts` keeps the current agreement on the lead conversation. A fork gets its own agreement; it never owns the parent's work. A direct human input supplies the objective. Roam's `INPUT_ENTRY`, `inputAuthor` and `saidParts` separate the person's words from a widget action, chat digest, mention expansion, subagent report or plugin message. The prompt keeps a bounded excerpt and entry address; the transcript is the full record. First enablement in an old conversation starts with the current run.

```text
person's instruction → open ── deliver ──→ offered ── finish/cancel ──→ closed
                         ↑                     │                         │
                         ├── revision owed ────┤                         │
                         ├── approved plan ────┘                         │
                         └──────────── next human instruction ────────────┘
```

A checked **Accept & build** continues open work. It keeps the original objective and approved request/version, clears any plan revision and continues numbering. The exact approved text travels in the Skiff input. The approved plan remains identifiable when the result needs revision. A model choosing `onAccept` only proposes the action. It cannot start work by naming the action in Markdown.

An escalation is a question about open work, not a new work state. Continue returns the problem and the Admin's guidance without discharging anything. Cancel closes the objective. No decision expands the engineer's authority.

## Model preferences for delegation

Roam owns model access and execution. Skiff stores only `ModelChoice` values: provider ID, model ID and thinking level. Version 2 of `skiff.work` added a value for worker and competing lists. Version 3 adds a separate `verification` value and `setVerification` method, rather than changing the stored v2 schema. Existing settings read an empty verification pool. Version 1 and 2 callers can still change their own fields without erasing newer choices. An Admin edits one list at a time. The server checks the previous order in the write transaction to reject stale edits, but accepts repeats of the same change.

The lead sees nonempty lists as data in `skiff_models`. It chooses an explicit `model` for competing designs or prototypes and, separately, for fresh verification when configured. An empty verification pool means ordinary worker selection. If configured choices are unavailable, guidance calls for disclosing the review gap. Independent verification is an engineering responsibility, not an inferred state or a second human approval. Skiff doesn’t infer intent from a task description. For a native `spawn` with `model` omitted or null, `models.ts` fills in the first offered worker choice before Roam records the call. No worker list means no change. The worker’s local model cache only covers models already in use; the session’s `SessionModels` catalog also covers models never loaded. An exhausted list or unreadable catalog blocks the spawn. Roam checks the choice again at registration.

A catalog listing isn’t a guarantee a provider will answer. After selection, failure goes to the lead through Roam’s normal report; the lead can use `update` and `send` to continue a retained peer. Retrying a whole assignment automatically could repeat effects. There is no new scheduler, provider retry loop or override of the lead’s own model.

## Peers own their blockers

A conversation ending its turn and a peer completing its assignment are different facts. Roam provides the first. For the second, Skiff records only the exception: a peer explicitly says it needs an answer. There is no second team registry or assignment scheduler.

`peers.ts` binds a blocker to its owning conversation, its lead's current objective entry and a unique tool-task key. The peer asks in its native report. The lead sends a normal message. Only the same peer can resolve the matching live key. The server needn't interpret correspondence, and the user can still help from a peer's tab. Native archive abandons the question; Stop alone does not. An archived question is retired rather than merely hidden. A stale question can't count under another objective. Tool receipts cover replay of both operations.

The lead's delivery commit checks the actual child conversations and their queued work, recorded blockers, and the lead's unread steering inputs. The last check catches a report already admitted while the lead was generating. A follow-up must wait for the turn to end, so it doesn't prevent delivery. No check can see a carrier not yet admitted or recall commands already in flight. The tool hook stops further actions during formal review and after closure. An owner Stop pauses the lead's tools, not the native carriers: a report can still cost a generation.

Use native async reports and transcript entry references for collaboration. For independent surveys prefer bounded Code Mode batches with `wait` or `once`, keeping selected evidence with `store`/`load` if appropriate. They hold the lead's turn open and are not for peers that need interaction. [The experiments](delegation.md) explain this trade-off.

## One reminder, then a person

`commitments.ts` considers a revision or an unresolved blocker when the lead voluntarily finishes, not when a person presses Stop. Outstanding work that will wake the lead, a pending input, a relevant open request in this conversation, a stopped lead or an existing escalation suppresses a reminder. For a revision, record the local transcript boundary when accepting the revision request, before admitting its continuation. Only open requests placed after that boundary count. The lead's last prompt is too early: an old question's card can land after that prompt. This measures timing, not semantic relevance. Peer-only debts and older stored revisions without a boundary retain the objective-wide check. A person in the current run can get a plain answer instead of a revision reminder. A blocked peer still needs help.

The reminder names the outstanding keys. Only the exact continuation placed by Durable in this run counts; a proposed continuation can be dropped when other input wins. An unchanged second miss rechecks the facts and reserves one Admin request. Progress invalidates an obsolete question and signals its durable task to withdraw it. A direct human message intervening in an escalation asks the server to withdraw it: if a reviewer already answered, the server returns that outcome instead. An ordinary Roam Question could involve Participants; it cannot substitute for this Admin decision.

## Decisions and recovery

`contract.ts` declares immutable review and stalled-work requests. `web.tsx` provides their transcript and Inbox forms. A shared live Markdown document is a draft, not a stable basis for acceptance. A normal plugin request starts a turn even on acceptance and tells the agent the status, not the checked answer. Parking the tool would leave the conversation busy. Instead `review.ts` uses a conversation-owned background task and Roam's `notice: false` settlement signal:

1. Reserve the item and create the task in one commit. A repeated tool call reads its receipt. The server call happens outside the commit.
2. Raise the request under the task's stable invocation. Roam stores the card; an early settlement waits for its signal key. There is no timer while waiting for the person.
3. Match the task and request against the agreement before applying the checked answer. Admission of any continuation, the state change and completion of the task are one local commit. Revision returns the exact artifact and notes; Continue supplies guidance. Only an explicit `build` verdict on a `build` offer sends the exact plan to the same lead, with a submission ID keyed by the request. Finish and Cancel do not start a generation. Expiry, decline or withdrawal grants nothing. Progress that overtakes a remote raise withdraws the obsolete receipt instead of letting it decide later work.

Review schema v2 adds `onAccept` and a distinct `build` answer. The server and the durable task both check this pairing. Old cards lack `onAccept` and preserve their close-only `accept`; new calls default to `finish`, which also uses the close-only answer. An old client cannot authorize a build with its old button. The one-time handoff does not guarantee successful implementation or repeat a stopped command.

**The close boundary is what the lead saw, not the transcript tail at settlement.** After a cold start, the server can acknowledge Cancel and place a new instruction before the session worker receives Cancel. `guard.ts` checks an outstanding request before the lead prepares its next prompt. If the server has already settled it, the worker waits outside the transaction for the local delivery, not for the person. This is bounded to five seconds. On timeout the lead is told not to act and the observed entry boundary stays put. Subsequent input retries the check. The worker never fabricates a verdict from a status or compares clocks.

Roam closes requests on session archive without waking the departing worker. On restore Skiff reconciles closed requests without inventing a verdict. If publication repeatedly fails, the lead receives an explicit failure; a failed escalation is a passive notice, not another automatic turn. A server write and a worker commit are not a distributed transaction: if all receipts are lost, check the Inbox before resubmitting.
