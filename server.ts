import { bool, defineFacet, invalid } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { serveRequestTypes, thingServer } from "@earendil-works/pi-roam/v1/server";
import { EMPTY_POOLS, ModelList, ModelPools, Review, Skiff, Stalled } from "./contract.ts";
import { messages } from "./messages.ts";
import { skiff } from "./plugin.ts";

const Enabled = skiff.thingValue(Skiff, "enabled", { version: 1, schema: bool(), empty: false });
// An older setting reads an empty list for each preference it never stored.
const Models = skiff.thingValue(Skiff, "models", { version: 1, schema: ModelPools, empty: EMPTY_POOLS });
const Verification = skiff.thingValue(Skiff, "verification", { version: 1, schema: ModelList, empty: [] });

function validate(list: ModelChoice[]) {
	for (const [i, { provider, model }] of list.entries()) {
		if (
			!provider.trim() ||
			!model.trim() ||
			list.some((m, j) => j < i && m.provider === provider && m.model === model)
		)
			throw invalid("args", "Empty or duplicate model.", { message: messages.message("invalidModels") });
	}
}

function same(a: ModelChoice[], b: ModelChoice[]) {
	return (
		a.length === b.length &&
		a.every(
			({ provider, model, thinking }, i) =>
				b[i]?.provider === provider && b[i].model === model && b[i].thinking === thinking,
		)
	);
}

function replace(current: ModelChoice[], previous: ModelChoice[], models: ModelChoice[]) {
	validate(models);
	if (same(current, models)) return current;
	if (!same(current, previous))
		throw invalid("args", "Model list changed.", { message: messages.message("staleModels") });
	return models;
}

export default defineFacet((host, self) => {
	serveRequestTypes(self, [Review, Stalled]);
	thingServer(host, Skiff, {
		accepts: { 1: {}, 2: {} },
		values: [Enabled, Models, Verification],
		making: async ({ thing, input }, ctx) => {
			if (input.models) {
				validate(input.models.workers);
				validate(input.models.competing);
				await Models.start(thing, input.models, ctx);
			}
			if (input.verification) {
				validate(input.verification);
				await Verification.start(thing, input.verification, ctx);
			}
			await Enabled.start(thing, input.enabled, ctx);
		},
		implement: ({ thing, self }) => {
			const enabled = Enabled.at(self, thing);
			const pools = Models.at(self, thing);
			const verification = Verification.at(self, thing);
			return {
				enabled: () => enabled.value,
				set: ({ enabled: on }, ctx) => enabled.update(() => on, ctx),
				models: () => pools.value,
				setModels: ({ role, previous, models }, ctx) =>
					pools.update((current) => {
						current[role] = replace(current[role], previous, models);
						return current;
					}, ctx),
				verification: () => verification.value,
				setVerification: ({ previous, models }, ctx) =>
					verification.update((current) => replace(current, previous, models), ctx),
			};
		},
	});
});
