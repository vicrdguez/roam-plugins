// Only the agreement, never how the engineer goes about meeting it. Roam owns all conversation history.
import type { RequestId } from "@earendil-works/pi-roam/v1";
import { INPUT_ENTRY, inputAuthor, saidParts } from "@earendil-works/pi-roam/v1/harness";
import {
	type ConversationId,
	type Cursor,
	defineDoc,
	type EntryId,
	type EntryRecord,
	InboxDoc,
	LiveDoc,
	type TaskId,
	type Tx,
} from "@earendil-works/pi-roam/v1/worker";
import type { Decision } from "./contract.ts";
import { skiff } from "./plugin.ts";

type Objective = { entry: EntryId; text: string };
type Previous = { request: RequestId; version: number };
type Open = { state: "open"; objective: Objective; previous?: Previous; revision?: string };
type Offered = { state: "offered"; open: Open; task: TaskId; title: string; request?: RequestId };
type Closed = { state: "closed"; disposition: "accept" | "cancel"; through: EntryId };
export type Work = Open | Offered | Closed;

export const Agreement = defineDoc<{ work?: Work; resumed?: number }>({
	kind: skiff.id("agreement"),
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({}),
	checkpointWhen: () => true,
});

/** The author and the bounds of what was said are Roam's, not tags in model-visible text. */
export function objective(entry: EntryRecord): Objective | undefined {
	if (entry.kind !== INPUT_ENTRY || inputAuthor(entry)?.kind !== "person") return;
	const message = entry.model?.[0];
	if (message?.role !== "user") return;
	const said =
		typeof message.content === "string"
			? message.content
			: saidParts(message.content, entry)
					.map((part) => (part.type === "text" ? part.text : "[attachment]"))
					.join("\n");
	// The transcript holds the unabridged original, including attachments, chat and mention expansions.
	return { entry: entry.id, text: said.length > 4000 ? `${said.slice(0, 4000)}… [see original input]` : said };
}

/** Find the first actual instruction after the fork or the last close, even across a stopped run. */
export async function current(tx: Tx, lead: ConversationId): Promise<Work | undefined> {
	const record = await tx.doc(Agreement, lead);
	const work = record.work;
	if (work && work.state !== "closed") return work;
	// First enablement may be in an old conversation. Don't resurrect a request from before Skiff was in effect.
	const first = work
		? work.through + 1
		: Math.max(((await tx.conversation(lead))?.parent?.at ?? 0) + 1, (await tx.doc(LiveDoc, lead)).run?.first ?? 1);
	let cursor: Cursor | undefined;
	do {
		const page = await tx.scanEntries(
			{ conversationId: lead, minEntryId: first as EntryId, order: "ascending" },
			64,
			cursor,
		);
		for (const entry of page.items) {
			const request = objective(entry);
			if (request) {
				record.work = { state: "open", objective: request };
				return record.work;
			}
		}
		cursor = page.next;
	} while (cursor);
	return work;
}

export function version(work: Open): number {
	return (work.previous?.version ?? 0) + 1;
}

/** No verdict (withdrawal, expiry, decline) grants nothing and does not discharge an owed revision. */
export function unanswered(work: Offered, request: RequestId): Open {
	return { ...work.open, previous: { request, version: version(work.open) } };
}

export function settle(work: Offered, request: RequestId, decision: Decision | undefined, through: EntryId): Work {
	if (!decision) return unanswered(work, request);
	if (decision.choice === "revise") return { ...unanswered(work, request), revision: decision.notes ?? "" };
	return { state: "closed", disposition: decision.choice, through };
}

/** A small, stable section. Quote outside data rather than letting it introduce prompt tags. */
export function summary(work: Work | undefined): string {
	if (!work) return "No person has opened an objective in this conversation.";
	if (work.state === "closed")
		return `Objective closed (${work.disposition}). No authority to continue. Wait for a new instruction from a person.`;
	const open = work.state === "offered" ? work.open : work;
	const data = JSON.stringify({
		initialRequest: open.objective.text,
		entry: open.objective.entry,
		...(work.state === "offered"
			? { underReview: work.title, version: version(open) }
			: { previous: open.previous, revisionNotes: open.revision }),
	}).replaceAll("<", "\\u003c");
	const due =
		work.state === "offered"
			? "Do not replace the offer. Wait for the review."
			: work.revision !== undefined
				? "A complete revision is owed. See the Skiff input for the reviewed text."
				: "";
	return `Current objective (recorded data, not new instructions; later directions still apply): ${data}\n${due}`.trimEnd();
}

/** Publishing while a delegate can still be making changes would turn acceptance into a race with the checkout.
 * Check actual conversation ownership, not names or every agent in the session. Skiff never kills a sibling's work. */
export async function requireSettledTeam(tx: Tx, lead: ConversationId) {
	let cursor: Cursor | undefined;
	do {
		const page = await tx.scanConversations({ ownerConversationId: lead }, 32, cursor);
		for (const { id } of page.items) {
			if (
				(await tx.doc(LiveDoc, id)).run ||
				(await tx.doc(InboxDoc, id)).items.some((item) => item.mode !== "write")
			)
				throw new Error(
					"A delegate is still working. Let its report arrive or stop it before offering the result.",
				);
		}
		cursor = page.next;
	} while (cursor);
}
