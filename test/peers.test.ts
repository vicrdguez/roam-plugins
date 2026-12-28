import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, RequestInbox, until, uuidv7, withTicks } from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	callAnswer,
	ids,
	owner,
	TEST_MODEL_PROVIDER,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { Skiff, Stalled } from "../contract.ts";
import { fixture } from "./plugin.ts";
import { agentOf, sessionTest } from "./session.ts";

const code = (code: string) => callAnswer("codemode", { code });
const offer = (markdown: string) => callAnswer("skiff_deliver", { title: "Migration", markdown });
const tellScout = (message: string) =>
	code(`return await tools.pi__subagents__tools__send({to:"scout", message:${JSON.stringify(message)}, wait:true})`);

it("keeps a peer's blocker through unrelated steering and a wrong key until the peer resolves it", async (t) => {
	// Wait for each report so neither a running peer nor an unread report could explain refusal.
	const { send, idle, pending, restart } = await sessionTest(
		t,
		(provider) => [
			code(`return await tools.pi__subagents__tools__spawn({
				name:"scout", task:"Check the migration.", tools:["skiff__work"], wait:true,
				model:{provider:${JSON.stringify(provider)}, model:"faux-1", thinking:"off"}
			})`),
			tellScout("FYI: do not edit CSS."),
			offer("Premature"),
			"Still waiting.",
			"No progress.",
			offer("Still premature"),
			tellScout("Use Postgres."),
			offer("Verified"),
			"Done.",
		],
		[
			code(`const {key} = await tools.skiff__work__block({question:"Which database?"});
				store("blocker", key)`),
			"Which database?",
			code(`return await tools.skiff__work__resolve({key:"wrong"})`),
			"I still need a database.",
			code(`return await tools.skiff__work__resolve({key:load("blocker")})`),
			"Postgres verified.",
		],
	);
	await send("Propose a migration.");
	const stalled = await pending(Stalled.name);
	assert.equal(stalled.atLeast, "admin");
	assert.match(JSON.stringify(stalled.input), /Which database\?/);
	const missed = await idle(5, [/blocked/]);
	assert.match(JSON.stringify(missed.entries), /I still need a database/);

	await restart();
	await send("Reply to the scout and offer the migration.");
	const resolved = await idle(8, [/blocked/, /blocked/]);
	assert.match(JSON.stringify(resolved.entries), /Postgres verified/);
	assert.deepEqual((await pending()).input, {
		title: "Migration",
		markdown: "Verified",
		onAccept: "finish",
		version: 1,
	});
});

it("refuses delivery when a peer report arrives during generation", async (t) => {
	const plugin = await fixture(t);
	const server = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
	const h = await testHarness(server, { plugins: [plugin] }, context);
	t.after(async () => {
		try {
			await h.close(context);
		} finally {
			await server.close(context);
		}
	});
	const { person } = await owner(server, context);
	const { thing } = await server.host.root(
		async (ctx) =>
			makeThing(
				await ctx.get(Things, {}),
				Skiff,
				{ workspace: h.workspace, name: "Skiff", input: { enabled: true }, by: { kind: "person", person } },
				ctx,
			),
		context,
	);
	await h.held(thing, (item) => item.granted.has("use"), context);
	const open = await h.harness(context);
	h.respond([
		async () => {
			// The model has seen its input. Commit a report before returning the delivery call.
			await open.submit(
				undefined,
				{
					author: { kind: "subagent", name: "Scout", conversation: ids.conversation("2"), outcome: "answered" },
					requestId: uuidv7(),
					text: "The migration loses data.",
					whenBusy: "steer",
				},
				context,
			);
			return fauxAssistantMessage([fauxToolCall("skiff_deliver", { title: "Migration", markdown: "Safe" })], {
				stopReason: "toolUse",
			});
		},
		fauxAssistantMessage("Reconsidering the migration."),
	]);
	await h.ask("Review the migration.", context);
	const result = h.results().find((item) => item.tool === "skiff_deliver");
	assert.ok(result?.isError);
	assert.match(result.text, /pending input/i);
	assert.deepEqual(h.errors, []);
});

it("archiving a blocked peer withdraws its escalation and restoring it doesn't revive the blocker", async (t) => {
	const { session, send, client, pending, idle } = await sessionTest(
		t,
		(provider) => [
			code(
				`return await tools.pi__subagents__tools__spawn({name:"peer", task:"Check the index",wait:true, model:{provider:${JSON.stringify(provider)},model:"faux-1",thinking:"off"}})`,
			),
			"Waiting.",
			"Still waiting.",
			offer("Independent evidence"),
			"Unexpected.",
		],
		[code(`return await tools.skiff__work__block({question:"Which database?"})`), "Blocked"],
	);
	await send("Check the migration.");
	await pending(Stalled.name);
	await idle(3);
	await client(async (ctx) => {
		const agent = await agentOf(session, ctx);
		const peers = await until(agent.subagents, (v) => v.rows.length === 1, within("peer registration", ctx));
		const conversation = peers.rows[0]!.conversation;
		const archive = withTicks(agent, "archive")!;
		const inbox = await ctx.get(RequestInbox, {});
		const watching = await inbox.revision.watch(ctx);
		try {
			await archive.archiveAgent({ conversation, archived: true }, ctx);
			for (;;) {
				const revision = inbox.revision.value;
				if ((await inbox.count({}, ctx)) === 0) break;
				await until(inbox.revision, (v) => v !== revision, within("withdrawn alert", ctx));
			}
		} finally {
			await watching.stop();
		}
		await archive.archiveAgent({ conversation, archived: false }, ctx);
		await until(agent.subagents, (v) => v.rows.length === 1, within("restored peer", ctx));
	});
	await send("We no longer need the index data; offer the rest.");
	await idle(4);
	assert.deepEqual((await pending()).input, {
		title: "Migration",
		markdown: "Independent evidence",
		onAccept: "finish",
		version: 1,
	});
});
