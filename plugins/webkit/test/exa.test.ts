// Waiting out the free search's short limit.
import assert from "node:assert/strict";
import { test } from "node:test";
import { search } from "../core/search.ts";
import { fixture, json } from "./fixtures/http.ts";

const limited = () =>
	json({ result: { _meta: { "ai.exa/rateLimited": true }, content: [{ type: "text", text: "Limit." }] } });
const exaOnly = { queries: ["rivers"], controls: { numResults: 5, domainFilter: [] }, includeContent: false };

test("Exa's short-lived limit is waited out, and reported when it lasts", async () => {
	let calls = 0;
	const passing = fixture(
		() =>
			++calls < 3
				? limited()
				: json({ result: { content: [{ type: "text", text: JSON.stringify({ results: [] }) }] } }),
		{ exaRetryMs: [1, 1] },
	);
	assert.equal((await search(exaOnly, passing.scope)).queries[0]?.status, "ok");
	const lasting = fixture(limited, { exaRetryMs: [1, 1] });
	const [outcome] = (await search(exaOnly, lasting.scope)).queries;
	assert.ok(outcome?.status === "failed" && outcome.failure.kind === "quota");
	assert.equal(lasting.requests.length, 3);
});

test("a wait for Exa's limit ends with the call, and isn't tried when Exa asks for a longer one", async () => {
	const controller = new AbortController();
	const waiting = fixture(
		() => {
			setTimeout(() => controller.abort(), 5);
			return limited();
		},
		{ exaRetryMs: [60_000] },
		{ signal: controller.signal },
	);
	const [cancelled] = (await search(exaOnly, waiting.scope)).queries;
	assert.ok(cancelled?.status === "failed" && cancelled.failure.kind === "cancelled");
	const told = fixture(() => json({}, 429, { "retry-after": "3600" }), { exaRetryMs: [1] });
	await search(exaOnly, told.scope);
	assert.equal(told.requests.length, 1);
});
