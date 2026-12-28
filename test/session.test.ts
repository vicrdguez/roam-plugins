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

it("keeps design-only reviews across restart, resumes only for revision and starts the next objective at v1", async (t) => {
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
	assert.deepEqual(first.input, { title: "Decision", markdown: "# A", onAccept: "finish", version: 1 });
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
	assert.deepEqual(second.input, {
		title: "Decision",
		markdown: "# B",
		onAccept: "finish",
		version: 2,
		previous: first.request,
	});
	await client(async (ctx) => {
		const review = await ctx.get(Request, { request: second.request });
		await review.answer!({ answer: { choice: "accept" } }, ctx);
	});
	await send("A different proposal.");
	await idle(6);
	const third = await pending();
	assert.deepEqual(third.input, { title: "Decision", markdown: "# New", onAccept: "finish", version: 1 });
	await client(async (ctx) => {
		const review = await ctx.get(Request, { request: third.request });
		await review.answer!({ answer: { choice: "cancel" } }, ctx);
	});
	await send("One more proposal.");
	await idle(7);
	const fourth = await pending();
	assert.deepEqual(fourth.input, { title: "Decision", markdown: "# Pending", onAccept: "finish", version: 1 });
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
		onAccept: "finish",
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
		assert.deepEqual((await pending()).input, {
			title: "Decision",
			markdown: "Second",
			onAccept: "finish",
			version: 1,
		});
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
			onAccept: "finish",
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
		onAccept: "finish",
		markdown: "Final",
		version: 2,
		previous: first.request,
	});
});

const plan = (markdown: string) => callAnswer("skiff_deliver", { title: "Plan", markdown, onAccept: "build" });

it("builds the exact revised plan once after restart, with tools and the original objective, then finishes", async (t) => {
	const approved = "# Server only\n\nKeep the existing client.";
	const { send, idle, pending, answer, restart, editor } = await sessionTest(t, [
		plan("First plan"),
		plan(approved),
		callAnswer("codemode", { code: 'return "ran implementation tool";' }),
		callAnswer("skiff_deliver", { title: "Result", markdown: "Verified", onAccept: "finish" }),
		offer("Next"),
		"Unexpected turn",
	]);
	await send("Design and build a server after review.");
	await idle(1);
	const first = await pending();
	await answer(first.request, { choice: "revise", notes: "Don't change the client." });
	await idle(2);
	const second = await pending();
	assert.deepEqual(second.input, {
		title: "Plan",
		markdown: approved,
		onAccept: "build",
		version: 2,
		previous: first.request,
	});
	await assert.rejects(answer(first.request, { choice: "build" }));
	await assert.rejects(answer(second.request, { choice: "accept" }));
	await assert.rejects(answer(second.request, { choice: "build", notes: "Change the client too" }));
	await assert.rejects(
		(await editor()).root(
			async (ctx) =>
				(await ctx.get(Request, { request: second.request })).answer!({ answer: { choice: "build" } }, ctx),
			context,
		),
	);
	await restart();
	await answer(second.request, { choice: "build" });
	await assert.rejects(answer(second.request, { choice: "build" }));
	const view = await idle(4);
	const resumes = view.entries.filter(
		(e) => e.kind === "pi.harness.input" && JSON.stringify(e.model).includes("# Server only"),
	);
	assert.equal(resumes.length, 1);
	assert.ok(JSON.stringify(resumes[0]?.model).includes(JSON.stringify(approved).slice(1, -1)));
	assert.ok(
		view.entries.some((e) =>
			e.model?.some((m) => m.role === "toolResult" && JSON.stringify(m.content).includes("ran implementation tool")),
		),
	);
	const summary = view.entries
		.filter((e) => e.kind === "pi.system" && JSON.stringify(e.model).includes("<skiff_work>"))
		.at(-1);
	assert.match(JSON.stringify(summary?.model), /Design and build a server after review/);
	assert.doesNotMatch(JSON.stringify(summary?.model), /revision is owed/);
	const result = await pending();
	assert.deepEqual(result.input, {
		title: "Result",
		markdown: "Verified",
		onAccept: "finish",
		version: 3,
		previous: second.request,
	});
	await assert.rejects(answer(result.request, { choice: "build" }));
	await answer(result.request, { choice: "accept" });
	await send("Start a new objective");
	await idle(5);
	assert.deepEqual((await pending()).input, { title: "Decision", markdown: "Next", onAccept: "finish", version: 1 });
});

it("does not let an earlier optional question silence a later missed revision", async (t) => {
	const { pending, send, idle, answer, restart } = await sessionTest(t, [
		callAnswer("codemode", {
			code: 'return await tools.pi__things__workspace__ask({question:"Optional UI work?"});',
		}),
		offer("Server only"),
		"I forgot.",
		"I forgot again.",
	]);
	await send("Design the server change");
	await idle(2);
	const first = await pending(Review.name, 2);
	const question = await pending("pi.things.question", 2);
	await restart();
	await answer(first.request, { choice: "revise" });
	const view = await idle(4);
	assert.equal(view.entries.filter((e) => e.kind === "pi.user").length, 1);
	assert.match(JSON.stringify((await pending(Stalled.name, 2)).input), /revision/);
	assert.equal((await pending("pi.things.question", 2)).request, question.request);
});
