import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, Request, RequestInbox, Workspace } from "@earendil-works/pi-roam/v1";
import { callAnswer } from "@earendil-works/pi-roam/v1/testing";
import { Review, Stalled } from "../contract.ts";
import { sessionTest } from "./session.ts";

const consult = callAnswer("codemode", {
	code: `return await tools.pi__subagents__tools__spawn({name:"peer",task:"Assess the choices.",once:true});`,
});
const offer = (markdown: string) => callAnswer("skiff_deliver", { title: "Decision", markdown });

it("keeps the exact offer across restart, resumes only for revision and starts the next objective at v1", async (t) => {
	const { session, project, client, send, idle, restart, pending, editor } = await sessionTest(t, [
		"Plain answer",
		consult,
		offer("# A"),
		"Not a revision",
		offer("# B"),
		offer("# New"),
		offer("# Pending"),
		offer("# Restored"),
		offer("# Overwrite"),
		"No more work",
	]);
	await send("How does it work?");
	await idle(1);
	assert.equal(await client(async (ctx) => (await ctx.get(RequestInbox, {})).count({}, ctx)), 0);
	await send("Propose a design.");
	const offered = await idle(3);
	const peer = offered.entries.find((e) => e.model?.[0]?.role === "toolResult" && e.model[0].toolName === "codemode");
	assert.match(JSON.stringify(peer?.model), /Plain answer/);
	const first = await pending();
	assert.deepEqual(first.input, { title: "Decision", markdown: "# A", version: 1 });
	assert.equal(first.atLeast, "admin");
	const other = await editor();
	assert.equal(await other.root(async (ctx) => (await ctx.get(RequestInbox, {})).count({}, ctx), context), 0);
	await assert.rejects(
		other.root(
			async (ctx) =>
				(await ctx.get(Request, { request: first.request })).answer!({ answer: { choice: "accept" } }, ctx),
			context,
		),
	);
	// Neither the UI nor a forged request can attach notes to acceptance.
	await assert.rejects(
		client(async (ctx) =>
			(await ctx.get(Request, { request: first.request })).answer!(
				{ answer: { choice: "accept", notes: "build it" } },
				ctx,
			),
		),
	);
	assert.equal((await pending()).request, first.request);
	await restart();
	const notes = "Account for the other caller.";
	await client(async (ctx) => {
		const review = await ctx.get(Request, { request: first.request });
		await review.answer!({ answer: { choice: "revise", notes } }, ctx);
	});
	const view = await idle(5);
	const feedback = view.entries.filter(
		(e) => e.kind === "pi.harness.input" && JSON.stringify(e.model).includes(notes),
	);
	assert.equal(feedback.length, 1);
	assert.match(JSON.stringify(feedback[0]?.model), /# A/);
	await assert.rejects(
		client(async (ctx) =>
			(await ctx.get(Request, { request: first.request })).answer!({ answer: { choice: "cancel" } }, ctx),
		),
	);
	const second = await pending();
	assert.deepEqual(second.input, { title: "Decision", markdown: "# B", version: 2, previous: first.request });
	await client(async (ctx) => {
		const review = await ctx.get(Request, { request: second.request });
		await review.answer!({ answer: { choice: "accept" } }, ctx);
	});
	await send("A different proposal.");
	await idle(6);
	const third = await pending();
	assert.deepEqual(third.input, { title: "Decision", markdown: "# New", version: 1 });
	await client(async (ctx) => {
		const review = await ctx.get(Request, { request: third.request });
		await review.answer!({ answer: { choice: "cancel" } }, ctx);
	});
	await send("One more proposal.");
	await idle(7);
	const fourth = await pending();
	assert.deepEqual(fourth.input, { title: "Decision", markdown: "# Pending", version: 1 });
	// Archive closes the native request without a settlement signal. Restore must not strand the lead in review.
	for (const archived of [true, false])
		await client(async (ctx) => {
			const parent = await ctx.get(Workspace, { workspace: project });
			await parent.archiveWorkspace!({ workspace: session, archived }, ctx);
		});
	await send("Please offer this again.");
	await idle(8);
	const restored = await pending();
	assert.deepEqual(restored.input, {
		title: "Decision",
		markdown: "# Restored",
		version: 2,
		previous: fourth.request,
	});
	await send("What are the risks?");
	await idle(9, [/under review/]);
	assert.equal((await pending()).request, restored.request);
});

for (const choice of ["accept", "cancel"])
	it(`keeps the next instruction when a cold worker receives ${choice} late`, async (t) => {
		const { send, idle, pending, answer, restart } = await sessionTest(t, [
			offer("First"),
			"About the first design.",
			offer("Second"),
			"Done.",
		]);
		await send("Design A");
		await idle(1);
		const first = await pending();
		await send("What about the cost of A?");
		await idle(2);
		await restart();
		await answer(first.request, { choice });
		await send("Now design B");
		const view = await idle(3);
		assert.deepEqual((await pending()).input, { title: "Decision", markdown: "Second", version: 1 });
		const summary = view.entries
			.filter((e) => e.kind === "pi.system" && JSON.stringify(e.model).includes("<skiff_work>"))
			.at(-1);
		assert.match(JSON.stringify(summary?.model), /Now design B/);
	});
for (const action of ["continue", "cancel", "supersede"])
	it(`a missed revision reaches an Admin once; ${action} after restart`, async (t) => {
		const { send, idle, pending, answer, restart, editor } = await sessionTest(t, [
			offer("First"),
			"I forgot.",
			"I forgot again.",
			offer("Replacement"),
			"Unexpected turn",
		]);
		await send("Propose A");
		await idle(1);
		const first = await pending();
		await answer(first.request, { choice: "revise", notes: "Support old clients." });
		const view = await idle(3);
		assert.equal(view.entries.filter((e) => e.kind === "pi.user").length, 1);
		const alert = await pending(Stalled.name);
		assert.equal(alert.atLeast, "admin");
		assert.match(JSON.stringify(alert.input), /revision/);
		await assert.rejects(
			(await editor()).root(
				async (ctx) =>
					(await ctx.get(Request, { request: alert.request })).answer!({ answer: { choice: "cancel" } }, ctx),
				context,
			),
		);
		await assert.rejects(answer(alert.request, { choice: "accept" }));
		await restart();
		assert.equal((await pending(Stalled.name)).request, alert.request);
		if (action === "continue") await answer(alert.request, { choice: "continue", notes: "Use the adapter." });
		if (action === "cancel") {
			await answer(alert.request, { choice: "cancel" });
			await send("Another proposal");
		}
		if (action === "supersede") await send("Offer the updated design.");
		const next = await idle(4);
		if (action === "continue")
			assert.equal(
				next.entries.filter(
					(e) => e.kind === "pi.harness.input" && JSON.stringify(e.model).includes("Use the adapter."),
				).length,
				1,
			);
		const revised = await pending(Review.name);
		assert.deepEqual(revised.input, {
			title: "Decision",
			markdown: "Replacement",
			...(action === "cancel" ? { version: 1 } : { version: 2, previous: first.request }),
		});
		await assert.rejects(answer(alert.request, { choice: "cancel" }));
	});

it("waits for an open Roam question rather than reminding or escalating the revision", async (t) => {
	const { send, answer, idle, pending } = await sessionTest(t, [
		offer("First"),
		callAnswer("codemode", { code: 'return await tools.pi__things__workspace__ask({question:"Which client?"});' }),
		"I need the client name.",
		offer("Final"),
		"Unexpected",
	]);
	await send("Design the migration");
	await idle(1);
	const first = await pending();
	await answer(first.request, { choice: "revise" });
	const question = await pending("pi.things.question");
	const view = await idle(3);
	assert.ok(!view.entries.some((e) => e.kind === "pi.user"));
	await answer(question.request, { text: "Android" });
	await idle(4);
	assert.deepEqual((await pending()).input, {
		title: "Decision",
		markdown: "Final",
		version: 2,
		previous: first.request,
	});
});
