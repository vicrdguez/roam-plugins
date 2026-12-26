# Delegation: keep the conversation, record the blocker

**Experiment record, Skiff 0.1.0.** The [current plugin](architecture.md) combines the typed peer operations, Admin-only escalation and close-boundary fix. The observations and recommendations below refer to the original trials.

**Recommendation.** Keep Roam’s subagent controls. Try one optional addition: a peer can say “I can’t finish until I have an answer” and later clear that specific blocker. Share the lead’s reminder and escalation rule with overdue revisions. Don’t build an assignment manager.

## What the two experiments changed

Both started from the same Skiff 0.1.0 code and the original Tau design in separate workspaces. Both independently reproduced the same failure: a peer asked its lead a question, ended its turn and was reported as `answered`. The lead offered a design without ever answering. The runtime was right about the **turn**; Skiff was wrong about the **work**.

| Experiment | Keep | Reject |
| --- | --- | --- |
| GPT-6.3 Astra, high | Address the particular question. Use immutable entry IDs to find earlier reports. Check the lead's queue in the same commit as publication. | Re-reading whole conversations on each request and interpreting JSON in a final answer and a prefix in a chat message as a protocol. |
| Claude Opus 5.6, high | One small record on the peer conversation. Check it alongside an owed revision. Remind once, then involve a person. | Redefining `send({to:"main",wait:true})`, which Roam rejects, and treating the next message from a lead or person as resolution. |

The deciding test: the peer asks **“Which database?”**. After it goes idle, the lead sends **“FYI: do not edit CSS.”** The Opus prototype withdrew its alert and allowed an offer. Astra’s addressed-reply design retained the obligation on an unrelated message. Opus handled messages already in flight when the question was raised; that didn't protect against irrelevant messages sent *later*.

## The combined trial

1. **Keep native delegation.** The lead uses `spawn`, `send`, `answer`, `list`, `stop` and the native tabs. No Skiff wrapper around each call. Normal replies, notes and steering create no Skiff state. Native `send` can still wake its recipient.
2. **Only a real dependency gets recorded.** An interactive peer calls `block({question})` and explains the question in its usual report. The call records the current objective, question, peer-local key and entry reference. It does not send a second message. Roam still carries the report. The lead sees the blocker in its prompt, even if context was reset.
3. **Answer normally.** The lead sends “Postgres” using native `send`, or a person helps in the peer’s tab. The peer calls `resolve({key})` when it can proceed. Only that peer can clear its own current key. A new message, silence, Stop or a successful model turn alone is not evidence of resolution. A checked resolution is the peer's declaration, not proof that its conclusion is correct.
4. **Check before offering.** In the same transaction that reserves an offer, check for known working peers, unresolved blockers and unconsumed steering input on the lead. If a report is queued, let the lead read it first. Don't block on a follow-up that cannot run until the current turn ends. This does not cover reports still in transit to the queue.
5. **Keep an exit.** The lead can drop the work rather than answer. The trial ignored archived peers, but archiving is reversible. A production release must retire that blocker permanently for that objective, including when the same peer is restored. An unreachable peer must not hold a veto.

The trial used Code Mode operations `skiff__work__block` and `skiff__work__resolve`. A peer with a restricted tool list needs `skiff__work` explicitly. Do not bypass the allowlist. No one should need these calls for ordinary delegation. The cost is up to two explicit calls on the exceptional path. Test whether real engineers reliably use them before committing to this interface. Do not infer blockers from punctuation or classify every answer with a second model.

**Evidence:** on real workers, unrelated steering plus a wrong key left the question open and prevented publication. After restart, the same peer received the answer, cleared the right key and returned a result. The alert went away and the lead offered v1. A separate worker fixture also reset the context. The combined peer trial used a native **Participant** Question for notification only. That is *not* an owner decision.

## Escalation and the close boundary

Use a single rule for a recorded obligation left behind when the model voluntarily finishes. If the problem is already being handled, don't interrupt. If not, remind the lead once. Only a reminder actually delivered for that obligation counts. A second unresolved finish raises one **Admin** request with Continue or Cancel, never Accept. A deliberate human Stop is not a failed attempt. Withdraw on progress; recheck the objective and obligation before acting on any response.

I tested the Admin route separately for revisions. A durable continuation of the original review used `SubmissionSettled` to observe the revision run, then a native, typed request. The current plugin left zero actionable requests after two misses. The trial produced one Admin request, retained it across restart, resumed into v2 on Continue, and rejected a stale response after a replacement offer. Cancel allowed a new v1. A successful revision produced no extra escalation. This proves the worker/server path, not the final form, all failure recovery, or the integration of the two prototypes. An ordinary Roam Question can solicit advice but cannot confer Admin authority.

**Fix first:** in the current plugin, after a cold restart the server can acknowledge Cancel, admit the next human message, and only then deliver the old decision to the worker. Closing through `latestEntryId` consumed the new input; the Stop marker was false. The trial closed through the last entry seen by the lead instead. That alone failed when settlement was deliberately delayed 150 ms. Checking the native request's status and waiting for its local agreement change outside the commit passed that case. Before shipping, bound that wait, recover missing deliveries and test both sides of the ordering boundary. Never infer a verdict merely from `resolved` or compare browser clocks.

## Use the right native mode

- **Ongoing collaboration:** asynchronous, named agents. Keep a short conclusion up front. For earlier evidence use a reference to the report entry in the lead transcript, not `answer()` after another turn. Astra retrieved an older report after restart and context reset with Roam’s context tools. That is not a private assignment ledger.
- **Independent surveys:** small batches of `once:true` or `wait:true` in Code Mode. Save results under distinct run/item keys with `store`, return a small index, use `load` selectively. It keeps the lead occupied, so don't use it for peers that need to ask the lead for help. Code Mode storage is a working cache, not immutable evidence or authorization.

These are scripted measurements, not token counts or a cost forecast:

| Workload | Ordinary delivery | Bounded/collected delivery |
| --- | --- | --- |
| Astra: four staggered 4 KiB reports | 6 lead generations, 16,384 payload characters | 2 generations, 320 excerpt characters |
| Opus: twelve approximately 8 kB reports arriving together | 2 lead generations, 98,499 characters of non-system, non-assistant context | 2 generations, 340 characters by the same measure |
| Independent replay: six reports | 24,198 report characters | 498-character Code Mode result; one full selected result recovered after restart |

Roam already groups some deliveries. Savings depend on arrival order. After Stop, three staggered reports and a message still triggered four lead generations in Opus's test, although no tool ran. A tool guard is not a no-wake guarantee.

## What would justify more machinery?

Start with the close-boundary regression, unread-input guard and Admin escalation. Trial the peer operations on a real collaboration. Measure unnecessary reminders, missed declarations and forgotten clearances. Keep native report references and batch recipes unless real projects lose evidence or spend too much context on asynchronous reports. Request a host delivery control if silent Stop or asynchronous digests become requirements. Require a host admission limit for hard resource caps; batch size is only a choice. No alternate scheduler, private team list or modification of the installed Roam plugins is needed to try this design.

[Replay the experiments](../test/design/README.md). The plugin implementation and its public tools are unchanged by this proposal.
