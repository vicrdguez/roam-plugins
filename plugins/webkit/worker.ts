// The web tools on a session's worker: given while the nearest Web access setting is held with Use.
import { createRequire } from "node:module";
import { pluginFile } from "@earendil-works/chord/plugins";
import { contribute, defineFacet, forbidden, until, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { type HeldThing, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { Web } from "./contract.ts";
import type { Packages } from "./core/packages.ts";
import { type Login, loginFor, openaiSession } from "./openai.ts";
import { webkit } from "./plugin.ts";
import { type WebSource, webTools } from "./tools.ts";

export default defineFacet((host) => {
	contribute(host, webkit.id("tools"), (self) => {
		let logins: readonly Login[] = [];
		/** The session's own workspace, whose agents' models a search picks from. */
		let workspace: WorkspaceId | undefined;
		let nearest: HeldThing<typeof Web> | undefined;
		// Loaded as a real module, not bundled (see packages.js).
		let packages: Packages | undefined;
		const source: WebSource = {
			async provider(context) {
				const held = nearest;
				// A link down for a moment says nothing about access.
				if (held?.ref.state.value.kind === "loading")
					await until(held.ref.state, ({ kind }) => kind !== "loading", context).catch(() =>
						context.abortSignal?.throwIfAborted(),
					);
				const use =
					held !== undefined && held === nearest && held.ref.state.value.kind === "live"
						? withTicks(held.ref, "use")
						: undefined;
				if (use === undefined) throw forbidden("webkit: the web tools are no longer given here");
				return use.provider.value;
			},
			openai(provider, sessionModels, context) {
				const login = loginFor(provider, logins);
				return login === undefined || workspace === undefined
					? undefined
					: openaiSession(
							login,
							workspace,
							async () => loginFor(await source.provider(context), logins),
							sessionModels,
							context,
						);
			},
			packages() {
				packages ??= createRequire(pluginFile("package.json"))("./packages.js") as Packages;
				return packages;
			},
		};
		const tools = webTools(source);
		thingHarness(self, ModelProvider, (held) => {
			logins = held;
			return {};
		});
		thingHarness(self, Web, (held, { here }) => {
			nearest = held.findLast(({ granted }) => granted.has("use"));
			workspace = here.info.value.workspace;
			if (nearest === undefined) return {};
			return {
				description: "The web: search it, read pages, PDFs and GitHub repositories, gather sources about a claim.",
				tools,
			};
		});
	});
});
