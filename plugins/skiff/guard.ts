// Don't confuse a late report, a fresh plugin input or an empty child conversation with permission to keep working.
import {
	agentTool,
	awaitWithContext,
	type Context,
	type RequestId,
	type SessionId,
	SessionRequests,
	Workspace,
	withAbortSignal,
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
import { Review, Stalled } from "./contract.ts";
import { skiff } from "./plugin.ts";
import { ReviewTask, withdraw } from "./review.ts";
import { Agreement, pending } from "./work.ts";

function readRequest(session: SessionId, request: RequestId, context: Context) {
	return chord(async (ctx) => (await ctx.get(SessionRequests, { session })).read({ request }, ctx), context);
}

/** Session archive closes open requests without delivering a wake. On restore, reconcile just those closed requests.
 * Never infer a decision from status: resolved requests still need the checked answer from Roam. */
export async function recover(session: SessionId, h: HarnessEffects, ctx: Context) {
	const { tasks } = await h.inspect(ctx);
	for (const { record, state } of tasks) {
		if (record.kind !== ReviewTask.definition.name || state.kind !== "sleeping") continue;
		const work = pending((await h.snapshot(Agreement, record.conversationId, ctx))?.work);
		if (work?.task !== record.id || !work.request) continue;
		const { request, status } = await readRequest(session, work.request, ctx);
		if (status === "closed") await h.commit((tx) => tx.signal(record.id, RequestSettled, request, { status }), ctx);
	}
}

/** Tool hooks also guard calls made inside Code Mode. A delegate and its lead share the same review boundary. */
export function guard(session: SessionId, harness: () => Harness | undefined) {
	return hook(ToolTask, {
		async beforeTool(call, api, ctx) {
			if (call.name === agentTool(Workspace.name, "withdraw") && typeof call.arguments.request === "string") {
				const row = await readRequest(session, call.arguments.request as RequestId, ctx);
				if (row.type === Review.name || row.type === Stalled.name)
					return { block: "Only an Admin can decide a Skiff request." };
			}
			if (await paused(harness(), api.conversationId, ctx))
				return {
					block: "The lead was stopped or needs guidance, or the objective is under review or closed. Do not continue the work. Wait for the reviewer or a new objective.",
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
		return (
			work?.state === "offered" ||
			work?.state === "closed" ||
			(lead === id && (work?.alert !== undefined || (await stopped(tx, lead))))
		);
	}, context);
}

/** Native reports can wake a stopped lead. Never grant them a fresh run of tools. A deliberate new human
 * input or a checked decision to resume releases the lead; a stop of the lead leaves its delegates alone. */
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
				(input.requestId?.startsWith("skiff:revision:") ||
					input.requestId?.startsWith("skiff:continue:") ||
					input.requestId?.startsWith("skiff:build:")))
		) {
			agreement.resumed = stops.count;
			return false;
		}
	}
	return true;
}

/** If a person is talking directly to the lead again, a stalled-work prompt is no longer needed. */
async function redirected(tx: Tx, id: ConversationId) {
	const { seen } = await tx.doc(Agreement, id);
	for (const sid of (await tx.doc(LiveDoc, id)).run?.inputs ?? []) {
		const input = await tx.submission(sid);
		if (input?.type !== "input" || input.status !== "placed" || input.entry <= (seen ?? 0)) continue;
		const entry = await tx.entry(input.entry);
		if (entry?.kind === INPUT_ENTRY && inputAuthor(entry)?.kind === "person") return true;
	}
	return false;
}

/** The server may already have answered while a cold worker is still receiving its wake. Wait for the
 * specific task, outside every commit. Never guess a verdict or move the input boundary on timeout. */
export async function synchronized(h: Harness, id: ConversationId, session: SessionId, context: Context) {
	const work = (await h.snapshot(Agreement, id, context))?.work;
	const item = pending(work);
	if (!item) return true;
	const ctx = withAbortSignal(AbortSignal.timeout(5000), context);
	try {
		let request = item.request;
		// A message raced publication itself. Only wait for the receipt, never for a person.
		if (!request) {
			const watch = await h.watchDoc(Agreement, id, ctx);
			if (!watch) return false;
			try {
				const ready = Promise.withResolvers<void>();
				const check = () => {
					const current = pending(watch.value.work);
					if (current?.task !== item.task || current.request) ready.resolve();
				};
				watch.start(async () => check());
				check();
				await awaitWithContext(Promise.race([ready.promise, watch.closed]), ctx);
				const current = pending(watch.value.work);
				if (current?.task !== item.task) return true;
				request = current.request;
			} finally {
				await watch.stop();
			}
			if (!request) return false;
		}
		const intervened = work?.state === "open" && (await h.commit((tx) => redirected(tx, id), ctx));
		// Withdrawal returns the actual winner if the reviewer clicked at the same time.
		const { status } = intervened ? await withdraw(request, ctx) : await readRequest(session, request, ctx);
		if (status === "open") return true;
		if (status !== "resolved") await h.signal(item.task, RequestSettled, request, { status }, ctx);
		await h.waitForTask(item.task, ctx);
		return pending((await h.snapshot(Agreement, id, ctx))?.work)?.task !== item.task;
	} catch {
		context.abortSignal?.throwIfAborted();
		return false;
	}
}
