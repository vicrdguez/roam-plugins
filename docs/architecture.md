# Preserve the owner's judgment without prescribing the engineer's method

A better model should do better work without a workflow change. A normal question is answered in chat. A formal offer creates one fact the host doesn't know: **which complete artifact the owner is judging, and what the engineer owes after the decision**.

## What belongs to Roam

| Need | Choice | Why |
| --- | --- | --- |
| A lead across objectives | Roam's top-level conversation | A new session per revision would lose context, sharing and the person's model choices. A fork gets its own agreement. |
| Project activation | One inherited `skiff.work` setting, seeded off | A shared setting holds only a boolean. Review data never travels down the workspace tree. Admins can switch it on for one place. |
| Authority | Roam's attributed inputs and Admin-only `skiff.review` request | The server verifies the voter at decision time. The model never submits a verdict, nominates approvers or supplies a session ID. Ordinary sender text is never parsed for authorization. |
| Questions and collaboration | Native `ask`, Markdown documents, comments | A request for information is not a contract to revise. A live document is editable by design; it is not a stable basis for acceptance. |
| Delegation | Native subagents and their tabs | Reuse the visible conversation, context, choice of model, tools, messaging, Stop and recovery. A second registry of “assignments” would disagree with what people can do in those tabs. |
| Taste and project knowledge | Stable prompt sections, plugin topics, native skills | Share the same values; fetch depth as needed. Never copy files into every project, overwrite personal skills or install a second discovery mechanism. |

## What belongs to Skiff

`work.ts` keeps the current agreement in a conversation-scoped Durable document, not a shared thing. Open, offered and closed describe rights and obligations, not stages of engineering. Looking at two designs in parallel doesn't require a new state.

```text
person's instruction → open ── deliver ──→ offered ── accept/cancel ──→ closed
                         ↑                     │                         │
                         └── revision owed ────┘                         │
                         └──────────── next human instruction ──────────┘
```

The first direct person input supplies the objective. Roam's `INPUT_ENTRY`, `inputAuthor` and `saidParts` separate what a person wrote from a widget action, chat digest, mention expansion, subagent report or plugin message. The prompt keeps a bounded excerpt and entry address; the transcript is the full record. The first run after enabling does not import earlier work. Fork ancestry and the entry boundary at close keep older directions out of the next objective. A plain answer neither triggers a reminder nor creates an Inbox item.

`worker.ts` installs guidance and the one delivery capability where the setting is held. Roam enforces `scope: "main"` at invocation, including nested calls; the tool also checks the live setting. Direct, model-only delivery is deliberate: publication ends a turn, not a line of a Code Mode script. A mixed round ends after its tools settle. The revision reminder is based on recorded debt and inputs actually placed in the run, never the wording of the answer.

## Why a request plus one background task

`contract.ts` declares the immutable input and the three possible answers. `web.tsx` gives Roam one form for the card and Inbox. There is no parallel review app, custom networking, persistent draft store or mutable artifact ID. The previous request ID links versions, never a new objective.

A normal plugin request sends a **status**, not the checked answer, and starts a model turn even on acceptance. Parking the lead's own tool for a week would leave the conversation busy and tie review to Stop. Instead `review.ts` runs a conversation-owned background task using Roam's worker API. It is a continuation of the originating tool call, not a polling loop:

1. In one local commit check the agreement, reserve the offer, create the task and store the tool receipt. A replay reads its receipt. No server call holds this commit open.
2. The task raises the native request under its durable invocation and the real tool call. A retry has the same server identity. Roam persists the card and delivers `RequestSettled` to this task (`notice: false`); an early signal waits for its key. There is no timer while waiting for a person.
3. Match the owning task **and** request. On revision, admitting the exact text and notes as a Skiff input, recording the debt and finishing the task are one local commit. Roam keeps that input through Stop. On acceptance or cancellation only record closure. A closed, declined or expired request without a verdict reopens work without inventing approval.

A session archive is special: Roam closes requests from the departing session without waking their callers. `guard.ts` reconciles sleeping reviews on restore. It will synthesize only a **closed** signal, never a verdict. If publication cannot be confirmed after bounded retries, the lead receives an explicit failure instead of silently waiting. This is not a distributed transaction: if all receipts are lost, check the Inbox before resubmitting. An old task cannot decide a newer offer. The settlement boundary is the worker's commit, not the instant a remote browser clicks a button.

## Where native semantics differ

A session Admin is the reviewer, not necessarily the original sender. A prompt is not an access check. While Skiff is in effect, its tool hook also guards withdrawals, because Roam's generic withdrawal is session-wide. An offered objective must first be released by its reviewer, even if someone writes in chat. Disabling the setting withdraws the tools and hooks, not outstanding delivery tasks. Existing reviews can still return revisions.

Roam subagents belong to conversations, not to a particular objective. Rather than stopping possibly unrelated work by name, delivery checks for active or queued work in the lead's child conversations. During review or after closure, the hook blocks further tool calls from that lead and its delegates. This is a check at tool boundaries, not process isolation: it cannot recall a command already in flight or prevent a late report from reaching the model. Likewise, after a lead Stop the recorded stop marker prevents a report from re-enabling lead tools. Only a new human run or a checked revision can resume them. It doesn't stop the delegates.

The original private scheduler, silent notes, bounded queue, digest, second-stop escalation and chat-quote cancellation are not emulated. The most consequential remaining question is whether projects need strict limits and a true no-wake pause. Those need a Roam-level input delivery or scheduling capability, not prose asking a model to ignore already delivered messages.
