import { defineFacet } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { Provider, Web } from "./contract.ts";
import { webkit } from "./plugin.ts";

const Choice = webkit.thingValue(Web, "provider", { version: 1, schema: Provider, empty: "auto" });

export default defineFacet((host) => {
	thingServer(host, Web, {
		values: [Choice],
		making: async ({ thing, input }, ctx) => {
			await Choice.start(thing, input.provider, ctx);
		},
		implement: ({ thing, self }) => {
			const choice = Choice.at(self, thing);
			return {
				provider: () => choice.value,
				setProvider: ({ provider }, ctx) => choice.update(() => provider, ctx),
			};
		},
	});
});
