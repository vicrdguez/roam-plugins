import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import {
	type HttpRequest,
	type HttpResponse,
	type RequestScope,
	type SearchRequest,
	type SearchResult,
	type Settings,
	WebkitError,
} from "../core/domain.ts";
import { search } from "../core/search.ts";
import * as packages from "../packages.js";

const defaults: Settings = {
	provider: "auto",
	timeoutMs: 1000,
	maxResponseBytes: 100000,
	exaRetryMs: [],
};
const request: SearchRequest = {
	queries: ["tau durability"],
	controls: { numResults: 5, domainFilter: [] },
	includeContent: false,
};
function response(body: unknown, status = 200, headers: Record<string, string> = {}): HttpResponse {
	return {
		url: "https://provider.example/search",
		status,
		headers,
		body: new TextEncoder().encode(typeof body === "string" ? body : JSON.stringify(body)),
	};
}
function mcp(body: unknown) {
	return {
		jsonrpc: "2.0",
		id: 1,
		result: { content: [{ type: "text", text: JSON.stringify(body) }] },
	};
}
function fixture(
	handler: (req: HttpRequest, signal: AbortSignal) => HttpResponse | Promise<HttpResponse>,
	settings: Partial<Settings> = {},
): RequestScope {
	return {
		packages,
		settings: { ...defaults, ...settings },
		signal: new AbortController().signal,
		now: () => Date.parse("2026-04-20T12:00:00Z"),
		endpoints: {
			exaMcp: "https://mcp.exa.ai/mcp",
			github: "https://api.github.com",
		},
		http: { request: async (req, signal) => handler(req, signal) },
	};
}
function successful(result: SearchResult, index = 0) {
	const item = result.queries[index];
	assert.ok(item);
	assert.equal(item.status, "ok");
	if (item.status !== "ok") throw new Error("Expected success");
	return item.value;
}
function failed(result: SearchResult, kind: string, index = 0) {
	const item = result.queries[index];
	assert.ok(item);
	assert.equal(item.status, "failed");
	if (item.status !== "failed") throw new Error("Expected failure");
	assert.equal(item.failure.kind, kind);
	return item.failure;
}

test("keyless advanced MCP maps structured controls, publication metadata and local domain filtering", async () => {
	const scope = fixture((req) => {
		assert.equal(new URL(req.url).searchParams.get("tools"), "web_search_advanced_exa");
		assert.equal(req.method, "POST");
		assert.match(req.headers?.Accept ?? req.headers?.accept ?? "", /text\/event-stream/);
		const body = JSON.parse(req.body!);
		assert.equal(body.method, "tools/call");
		assert.equal(body.params.name, "web_search_advanced_exa");
		assert.deepEqual(body.params.arguments, {
			query: "tau durability",
			type: "auto",
			numResults: 2,
			includeDomains: ["example.org"],
			excludeDomains: ["bad.example.org"],
			startPublishedDate: "2026-04-13T12:00:00.000Z",
			enableHighlights: true,
			textMaxCharacters: 3000,
		});
		return response(
			mcp({
				results: [
					{ url: "https://bad.example.org/no", title: "Excluded" },
					{ url: "https://example.org.evil.test/no", title: "Wrong host" },
					{
						url: "https://sub.example.org/paper",
						title: "Paper",
						highlights: ["Useful", "evidence"],
						entities: [
							{
								type: "publication",
								properties: {
									date: "2026-04-18",
									authors: [{ name: "A" }, { name: "B" }, { name: "C" }, { name: "D" }],
									citationCount: 7,
									doi: "10.123/example",
								},
							},
						],
					},
				],
			}),
		);
	});
	const result = await search(
		{
			...request,
			controls: {
				numResults: 2,
				domainFilter: [" https://EXAMPLE.org/path ", "example.org", " -bad.example.org "],
				recencyFilter: "week",
			},
		},
		scope,
	);
	assert.deepEqual(successful(result), {
		query: "tau durability",
		transport: "exa",
		hits: [
			{
				url: "https://sub.example.org/paper",
				title: "Paper",
				snippet: "Useful evidence",
				publishedDate: "2026-04-18",
				author: "A, B, C et al.",
				citationCount: 7,
				doi: "10.123/example",
			},
		],
	});
	assert.deepEqual(result.documents, []);
	assert.deepEqual(result.fetchFailures, []);
});

test("MCP accepts JSON and multiline SSE with notifications", async () => {
	const envelope = mcp({
		results: [
			{
				url: "https://example.org",
				text: "  source text  ",
				author: "Ada",
				publishedDate: "2026-01-01",
			},
		],
	});
	for (const body of [
		envelope,
		`: keepalive\r\n\r\nevent: message\r\ndata: {"jsonrpc":"2.0","method":"notifications/progress"}\r\n\r\nevent: message\r\ndata: ${JSON.stringify(envelope, null, 2).split("\n").join("\r\ndata: ")}\r\n\r\ndata: [DONE]\r\n\r\n`,
	]) {
		const result = await search(
			request,
			fixture(() => response(body)),
		);
		assert.deepEqual(successful(result).hits, [
			{
				url: "https://example.org",
				title: "example.org",
				snippet: "source text",
				author: "Ada",
				publishedDate: "2026-01-01",
			},
		]);
	}
});

test("count normalization retains upstream bounds and default", async () => {
	for (const [input, expected] of [
		[0, 1],
		[-2, 1],
		[NaN, 5],
		[Infinity, 5],
		[3.8, 3],
		[21, 20],
	] as const) {
		const result = await search(
			{ ...request, controls: { ...request.controls, numResults: input } },
			fixture((req) => {
				assert.equal(JSON.parse(req.body!).params.arguments.numResults, expected);
				return response(mcp({ results: [] }));
			}),
		);
		assert.deepEqual(successful(result).hits, []);
	}
});

test("MCP HTTP200 quota metadata, tool errors and JSON-RPC errors are classified without body leaks", async () => {
	for (const [payload, kind] of [
		[
			{
				result: {
					_meta: { "ai.exa/rateLimited": true },
					content: [{ type: "text", text: "sk-secret" }],
				},
			},
			"quota",
		],
		[
			{
				result: {
					isError: true,
					content: [{ type: "text", text: "Rate limit exceeded sk-secret" }],
				},
			},
			"quota",
		],
		[{ error: { code: 429, message: "sk-secret" } }, "quota"],
		[{ error: { code: -32601, message: "unknown tool sk-secret" } }, "unsupported"],
		[{ error: { code: -32602, message: "invalid params sk-secret" } }, "config"],
		[
			{
				result: {
					isError: true,
					content: [{ type: "text", text: "Unauthorized sk-secret" }],
				},
			},
			"authentication",
		],
		[{ error: { code: -32000, message: "sk-secret" } }, "invalid-response"],
	] as const) {
		let calls = 0;
		const result = await search(
			request,
			fixture(() => {
				calls++;
				return response(payload);
			}),
		);
		failed(result, kind);
		assert.equal(calls, 1);
		assert.doesNotMatch(JSON.stringify(result), /sk-secret/);
	}
});

test("HTTP errors discard provider bodies and retain retry-after", async () => {
	const result = await search(
		request,
		fixture(() => response("secret sk-secret sk%2Dsecret", 429, { "retry-after": "2" })),
	);
	assert.equal(failed(result, "quota").retryAfterMs, 2000);
	assert.doesNotMatch(JSON.stringify(result), /sk-secret|sk%2Dsecret/);
});

test("malformed result fields fail rather than silently becoming empty success", async () => {
	const bad = [
		null,
		{},
		{ results: null },
		{ results: {} },
		{ results: [null] },
		{ results: [{}] },
		{ results: [{ url: "not a URL" }] },
		{ results: [{ url: "https://example.org", title: 42 }] },
		{ results: [{ url: "https://example.org", author: {} }] },
		{ results: [{ url: "https://example.org", text: false }] },
		{ results: [{ url: "https://example.org", highlights: [42] }] },
		{
			results: [
				{
					url: "https://example.org",
					entities: [{ type: "publication", properties: { citationCount: "7" } }],
				},
			],
		},
	];
	for (const payload of bad) {
		failed(
			await search(
				request,
				fixture(() => response(mcp(payload))),
			),
			"invalid-response",
		);
	}
	for (const body of [
		"",
		"nonsense",
		{ result: {} },
		{ result: { content: [] } },
		{
			result: {
				content: [{ type: "text", text: "Title: prose\nURL: https://example.org" }],
			},
		},
	])
		failed(
			await search(
				request,
				fixture(() => response(body)),
			),
			"invalid-response",
		);
});

test("malformed MCP metadata and content blocks are invalid responses", async () => {
	for (const result of [
		{
			_meta: { "ai.exa/rateLimited": "true" },
			content: [{ type: "text", text: '{"results":[]}' }],
		},
		{ content: [{ type: "text", text: '{"results":[]}' }, { type: 42 }] },
	])
		failed(
			await search(
				request,
				fixture(() => response({ result })),
			),
			"invalid-response",
		);
});

test("year-only publication metadata retains zero citations and ignores other entity types", async () => {
	const result = await search(
		request,
		fixture(() =>
			response(
				mcp({
					results: [
						{
							url: "https://example.org/paper",
							author: "N/A",
							publishedDate: "N/A",
							entities: [
								{
									type: "publication",
									properties: { year: 1974, citationCount: 0 },
								},
							],
						},
						{
							url: "https://example.org/company",
							entities: [{ type: "company", properties: { citationCount: 99 } }],
						},
					],
				}),
			),
		),
	);
	assert.deepEqual(successful(result).hits, [
		{
			url: "https://example.org/paper",
			title: "example.org",
			snippet: "",
			publishedDate: "1974",
			citationCount: 0,
		},
		{ url: "https://example.org/company", title: "example.org", snippet: "" },
	]);
});

test("query batches preserve indexes and partial outcomes with concurrency three", async () => {
	let active = 0;
	let maxActive = 0;
	const release: (() => void)[] = [];
	let signalStarted!: () => void;
	const started = new Promise<void>((resolve) => {
		signalStarted = resolve;
	});
	const queries = Array.from({ length: 8 }, (_, i) => `query ${i}`);
	const pending = search(
		{ ...request, queries },
		fixture(async (req) => {
			const query = JSON.parse(req.body!).params.arguments.query;
			active++;
			maxActive = Math.max(maxActive, active);
			if (query < "query 3")
				await new Promise<void>((resolve) => {
					release.push(resolve);
					if (release.length === 3) signalStarted();
				});
			active--;
			return query === "query 4"
				? response("bad")
				: response(
						mcp({
							results: [{ url: `https://example.org/${query.slice(-1)}` }],
						}),
					);
		}),
	);
	await started;
	assert.equal(active, 3);
	for (const resolve of release.reverse()) resolve();
	const result = await pending;
	assert.equal(maxActive, 3);
	assert.deepEqual(
		result.queries.map((item) => item.index),
		[0, 1, 2, 3, 4, 5, 6, 7],
	);
	assert.equal(successful(result, 7).query, "query 7");
	failed(result, "invalid-response", 4);
});

test("empty, oversized, and blank query batches reject before network activity", async () => {
	for (const queries of [[], Array.from({ length: 9 }, () => "q"), [" "]]) {
		let calls = 0;
		await assert.rejects(
			search(
				{ ...request, queries },
				fixture(() => {
					calls++;
					return response(mcp({ results: [] }));
				}),
			),
			(error: unknown) => error instanceof WebkitError && error.failure.kind === "config",
		);
		assert.equal(calls, 0);
	}
});

test("caller abort propagates through a real HTTP request and does not start fallback", async () => {
	let signalArrived!: () => void;
	let signalClosed!: () => void;
	const arrived = new Promise<void>((resolve) => {
		signalArrived = resolve;
	});
	const closed = new Promise<void>((resolve) => {
		signalClosed = resolve;
	});
	const server = createServer((_req, res) => {
		res.on("close", signalClosed);
		signalArrived();
	});
	server.listen(0, "127.0.0.1");
	await once(server, "listening");
	const address = server.address();
	assert.ok(address && typeof address === "object");
	const controller = new AbortController();
	let calls = 0;
	const scope = fixture(async (req, signal) => {
		calls++;
		const res = await fetch(`http://127.0.0.1:${address.port}`, {
			method: req.method ?? "GET",
			body: req.body ?? null,
			signal,
		});
		return response(await res.text(), res.status);
	});
	scope.signal = controller.signal;
	try {
		const pending = search({ ...request, queries: Array.from({ length: 8 }, (_, i) => `q${i}`) }, scope);
		await arrived;
		controller.abort();
		const result = await pending;
		await closed;
		assert.ok(calls <= 3);
		for (const item of result.queries) {
			assert.equal(item.status, "failed");
			if (item.status === "failed") assert.equal(item.failure.kind, "cancelled");
		}
	} finally {
		server.closeAllConnections();
		await new Promise<void>((resolve) => server.close(() => resolve()));
	}
});

test("deadline errors remain timeouts and an AbortError never becomes a timeout", async () => {
	for (const [error, expected] of [
		[new DOMException("deadline", "TimeoutError"), "timeout"],
		[new DOMException("abort", "AbortError"), "cancelled"],
	] as const) {
		failed(
			await search(
				request,
				fixture(() => {
					throw error;
				}),
			),
			expected,
		);
	}
});

test("includeContent retains failed page URLs and HTTP failure causes without a document index", async () => {
	const result = await search(
		{ ...request, includeContent: true },
		fixture((req) => {
			if (req.method === "POST")
				return response(
					mcp({
						results: [{ url: "https://example.org/fail" }, { url: "https://example.org/good" }],
					}),
				);
			return req.url.endsWith("/fail")
				? response("Denied", 403)
				: response("# Good\n\nUseful source content.", 200, {
						"content-type": "text/markdown",
					});
		}),
	);
	assert.equal(result.documents.length, 1);
	assert.equal(successful(result).hits[0]!.documentIndex, undefined);
	assert.equal(successful(result).hits[1]!.documentIndex, 0);
	assert.equal(result.fetchFailures.length, 1);
	assert.equal(result.fetchFailures[0]!.url, "https://example.org/fail");
	assert.equal(result.fetchFailures[0]!.failure.kind, "network");
	assert.match(result.fetchFailures[0]!.failure.message, /HTTP 403/);
});

test("includeContent attaches fetched documents by URL across duplicate hits", async () => {
	const result = await search(
		{ ...request, queries: ["one", "two"], includeContent: true },
		fixture((req) => {
			if (req.method === "POST")
				return response(
					mcp({
						results: [{ url: "https://example.org/page", title: "Page" }],
					}),
				);
			assert.equal(req.url, "https://example.org/page");
			return response("# Page\n\nUseful readable source content.", 200, {
				"content-type": "text/markdown",
			});
		}),
	);
	assert.equal(result.documents.length, 1);
	assert.equal(result.documents[0]!.text, "# Page\n\nUseful readable source content.");
	assert.equal(successful(result, 0).hits[0]!.documentIndex, 0);
	assert.equal(successful(result, 1).hits[0]!.documentIndex, 0);
	assert.deepEqual(result.fetchFailures, []);
});

test("automatic routing records OpenAI failures on fallback, except cancellation", async () => {
	for (const kind of [
		"quota",
		"authentication",
		"config",
		"network",
		"unsupported",
		"timeout",
		"invalid-response",
		"cancelled",
	] as const) {
		let calls = 0;
		const scope = fixture(() => {
			calls++;
			return response(mcp({ results: [] }));
		});
		scope.openai = {
			async complete() {
				throw new WebkitError(kind, "Provider unavailable.");
			},
		};
		const result = await search(request, scope);
		if (kind === "cancelled") {
			failed(result, "cancelled");
			assert.equal(calls, 0);
		} else {
			assert.equal(calls, 1);
			assert.deepEqual(successful(result), {
				query: "tau durability",
				transport: "exa",
				hits: [],
				fallback: { from: "openai", failure: { kind, message: "Provider unavailable." } },
			});
		}
	}
});

test("a strict provider never falls back; conflicts and invalid filters fail before requests", async () => {
	let calls = 0;
	const scope = fixture(() => {
		calls++;
		return response(mcp({ results: [] }));
	});
	assert.match(failed(await search({ ...request, provider: "openai" }, scope), "config").message, /ChatGPT/);
	failed(await search({ ...request, controls: { numResults: 1, domainFilter: ["bad host"] } }, scope), "config");
	let attempts = 0;
	scope.openai = {
		async complete() {
			attempts++;
			throw new Error("private login details");
		},
	};
	const denied = failed(await search({ ...request, provider: "openai" }, scope), "authentication");
	assert.doesNotMatch(denied.message, /private/);
	scope.settings.provider = "openai";
	failed(await search(request, scope), "authentication");
	failed(await search({ ...request, provider: "exa" }, scope), "config");
	assert.equal(attempts, 2);
	assert.equal(calls, 0);
	scope.settings.provider = "auto";
	assert.equal(successful(await search({ ...request, provider: "exa" }, scope)).transport, "exa");
	assert.equal(calls, 1);
	assert.equal(attempts, 2);
});
