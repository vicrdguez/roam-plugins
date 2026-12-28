import assert from "node:assert/strict";
import { test } from "node:test";
import { failureOf, WebkitError } from "../core/domain.ts";

test("known failures keep their kind and unknown failures hide provider text", () => {
	assert.deepEqual(
		failureOf(
			new WebkitError("quota", "Search quota exhausted", {
				retryAfterMs: 1000,
			}),
		),
		{
			kind: "quota",
			message: "Search quota exhausted",
			retryAfterMs: 1000,
		},
	);
	assert.deepEqual(failureOf(new Error("provider echoed sk-secret-value")), {
		kind: "network",
		message: "The web request failed.",
	});
});

test("caller cancellation stays distinct from an operation timeout", () => {
	const caller = new AbortController();
	caller.abort();
	assert.equal(failureOf(new Error("late"), caller.signal).kind, "cancelled");
	assert.equal(failureOf(new WebkitError("timeout", "The request timed out.")).kind, "timeout");
	const deadline = new AbortController();
	deadline.abort(new WebkitError("timeout", "The request timed out."));
	assert.equal(failureOf(new Error("late"), deadline.signal).kind, "timeout");
});
