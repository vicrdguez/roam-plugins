// The saved switch follows the setting. Making a local override edits a draft, never the inherited switch.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, invalid, Pi } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { type MakeState, ThingPart } from "@earendil-works/pi-roam/v1/web";
import { KindMake } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { Skiff } from "../contract.ts";
import { messages } from "../messages.ts";
import web from "../web.tsx";

const workspace = ids.workspace("root");
const thing = ids.thing("switch", Skiff);
let page: PageStandIns;
let enabled: ReturnType<typeof standInValue<boolean>>;
let refuse: boolean;
beforeEach(async () => {
	enabled = standInValue<boolean>(false);
	refuse = false;
	page = await pageStandIns(
		{
			tree: {
				workspace,
				kind: Pi.name,
				name: "Root",
				things: [{ thing, kind: Skiff.name, name: "Skiff", ticks: ["read", "edit"] }],
			},
			builtIns: ["things"],
			facets: [{ name: "skiff", facet: web }],
			serve: [
				standIn(Skiff, ({ self }) => ({
					enabled: () => enabled.watch(self),
					set: async (input) => {
						if (refuse) throw invalid("args", "skiff: switched off", { message: messages.message("hidden") });
						enabled.set(input.enabled);
						return null;
					},
				})),
			],
		},
		context,
	);
});
afterEach(() => page.close(context));

it("shows a refused switch, retries once and goes read-only without Edit", async () => {
	const { screen, user, frames } = page;
	page.render(<ThingPart workspace={workspace} thing={thing} part="Settings" />);
	const toggle = await screen.findByRole("switch", { name: "Work with Skiff" });
	refuse = true;
	await user.click(toggle);
	assert.equal((await screen.findByRole("alert")).textContent, "Agents here and below work without Skiff.");
	assert.equal(toggle.getAttribute("aria-checked"), "false");
	refuse = false;
	frames.gate("");
	await user.click(toggle);
	await user.click(toggle);
	frames.release();
	await waitFor(() => assert.equal(toggle.getAttribute("aria-checked"), "true"));
	assert.ok(screen.queryByRole("alert") === null);
	page.behavior.setTicks(thing, ["read"]);
	await waitFor(() => assert.ok(screen.getByRole("switch").hasAttribute("data-disabled")));
	await user.click(screen.getByRole("switch"));
	assert.deepEqual(
		page.log.calls.map(({ args }) => args),
		[{ enabled: true }, { enabled: true }],
	);
});

it("starts an override from its first read and keeps that draft when the inherited switch changes", async () => {
	let state: MakeState<unknown> | undefined;
	const props = {
		workspace,
		kind: Skiff.name,
		onState: (next: MakeState<unknown>) => {
			state = next;
		},
	};
	enabled.set(true);
	page.render(<KindMake {...props} overrides={thing} blocked={false} />);
	const box = await page.screen.findByRole("checkbox", { name: "Work with Skiff" });
	assert.deepEqual(state, { kind: "ready", input: { enabled: true } });
	enabled.set(false);
	page.render(<KindMake {...props} overrides={thing} blocked />);
	await waitFor(() => assert.ok(box.hasAttribute("data-disabled")));
	assert.equal(box.getAttribute("aria-checked"), "true");
	page.render(<KindMake {...props} overrides={thing} blocked={false} />);
	await page.user.click(box);
	assert.deepEqual(state, { kind: "ready", input: { enabled: false } });
	assert.deepEqual(page.log.calls, []);
});

it("defaults to off and takes an explicit prefill on a fresh make", async () => {
	const props = { workspace, kind: Skiff.name, blocked: false, onState: () => {} };
	page.render(<KindMake {...props} />);
	const box = await page.screen.findByRole("checkbox");
	assert.equal(box.getAttribute("aria-checked"), "false");
	page.render(<KindMake key="new" {...props} prefill={{ enabled: true }} />);
	await waitFor(() => assert.equal(page.screen.getByRole("checkbox").getAttribute("aria-checked"), "true"));
});
