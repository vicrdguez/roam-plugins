import { bool, defineFacet } from "@earendil-works/pi-roam/v1";
import { serveRequestTypes, thingServer } from "@earendil-works/pi-roam/v1/server";
import { Review, Skiff, Stalled } from "./contract.ts";
import { skiff } from "./plugin.ts";

const Enabled = skiff.thingValue(Skiff, "enabled", { version: 1, schema: bool(), empty: false });

export default defineFacet((host, self) => {
	serveRequestTypes(self, [Review, Stalled]);
	thingServer(host, Skiff, {
		values: [Enabled],
		making: async ({ thing, input }, ctx) => {
			await Enabled.start(thing, input.enabled, ctx);
		},
		implement: ({ thing, self }) => {
			const enabled = Enabled.at(self, thing);
			return { enabled: () => enabled.value, set: ({ enabled: on }, ctx) => enabled.update(() => on, ctx) };
		},
	});
});
