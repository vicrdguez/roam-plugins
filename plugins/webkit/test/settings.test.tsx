// The setting's page: a pick is saved, a reader can't pick, an override starts from the choice above.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, Pi } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, standIn, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { type MakeState, ThingPart } from "@earendil-works/pi-roam/v1/web";
import { KindMake } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { type Provider, Web } from "../contract.ts";
import web from "../web.tsx";

const workspace = ids.workspace("root");
const thing = ids.thing("web", Web);
let page: PageStandIns;
let provider: ReturnType<typeof standInValue<Provider>>;
beforeEach(async () => {
	provider = standInValue<Provider>("auto");
	page = await pageStandIns(
		{
			tree: {
				workspace,
				kind: Pi.name,
				name: "Root",
				things: [{ thing, kind: Web.name, name: "Web access", ticks: ["read", "edit"] }],
			},
			builtIns: ["things"],
			facets: [{ name: "webkit", facet: web }],
			serve: [
				standIn(Web, ({ self }) => ({
					provider: () => provider.watch(self),
					setProvider: async (input) => {
						provider.set(input.provider);
						return null;
					},
				})),
			],
		},
		context,
	);
});
afterEach(() => page.close(context));

/** Whether the choice is a control the reader can open. */
const canPick = () => page.screen.queryByRole("combobox") !== null;

it("saves a pick and says what it means, and can't be changed without Edit", async () => {
	const { screen, user } = page;
	page.render(<ThingPart workspace={workspace} thing={thing} part="Settings" />);
	await screen.findByText(/Your ChatGPT sign-in when there is one/);
	await user.click(screen.getByRole("combobox"));
	await user.click(await screen.findByRole("option", { name: "OpenAI" }));
	await screen.findByText(/An API key is billed for each search/);
	assert.equal(provider.value, "openai");
	page.behavior.setTicks(thing, ["read"]);
	await waitFor(() =>
		assert.ok(!canPick(), page.screen.getByText("Search with").closest("li")?.outerHTML.slice(0, 1500)),
	);
});

it("starts an override from the choice above", async () => {
	provider.set("exa");
	let state: MakeState<unknown> | undefined;
	page.render(
		<KindMake
			workspace={workspace}
			kind={Web.name}
			overrides={thing}
			blocked={false}
			onState={(next: MakeState<unknown>) => {
				state = next;
			}}
		/>,
	);
	await page.screen.findByText(/Exa's free search/);
	assert.deepEqual(state, { kind: "ready", input: { provider: "exa" } });
});
