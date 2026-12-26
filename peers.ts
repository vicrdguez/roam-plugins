// Only the peer can say it's blocked or confirm it can proceed. Roam owns the conversation and its running state.
import { agentTool, obj, str } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	type ConversationId,
	type Cursor,
	defineDoc,
	type EntryId,
	InboxDoc,
	LiveDoc,
	type Tx,
} from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, type KnownSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { Skiff } from "./contract.ts";
import { skiff } from "./plugin.ts";
import { Agreement, data, retire } from "./work.ts";

export type Settings = () => KnownSettings | undefined;
type Blocker = { key: string; objective: EntryId; question: string };
const Blocked = defineDoc<{ blocker?: Blocker }>({
	kind: skiff.id("blocker"),
	version: 1,
	scope: "conversation",
	history: "latest",
	fork: "initial",
	initial: () => ({}),
	checkpointWhen: () => true,
});
// A replay of resolve after a crash must succeed without touching the peer's next blocker.
const Receipt = defineDoc<{ done?: true }>({
	kind: skiff.id("peer-receipt"),
	version: 1,
	scope: "task",
	initial: () => ({}),
	checkpointWhen: () => true,
});

async function owner(tx: Tx, peer: ConversationId) {
	const lead = (await tx.conversation(peer))?.owner?.conversationId;
	if (lead === undefined) throw new Error("Only a subagent can change its own blocker.");
	const { work } = await tx.doc(Agreement, lead);
	if (work?.state !== "open") throw new Error("No open objective.");
	return { lead, objective: work.objective.entry };
}

export function peerTools(check: () => void, settings: Settings) {
	return [
		defineTool({
			name: agentTool(Skiff.name, "block"),
			description:
				"Subagent only. Record one question preventing completion. Finish your turn with the question in your report. Returns {key} for resolve.",
			parameters: obj({ question: str({ min: 1, max: 1200 }) }),
			structuredOutputSchema: obj({ key: str() }),
			replay: "safe",
			execute: async ({ question }, api, ctx) => {
				if (!question.trim()) throw new Error("Give a nonempty question.");
				const key = `q${api.taskId}`;
				await api.commit(async (tx) => {
					const receipt = await tx.doc(Receipt, api.taskId);
					if (receipt.done) return;
					const peer = api.conversationId;
					const { objective } = await owner(tx, peer);
					const doc = await tx.doc(Blocked, peer);
					if (doc.blocker?.objective === objective) throw new Error(`Resolve ${doc.blocker.key} first.`);
					if (settings()?.conversations.get(conversationKey(peer))?.archived)
						throw new Error("This peer is archived.");
					check();
					doc.blocker = { key, objective, question };
					receipt.done = true;
				}, ctx);
				return answered({ key });
			},
		}),
		defineTool({
			name: agentTool(Skiff.name, "resolve"),
			description:
				"Subagent only. Clear your own blocker when you can proceed. Use the key from block or your current Skiff prompt.",
			parameters: obj({ key: str({ min: 1 }) }),
			structuredOutputSchema: obj({}),
			replay: "safe",
			execute: async ({ key }, api, ctx) => {
				await api.commit(async (tx) => {
					const receipt = await tx.doc(Receipt, api.taskId);
					if (receipt.done) return;
					const { lead, objective } = await owner(tx, api.conversationId);
					const doc = await tx.doc(Blocked, api.conversationId);
					if (doc.blocker?.key !== key || doc.blocker.objective !== objective)
						throw new Error("Not your current blocker.");
					await retire(tx, lead, key);
					check();
					delete doc.blocker;
					receipt.done = true;
				}, ctx);
				return answered({});
			},
		}),
	];
}

/** Archiving abandons this question, not just its display. Restoring the conversation cannot resurrect it. */
export async function abandon(tx: Tx, peer: ConversationId) {
	const lead = (await tx.conversation(peer))?.owner?.conversationId;
	if (lead === undefined) return;
	const doc = await tx.doc(Blocked, peer);
	if (!doc.blocker) return;
	await retire(tx, lead, doc.blocker.key);
	delete doc.blocker;
}

export async function ownBlocker(tx: Tx, peer: ConversationId) {
	const { blocker } = await tx.doc(Blocked, peer);
	if (!blocker) return;
	const lead = (await tx.conversation(peer))?.owner?.conversationId;
	if (lead === undefined) return;
	const { work } = await tx.doc(Agreement, lead);
	if (work?.state === "open" && work.objective.entry === blocker.objective)
		return `Your open blocker (recorded data): ${data(blocker)}. Resolve it by key when you can proceed.`;
}

/** Check the actual children, not a list of names. A steer arrives at the next step; a follow-up needs this turn to end. */
export async function team(tx: Tx, lead: ConversationId, settings: KnownSettings | undefined) {
	const { work } = await tx.doc(Agreement, lead);
	const unread = (await tx.doc(InboxDoc, lead)).items.some((i) => i.mode === "steer");
	const waiting: { key: string; name: string; question: string }[] = [];
	let working = false;
	let cursor: Cursor | undefined;
	do {
		const page = await tx.scanConversations({ ownerConversationId: lead }, 32, cursor);
		for (const { id } of page.items) {
			if ((await tx.doc(LiveDoc, id)).run || (await tx.doc(InboxDoc, id)).items.some((i) => i.mode !== "write"))
				working = true;
			const { blocker } = await tx.doc(Blocked, id);
			if (!blocker || work?.state !== "open" || blocker.objective !== work.objective.entry) continue;
			const peer = settings?.conversations.get(conversationKey(id));
			if (peer?.archived) {
				await abandon(tx, id);
				continue;
			}
			waiting.push({ key: blocker.key, name: peer?.name ?? conversationKey(id), question: blocker.question });
		}
		cursor = page.next;
	} while (cursor);
	return { working, unread, waiting };
}

export async function requireSettledTeam(tx: Tx, lead: ConversationId, settings: KnownSettings | undefined) {
	const { working, unread, waiting } = await team(tx, lead, settings);
	if (unread) throw new Error("Read the pending input before offering the result.");
	if (working)
		throw new Error("A delegate is still working. Let its report arrive or stop it before offering the result.");
	if (waiting.length)
		throw new Error(
			`Still blocked: ${waiting.map((w) => w.name).join(", ")}. Answer the peer and wait for resolution, or archive the peer to abandon its work.`,
		);
}
