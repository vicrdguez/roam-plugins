// WORKAROUND, which a Roam update may break: reads something Roam keeps to its own provider code.
//
// Why: once a person changes anything in a model provider's settings (a context window is enough, and undoing it doesn't
// count), Roam authorizes a request only if it names the model and the revision of its definition. That stops a request
// built from old settings from going out with new ones. Roam's public contracts give a plugin the definition but not the
// revision, so without this a search could only use a model the session has already used.
//
// What: a copy of the contract `WorkerDefinitions` in Roam's plugins/providers/own.ts (seen in 1.10.0 and 1.11.0). An
// `own` file is Roam's own, free to change in any version. It grants nothing more: Roam serves it to a session's worker
// for the providers its agents may use, and the request is still authorized through the public `ModelProvider`.
//
// When it breaks: `definitionNow` answers undefined and openai.ts goes on with the models the session has used.
//
// Remove this file once a public contract gives a plugin the revision, or lets it call a chat model of its choice.
import {
	type Context,
	lit,
	method,
	obj,
	plugin,
	Server,
	str,
	union,
	unknown,
	WorkspaceId,
	withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { ModelId, ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { type Api, chord, type Model } from "@earendil-works/pi-roam/v1/worker";

const WorkerDefinitions = plugin("pi.providers").remote("worker-definitions", {
	version: 1,
	params: { workspace: WorkspaceId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		definition: method(
			obj({ provider: ProviderId, model: ModelId }),
			union([
				obj({ kind: lit("bound"), definition: unknown(), revision: str() }),
				obj({ kind: lit("plain"), definition: unknown() }),
			]),
		),
	},
	ticks: { worker: { gives: ["definition"] } },
});

/** Long for a call to this machine's server. A Roam that no longer serves the lookup may leave it unanswered. */
const PATIENCE_MS = 3000;

/** Model `model` as it is configured now, with its revision; undefined when this Roam doesn't tell. */
export async function definitionNow(
	provider: ProviderId,
	model: ModelId,
	workspace: WorkspaceId,
	context: Context,
): Promise<{ definition: Model<Api>; revision: string } | undefined> {
	const signals = [AbortSignal.timeout(PATIENCE_MS), ...(context.abortSignal ? [context.abortSignal] : [])];
	try {
		const found = await chord(
			async (ctx) => (await ctx.get(WorkerDefinitions, { workspace })).definition?.({ provider, model }, ctx),
			withAbortSignal(AbortSignal.any(signals), context),
		);
		// `unknown` in the contract: pi-ai's own definition.
		return found?.kind === "bound"
			? { definition: found.definition as Model<Api>, revision: found.revision }
			: undefined;
	} catch {
		context.abortSignal?.throwIfAborted();
		return undefined;
	}
}
