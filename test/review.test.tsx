// Exercise Skiff through Roam’s request host: the read, the draft and the decision belong to the very same request.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	epochNow,
	epochPlus,
	invalid,
	Request,
	type RequestId,
	RequestInbox,
	type RequestOutcome,
	type RequestView,
} from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { RequestCard, RequestSheet, useRequest } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { NOTES_LIMIT, Review } from "../contract.ts";
import { messages } from "../messages.ts";
import web from "../web.tsx";

// The stand-in mints the opaque id, as the request store would.
const request = "offer-2" as RequestId;
const session = ids.session("lead");
const input = {
	title: "Release plan",
	version: 2,
	markdown: "## Rollout\n\n- [ ] Back up first.\n- Deploy to [one host](https://example.org/staging).",
};
const view: RequestView = {
	request,
	type: Review.name,
	title: Review.title,
	description: Review.describeInput(input),
	input,
	workspace: session,
	place: "Release",
	conversation: { session, key: "1", entry: "4" },
	asker: "Agent",
	why: "Review the release plan.",
	rule: Review.ruleFor(input),
	atLeast: Review.atLeast,
	raisedAt: epochNow(),
	expiresAt: epochPlus(epochNow(), Review.lasts),
	eligible: 1,
	answered: 0,
	canAnswer: true,
	canWithdraw: false,
	outcome: null,
	available: true,
	youAnswered: false,
};

function Inbox() {
	return <RequestSheet state={useRequest(request)} />;
}

let page: PageStandIns;
let revision: ReturnType<typeof standInValue<string>>;
let current: RequestView;
let refuse: boolean;
beforeEach(async () => {
	current = view;
	refuse = false;
	revision = standInValue<string>("first");
	page = await pageStandIns(
		{
			builtIns: ["things"],
			facets: [{ name: "skiff", facet: web }],
			serve: [
				{
					serve(host, calls) {
						host.serve(
							RequestInbox,
							(_params, _principal, _grant, self) => ({
								revision: revision.watch(self),
								count: async () => 1,
								page: async () => ({ rows: [current] }),
								actionablePage: async () => ({ rows: [current] }),
							}),
							{ admit: () => constant(allow({})) },
						);
						host.serve(
							Request,
							(params) => ({
								read: async () => current,
								answer: async (args) => {
									calls.record({ contract: Request.name, params, method: "answer", args });
									if (refuse)
										throw invalid("args", "skiff: not sent", { message: messages.message("failed") });
									const outcome: RequestOutcome = {
										request,
										kind: "resolved",
										at: epochNow(),
										result: args.answer,
										answers: [],
									};
									current = {
										...view,
										outcome,
										canAnswer: false,
										youAnswered: true,
										yourAnswer: args.answer,
										answered: 1,
									};
									return outcome;
								},
								decline: async () => assert.fail("unexpected decline"),
								withdraw: async () => assert.fail("unexpected withdrawal"),
							}),
							{ admit: () => constant(allow({ granted: ["view", "respond"] })) },
						);
					},
				},
			],
		},
		context,
	);
});
afterEach(() => page.close(context));

function button(name: string) {
	return page.screen.getByRole("button", { name });
}

it("opens the exact offer from the card before allowing acceptance, never with a draft", async () => {
	const { screen, user } = page;
	page.render(<RequestCard request={request} at={{ session, conversation: "1", entry: "4" }} />);
	await screen.findByText("Release plan · v2");
	assert.ok(screen.queryByRole("button", { name: /Accept/ }) === null);
	await user.click(button("Read offer"));
	await screen.findByRole("heading", { name: "Rollout" });
	assert.equal(screen.getByRole("link", { name: "one host" }).getAttribute("href"), "https://example.org/staging");
	const tick = screen.getByRole("checkbox");
	await user.click(tick);
	assert.equal(tick.getAttribute("aria-checked"), "false");
	const notes = screen.getByRole("textbox");
	await user.type(notes, " ");
	await user.click(button("Accept v2"));
	await user.click(button("Cancel objective"));
	assert.deepEqual(page.log.calls, []);
	await user.clear(notes);
	await user.click(button("Accept v2"));
	await waitFor(() =>
		assert.deepEqual(page.log.calls, [
			{ contract: Request.name, params: { request }, method: "answer", args: { answer: { choice: "accept" } } },
		]),
	);
});

it("keeps notes through a permission check and a refusal, then shows the revision exactly as sent", async () => {
	const { screen, user, frames } = page;
	page.render(<Inbox />);
	const notes = await screen.findByRole("textbox");
	await user.type(notes, "Why?");
	frames.gate("");
	revision.set("second");
	await waitFor(() => assert.ok(frames.held().length));
	assert.ok(screen.queryByText("Rollout") === null);
	assert.ok(screen.queryByRole("button") === null);
	assert.ok(screen.getByDisplayValue("Why?") === notes);
	await user.keyboard("{Enter}Explain  this.");
	frames.release();
	const revise = await screen.findByRole("button", { name: "Request revision" });
	refuse = true;
	await user.click(revise);
	assert.match((await screen.findByRole("alert")).textContent ?? "", /Try again/);
	const draft = "Why?\nExplain  this.";
	assert.ok(screen.getByDisplayValue(/Explain/) === notes);
	refuse = false;
	frames.gate("");
	await user.click(button("Request revision"));
	assert.ok(notes.matches(":disabled"));
	await user.click(button("Request revision"));
	frames.release();
	await screen.findByText("You requested a revision.");
	assert.equal(screen.getByText(/Explain/).textContent, draft);
	assert.ok(screen.queryByRole("textbox") === null);
	assert.deepEqual(
		page.log.calls.map(({ params, args }) => [params, args]),
		Array(2).fill([{ request }, { answer: { choice: "revise", notes: draft } }]),
	);
});

it("does not silently truncate a long paste or discard it on cancel", async () => {
	const { screen, user } = page;
	page.render(<Inbox />);
	const notes = await screen.findByRole("textbox");
	await user.click(notes);
	await user.paste("x".repeat(NOTES_LIMIT + 1));
	assert.ok(screen.getByRole("alert").textContent?.includes(String(NOTES_LIMIT)));
	await user.click(button("Request revision"));
	await user.click(button("Cancel objective"));
	assert.deepEqual(page.log.calls, []);
	await user.clear(notes);
	await user.click(button("Cancel objective"));
	await screen.findByText("You cancelled this objective.");
	assert.deepEqual(
		page.log.calls.map(({ args }) => args),
		[{ answer: { choice: "cancel" } }],
	);
});

it("still shows the document, not a decision, to someone who may only read it", async () => {
	current = { ...view, canAnswer: false };
	page.render(<Inbox />);
	await page.screen.findByText("Rollout");
	assert.ok(page.screen.queryByRole("textbox") === null);
	assert.ok(page.screen.queryByRole("button") === null);
});
