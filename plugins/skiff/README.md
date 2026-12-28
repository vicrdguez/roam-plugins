# Skiff

One engineer owns your objective. You set the scope and decide what to accept. The engineer decides how to investigate, whether to delegate, what to test and whether anything needs changing.

Skiff is an opt-in Pi Roam plugin. Use the session, model, permissions and checkout you already have. A question needs only a reply. There is no separate app or required sequence of steps.

## Try it in one project

1. In **Plugins → Add plugin**, add this folder by its absolute path. Alternatively, with Pi Roam running, run `pi-roam plugin install "$PWD"` from the repository root. Apply the pending change in Pi Roam. Installing leaves Skiff off.
2. In the project's **Settings → Agent tools → Skiff**, choose **Override here**, enable **Work with Skiff** and save. A session can override or disable it again. Only a person with Admin can configure it. Leave Global off to keep other projects unchanged.
3. Start a normal Coding session. Try “How does this service handle retries?” Then “Propose a retry policy for review. Build it when I accept.” For a design without implementation, say “Design only.”

## Choosing delegate models

In **Settings → Agent tools → Skiff**, use Roam’s picker to add up to 16 models per list. Each choice includes the provider, model and thinking level. The lead still uses the session model.

- **Competing designs and prototypes** is one shared pool. The lead can pick different models for alternatives by passing an explicit `model` to Roam’s `spawn`. Adding choices doesn’t launch agents or require one per model.
- **Worker models** is an ordered list. Put the primary first and use the arrows to order the fallbacks. For a new worker without an explicit model, Skiff picks the first entry the session can use. With `[A, B, C]`, it uses B only if A is missing, and C only if both are missing. If none is offered, the spawn fails rather than spending on a different model.
- **Verification models** is a separate pool for independent implementation review. The lead chooses an available model explicitly for a fresh reviewer who didn’t write the change. A different model family can help but isn’t required. An empty pool uses ordinary worker selection. If the configured choices are unavailable, the lead should disclose the gap, not silently substitute a model.

Setting preferences does not start a review. Leave all three lists empty for Roam’s usual behavior. These are defaults, not access restrictions: an explicit model wins, and Roam always checks access. **Override here** copies the inherited switch and lists. Changes affect new assignments, not running workers. Automatic fallback checks availability at spawn, not provider health. If a provider fails during work, the lead should check what ran before continuing on another model; Skiff never replays a task automatically.

## Reviewing work

The lead should investigate before asking you to choose, testing independent designs when the trade-off warrants it. Questions you can resolve in review belong in the recommendation. The opening should show what changes for you, why this choice won, the downside and what approval covers. Supporting evidence follows.

For collaboration ask for a live Markdown document. For a decision the lead offers a **snapshot**. Open **Read offer** in the transcript or open the request in your Inbox. Later edits to a draft can't change the offer. On an implementation plan, **View exact Markdown** shows the source the lead will receive, including any text the renderer omits.

| Decision | What happens |
| --- | --- |
| Request revision | Return the exact Markdown and your optional notes to the same conversation. A complete new version is owed. |
| Accept & build | Start implementing this exact plan in the same conversation and objective. This uses model time and can change files immediately. |
| Finish | Accept a result, report or design-only offer and close without a new model turn. Older **Accept vN** cards still only close. |
| Cancel objective | Close without acceptance or a new model turn. This is not an emergency stop. |

Approval does not change access or authorize publishing or merging. For consequential changes the lead should have a fresh non-author review the integrated diff, verify findings and report who checked what, including remaining gaps. This is not an additional approval for you.

A session Admin decides; the first eligible response wins. This is the session's role, not a private approval by its creator. Only a revision carries review notes. Drafts stay in the current review visit, not across navigation or reload. Use live documents for inline comments. A review expires after seven days; expiry isn't acceptance.

The lead and its peers cannot use tools during formal review. Request revision to release the offer for changes; chat alone does not approve or cancel it. Your next direct message after closure starts another objective in the same conversation, with versions starting at one.

## When the engineer needs help

The lead can work alone or use Roam's normal subagents. You can follow, message, stop or archive them in their tabs. If an engineer cannot finish without an answer, it can record one **blocker**. The lead sees the question even after a context change. The lead replies through Roam. Only the blocked engineer can mark its question resolved. An unrelated message or an idle agent doesn't count. Archive that peer to abandon its contribution. Restoring it doesn't restore the retired question.

Skiff refuses formal delivery while a peer is working or blocked or a steering message is waiting to be read. When the lead voluntarily finishes with a recorded commitment still outstanding, Skiff checks whether something will bring it back. For an unattended revision or blocked peer, it reminds the lead once. A question from before a revision does not suppress its reminder; an open question raised for that revision does. A second miss puts **Skiff: work stalled** in the Admin Inbox. Choose **Continue** with optional guidance, or **Cancel objective**. Neither accepts work. Writing directly to the lead withdraws a pending escalation, not the underlying obligation.

**Use Roam's Stop for running work.** A lead Stop does not stop its peers. Late reports can still cost a generation, but they don't re-enable the stopped lead's tools. Resume with a direct message or a checked **Accept & build**, **Request revision** or **Continue** decision. Stop individual subagents in their tabs. No decision interrupts an already running command or undoes an edit. Work is **not isolated**: by default everyone shares your checkout. Use a disposable worktree for experiments. Skiff never checks, publishes or merges for you.

## Agent capabilities

| Capability | Who | Purpose |
| --- | --- | --- |
| `skiff_deliver({title, markdown, onAccept})` | Lead | Direct, turn-ending tool. Set `onAccept` to `"build"` for an implementation plan or `"finish"` (default) for a report, a design-only request or a completed result. |
| `skiff__work__block({question})` | Peer | Code Mode. Record a dependency and return its key; explain it in the normal report. |
| `skiff__work__resolve({key})` | Same peer | Code Mode. Clear its current blocker when it can proceed. |

If restricting an interactive peer's tools, include `skiff__work` in its allowlist. Without it the peer can still report a problem, but unrecorded questions aren't enforced. Native `send` can wake the reader. Native `ask` is for ordinary questions, not Admin authorization. No custom assignment manager or concurrency cap: use bounded Code Mode batches for independent surveys, and asynchronous peers for collaboration.

The original engineering principles reach both roles. Six optional guides are plugin docs: [onboard](docs/onboard.md), [deepen](docs/deepen.md), [diagnose](docs/diagnose.md), [verify](docs/verify.md), [technical writing](docs/technical-writing.md) and [retrospective](docs/retrospective.md). “Prepare this project for Skiff” is a useful first task. Project knowledge belongs in `AGENTS.md`, helpers and `.pi/skills/<name>/SKILL.md` in the project. Roam's native skill discovery and switches apply.

Resolve outstanding requests before disabling Skiff: the switch withdraws capabilities, not committed deliveries. Without a pending decision, Stop active agents and use a new session for a separate objective. See [architecture](docs/architecture.md), [delegation experiments](docs/delegation.md) and [admission](docs/admission.md).

## Develop

The Nix flake pins Node and npm. The lockfile pins the development SDK and test tools. No global Node installation is needed.

```sh
nix develop
npm ci --ignore-scripts
npm run check       # TypeScript, Biome, Roam plugin validation
npm test            # disposable Roam servers, scripted models and workers
npm run test:page   # request cards, Inbox sheets and Settings on page stand-ins
```

`npm run format` applies Roam's Biome rules. Start changes with [how the agreement could fail](test/failures.md). Tests don't use your running Pi or a paid model. The npm development SDK is 1.11.0; 1.10.0 was not in the npm registry. The tests also ran against the installed 1.10.0 distribution.

## Origins

Adapted from [Víctor R. Rodríguez's Skiff in Tau, e2de256](https://github.com/vicrdguez/tau/tree/e2de256787f2b0cd4f05da740c78b987a62c8540/extensions/skiff) ([MIT notice](LICENSE-tau)). Parts of the principles and guides derive from [pstack](https://github.com/backnotprop/pstack) ([MIT notice](LICENSE-pstack)). The module guidance also draws on Matt Pocock's [Codebase Design](https://github.com/mattpocock/skills/blob/main/skills/engineering/codebase-design/SKILL.md).
