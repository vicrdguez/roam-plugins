// Install the engineering agreement only where the local setting permits it. Outstanding deliveries survive changes.
import { contribute, defineFacet, forbidden, withTicks } from "@earendil-works/pi-roam/v1";
import { inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import {
	type AfterToolsDecision,
	type Cursor,
	defineExtension,
	defineTask,
	GenerationTask,
	hook,
	hookTask,
	LiveDoc,
	section,
	UserEntry,
	WorkerRuntime,
	withChordHost,
} from "@earendil-works/pi-roam/v1/worker";
import { againWhen, HarnessPlugins, SessionHarness, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { Skiff } from "./contract.ts";
import { guard, paused, recover, stopped } from "./guard.ts";
import { delegate, guides, lead, principles } from "./guidance.ts";
import { skiff } from "./plugin.ts";
import { DELIVER, deliver, ReviewTask } from "./review.ts";
import { Agreement, current, summary } from "./work.ts";

// A mixed round continues by default even if one call asked to terminate. A published offer owes no further reply.
const Finish = defineTask<null, { phase: "finish" }, AfterToolsDecision>({
	name: skiff.id("finish"),
	version: 1,
	initial: () => ({ phase: "finish" }),
	phases: {
		finish: (_task, runtime, ctx) =>
			runtime.commit(
				() => ({ status: "terminal", outcome: { status: "completed", result: { terminate: true } } }),
				ctx,
			),
	},
	abort: (_task, runtime, ctx) => runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), ctx),
});

const commitments = hook(GenerationTask, {
	async onYield(_answer, api, ctx) {
		const { work } = (await api.snapshot(Agreement, api.conversationId, ctx)) ?? {};
		if (work?.state !== "open" || work.revision === undefined) return undefined;
		const first = (await api.snapshot(LiveDoc, api.conversationId, ctx))?.run?.first;
		if (first === undefined) return undefined;
		// Remind only the unattended revision run. Count what the run actually received, never what a prior hook proposed.
		const start = await api.entry(first, ctx);
		const author = inputAuthor(start);
		if (author?.kind !== "plugin" || author.plugin !== skiff.name) return undefined;
		let cursor: Cursor | undefined;
		do {
			const entries = await api.entries({ minEntryId: first }, 64, cursor, ctx);
			if (
				entries.items.some(
					(e) => e.kind === UserEntry.kind || inputAuthor(e)?.kind === "person" || e.kind === "pi.things.request",
				)
			)
				return undefined;
			cursor = entries.next;
		} while (cursor);
		return {
			kind: "continue",
			continue:
				"[Skiff] A complete revision is still owed. Deliver it, or ask for the decision you need to continue.",
		};
	},
});

export default defineFacet((host, self) => {
	self.contribute(HarnessPlugins, [defineExtension({ name: skiff.id("reviews"), tasks: [ReviewTask, Finish] })]);
	contribute(host, skiff.id("engineering"), (self) => {
		const harness = self.registry(SessionHarness);
		const { session, host } = self.registry(WorkerRuntime).value;
		const activeHarness = () => harness.value?.durable;
		const stopAtReview = hook(GenerationTask, {
			async afterTools(_assistant, _results, api, ctx) {
				return (await paused(activeHarness(), api.conversationId, ctx))
					? { tasks: [hookTask(Finish, null)] }
					: undefined;
			},
		});
		const boundary = guard(session, activeHarness);
		let active: string | undefined;
		thingHarness(self, Skiff, (things) => {
			const held = things.at(-1);
			active = held?.thing;
			if (!held) return {};
			const use = withTicks(held.ref, "use");
			if (!use) return {};
			const again = againWhen([use.enabled], (enabled) => enabled);
			if (!use.enabled.value) return { again };
			const check = () => {
				if (
					held.thing !== active ||
					held.ref.state.value.kind !== "live" ||
					!withTicks(held.ref, "use")?.enabled.value
				)
					throw forbidden("Skiff is no longer enabled here.");
			};
			return {
				again,
				tools: [deliver(check)],
				hooks: [boundary, commitments, stopAtReview],
				effect: (h, ctx) => recover(session, h, withChordHost(host, ctx)),
				prompt: [
					section("skiff_principles", () => principles),
					section("skiff_guides", () => guides),
					section("skiff_role", ({ agent }) =>
						agent.tools.some((tool) => tool.name === DELIVER) ? lead : delegate,
					),
					section("skiff_work", async ({ agent, conversationId }, ctx) => {
						if (!agent.tools.some((tool) => tool.name === DELIVER)) return;
						return harness.value?.durable.commit(async (tx) => {
							const description = summary(await current(tx, conversationId));
							return (await stopped(tx, conversationId))
								? `${description}\nThe lead was stopped. Wait for a new instruction; do not act on late reports.`
								: description;
						}, ctx);
					}),
				],
			};
		});
	});
});
