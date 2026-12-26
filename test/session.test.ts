// Exercise the request bridge in both directions with a real Roam server, session worker and a scripted model.
import assert from "node:assert/strict";
import { it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type PiRoamPrincipal,
	Request,
	RequestInbox,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	person as addPerson,
	callAnswer,
	ids,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { Review, Skiff } from "../contract.ts";
import { fixture } from "./plugin.ts";

const consult = callAnswer("codemode", {
	code: `return await tools.pi__subagents__tools__spawn({name:"peer",task:"Assess the choices.",once:true});`,
});
const offer = (markdown: string) => callAnswer("skiff_deliver", { title: "Decision", markdown });

it("keeps the exact offer across restart, resumes only for revision and starts the next objective at v1", async (t) => {
	const plugin = await fixture(t);
	let server = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
	t.after(() => server.close(context));
	const person = await owner(server, context);
	const by = { kind: "person", person: person.person } as const;
	const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const project = await server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const { workspace } = await makeWorkspace(
			things,
			Project,
			{ workspace: pi, name: "Test project", input: { folder: ids.folder(plugin) }, by },
			ctx,
		);
		await makeThing(things, Skiff, { workspace, name: "Skiff", input: { enabled: true }, by }, ctx);
		return workspace;
	}, context);
	const provider = await testModelProvider(
		server,
		{
			workspace: pi,
			by: person,
			script: [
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
			],
		},
		context,
	);
	const session = await server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
		const { workspace } = await makeWorkspace(
			things,
			SessionWorkspace,
			{ workspace: project, name: "Review test", input: { model }, by },
			ctx,
		);

		return sessionOf(workspace);
	}, context);
	const editor = await addPerson(server, { name: "Editor", in: [session], role: "editor" }, context);
	async function client<T>(use: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>) {
		return (await server.client(person, context)).root(use, context);
	}
	async function send(text: string) {
		return client(async (ctx) => {
			const feed = await main(session, ctx);
			await withTicks(feed, "send")!.submit({ parts: [text], whenBusy: "steer", requestId: uuidv7() }, ctx);
		});
	}
	async function idle(answers: number, refused = false) {
		return client(async (ctx) => {
			const feed = withTicks(await main(session, ctx), "read")!;
			const view = (await until(
				feed.view,
				(value) => {
					const view = value as ConversationView | null;
					return (
						!!view &&
						!view.docs["pi.live"]?.run &&
						view.entries.filter((e) => e.kind === "pi.assistant").length >= answers
					);
				},
				within(`answer ${answers}`, ctx),
			)) as ConversationView;
			const errors = view.entries.flatMap((e) => e.model?.filter((m) => m.role === "toolResult" && m.isError) ?? []);
			if (refused) {
				assert.equal(errors.length, 1);
				assert.match(JSON.stringify(errors), /under review/);
			} else assert.deepEqual(errors, []);
			assert.equal(view.entries.filter((e) => e.kind === "pi.assistant").length, answers);
			return view;
		});
	}
	async function pending() {
		return client(async (ctx) => {
			const inbox = await ctx.get(RequestInbox, {});
			const watching = await inbox.revision.watch(ctx);
			try {
				for (;;) {
					const revision = inbox.revision.value;
					const { rows } = await inbox.actionablePage({ limit: 10 }, ctx);
					if (rows[0]) {
						assert.equal(rows.length, 1);
						assert.equal(rows[0].type, Review.name);
						return rows[0];
					}
					await until(inbox.revision, (next) => next !== revision, within("the review", ctx));
				}
			} finally {
				await watching.stop();
			}
		});
	}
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
	const other = await server.client(editor, context);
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
	server = await server.restart(context);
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
	await idle(9, true);
	assert.equal((await pending()).request, restored.request);
});

async function main(session: SessionId, ctx: Ctx<PiRoamPrincipal>) {
	const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the session's agent", ctx))).rows;
	const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
	const conversation = (await until(agent.main, (key) => key !== null, within("main conversation", ctx)))!;
	return ctx.get(AgentConversation, { session, conversation });
}
