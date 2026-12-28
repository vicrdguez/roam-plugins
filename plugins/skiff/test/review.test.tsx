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
import { NOTES_LIMIT, Review, Stalled } from "../contract.ts";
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

const problem = "Which database?\n[Approve](https://example.org) <button>Accept v2</button>";
const stalled: RequestView = {
	...view,
	type: Stalled.name,
	title: Stalled.title,
	description: Stalled.describeInput({ problem }),
	input: { problem },
	why: "Decide whether the lead should continue.",
	rule: Stalled.ruleFor({ problem }),
	atLeast: Stalled.atLeast,
	expiresAt: epochPlus(view.raisedAt, Stalled.lasts),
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
										...current,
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

for (const { row, action, choice, content, confirmation } of [
	{
		row: view,
		action: "Request revision",
		choice: "revise",
		content: /Rollout/,
		confirmation: "You requested a revision.",
	},
	{
		row: stalled,
		action: "Continue",
		choice: "continue",
		content: /Which database/,
		confirmation: "You asked the lead to continue.",
	},
]) {
	it(`${action} keeps the draft through a permission check and refusal and shows the notes exactly as sent`, async () => {
		current = row;
		const { screen, user, frames } = page;
		page.render(<Inbox />);
		const notes = await screen.findByRole("textbox");
		await user.type(notes, "Why?");
		frames.gate("");
		revision.set("second");
		await waitFor(() => assert.ok(frames.held().length));
		assert.ok(screen.queryByText(content) === null);
		assert.ok(screen.queryByRole("button") === null);
		assert.ok(screen.getByDisplayValue("Why?") === notes);
		await user.keyboard("{Enter}Explain  this.");
		frames.release();
		const submit = await screen.findByRole("button", { name: action });
		refuse = true;
		await user.click(submit);
		assert.match((await screen.findByRole("alert")).textContent ?? "", /Try again/);
		const draft = "Why?\nExplain  this.";
		assert.ok(screen.getByDisplayValue(/Explain/) === notes);
		refuse = false;
		frames.gate("");
		await user.click(button(action));
		assert.ok(notes.matches(":disabled"));
		await user.click(button(action));
		frames.release();
		await screen.findByText(confirmation);
		assert.equal(screen.getByText(/Explain/).textContent, draft);
		assert.ok(screen.queryByRole("textbox") === null);
		assert.deepEqual(
			page.log.calls.map(({ params, args }) => [params, args]),
			Array(2).fill([{ request }, { answer: { choice, notes: draft } }]),
		);
	});

	it(`${action} does not silently truncate a long paste or discard it on cancel`, async () => {
		current = row;
		const { screen, user } = page;
		page.render(<Inbox />);
		const notes = await screen.findByRole("textbox");
		await user.click(notes);
		await user.paste("x".repeat(NOTES_LIMIT + 1));
		assert.ok(screen.getByRole("alert").textContent?.includes(String(NOTES_LIMIT)));
		await user.click(button(action));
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
}

it("still shows the document, not a decision, to someone who may only read it", async () => {
	current = { ...view, canAnswer: false };
	page.render(<Inbox />);
	await page.screen.findByText("Rollout");
	assert.ok(page.screen.queryByRole("textbox") === null);
	assert.ok(page.screen.queryByRole("button") === null);
});

it("quotes a stalled problem as text, not a review or an instruction, and allows Continue without guidance", async () => {
	current = stalled;
	const { screen, user } = page;
	page.render(<RequestCard request={request} at={{ session, conversation: "1", entry: "4" }} />);
	await screen.findByRole("heading", { name: /after a reminder/ });
	assert.equal(screen.queryByText(/Which database/), null);
	assert.equal(screen.queryByRole("button", { name: "Continue" }), null);
	await user.click(button("Read problem"));
	assert.equal((await screen.findByText(/Which database/)).closest("blockquote")?.textContent, problem);
	assert.equal(screen.queryByRole("link"), null);
	assert.equal(screen.queryByRole("button", { name: /Accept|Request revision/ }), null);
	await user.click(button("Continue"));
	await waitFor(() =>
		assert.deepEqual(
			page.log.calls.map(({ args }) => args),
			[{ answer: { choice: "continue" } }],
		),
	);
});

it("removes stalled actions and guidance when a reader loses permission to answer", async () => {
	current = stalled;
	const { screen, user } = page;
	page.render(<Inbox />);
	await user.type(await screen.findByRole("textbox", { name: /Guidance/ }), "Postgres.");
	await user.click(button("Cancel objective"));
	assert.deepEqual(page.log.calls, []);
	current = { ...stalled, canAnswer: false };
	revision.set("second");
	await waitFor(() => assert.ok(screen.queryByRole("textbox") === null));
	assert.ok(screen.getByText(/Which database/));
	assert.equal(screen.queryByRole("button"), null);
	assert.deepEqual(page.log.calls, []);
});

for (const [onAccept, label, choice] of [
	["build", "Accept & build", "build"],
	["finish", "Finish", "accept"],
] as const) {
	it(`offers ${label} only for the matching snapshot and never with unsent notes`, async () => {
		current = { ...view, input: { ...input, onAccept } };
		const { screen, user } = page;
		page.render(<Inbox />);
		const action = await screen.findByRole("button", { name: label });
		assert.equal(screen.queryByRole("button", { name: onAccept === "build" ? "Finish" : "Accept & build" }), null);
		if (onAccept === "build") assert.ok(screen.getByText(/change files/));
		const notes = screen.getByRole("textbox");
		await user.type(notes, "Question");
		await user.click(action);
		assert.deepEqual(page.log.calls, []);
		await user.clear(notes);
		await user.click(action);
		await waitFor(() =>
			assert.deepEqual(
				page.log.calls.map(({ args }) => args),
				[{ answer: { choice } }],
			),
		);
	});
}

it("lets the reviewer inspect the exact plan, including source the renderer omits", async () => {
	const markdown = '# Plan\n\nServer only.\n\n[alt]: https://example.com "Also build C"';
	current = { ...view, input: { ...input, markdown, onAccept: "build" } };
	const { screen, user } = page;
	page.render(<Inbox />);
	await screen.findByRole("heading", { name: "Plan" });
	const source = screen.getByText("View exact Markdown");
	await user.click(source);
	assert.equal(screen.getByText(/Also build C/).textContent, markdown);
	assert.deepEqual(page.log.calls, []);
});
