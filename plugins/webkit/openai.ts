// The session's OpenAI login, for one web search request at a time.
//
// Roam's shared model layer (the harness's Models) sends only chat models some conversation of the session has
// selected, so a session on another provider could never search with it. This uses the model provider's own contract
// instead: ask it to authorize one request, send that request with pi-ai's OpenAI provider, keep nothing.
import { type Context, PluginError, until, type WorkspaceId, withTicks } from "@earendil-works/pi-roam/v1";
import type { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { type Api, chord, createModels, loadProvider, type Model, type Usage } from "@earendil-works/pi-roam/v1/worker";
import type { InterfaceHeld } from "@earendil-works/pi-roam/v1/worker/harness";
import type { Provider } from "./contract.ts";
import { WebkitError } from "./core/domain.ts";
import { type OpenAIAccess, pickOpenAIModel } from "./core/openai.ts";

export type Login = InterfaceHeld<typeof ModelProvider>;

/** One tool call's use of a login: what the search core calls, and what the model spent so far. */
export interface OpenAISession extends OpenAIAccess {
	readonly usage: Usage | undefined;
}

/**
 * The login a search uses, the nearest first (`held` lists it last). Automatic search takes only a ChatGPT sign-in: an
 * API key is billed for each search, which a person has to choose.
 */
export function loginFor(provider: Provider, held: readonly Login[]): Login | undefined {
	if (provider === "exa") return undefined;
	const usable = held.filter(({ granted, ref }) => {
		const { providerType, status } = ref.info.value;
		return granted.has("use") && providerType === "openai" && status === "signedIn";
	});
	const chatgpt = usable.findLast(({ ref }) => ref.info.value.method === "oauth");
	return chatgpt ?? (provider === "openai" ? usable.at(-1) : undefined);
}

/**
 * `login` for the searches of one tool call in session `workspace`, whose context is `context`. `chosen` answers the
 * login the setting gives now: a person who takes it back stops the requests of a batch that weren't sent yet.
 */
export function openaiSession(
	login: Login,
	workspace: WorkspaceId,
	chosen: () => Promise<Login | undefined>,
	context: Context,
): OpenAISession {
	let model: Promise<Model<Api>> | undefined;
	let usage: Usage | undefined;
	return {
		get usage() {
			return usage;
		},
		async complete(request, options) {
			// Queries run side by side: one lookup serves them all.
			model ??= searchModel(login, workspace, context);
			const definition = await model;
			if ((await chosen())?.thing !== login.thing)
				throw new WebkitError("config", "The web search setting or its OpenAI login changed during this search.");
			const { auth, env } = await authorize(login, context);
			const baseUrl = auth.baseUrl ?? definition.baseUrl;
			// The login goes only to OpenAI's own API, the one known to run this search.
			if (definition.api !== "openai-responses" || !isOfficial(baseUrl))
				throw new WebkitError(
					"unsupported",
					"This login doesn't use OpenAI's own API, which its web search needs.",
				);
			const provider = await loadProvider("openai");
			if (provider === undefined) throw new WebkitError("unsupported", "This Roam has no OpenAI provider.");
			const models = createModels();
			models.setProvider(provider);
			// Whatever comes back is stored and shown, so nothing passes with the credential in it.
			const secrets = [auth.apiKey, ...Object.values(auth.headers ?? {})];
			const answer = await models.complete({ ...definition, provider: provider.id, baseUrl }, request, {
				...options,
				onProviderStreamEvent: (event, model) =>
					options.onProviderStreamEvent?.(withoutSecrets(event, secrets), model),
				...(auth.apiKey === undefined ? {} : { apiKey: auth.apiKey }),
				...(auth.headers === undefined ? {} : { headers: auth.headers }),
				...(env === undefined ? {} : { env }),
			});
			usage = usage === undefined ? answer.usage : sum(usage, answer.usage);
			return withoutSecrets(answer, secrets);
		},
	};
}

/** The definition of the model that runs `login`'s searches. */
function searchModel(login: Login, workspace: WorkspaceId, context: Context): Promise<Model<Api>> {
	return chord(async (ctx) => {
		const models = await ctx.get(SessionModels, { workspace, agents: "own" });
		// Until then a login may be missing from the list only because its models are still coming.
		await until(models.complete, (complete) => complete, ctx);
		const rows = (await models.list!({}, ctx)).find(({ provider }) => provider === login.thing)?.models ?? [];
		const picked = pickOpenAIModel(rows.map(({ model }) => model));
		const model = rows.find((row) => row.model === picked)?.model;
		if (model === undefined)
			throw new WebkitError("unsupported", "This OpenAI login offers no model that can search the web.");
		// Roam's schema says `unknown`: it is pi-ai's own definition, of a chat model since the list holds no other.
		return (await models.definition!({ provider: login.thing, model }, ctx)) as Model<Api>;
	}, context);
}

/** One request's credential, refreshed by Roam's server when it expired. */
async function authorize(login: Login, context: Context) {
	const use = withTicks(login.ref, "use");
	if (use === undefined) throw new WebkitError("authentication", "Agents here may no longer use this OpenAI login.");
	try {
		return await use.authorize({}, context);
	} catch (error) {
		if (error instanceof PluginError && error.code === "pi.providers.needs-model")
			throw new WebkitError(
				"config",
				"This OpenAI provider has a custom configuration. Web search only uses one without.",
			);
		throw error;
	}
}

function isOfficial(baseUrl: string): boolean {
	const url = URL.canParse(baseUrl) ? new URL(baseUrl) : undefined;
	return url?.protocol === "https:" && url.host === "api.openai.com";
}

/** `value`, which is JSON, without any of `secrets`: a server or a transport may echo what it was sent. */
function withoutSecrets<T>(value: T, secrets: readonly (string | null | undefined)[]): T {
	const text = JSON.stringify(value);
	// As JSON spells them inside a string.
	const found = secrets.flatMap((secret) => (secret ? [JSON.stringify(secret).slice(1, -1)] : []));
	const clean = found.reduce((rest, secret) => rest.replaceAll(secret, "[redacted]"), text);
	return clean === text ? value : (JSON.parse(clean) as T);
}

function sum(a: Usage, b: Usage): Usage {
	return {
		input: a.input + b.input,
		output: a.output + b.output,
		cacheRead: a.cacheRead + b.cacheRead,
		cacheWrite: a.cacheWrite + b.cacheWrite,
		totalTokens: a.totalTokens + b.totalTokens,
		cost: {
			input: a.cost.input + b.cost.input,
			output: a.cost.output + b.cost.output,
			cacheRead: a.cost.cacheRead + b.cost.cacheRead,
			cacheWrite: a.cost.cacheWrite + b.cost.cacheWrite,
			total: a.cost.total + b.cost.total,
		},
	};
}
