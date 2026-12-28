// An override edits its own draft. Live settings write only the switch or one list.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, invalid, ordered, Pi } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { ListedProvider, ModelProvider, type ProviderRows, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	standIn,
	standInRows,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { type MakeState, ThingPart } from "@earendil-works/pi-roam/v1/web";
import { KindMake } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor, within } from "@testing-library/dom";
import { EMPTY_POOLS, type ModelPools, Skiff } from "../contract.ts";
import { messages } from "../messages.ts";
import { ModelList } from "../model-settings.tsx";
import web from "../web.tsx";

const workspace = ids.workspace("root");
const thing = ids.thing("switch", Skiff);
const provider = ids.thing("provider", ModelProvider);
const first: ModelChoice = { provider, model: ids.model("alpha"), thinking: "high" };
const second: ModelChoice = { provider, model: ids.model("beta"), thinking: "low" };
let page: PageStandIns;
let models: ReturnType<typeof standInValue<ModelPools>>;
let verification: ReturnType<typeof standInValue<ModelChoice[]>>;
let enabled: ReturnType<typeof standInValue<boolean>>;
let refuse: boolean;
beforeEach(async () => {
	verification = standInValue<ModelChoice[]>([]);
	enabled = standInValue<boolean>(false);
	refuse = false;
	models = standInValue(EMPTY_POOLS);
	const listed = standInRows("providers", ordered(ListedProvider, { key: ["provider"], order: ["at"] }), []);
	page = await pageStandIns(
		{
			tree: {
				workspace,
				kind: Pi.name,
				name: "Root",
				things: [{ thing, kind: Skiff.name, name: "Skiff", ticks: ["read", "edit"] }],
			},
			builtIns: ["things", "providers"],
			facets: [{ name: "skiff", facet: web }],
			serve: [
				listed,
				{
					serve: (host) =>
						host.serve(
							SessionModels,
							(_params, _principal, _admitted, self) => ({
								complete: constant(true),
								listed: listed.list(self, "listed").value,
								providers: constant([]),
								list: async () => [],
								typed: async () => [],
								definition: async () => null,
							}),
							{ admit: () => constant(allow({ granted: [] })) },
						),
				},
				standIn(Skiff, ({ self }) => ({
					enabled: () => enabled.watch(self),
					models: () => models.watch(self),
					verification: () => verification.watch(self),
					setVerification: async ({ models }) => {
						verification.set(models);
						return null;
					},
					setModels: async ({ role, models: list }) => {
						if (refuse) throw invalid("args", "stale", { message: messages.message("staleModels") });
						models.set({ ...models.value, [role]: list });
						return null;
					},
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

it("starts an override from its first read and keeps the draft when the inherited setting changes", async () => {
	let state: MakeState<unknown> | undefined;
	const props = {
		workspace,
		kind: Skiff.name,
		onState: (next: MakeState<unknown>) => {
			state = next;
		},
	};
	enabled.set(true);
	const inherited = { workers: [first, second], competing: [first] };
	models.set(inherited);
	verification.set([second]);
	page.render(<KindMake {...props} overrides={thing} blocked={false} />);
	const box = await page.screen.findByRole("checkbox", { name: "Work with Skiff" });
	assert.deepEqual(state, { kind: "ready", input: { enabled: true, models: inherited, verification: [second] } });
	enabled.set(false);
	models.set(EMPTY_POOLS);
	verification.set([]);
	page.render(<KindMake {...props} overrides={thing} blocked />);
	await waitFor(() => assert.ok(box.hasAttribute("data-disabled")));
	assert.equal(box.getAttribute("aria-checked"), "true");
	page.render(<KindMake {...props} overrides={thing} blocked={false} />);
	await page.user.click(box);
	await page.user.click(await page.screen.findByRole("button", { name: "Remove First choice" }));
	assert.deepEqual(state, {
		kind: "ready",
		input: { enabled: false, models: { workers: [second], competing: [first] }, verification: [second] },
	});
	assert.deepEqual(page.log.calls, []);
});

it("defaults to off and takes an explicit prefill on a fresh make", async () => {
	let state: MakeState<unknown> | undefined;
	const props = {
		workspace,
		kind: Skiff.name,
		blocked: false,
		onState: (next: MakeState<unknown>) => {
			state = next;
		},
	};
	page.render(<KindMake {...props} />);
	const box = await page.screen.findByRole("checkbox");
	assert.equal(box.getAttribute("aria-checked"), "false");
	assert.deepEqual(state, { kind: "ready", input: { enabled: false, models: EMPTY_POOLS, verification: [] } });
	const prefill = { enabled: true, models: { workers: [first], competing: [second] }, verification: [first] };
	page.render(<KindMake key="new" {...props} prefill={prefill} />);
	await waitFor(() => assert.equal(page.screen.getByRole("checkbox").getAttribute("aria-checked"), "true"));
	assert.deepEqual(state, { kind: "ready", input: prefill });
});

it("edits only one list, reports a stale edit, and removes controls without Edit or in an inherited view", async () => {
	const { screen, user } = page;
	const original = { workers: [first, second], competing: [first] };
	models.set(original);
	verification.set([second]);
	const props = { workspace, thing, part: "Settings" };
	page.render(<ThingPart {...props} />);
	await screen.findByText(/No models are available here/);
	assert.equal(screen.getAllByText("alpha").length, 2);
	assert.equal(screen.queryByRole("button", { name: /Move Option/ }), null);
	refuse = true;
	await user.click(screen.getByRole("button", { name: "Move Fallback 1 up" }));
	assert.equal(
		(await screen.findByRole("alert")).textContent,
		"The list changed. Check the latest order and try again.",
	);
	assert.deepEqual(models.value, original);
	refuse = false;
	await user.click(screen.getByRole("button", { name: "Move First choice down" }));
	await waitFor(() => assert.deepEqual(models.value.workers, [second, first]));
	const remove = (role: string) =>
		user.click(within(screen.getByRole("region", { name: role })).getByRole("button", { name: "Remove Option 1" }));
	await remove("Verification models");
	await waitFor(() => assert.deepEqual(verification.value, []));
	await remove("Competing designs and prototypes");
	await waitFor(() => assert.deepEqual(models.value.competing, []));
	assert.deepEqual(
		page.log.calls.map(({ args }) => args),
		[
			{ role: "workers", previous: [first, second], models: [second, first] },
			{ role: "workers", previous: [first, second], models: [second, first] },
			{ previous: [second], models: [] },
			{ role: "competing", previous: [first], models: [] },
		],
	);
	page.render(<ThingPart {...props} readOnly />);
	await waitFor(() => assert.equal(screen.queryAllByRole("button").length, 0));
	page.render(<ThingPart {...props} />);
	await screen.findByRole("button", { name: "Remove First choice" });
	page.behavior.setTicks(thing, ["read"]);
	await waitFor(() => assert.equal(screen.queryAllByRole("button").length, 0));
	assert.equal(screen.getByText("beta").textContent, "beta");
});

// Roam keeps its per-provider catalog contract private. Give the real picker the rows the public hook returns.
for (const pool of ["competing", "verification"] as const) {
	it(`adds a provider/model once and edits its thinking with the native ${pool} picker`, async () => {
		const { screen, user } = page;
		const rows: ProviderRows[] = [
			{
				provider,
				name: "Home",
				providerName: "Faux",
				models: [first, second].map(({ model }) => ({
					model,
					name: model,
					reasoning: true,
					contextWindow: 10000,
					cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
				})),
			},
		];
		let choices = [first];
		const draw = () =>
			page.render(
				<ModelList
					pool={pool}
					list={choices}
					rows={rows}
					onChange={(role, list) => {
						assert.equal(role, pool);
						choices = list;
					}}
				/>,
			);
		draw();
		await user.click(await screen.findByText("Choose a model"));
		const beta = await screen.findByRole("option", { name: /beta/ });
		assert.equal(screen.queryByRole("option", { name: /alpha/ }), null);
		await user.click(beta);
		assert.deepEqual(choices, [first, { ...second, thinking: "medium" }]);
		draw();
		await user.click(await screen.findByText("medium"));
		await user.click(await screen.findByRole("option", { name: "low" }));
		assert.deepEqual(choices, [first, second]);
		assert.equal(screen.queryByText("Add a model"), null);
		choices = Array.from({ length: 16 }, (_, index) => ({ ...first, model: ids.model(`other-${index}`) }));
		draw();
		await screen.findByText("Limit of 16 models reached.");
		assert.equal(screen.queryByText("Add a model"), null);
	});
}
