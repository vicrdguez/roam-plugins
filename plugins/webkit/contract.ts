// The setting that gives agents the web tools in a place, and which search they use there.
import { admin, editor, type IdOf, method, obj, oneOf, type Static, viewer } from "@earendil-works/pi-roam/v1";
import { AgentTools } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { webkit } from "./plugin.ts";

export { messages } from "./messages.ts";

/** In the order Settings shows them. */
export const PROVIDERS = ["auto", "openai", "exa"] as const;
export const Provider = oneOf(...PROVIDERS);
export type Provider = Static<typeof Provider>;

export const Web = webkit.thing("web", {
	version: 1,
	implements: AgentTools,
	override: true,
	// Where searches go is a privacy and cost choice, so agents need Admin to change it.
	make: { atLeast: { people: editor, agents: admin } },
	state: { provider: Provider },
	methods: { setProvider: method(obj({ provider: Provider })) },
	ticks: {
		read: { label: messages.message("read"), gives: ["provider"], atLeast: viewer },
		use: { label: messages.message("use"), for: "agents", gives: ["read"], atLeast: viewer },
		edit: {
			label: messages.message("edit"),
			gives: ["read", "setProvider"],
			atLeast: { people: editor, agents: admin },
		},
	},
	input: obj({ provider: Provider }),
	seed: { name: "Web access", input: { provider: "auto" } },
});
export type WebId = IdOf<typeof Web>;
