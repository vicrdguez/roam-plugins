// The plugin as installed, in a real session: Roam's own build of it, a real OpenAI provider thing signed in with a key,
// and real sockets. Only the far ends are stand-ins: api.openai.com (fetch) and the web (a local server that every
// connection is led to, since the plugin rightly refuses to connect to this machine).
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import net, { type AddressInfo } from "node:net";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, it, mock, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type IdOf,
	type PiRoamPrincipal,
	type ThingId,
	until,
	Workspace,
} from "@earendil-works/pi-roam/v1";
import { CredentialSignIn } from "@earendil-works/pi-roam/v1/auth";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { builtInKindOf, type ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	builtInPlugin,
	ids,
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { type HeldThing, HeldThings, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { type Provider, Web } from "../contract.ts";
import { makePdf } from "./fixtures/pdf.ts";
import { installed } from "./plugin.ts";

const OPENAI_KIND = fileURLToPath(new URL("./openai-kind", import.meta.url));
const KEY = "sk-test-not-a-real-key";
// A public address, never reached.
const SITE = "http://93.184.216.34";
const ARTICLE = `<html><head><title>Rivers</title></head><body><nav>Menu</nav><article><h1>Rivers</h1>${"<p>The Danube flows through ten countries, more than any other river in the world, and ends in the Black Sea.</p>".repeat(12)}</article></body></html>`;

let plugin: Awaited<ReturnType<typeof installed>>;
let site: Server;
let server: TestServer;
let h: TestHarness;
before(async () => {
	plugin = await installed();
	site = createServer((request, response) => {
		if (request.url === "/paper.pdf") {
			response.setHeader("content-type", "application/pdf").end(makePdf(["The Danube is long."]));
		} else response.setHeader("content-type", "text/html").end(ARTICLE);
	});
	await new Promise<void>((listening) => site.listen(0, "127.0.0.1", listening));
	const { port } = site.address() as AddressInfo;
	const connect = net.connect;
	mock.method(net, "connect", ((options: net.TcpNetConnectOpts, ...rest: never[]) =>
		options.host === "93.184.216.34"
			? connect({ ...options, host: "127.0.0.1", port, lookup: undefined } as net.TcpNetConnectOpts, ...rest)
			: connect(options, ...rest)) as typeof net.connect);
});
after(async () => {
	mock.restoreAll();
	site.close();
	await plugin.remove();
});
beforeEach(async () => {
	server = await testServer({ plugins: [plugin.path, OPENAI_KIND, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(server, { plugins: [plugin.path, OPENAI_KIND] }, context);
});
afterEach(async () => {
	try {
		await h.close(context);
	} finally {
		await server.close(context);
	}
});

/** The parts of the tools' answers the cases read. */
type Answer = {
	responseId: string;
	text: string;
	pages: { text: string }[];
	problems: { url: string; error: string }[];
	queries: { provider: string; answer: string; error?: string; hits: { url: string; generated?: boolean }[] }[];
};

/** What a script gets that runs `code`: its text, and its value when that is an object. */
async function script(code: string): Promise<{ text: string; value: Answer | undefined }> {
	h.respond([
		fauxAssistantMessage(
			[
				fauxToolCall("codemode", {
					code: `const web = (name, args) => tools["vicrdguez__webkit__web__" + name](args);\n${code}`,
				}),
			],
			{
				stopReason: "toolUse",
			},
		),
		fauxAssistantMessage("Done."),
	]);
	assert.equal((await h.ask("Go.", context)).status, "done");
	const { text } = h.results().at(-1)!;
	let value: Answer | undefined;
	try {
		value = JSON.parse(text.slice(text.search(/[[{]/)));
	} catch {}
	return { text, value };
}

/** An OpenAI provider above the session, signed in with a key as a person does it. */
async function signIn(): Promise<ThingId> {
	const person = await owner(server, context);
	const attempt = await server.host.root(
		async (ctx) => {
			const signing = await ctx.get(CredentialSignIn, {});
			const flow = signing.flows.value.find(({ flow }) => flow === "pi.providers.openai")!.flow;
			const id = await signing.start({ flow, method: "api_key" }, ctx);
			const asked = await until(
				signing.attempt,
				(now) => now?.attempt === id && now.status === "working" && now.prompt !== null,
				ctx,
			);
			assert.ok(asked?.status === "working" && asked.prompt);
			await signing.answer({ prompt: asked.prompt.prompt, value: KEY }, ctx);
			await until(signing.attempt, (now) => now?.attempt === id && now.status === "done", ctx);
			return id;
		},
		context,
		{ principal: person },
	);
	const thing = await server.host.root(
		async (ctx) => {
			const here = await ctx.get(Workspace, { workspace: h.workspace });
			return (
				await here.makeThing!({ kind: builtInKindOf("openai")!.name, name: "OpenAI", input: { attempt } }, ctx)
			).thing;
		},
		context,
		{ principal: person },
	);
	await h.held(thing, ({ granted }) => granted.has("use"), context);
	return thing;
}

/** A nearer setting than the one Pi seeds. */
async function setting(provider: Provider): Promise<IdOf<typeof Web>> {
	const { person } = await owner(server, context);
	const { thing } = await server.host.root(
		async (ctx) =>
			makeThing(
				await ctx.get(Things, {}),
				Web,
				{ workspace: h.workspace, name: "Web", input: { provider }, by: { kind: "person", person } },
				ctx,
			),
		context,
	);
	await h.held(thing, ({ granted }) => granted.has("use"), context);
	return thing;
}

/** OpenAI's answer to a search, citing one source. */
function answered(text = "The Danube passes ten countries."): Response {
	const found = {
		type: "web_search_call",
		id: "s",
		status: "completed",
		action: { type: "search", query: "q", sources: [] },
	};
	const annotations = [
		{
			type: "url_citation",
			url: "https://example.org/danube",
			title: "Danube",
			start_index: 0,
			end_index: text.length,
		},
	];
	const message = {
		type: "message",
		id: "m",
		role: "assistant",
		status: "completed",
		content: [{ type: "output_text", text, annotations }],
	};
	return new Response(
		[
			{ type: "response.created", response: { id: "r" } },
			{ type: "response.output_item.added", output_index: 0, item: found },
			{ type: "response.output_item.done", output_index: 0, item: found },
			{ type: "response.output_item.added", output_index: 1, item: { ...message, content: [] } },
			{ type: "response.output_item.done", output_index: 1, item: message },
			{
				type: "response.completed",
				response: {
					id: "r",
					status: "completed",
					output: [found, message],
					usage: { input_tokens: 7, output_tokens: 3, total_tokens: 10 },
				},
			},
		]
			.map((event) => `data: ${JSON.stringify(event)}\n\n`)
			.join(""),
		{ headers: { "content-type": "text/event-stream" } },
	);
}

/** Stands in for api.openai.com: `answer` gets how many requests came before. Answers the requests it got. */
function openai(t: TestContext, answer: (before: number) => Response | Promise<Response>) {
	const requests: { url: string; key: string | null; body: { model: string; tools: { type: string }[] } }[] = [];
	const real = globalThis.fetch;
	t.mock.method(globalThis, "fetch", (async (input, init) => {
		const request = new Request(input as RequestInfo, init);
		if (new URL(request.url).host !== "api.openai.com") return real(input, init);
		const key = request.headers.get("authorization");
		requests.push({ url: request.url, key, body: JSON.parse(await request.text()) });
		return answer(requests.length - 1);
	}) as typeof fetch);
	return requests;
}

it("searches with the OpenAI login though the session's own model is another provider's, and never shows its key", async (t) => {
	const requests = openai(t, (before) =>
		before === 0
			? answered()
			: Response.json({ error: { message: `Bad key ${KEY}`, code: "invalid_api_key" } }, { status: 401 }),
	);
	await signIn();
	// Automatic never spends an API key, not even when an agent asks for OpenAI.
	const automatic = await script('return web("search", { queries: ["longest river"], provider: "openai" });');
	assert.match(automatic.text, /config: /);
	assert.equal(requests.length, 0);
	await setting("openai");
	const { value, text } = await script('return web("search", { queries: ["countries on the Danube"] });');
	const found = value?.queries?.[0];
	assert.ok(found?.provider === "openai", text);
	assert.match(found.answer, /ten countries/);
	assert.equal(found.hits[0]?.url, "https://example.org/danube");
	assert.equal(found.hits[0]?.generated, true);
	assert.equal(new URL(requests[0]!.url).pathname, "/v1/responses");
	assert.equal(requests[0]!.key, `Bearer ${KEY}`);
	assert.deepEqual(
		requests[0]!.body.tools.map(({ type }) => type),
		["web_search"],
	);
	const refused = await script('return web("search", { queries: ["again"] });');
	assert.match(refused.text, /authentication: /);
	assert.doesNotMatch(refused.text, new RegExp(KEY));
	assert.deepEqual(h.errors, []);
});

it("never hands on its key, even when OpenAI's answer repeats it", async (t) => {
	openai(t, () => answered(`Your key is ${KEY}.`));
	await signIn();
	await setting("openai");
	const { value, text } = await script('return web("search", { queries: ["x"] });');
	assert.match(text, /Your key is/);
	assert.doesNotMatch(text, new RegExp(KEY));
	const stored = await script(`return web("read", { responseId: "${value?.responseId}", query: 0 });`);
	assert.match(stored.text, /Your key is/);
	assert.doesNotMatch(stored.text, new RegExp(KEY));
});

it("stops spending an API key within a batch once a person turns OpenAI off", async (t) => {
	await signIn();
	const web = await setting("openai");
	const person = await owner(server, context);
	const switched = Promise.withResolvers<void>();
	const requests = openai(t, async (before) => {
		if (before === 0) {
			await server.host.root(
				async (ctx) =>
					(await ctx.get(Web.contract, { workspace: h.workspace, thing: web })).setProvider!(
						{ provider: "auto" },
						ctx,
					),
				context,
				{ principal: person },
			);
			await h.held(
				web,
				({ ref }) => (ref as unknown as HeldThing<typeof Web>["ref"]).provider?.value === "auto",
				context,
			);
			switched.resolve();
		}
		await switched.promise;
		return answered();
	});
	const { value, text } = await script('return web("search", { queries: ["a", "b", "c", "d", "e", "f"] });');
	// Three run side by side. The rest hadn't been sent.
	assert.ok(requests.length <= 3, `${requests.length} requests`);
	assert.match(value?.queries[5]?.error ?? text, /config: /);
});

/**
 * A session with Roam's own provider code and real model choices, whose OpenAI login has a changed context window, as
 * `plugin` is installed there. Answers the login and the requests OpenAI gets.
 */
async function configuredLogin(t: TestContext, plugin: string) {
	// Roam's own provider code, which sends a configured provider's requests, and the session's real model choices.
	await h.close(context);
	await server.close(context);
	server = await testServer({ plugins: [plugin, OPENAI_KIND, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(
		server,
		{ plugins: [plugin, builtInPlugin("providers"), builtInPlugin("mentions")], settings: "agent thing" },
		context,
	);
	const requests = openai(t, () => answered());
	const login = await signIn();
	await setting("openai");
	const person = await owner(server, context);
	const as = (change: (ctx: Ctx<PiRoamPrincipal>) => Promise<unknown>) =>
		server.host.root(change, context, { principal: person });
	const OpenAI = builtInKindOf("openai")!;
	await as(async (ctx) => {
		const provider = await ctx.get(OpenAI.contract, { workspace: h.workspace, thing: login as IdOf<typeof OpenAI> });
		await provider.setOverride!({ model: ids.model("gpt-5.4"), patch: { contextWindow: 200_000 } }, ctx);
	});
	return { login, requests };
}
const danube = 'return web("search", { queries: ["countries on the Danube"] });';

it("searches with a small model through a login with a configuration, in a session that never used it", async (t) => {
	const { requests } = await configuredLogin(t, plugin.path);
	const { value, text } = await script(danube);
	assert.equal(value?.queries[0]?.provider, "openai", text);
	assert.match(requests[0]?.body.model ?? "", /-luna$/);
	assert.equal(requests[0]?.key, `Bearer ${KEY}`);
	assert.deepEqual(h.errors, []);
});

it("still searches with a model the session has used once a Roam update takes the internal lookup away", async (t) => {
	// The plugin built against a name this Roam doesn't serve, as after such an update.
	const updated = await installed();
	t.after(() => updated.remove());
	const file = join(updated.path, "roam-internal.ts");
	const source = await readFile(file, "utf8");
	assert.ok(source.includes('"worker-definitions"'));
	await writeFile(file, source.replace('"worker-definitions"', '"worker-definitions-moved"'));
	const { login, requests } = await configuredLogin(t, updated.path);
	const before = await script(danube);
	assert.match(before.text, /config: .*model this session has used/);
	assert.equal(requests.length, 0);
	// The session moves to one of its models and back to its own.
	const settings = await h.host.registry(SessionSettings, context);
	const own = settings.value?.known === true ? settings.value.model : null;
	const holding = await h.host.registry(HeldThings, context);
	const use = async (model: ModelChoice | null) => {
		await holding.value!.agent.setModel!({ model }, context);
		await until(settings, (now) => now?.known === true && now.model?.model === model?.model, context);
	};
	await use({ provider: login as ThingId as ProviderId, model: ids.model("gpt-5.4"), thinking: "off" });
	await use(own);
	const { value, text } = await script(danube);
	assert.equal(value?.queries[0]?.provider, "openai", text);
	assert.equal(requests[0]?.key, `Bearer ${KEY}`);
	assert.deepEqual(
		requests[0]?.body.tools.map(({ type }) => type),
		["web_search"],
	);
	assert.deepEqual(h.errors, []);
});

it("keeps a call from overriding a fixed setting", async () => {
	await setting("exa");
	const { text } = await script('return web("search", { queries: ["x"], provider: "openai" });');
	assert.match(text, /config: /);
});

it("refuses a search in a stored page that names nothing to find", async () => {
	const { value } = await script(`return web("fetch", { urls: ["${SITE}/rivers"] });`);
	const read = (args: string) => script(`return web("read", { responseId: "${value?.responseId}", ${args} });`);
	assert.match((await read('match: "exact"')).text, /config: /);
	assert.match((await read('find: [" "]')).text, /Script failed/);
});
