// Exercise the request bridge in both directions with a real Roam server, session worker and a scripted model.
import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type JsonValue,
	type PiRoamPrincipal,
	Request,
	type RequestId,
	RequestInbox,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import type { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	person as addPerson,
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

export async function sessionTest(
	t: TestContext,
	script: readonly string[] | ((worker: ProviderId) => readonly string[]),
	peerScript?: readonly string[],
) {
	const plugin = await fixture(t);
	let server = await testServer({ plugins: [plugin, TEST_MODEL_PROVIDER] }, context);
	t.after(() => server.close(context));
	const person = await owner(server, context);
	const by = { kind: "person", person: person.person } as const;
	const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
	const { project, setting } = await server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const { workspace } = await makeWorkspace(
			things,
			Project,
			{ workspace: pi, name: "Test project", input: { folder: ids.folder(plugin) }, by },
			ctx,
		);
		const { thing } = await makeThing(things, Skiff, { workspace, name: "Skiff", input: { enabled: true }, by }, ctx);
		return { project: workspace, setting: { workspace, thing } };
	}, context);
	const steps =
		typeof script === "function"
			? script(
					await testModelProvider(
						server,
						{ workspace: pi, by: person, name: "Peer", script: peerScript ?? [] },
						context,
					),
				)
			: script;
	const provider = await testModelProvider(
		server,
		{
			workspace: pi,
			by: person,
			script: steps,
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
	async function idle(answers: number, errors: RegExp[] = []) {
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
			const failed = view.entries.flatMap((e) => e.model?.filter((m) => m.role === "toolResult" && m.isError) ?? []);
			assert.equal(failed.length, errors.length, JSON.stringify(failed));
			for (const [i, expected] of errors.entries()) assert.match(JSON.stringify(failed[i]), expected);
			assert.equal(view.entries.filter((e) => e.kind === "pi.assistant").length, answers);
			return view;
		});
	}
	async function pending(type: string = Review.name, expected = 1) {
		return client(async (ctx) => {
			const inbox = await ctx.get(RequestInbox, {});
			const watching = await inbox.revision.watch(ctx);
			try {
				for (;;) {
					const revision = inbox.revision.value;
					const { rows } = await inbox.actionablePage({ limit: 10 }, ctx);
					if (rows.length >= expected) {
						assert.equal(rows.length, expected);
						const row = rows.find((item) => item.type === type);
						assert.ok(row, `Missing ${type} in ${rows.map((item) => item.type).join(", ")}`);
						return row;
					}
					await until(inbox.revision, (next) => next !== revision, within("the review", ctx));
				}
			} finally {
				await watching.stop();
			}
		});
	}

	async function answer(request: RequestId, answer: JsonValue) {
		return client(async (ctx) => (await ctx.get(Request, { request })).answer!({ answer }, ctx));
	}
	async function restart() {
		server = await server.restart(context);
	}
	const count = () => client(async (ctx) => (await ctx.get(RequestInbox, {})).count({}, ctx));
	return {
		session,
		project,
		setting,
		provider,
		client,
		send,
		idle,
		answer,
		restart,
		pending,
		count,
		editor: () => server.client(editor, context),
	};
}
export async function agentOf(session: SessionId, ctx: Ctx<PiRoamPrincipal>) {
	const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the session's agent", ctx))).rows;
	return ctx.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, row!)! });
}
async function main(session: SessionId, ctx: Ctx<PiRoamPrincipal>) {
	const agent = await agentOf(session, ctx);
	const conversation = (await until(agent.main, (key) => key !== null, within("main conversation", ctx)))!;
	return ctx.get(AgentConversation, { session, conversation });
}
