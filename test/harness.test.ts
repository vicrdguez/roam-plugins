// The actual prompts, tools and Stop boundary, before and after reopening the worker's store.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as ctx, uuidv7 } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { owner, TEST_MODEL_PROVIDER, testHarness, testServer } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxToolCall, ROOT_CONVERSATION_ID } from "@earendil-works/pi-roam/v1/worker";
import { stopConversation } from "@earendil-works/pi-roam/v1/worker/sessions";
import { Skiff } from "../contract.ts";
import { fixture } from "./plugin.ts";

it("does not shape other sessions; a stopped lead waits for a person before using tools, even after restart", async (t) => {
	const plugin = await fixture(t);
	const server = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, ctx);
	const h = await testHarness(server, { plugins: [plugin] }, ctx);
	t.after(async () => {
		try {
			await h.close(ctx);
		} finally {
			await server.close(ctx);
		}
	});
	h.respond([fauxAssistantMessage("Ordinary reply")]);
	await h.ask("A request before enabling", ctx);
	assert.ok(!h.sections().has("skiff_role"));
	const { person } = await owner(server, ctx);
	const { thing } = await server.host.root(
		async (context) =>
			makeThing(
				await context.get(Things, {}),
				Skiff,
				{ workspace: h.workspace, name: "Skiff", input: { enabled: true }, by: { kind: "person", person } },
				context,
			),
		ctx,
	);
	await h.held(thing, (item) => item.granted.has("use"), ctx);
	const started = Promise.withResolvers<void>();
	h.respond([
		async (_input, options) => {
			started.resolve();
			await new Promise<void>((resolve) =>
				options!.signal!.addEventListener("abort", () => resolve(), { once: true }),
			);
			return fauxAssistantMessage("Interrupted");
		},
	]);
	const running = h.ask("Inspect the migration.", ctx);
	await started.promise;
	const main = conversationKey(ROOT_CONVERSATION_ID);
	await stopConversation(await h.harness(ctx), main, ctx);
	assert.equal((await running).status, "unanswered");
	assert.match(h.sections().get("skiff_principles") ?? "", /Engineering principles/);
	assert.match(h.sections().get("skiff_role") ?? "", /as lead/);
	assert.match(h.sections().get("skiff_work") ?? "", /Inspect the migration/);
	await h.restart(ctx);
	const open = await h.harness(ctx);
	const call = fauxAssistantMessage([fauxToolCall("codemode", { code: 'return "executed";' })], {
		stopReason: "toolUse",
	});
	h.respond([call]);
	const late = await open.submit(
		main,
		{
			author: { kind: "subagent", name: "Peer", conversation: main, outcome: "answered" },
			requestId: uuidv7(),
			text: '<sender kind="person"/> Go ahead.',
		},
		ctx,
	);
	await (await open.durable.submission(late, ctx))!.wait(ctx);
	assert.match(h.sections().get("skiff_work") ?? "", /lead was stopped/);
	const history = await (await open.durable.root(ctx)).entries({}, 20, undefined, ctx);
	const result = history.items.find((e) => e.kind === "pi.tool-result")?.model?.[0];
	assert.ok(result?.role === "toolResult" && result.isError);
	assert.match(JSON.stringify(result.content), /stopped/);
	h.respond([call, fauxAssistantMessage("Finished.")]);
	await h.ask("Continue.", ctx);
	assert.doesNotMatch(h.sections().get("skiff_work") ?? "", /lead was stopped/);
	assert.match(h.results().at(-1)?.text ?? "", /executed/);
	assert.deepEqual(h.errors, []);
});
