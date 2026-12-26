# Skiff

One engineer owns your objective. You set the scope and decide what to accept. The engineer decides how to investigate, whether to delegate, what to test and whether anything needs changing.

Skiff is an opt-in Pi Roam plugin. There is no new app, agent runtime, project database or required sequence of steps. Use the session, model, tools, permissions and checkout you already have.

## Try it in one project

1. In **Plugins → Add plugin**, add this folder by its absolute path. Alternatively, with Pi Roam running, run `pi-roam plugin install "$PWD"` from the repository root. Apply the pending change in Pi Roam. Installing the plugin leaves Skiff off.
2. In the project's **Settings → Agent tools → Skiff**, choose **Override here**, enable **Work with Skiff** and save. A session can override or disable it again. Only a person with Admin can configure it. Leave Global off to keep other projects unchanged.
3. Use a normal Coding session. Try “How does this service handle retries?” Then “Propose a retry policy. Give me the complete design for formal review. Don't implement it.”

A question needs only an answer. For a collaborative draft, ask for a live Markdown document. For a decision, the lead offers a **snapshot**: open **Read offer** in the transcript or find the request in your Inbox. Editing a draft later cannot change the offer.

| Decision | What happens |
| --- | --- |
| Request revision | Return the exact Markdown and your notes to the same conversation. A complete new version is owed. |
| Accept vN | Close the objective. Do not run a model or grant permission to build, publish or merge anything. |
| Cancel objective | Close without acceptance or another model turn. This is not an emergency stop. |

A session Admin decides; the first eligible response wins. This is the session's role, not a private approval by its creator. Only a revision carries notes. Draft notes stay in the current review visit, not across navigation or reload. The next direct message from a person after closing starts a fresh objective in the same conversation. Review versions start again at one.

**Use Roam's Stop for running work.** A lead Stop does not stop its subagents. Their reports can wake the model, but Skiff blocks the stopped lead's tools until a person resumes it or requests revision. Stop individual subagents from their own tabs. No decision undoes an existing edit or interrupts an already running command. Work is **not isolated**: by default everyone shares your checkout. Use a disposable worktree for experiments. Skiff never checks, publishes or merges for you.

## What carries over

- The original engineering principles are present for lead and delegates. The six deeper guides are [onboard](docs/onboard.md), [deepen](docs/deepen.md), [diagnose](docs/diagnose.md), [verify](docs/verify.md), [technical writing](docs/technical-writing.md) and [retrospective](docs/retrospective.md). Agents discover them as plugin docs; no home-directory install or custom skill loader. “Prepare this project for Skiff” is a useful first task.
- Project knowledge belongs in `AGENTS.md`, helpers and `.pi/skills/<name>/SKILL.md` in the project. Roam's own skill discovery and switches apply; `.tau/skills` is not read.
- The only new model tool is `skiff_deliver({ title, markdown })`. It ends the turn and queues an immutable offer. The lead uses Roam's questions for nonblocking input and Roam's subagents for parallel work and follow-ups.

## Current limits

- Finish or stop delegates before offering. Skiff checks the lead's child conversations and blocks further tool calls during review. Use **Request revision**, not a chat message, to release the offer for changes. Write whole-document notes; use live documents for inline collaboration. A review expires after seven days; expiry isn't acceptance.
- Native subagents report in full and can message siblings. There is no Skiff concurrency cap, assignment queue, passive note channel, result digest or tracked delegate-question debt. A report after Stop can still cost a generation. Skiff gives one reminder if an unattended revision ends in prose; it does not yet escalate a second miss to the Inbox.
- An open objective with no offer has no separate Cancel button. Stop active agents in Roam; use a new session for a separate objective. Chat is not a cancellation or an approval. Resolve outstanding reviews before disabling Skiff: already committed deliveries survive a settings change.

See [the design](docs/architecture.md) for the boundaries and trade-offs, and [admission](docs/admission.md) for what belongs in the plugin.

## Develop

The Nix flake pins Node and npm. The lockfile pins the development SDK and test tools. No global Node installation is needed.

```sh
nix develop
npm ci --ignore-scripts
npm run check       # TypeScript, Biome, Roam plugin validation
npm test            # disposable Roam server, model and workers
npm run test:page   # request card, Inbox sheet and Settings on page stand-ins
```

`npm run format` applies Roam's Biome rules. Start changes with [how the agreement could fail](test/failures.md). Tests don't use your running Pi or a paid model. The npm development SDK is 1.11.0; 1.10.0 was not in the npm registry. The server and worker tests also ran against the installed 1.10.0 distribution.

## Origins

Adapted from [Víctor R. Rodríguez's Skiff in Tau, e2de256](https://github.com/vicrdguez/tau/tree/e2de256787f2b0cd4f05da740c78b987a62c8540/extensions/skiff) ([MIT notice](LICENSE-tau)). Parts of the principles and guides derive from [pstack](https://github.com/backnotprop/pstack) ([MIT notice](LICENSE-pstack)). The module guidance also draws on Matt Pocock's [Codebase Design](https://github.com/mattpocock/skills/blob/main/skills/engineering/codebase-design/SKILL.md).
