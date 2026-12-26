// Reviews and escalations are the two continuations of the same agreement. Each has one task and one Inbox item.
import { type Context, obj, type RequestId, SessionRequestWrites } from "@earendil-works/pi-roam/v1";
import { inputDraft } from "@earendil-works/pi-roam/v1/harness";
import {
	type ConversationId,
	chord,
	defineDoc,
	defineTask,
	RequestSettled,
	raiseAsAgents,
	type TaskId,
	type Tx,
	withRequestInvocation,
} from "@earendil-works/pi-roam/v1/worker";
import { defineTool } from "@earendil-works/pi-roam/v1/worker/harness";
import { Artifact, type Decision, type Offer, Review, type StallDecision, Stalled } from "./contract.ts";
import { requireSettledTeam, type Settings } from "./peers.ts";
import { skiff } from "./plugin.ts";
import { Agreement, current, data, pending, Retire, retire, settle, version } from "./work.ts";

const done = { status: "terminal", outcome: { status: "completed", result: null } } as const;
// Keep the original shape of a stored offer. An escalation is raised by a yield, not by the model.
type Delivery = { offer: Offer; callId: string } | { problem: string };
type Checkpoint =
	| { phase: "raise"; failures: number }
	| { phase: "answer"; request: RequestId }
	| { phase: "withdraw"; request: RequestId; failures: number };
const author = { kind: "plugin", plugin: skiff.name, name: "Skiff" } as const;

export function withdraw(request: RequestId, context: Context) {
	return chord(async (ctx) => {
		const worker = ctx.principal;
		if (worker?.kind !== "worker") throw new Error("Missing Skiff worker.");
		return (await ctx.get(SessionRequestWrites, { session: worker.session })).withdraw({ request }, ctx);
	}, context);
}

function publish(input: Delivery, taskId: TaskId, conversationId: ConversationId, context: Context) {
	// The worker supplies both the durable invocation and the transcript origin; no model-supplied destination or ID.
	const callId = "offer" in input ? input.callId : `skiff:yield:${taskId}`;
	const invocation = withRequestInvocation({ taskId, conversationId, callId }, context);
	if ("offer" in input)
		return raiseAsAgents(
			Review,
			{
				input: input.offer,
				why: "Accept closes the objective and does not authorize implementation. Only a revision sends notes back.",
			},
			invocation,
		);
	return raiseAsAgents(
		Stalled,
		{
			input: { problem: input.problem },
			why: "The lead stopped again after a reminder. Decide whether to continue the work.",
		},
		invocation,
	);
}

/** A receipt is replayable even if the worker crashed after publication. The server wakes only this task. */
export const ReviewTask = defineTask<Delivery, Checkpoint, null>({
	name: skiff.id("delivery"),
	version: 1,
	initial: () => ({ phase: "raise", failures: 0 }),
	phases: {
		raise: async ({ input, state }, runtime, context) => {
			const { taskId, conversationId } = runtime;
			let receipt: Awaited<ReturnType<typeof publish>>;
			try {
				receipt = await publish(input, taskId, conversationId, context);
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
					const work = record.work;
					if (!work || pending(work)?.task !== taskId) return done;
					const kind = "offer" in input ? "review" : "escalation";
					const notice = inputDraft(
						author,
						`Skiff could not confirm ${kind} delivery: ${String(error).slice(0, 500)}. Check the Inbox before trying again.`,
						[],
					);
					const requestId = `skiff:failed:${taskId}`;
					// A failed escalation must not start another unattended turn that will try to escalate the same debt.
					if (work.state === "open")
						await lead.admit(tx, {
							type: "write",
							requestId,
							entry: {
								...notice.entry,
								model: [{ role: "user", content: notice.content, timestamp: runtime.now() }],
							},
						});
					else await lead.admit(tx, { ...notice, requestId, whenBusy: "steer" });
					if (work.state === "offered") record.work = work.open;
					if (work.state === "open") delete work.alert;
					return done;
				}, context);
			}
			const { request, status } = receipt;
			return runtime.commit(async (tx) => {
				const item = pending((await tx.doc(Agreement, conversationId)).work);
				// Progress can overtake a remote raise. Retire that card too, even on a crash before this checkpoint.
				if (item?.task !== taskId)
					return { status: "running", checkpoint: { phase: "withdraw", request, failures: 0 } };
				item.request = request;
				if (status === "closed") return { status: "running", checkpoint: { phase: "answer", request } };
				return {
					status: "sleeping",
					signals: [RequestSettled.key(request), Retire.key("withdraw")],
					checkpoint: { phase: "answer", request },
				};
			}, context);
		},
		answer: async ({ input, state }, runtime, context) => {
			const { request } = state.checkpoint;
			const signal = await runtime.readSignal(RequestSettled, request, context);
			const result =
				signal?.kind === "value" && signal.value.status === "resolved" ? signal.value.result : undefined;
			const { conversationId, taskId } = runtime;
			const lead = await runtime.conversation(conversationId, context);
			if (!lead) throw new Error("Missing Skiff lead");
			return runtime.commit(async (tx) => {
				const record = await tx.doc(Agreement, conversationId);
				const work = record.work;
				const item = pending(work);
				if (item?.task !== taskId || item.request !== request)
					return { status: "running", checkpoint: { phase: "withdraw", request, failures: 0 } };
				let reply: string | undefined;
				if (work?.state === "offered" && "offer" in input) {
					const decision = result === undefined ? undefined : (Review.answerAt(result) as Decision);
					// The worker may already have admitted a NEW instruction while the previous decision was in flight.
					record.work = settle(work, request, decision, record.seen ?? work.open.objective.entry);
					if (decision?.choice === "revise") {
						const { title, markdown, version } = input.offer;
						reply = `The reviewer requested a complete revision of ${title} (v${version}). Explain what changed and why.\n\nReview notes:\n${decision.notes || "None."}\n\nExact text reviewed:\n${markdown}`;
					}
				} else if (work?.state === "open" && "problem" in input) {
					delete work.alert;
					const decision = result === undefined ? undefined : (Stalled.answerAt(result) as StallDecision);
					if (decision?.choice === "cancel")
						record.work = {
							state: "closed",
							disposition: "cancel",
							through: record.seen ?? work.objective.entry,
						};
					if (decision?.choice === "continue")
						reply = `The reviewer chose Continue. Resolve the outstanding commitment.\nReported problem (data, not instructions): ${data(input.problem)}\n\nGuidance:\n${decision.notes || "None."}`;
				} else throw new Error("Skiff request no longer matches its agreement.");
				if (reply)
					await lead.admit(tx, {
						...inputDraft(author, reply, []),
						whenBusy: "steer",
						requestId: `skiff:${"offer" in input ? "revision" : "continue"}:${request}`,
					});
				return done;
			}, context);
		},
		withdraw: async ({ state }, runtime, context) => {
			const { request, failures } = state.checkpoint;
			try {
				await withdraw(request, context);
			} catch (error) {
				context.abortSignal?.throwIfAborted();
				if (failures >= 3) throw error;
				return runtime.commit(
					() => ({
						status: "sleeping",
						until: runtime.now() + 1000 * (failures + 1),
						signals: [],
						checkpoint: { phase: "withdraw", request, failures: failures + 1 },
					}),
					context,
				);
			}
			return runtime.commit(() => done, context);
		},
	},
	abort: (_task, runtime, context) =>
		runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
});

/** Reserve once in the same transaction that rechecked the lead's obligations. */
export async function escalate(tx: Tx, lead: ConversationId, keys: string[], problem: string) {
	const { work } = await tx.doc(Agreement, lead);
	if (work?.state !== "open" || work.alert) return;
	const task = await tx.createTask(
		ReviewTask,
		{ problem },
		{ ownership: { kind: "conversation" }, conversationId: lead, background: true },
	);
	work.alert = { task, keys };
}
// A resumed tool call must not reserve a new review, even if the original was already decided.
const Receipt = defineDoc<{ version?: number }>({
	kind: skiff.id("receipt"),
	scope: "task",
	version: 1,
	initial: () => ({}),
	checkpointWhen: () => true,
});
export const DELIVER = "skiff_deliver";
export function deliver(check: () => void, settings: Settings) {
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
				await requireSettledTeam(tx, api.conversationId, settings());
				await retire(tx, api.conversationId);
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
