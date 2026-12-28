import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, withTicks } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	callAnswer,
	ids,
	owner,
	person,
	TEST_MODEL_PROVIDER,
	testHarness,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage } from "@earendil-works/pi-roam/v1/worker";
import { EMPTY_POOLS, Skiff, SkiffV1, SkiffV2 } from "../contract.ts";
import { fixture } from "./plugin.ts";
import { agentOf, sessionTest } from "./session.ts";

const spawn = (name: string, model?: ModelChoice) =>
	callAnswer("codemode", {
		code: `return await tools.pi__subagents__tools__spawn(${JSON.stringify({ name, task: "Inspect", model, wait: true })})`,
	});

it("routes native spawns in order, keeps an explicit competitor, and never silently inherits on exhaustion", async (t) => {
	let worker!: ModelChoice;
	const { session, setting, provider, client, send, idle } = await sessionTest(
		t,
		(peer) => {
			worker = { provider: peer, model: ids.model("faux-thinking"), thinking: "high" };
			return [
				"lead response",
				spawn("single"),
				"done",
				spawn("primary"),
				"done",
				spawn("fallback"),
				"done",
				spawn("unavailable"),
				spawn("alternative", worker),
				"done",
			];
		},
		["peer response"],
	);
	const lead = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	const gone = { ...worker, model: ids.model("retired") };
	async function workers(previous: ModelChoice[], models: ModelChoice[]) {
		await client(async (ctx) =>
			withTicks(await ctx.get(Skiff.contract, setting), "edit")!.setModels(
				{ role: "workers", previous, models },
				ctx,
			),
		);
	}
	await client(async (ctx) =>
		withTicks(await ctx.get(Skiff.contract, setting), "edit")!.setVerification({ previous: [], models: [gone] }, ctx),
	);
	await workers([], [worker]);
	await send("Start");
	await idle(1);
	await send("Use the only worker");
	await idle(3);
	await workers([worker], [worker, lead]);
	await send("Use the primary");
	await idle(5);
	await workers([worker, lead], [gone, worker, lead]);
	await send("Use the first offered fallback");
	await idle(7);
	await workers([gone, worker, lead], [gone]);
	await send("Try a worker then an explicit alternative");
	const view = await idle(10, [/None of the configured Skiff worker models/]);
	assert.equal(
		JSON.stringify(view.entries.flatMap((e) => e.model?.filter((m) => m.role === "toolResult") ?? [])).match(
			/peer response/g,
		)?.length,
		4,
	);
	await client(async (ctx) => {
		const agent = await agentOf(session, ctx);
		const { rows } = await until(agent.subagents, (v) => v.rows.length >= 4, within("four spawns", ctx));
		assert.deepEqual(rows.map((r) => r.name).sort(), ["alternative", "fallback", "primary", "single"]);
		for (const row of rows) assert.deepEqual(row.model, worker);
	});
});

it("keeps independent edits and the legacy switch through restart; rejects stale writes and duplicate choices", async (t) => {
	const { setting, provider, client, restart } = await sessionTest(t, []);
	const a = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	const b = { provider, model: ids.model("faux-thinking"), thinking: "high" } as const;
	await client(async (ctx) => {
		const edit = withTicks(await ctx.get(SkiffV2.contract, setting), "edit")!;
		assert.deepEqual(edit.models.value, EMPTY_POOLS);
		const workers = { role: "workers" as const, previous: [], models: [a, b] };
		await Promise.all([
			edit.setModels(workers, ctx),
			edit.setModels({ role: "competing", previous: [], models: [b] }, ctx),
		]);
		await edit.setModels(workers, ctx);
	});
	await client(async (ctx) => {
		const edit = withTicks(await ctx.get(Skiff.contract, setting), "edit")!;
		assert.deepEqual(edit.models.value, { workers: [a, b], competing: [b] });
		assert.deepEqual(edit.verification.value, []);
		const verification = { previous: [], models: [a] };
		await edit.setVerification(verification, ctx);
		await edit.setVerification(verification, ctx);
		await assert.rejects(edit.setVerification({ previous: [], models: [b] }, ctx));
		await assert.rejects(edit.setVerification({ previous: [a], models: [b, b] }, ctx));
		await assert.rejects(edit.setModels({ role: "workers", previous: [], models: [b, a] }, ctx));
		await assert.rejects(
			edit.setModels({ role: "competing", previous: [b], models: [a, { ...a, thinking: "high" }] }, ctx),
		);
	});
	await client(async (ctx) => {
		const previous = withTicks(await ctx.get(SkiffV2.contract, setting), "edit")!;
		await previous.setModels({ role: "competing", previous: [b], models: [a] }, ctx);
	});
	await client(async (ctx) => {
		const old = withTicks(await ctx.get(SkiffV1.contract, setting), "edit")!;
		assert.equal(old.enabled.value, true);
		await old.set({ enabled: false }, ctx);
	});
	await restart();
	await client(async (ctx) => {
		const read = withTicks(await ctx.get(Skiff.contract, setting), "read")!;
		assert.equal(read.enabled.value, false);
		assert.deepEqual(read.models.value, { workers: [a, b], competing: [a] });
		assert.deepEqual(read.verification.value, [a]);
	});
});

it("shows the lead a shared pool and worker order, and removes cleared preferences from the next prompt", async (t) => {
	const plugin = await fixture(t);
	const server = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
	t.after(() => server.close(context));
	const h = await testHarness(server, { plugins: [plugin] }, context);
	t.after(() => h.close(context));
	const workspace = h.workspace;
	const admin = await owner(server, context);
	const provider = await testModelProvider(server, { workspace, by: admin, name: "Design" }, context);
	const a = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	const b = { provider, model: ids.model("faux-thinking"), thinking: "high" } as const;
	const verification = [b];
	const models = { competing: [a, b], workers: [b, a] };
	const { thing } = await server.host.root(
		async (ctx) =>
			makeThing(
				await ctx.get(Things, {}),
				Skiff,
				{
					workspace,
					name: "Skiff",
					by: { kind: "person", person: admin.person },
					input: { enabled: true, models, verification },
				},
				ctx,
			),
		context,
	);
	await h.held(thing, (item) => item.granted.has("use"), context);
	h.respond([fauxAssistantMessage("Sure."), fauxAssistantMessage("OK.")]);
	await h.ask("Compare designs", context);
	const prompt = h.sections().get("skiff_models") ?? "";
	assert.match(prompt, /designs, prototypes/);
	assert.match(prompt, /explicit model from this verification pool/);
	assert.match(prompt, /disclose the missing review/);
	assert.ok(prompt.includes(JSON.stringify(verification)), prompt);
	assert.ok(prompt.includes(JSON.stringify(models.competing)), prompt);
	assert.ok(prompt.includes(JSON.stringify(models.workers)), prompt);
	const editor = await person(server, { name: "Editor", in: [workspace], role: "editor" }, context);
	await (await server.client(editor, context)).root(async (ctx) => {
		const ref = await ctx.get(Skiff.contract, { workspace, thing });
		assert.ok(withTicks(ref, "read"));
		assert.ok(!withTicks(ref, "edit"));
	}, context);
	await (await server.client(admin, context)).root(async (ctx) => {
		const edit = withTicks(await ctx.get(Skiff.contract, { workspace, thing }), "edit")!;
		await edit.setVerification({ previous: verification, models: [] }, ctx);
		for (const role of ["workers", "competing"] as const)
			await edit.setModels({ role, models: [], previous: models[role] }, ctx);
	}, context);
	await h.host.root(async (ctx) => {
		const use = withTicks(await ctx.get(Skiff.contract, { workspace, thing }), "use")!;
		await until(use.verification, (choices) => !choices.length, within("cleared verification", ctx));
		await until(use.models, (p) => !p.workers.length && !p.competing.length, within("cleared settings", ctx));
	}, context);
	await h.ask("What now?", context);
	assert.ok(!h.sections().has("skiff_models"));
	assert.deepEqual(h.errors, []);
});
