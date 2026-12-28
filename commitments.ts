// The only inputs to a reminder are commitments, not what the lead said in its answer.
import { type Context, type RequestId, type SessionId, SessionRequests } from "@earendil-works/pi-roam/v1";
import { inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import {
	type ConversationId,
	type Cursor,
	chord,
	GenerationTask,
	type Harness,
	type HookApi,
	hook,
	InboxDoc,
	LiveDoc,
	type Tx,
	UserEntry,
} from "@earendil-works/pi-roam/v1/worker";
import { stopped } from "./guard.ts";
import { type Settings, team } from "./peers.ts";
import { escalate } from "./review.ts";
import { Agreement } from "./work.ts";

async function outstanding(tx: Tx, lead: ConversationId, settings: Settings) {
	if ((await tx.conversation(lead))?.owner) return;
	const { work } = await tx.doc(Agreement, lead);
	if (work?.state !== "open" || work.alert) return;
	const first = (await tx.doc(LiveDoc, lead)).run?.first;
	if (!first) return;
	const { working, waiting } = await team(tx, lead, settings());
	if (working || (!waiting.length && work.revision === undefined)) return;
	if ((await tx.doc(InboxDoc, lead)).items.some((i) => i.mode !== "write") || (await stopped(tx, lead))) return;
	const keys = waiting.map((w) => w.key);
	const lines = waiting.map(({ name, question }) => `${name} is blocked: ${question}`);
	if (work.revision !== undefined) {
		keys.push(`revision:${work.previous?.request}`);
		lines.unshift(`A complete revision of v${work.previous?.version} is still owed.`);
	}
	return {
		keys,
		first,
		objective: work.objective.entry,
		questionsAfter: typeof work.revision === "object" ? work.revision.after : work.objective.entry,
		peer: waiting.length > 0,
		problem: lines.join("\n").slice(0, 4000),
	};
}

type Debt = NonNullable<Awaited<ReturnType<typeof outstanding>>>;
function reminder(debt: Debt) {
	return `[Skiff ${debt.keys.join(",")}] ${debt.peer ? "A peer is blocked. Answer it and wait for its resolution, or archive it if no longer needed." : "A complete revision is still owed. Deliver it, or ask for the decision you need to continue."}`;
}

/** Only requests in this conversation can bring the lead back. Don't mistake an old, settled card for a wake. */
async function openRequests(session: SessionId, ctx: Context) {
	return chord(async (c) => {
		const requests = await c.get(SessionRequests, { session });
		const open = new Set<RequestId>();
		let after: string | undefined;
		do {
			const page = await requests.page({ closed: false, limit: 100, ...(after ? { after } : {}) }, c);
			for (const row of page.rows) if (row.status === "open") open.add(row.request);
			after = page.next;
		} while (after);
		return open;
	}, ctx);
}

/** A proposed continuation can be dropped by queued input. Only the exact continuation actually placed
 * by Durable in this run counts, never matching text in a human input, peer message or pasted transcript. */
async function response(api: HookApi, debt: Debt, session: SessionId, ctx: Context) {
	const open = await openRequests(session, ctx);
	const text = reminder(debt);
	let received = false;
	let cursor: Cursor | undefined;
	do {
		const page = await api.entries({ minEntryId: open.size ? debt.objective : debt.first }, 64, cursor, ctx);
		for (const entry of page.items) {
			const data = entry.data;
			if (
				entry.id > debt.questionsAfter &&
				entry.kind === "pi.things.request" &&
				data &&
				typeof data === "object" &&
				"request" in data &&
				open.has(data.request as RequestId)
			)
				return;
			if (entry.id < debt.first) continue;
			if (!debt.peer && inputAuthor(entry)?.kind === "person") return;
			if (entry.kind === UserEntry.kind && entry.model?.[0]?.content === text) received = true;
		}
		cursor = page.next;
	} while (cursor);
	return received ? "escalate" : "remind";
}

export function commitments(session: SessionId, harness: () => Harness | undefined, settings: Settings) {
	return hook(GenerationTask, {
		async onYield(_answer, api, ctx) {
			const h = harness();
			if (!h) return;
			const lead = api.conversationId;
			const debt = await h.commit((tx) => outstanding(tx, lead, settings), ctx);
			if (!debt) return;
			const action = await response(api, debt, session, ctx);
			if (!action) return;
			if (action === "remind") return { kind: "continue", continue: reminder(debt) };
			// Recheck after the server read. An intervening Stop, reply or new input must win over escalation.
			await h.commit(async (tx) => {
				const now = await outstanding(tx, lead, settings);
				if (now?.first === debt.first && now.objective === debt.objective && reminder(now) === reminder(debt))
					await escalate(tx, lead, now.keys, now.problem);
			}, ctx);
			return undefined;
		},
	});
}
