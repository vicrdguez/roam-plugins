// A delivery ends the tool round. Only the small background task belongs to the review, not the lead's turn.
import { obj, type RequestId } from "@earendil-works/pi-roam/v1";
import { inputDraft } from "@earendil-works/pi-roam/v1/harness";
import {
	defineDoc,
	defineTask,
	RequestSettled,
	raiseAsAgents,
	withRequestInvocation,
} from "@earendil-works/pi-roam/v1/worker";
import { defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { Artifact, type Decision, type Offer, Review } from "./contract.ts";
import { skiff } from "./plugin.ts";
import { Agreement, current, requireSettledTeam, settle, unanswered, version } from "./work.ts";

const done = { status: "terminal", outcome: { status: "completed", result: null } } as const;
type Delivery = { offer: Offer; callId: string };
type Checkpoint = { phase: "raise"; failures: number } | { phase: "answer"; request: RequestId };

const author = { kind: "plugin", plugin: skiff.name, name: "Skiff" } as const;

/** The card keeps the real tool call as origin. The task doing the raise owns the retry key and settlement signal. */
export const ReviewTask = defineTask<Delivery, Checkpoint, null>({
	name: skiff.id("delivery"),
	version: 1,
	initial: () => ({ phase: "raise", failures: 0 }),
	phases: {
		raise: async ({ input, state }, runtime, context) => {
			const { taskId, conversationId } = runtime;
			const invocation = withRequestInvocation({ taskId, conversationId, callId: input.callId }, context);
			let receipt: Awaited<ReturnType<typeof raiseAsAgents>>;
			try {
				receipt = await raiseAsAgents(
					Review,
					{
						input: input.offer,
						why: "Accept closes the objective and does not authorize implementation. Only a revision sends notes back.",
					},
					invocation,
				);
			} catch (error) {
				context.abortSignal?.throwIfAborted();
				const failures = state.checkpoint.failures + 1;
				if (failures < 4)
					return runtime.commit(
						() => ({
							status: "sleeping",
							until: runtime.now() + 1000 * failures,
							signals: [],
							checkpoint: { phase: "raise", failures },
						}),
						context,
					);
				const lead = await runtime.conversation(conversationId, context);
				if (!lead) throw error;
				return runtime.commit(async (tx) => {
					const record = await tx.doc(Agreement, conversationId);
					if (record.work?.state === "offered" && record.work.task === taskId) {
						await lead.admit(tx, {
							...inputDraft(
								author,
								`Skiff could not confirm review delivery: ${String(error).slice(0, 500)}. Tell the person and check their Inbox before trying again.`,
								[],
							),
							requestId: `skiff:failed:${taskId}`,
							whenBusy: "steer",
						});
						record.work = record.work.open;
					}
					return done;
				}, context);
			}
			const { request, status } = receipt;
			return runtime.commit(async (tx) => {
				const record = await tx.doc(Agreement, conversationId);
				const work = record.work;
				if (work?.state !== "offered" || work.task !== taskId) return done;
				// An archive between server publication and the local receipt can leave no signal to wake on.
				if (status === "closed") {
					record.work = unanswered(work, request);
					return done;
				}
				work.request = request;
				return {
					status: "sleeping",
					signals: [RequestSettled.key(request)],
					checkpoint: { phase: "answer", request },
				};
			}, context);
		},
		answer: async ({ input, state }, runtime, context) => {
			const { request } = state.checkpoint;
			const signal = await runtime.readSignal(RequestSettled, request, context);
			if (signal?.kind !== "value") throw new Error("Missing Skiff settlement");
			// Roam's first-answer resolver returns the exact checked answer. Check the stored shape at our boundary too.
			const decision =
				signal.value.status === "resolved" ? (Review.answerAt(signal.value.result) as Decision) : undefined;
			const { conversationId, taskId } = runtime;
			const lead = await runtime.conversation(conversationId, context);
			if (!lead) throw new Error("Missing Skiff lead");
			return runtime.commit(async (tx) => {
				const record = await tx.doc(Agreement, conversationId);
				const work = record.work;
				if (work?.state !== "offered" || work.task !== taskId || work.request !== request) return done;
				const through = await tx.latestEntryId(conversationId);
				if (!through) throw new Error("Missing objective");
				const next = settle(work, request, decision, through);
				if (decision?.choice === "revise") {
					const { title, markdown, version } = input.offer;
					const text = `The reviewer requested a complete revision of ${title} (v${version}). Explain what changed and why.\n\nReview notes:\n${decision.notes || "None."}\n\nExact text reviewed:\n${markdown}`;
					await lead.admit(tx, {
						...inputDraft(author, text, []),
						whenBusy: "steer",
						requestId: `skiff:revision:${request}`,
					});
				}
				record.work = next;
				return done;
			}, context);
		},
	},
	abort: (_task, runtime, context) =>
		runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
});

// A resumed tool call must not reserve a new review, even if the original was already decided.
const Receipt = defineDoc<{ version?: number }>({
	kind: skiff.id("receipt"),
	scope: "task",
	version: 1,
	initial: () => ({}),
	checkpointWhen: () => true,
});
export const DELIVER = "skiff_deliver";
export function deliver(check: () => void) {
	return defineTool({
		name: DELIVER,
		direct: true,
		scope: "main",
		callers: ["model"],
		executionMode: "sequential",
		replay: "safe",
		description:
			"Offer a complete Markdown artifact for a person's review. Use alone, after delegates finish. Ends this turn. Use a plain reply for questions or small requests.",
		parameters: obj(Artifact),
		execute: async ({ title, markdown }, api, context) => {
			if (!title.trim() || !markdown.trim()) throw new Error("Give a title and a nonempty artifact.");
			const number = await api.commit(async (tx) => {
				const receipt = await tx.doc(Receipt, api.taskId);
				if (receipt.version !== undefined) return receipt.version;
				const work = await current(tx, api.conversationId);
				if (!work || work.state === "closed") throw new Error("Wait for a person to open a new objective.");
				if (work.state === "offered")
					throw new Error("The offer is under review. Wait for an explicit revision request.");
				await requireSettledTeam(tx, api.conversationId);
				const offer: Offer = {
					title,
					markdown,
					version: version(work),
					...(work.previous && { previous: work.previous.request }),
				};
				const record = await tx.doc(Agreement, api.conversationId);
				check();
				const task = await tx.createTask(
					ReviewTask,
					{ callId: api.callId, offer },
					{ ownership: { kind: "conversation" }, background: true },
				);
				record.work = { state: "offered", open: work, task, title };
				receipt.version = offer.version;
				return offer.version;
			}, context);
			return { output: [{ type: "text", text: `Queued v${number} for review.` }], control: { terminate: true } };
		},
	});
}
