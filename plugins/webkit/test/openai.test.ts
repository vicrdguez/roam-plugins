import assert from "node:assert/strict";
import { test } from "node:test";
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai";
import { createModels } from "@earendil-works/pi-roam/v1/worker";
import { collectEvidence } from "../core/evidence.ts";
import { type OpenAIAccess, pickOpenAIModel, searchOpenAI } from "../core/openai.ts";
import { search } from "../core/search.ts";
import { fixture, isFailure, reply, untilAborted } from "./fixtures/http.ts";

function access(fetch: typeof globalThis.fetch): OpenAIAccess {
	const models = createModels();
	models.setProvider(openaiProvider());
	const model = models.getModel("openai", "gpt-5.4");
	assert.ok(model);
	return {
		complete: (context, options) => models.complete(model, context, { ...options, apiKey: "test-key", fetch }),
	};
}

const controls = { numResults: 2, domainFilter: ["example.com", "-spam.example.com"], recencyFilter: "week" } as const;
const request = {
	queries: ["streaming protocol"],
	controls: { ...controls, domainFilter: [...controls.domainFilter] },
	includeContent: false,
};
const answer = "Streaming works. [Docs](https://example.com/docs)";
const call = {
	type: "web_search_call",
	id: "s",
	status: "completed",
	action: {
		type: "search",
		sources: [
			{ url: "file:///etc/passwd" },
			{ url: "https://me@example.com/bad" },
			{ url: "https://spam.example.com/junk" },
			{ url: "https://unrelated.com/" },
			{ url: "https://example.com/guide", title: "Guide" },
			{ url: "https://example.com/docs" },
			{ url: "https://example.com/extra" },
		],
	},
};
const citation = {
	type: "url_citation",
	title: "Docs",
	url: "https://example.com/docs?utm_source=openai",
	start_index: 17,
	end_index: answer.length,
};
const message = {
	type: "message",
	id: "m",
	role: "assistant",
	status: "completed",
	content: [{ type: "output_text", text: answer, annotations: [citation, citation] }],
};
function stream(...events: unknown[]) {
	return new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""), {
		headers: { "content-type": "text/event-stream" },
	});
}
function success(output: unknown[] = [call, message]) {
	return stream(
		...output.flatMap((item, output_index) => [
			{ type: "response.output_item.added", item, output_index },
			{ type: "response.output_item.done", item, output_index },
		]),
		{ type: "response.completed", response: { id: "r", status: "completed", output } },
	);
}

test("model preference is numeric, chooses general-purpose luna first and skips premium and specialist variants", () => {
	const ids = ["gpt-5.10", "gpt-5.9", "gpt-7-mini"];
	assert.equal(pickOpenAIModel([...ids, "gpt-5.6-luna", "gpt-6-luna", "gpt-7-luna-healthcare"]), "gpt-6-luna");
	assert.equal(pickOpenAIModel(ids), "gpt-5.10");
	assert.equal(pickOpenAIModel(["gpt-7-mini", "gpt-6-mini"]), "gpt-7-mini");
	assert.equal(
		pickOpenAIModel(["gpt-7-pro", "gpt-8-ultra", "gpt-oss", "gpt-6-cyber", "gpt-6-luna-healthcare"]),
		undefined,
	);
});
test("auto uses Responses web search; cited answers precede other sources after domain filtering and deduplication", async () => {
	const { scope, requests } = fixture(() => assert.fail());
	let body: Record<string, unknown> | undefined;
	scope.openai = access(async (_, init) => {
		body = JSON.parse(String(init?.body));
		return success();
	});
	const result = await search(request, scope);
	assert.deepEqual(result.queries, [
		{
			index: 0,
			status: "ok",
			value: {
				query: "streaming protocol",
				transport: "openai",
				answer,
				hits: [
					{ title: "Docs", url: "https://example.com/docs", snippet: "Streaming works. Docs", generated: true },
					{ title: "Guide", url: "https://example.com/guide", snippet: "" },
				],
			},
		},
	]);
	assert.deepEqual(requests, []);
	assert.ok(body);
	assert.deepEqual(body.tools, [
		{ type: "web_search", filters: { allowed_domains: ["example.com"], blocked_domains: ["spam.example.com"] } },
	]);
	assert.equal(body.tool_choice, "required");
	assert.equal(body.store, false);
	assert.ok(Array.isArray(body.include) && body.include.includes("web_search_call.action.sources"));
	assert.match(JSON.stringify(body.input), /past week.*streaming protocol/);
});
test("evidence fetches cited sources but never quotes generated snippets or the model answer", async () => {
	const { scope, requests } = fixture(() => reply("Streaming uses TCP.", { "content-type": "text/plain" }));
	scope.openai = access(async () => success());
	const result = await collectEvidence({ ...request, claim: "Streaming" }, scope);
	assert.deepEqual(
		requests.map((req) => req.url),
		["https://example.com/docs", "https://example.com/guide"],
	);
	assert.deepEqual(
		result.passages.map((p) => [p.origin, p.text]),
		[
			["page", "Streaming uses TCP."],
			["page", "Streaming uses TCP."],
		],
	);
});
for (const [status, kind] of [
	[401, "authentication"],
	[403, "authentication"],
	[429, "quota"],
	[500, "network"],
] as const) {
	test(`HTTP ${status} is ${kind}, with the start of what the provider said`, async () => {
		const { scope } = fixture(() => assert.fail());
		scope.openai = access(async () =>
			Response.json({ error: { message: `Your plan is used up. ${"x".repeat(5000)}` } }, { status }),
		);
		await assert.rejects(
			searchOpenAI("query", request.controls, scope),
			(error) => isFailure(kind)(error) && /Your plan is used up/.test(String(error)) && String(error).length < 400,
		);
	});
}
test("response.failed usage limit is quota; a response without a web search is invalid", async () => {
	const { scope } = fixture(() => assert.fail());
	scope.openai = access(async () =>
		stream({
			type: "response.failed",
			response: { status: "failed", error: { code: "usage_limit_reached", message: "Limit reached" } },
		}),
	);
	await assert.rejects(searchOpenAI("query", request.controls, scope), isFailure("quota"));
	scope.openai = access(async () => success([message]));
	await assert.rejects(searchOpenAI("query", request.controls, scope), isFailure("invalid-response"));
});
for (const cancel of [false, true]) {
	test(
		cancel
			? "cancellation interrupts the active provider request"
			: "the deadline interrupts the active provider request",
		async () => {
			const { scope } = fixture(() => assert.fail(), { timeoutMs: cancel ? 2000 : 150 });
			const controller = new AbortController();
			scope.signal = controller.signal;
			let signal: AbortSignal | undefined;
			scope.openai = access(async (_, init) => {
				assert.ok(init?.signal);
				signal = init.signal;
				if (cancel) setImmediate(() => controller.abort());
				return untilAborted(signal);
			});
			await assert.rejects(
				searchOpenAI("query", request.controls, scope),
				isFailure(cancel ? "cancelled" : "timeout"),
			);
			assert.ok(signal?.aborted);
		},
	);
}

test("a domain miss is a successful empty search, not a reason to use Exa", async () => {
	const { scope, requests } = fixture(() => assert.fail());
	scope.openai = access(async () => success());
	const result = await search(
		{ ...request, controls: { numResults: 1, domainFilter: ["not-in-results.test"] } },
		scope,
	);
	assert.deepEqual(result.queries, [
		{ status: "ok", index: 0, value: { query: "streaming protocol", transport: "openai", answer, hits: [] } },
	]);
	assert.deepEqual(requests, []);
});

test("when both searches fail, the failure says why each did", async () => {
	const { scope } = fixture(() => ({ url: "", status: 429, headers: {}, body: new Uint8Array() }));
	scope.settings.provider = "auto";
	scope.openai = access(async () => Response.json({ error: { message: "Your plan is used up." } }, { status: 429 }));
	const { queries } = await search({ ...request, queries: ["query"] }, scope);
	const [outcome] = queries;
	assert.ok(outcome?.status === "failed");
	assert.equal(outcome.failure.kind, "quota");
	assert.match(outcome.failure.message, /Exa's free search.*Your plan is used up/s);
});
