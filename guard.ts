// Don't confuse a late report, a fresh plugin input or an empty child conversation with permission to keep working.
import {
	agentTool,
	type Context,
	type RequestId,
	type SessionId,
	SessionRequests,
	Workspace,
} from "@earendil-works/pi-roam/v1";
import { INPUT_ENTRY, inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import {
	type ConversationId,
	chord,
	type Harness,
	hook,
	LiveDoc,
	RequestSettled,
	ToolTask,
	type Tx,
} from "@earendil-works/pi-roam/v1/worker";
import type { HarnessEffects } from "@earendil-works/pi-roam/v1/worker/harness";
import { StopsDoc } from "@earendil-works/pi-roam/v1/worker/sessions";
import { Review } from "./contract.ts";
import { skiff } from "./plugin.ts";
import { ReviewTask } from "./review.ts";
import { Agreement } from "./work.ts";

function read(session: SessionId, request: RequestId, context: Context) {
	return chord(async (ctx) => (await ctx.get(SessionRequests, { session })).read({ request }, ctx), context);
}

/** Session archive closes open requests without delivering a wake. On restore, reconcile just those closed requests.
 * Never infer a decision from status: resolved requests still need the checked answer from Roam. */
export async function recover(session: SessionId, h: HarnessEffects, ctx: Context) {
	const { tasks } = await h.inspect(ctx);
	for (const { record, state } of tasks) {
		if (record.kind !== ReviewTask.definition.name || state.kind !== "sleeping") continue;
		const work = (await h.snapshot(Agreement, record.conversationId, ctx))?.work;
		if (work?.state !== "offered" || work.task !== record.id || !work.request) continue;
		const { request, status } = await read(session, work.request, ctx);
		if (status === "closed") await h.commit((tx) => tx.signal(record.id, RequestSettled, request, { status }), ctx);
	}
}

/** Tool hooks also guard calls made inside Code Mode. A delegate and its lead share the same review boundary. */
export function guard(session: SessionId, harness: () => Harness | undefined) {
	return hook(ToolTask, {
		async beforeTool(call, api, ctx) {
			if (call.name === agentTool(Workspace.name, "withdraw") && typeof call.arguments.request === "string") {
				const row = await read(session, call.arguments.request as RequestId, ctx);
				if (row.type === Review.name) return { block: "Only the reviewer can decide a Skiff offer." };
			}
			if (await paused(harness(), api.conversationId, ctx))
				return {
					block: "The lead was stopped, or this objective is under review or closed. Do not continue the work. Wait for the reviewer or a new objective.",
				};
			return undefined;
		},
	});
}

export async function paused(h: Harness | undefined, id: ConversationId, context: Context) {
	if (!h) return true;
	return h.commit(async (tx) => {
		const lead = (await tx.conversation(id))?.owner?.conversationId ?? id;
		const { work } = await tx.doc(Agreement, lead);
		return work?.state === "offered" || work?.state === "closed" || (lead === id && (await stopped(tx, lead)));
	}, context);
}

/** Native reports can wake a stopped lead. Never grant them a fresh run of tools. A deliberate new human
 * input (or an authenticated revision) resumes the lead; a stop of the lead leaves its delegates alone. */
export async function stopped(tx: Tx, lead: ConversationId): Promise<boolean> {
	const stops = await tx.doc(StopsDoc, lead);
	if (!stops.run) return false;
	const agreement = await tx.doc(Agreement, lead);
	if (agreement.resumed === stops.count) return false;
	const live = (await tx.doc(LiveDoc, lead)).run;
	if (!live || (stops.run.kind === "submission" ? live.inputs.includes(stops.run.id) : live.taskId === stops.run.id))
		return true;
	for (const id of live.inputs) {
		const input = await tx.submission(id);
		if (input?.status !== "placed" || input.type !== "input") continue;
		const entry = await tx.entry(input.entry);
		if (entry?.kind !== INPUT_ENTRY) continue;
		const author = inputAuthor(entry);
		if (
			author?.kind === "person" ||
			(author?.kind === "plugin" &&
				author.plugin === skiff.name &&
				agreement.work?.state === "open" &&
				agreement.work.revision !== undefined)
		) {
			agreement.resumed = stops.count;
			return false;
		}
	}
	return true;
}
