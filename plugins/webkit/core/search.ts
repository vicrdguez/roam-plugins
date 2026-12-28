import {
	allowsDomain,
	type Failure,
	failureOf,
	type QueryResults,
	type RequestScope,
	type SearchControls,
	type SearchRequest,
	type SearchResult,
	type Transport,
	WebkitError,
} from "./domain.ts";
import { searchExa } from "./exa.ts";
import { fetchPages } from "./extract.ts";
import { searchOpenAI } from "./openai.ts";

function normalizeControls(controls: SearchControls): SearchControls {
	const numResults = Number.isFinite(controls.numResults)
		? Math.max(1, Math.min(Math.floor(controls.numResults), 20))
		: 5;
	const domains = new Set<string>();
	for (const raw of controls.domainFilter) {
		let input = raw.trim().toLowerCase();
		const excluded = input.startsWith("-");
		if (excluded) input = input.slice(1).trim();
		try {
			input = new URL(input.includes("://") ? input : `https://${input}`).hostname;
		} catch {
			throw new WebkitError("config", "A domain filter is invalid.");
		}
		input = input.replace(/^\.+|\.+$/g, "");
		if (!/^[a-z0-9][a-z0-9.-]*\.[a-z]{2,}$/i.test(input))
			throw new WebkitError("config", "A domain filter is invalid.");
		domains.add(`${excluded ? "-" : ""}${input}`);
	}
	return { ...controls, numResults, domainFilter: [...domains] };
}

function routes(request: SearchRequest, scope: RequestScope): Transport[] {
	const { settings } = scope;
	if (
		settings.provider !== "auto" &&
		request.provider &&
		request.provider !== "auto" &&
		request.provider !== settings.provider
	) {
		throw new WebkitError(
			"config",
			`Web search is set to ${settings.provider} here, so it can't use ${request.provider}.`,
		);
	}
	const selected = settings.provider !== "auto" ? settings.provider : (request.provider ?? "auto");
	if (selected !== "auto") return [selected];
	return scope.openai ? ["openai", "exa"] : ["exa"];
}

function failure(error: unknown, scope: RequestScope): Failure {
	if (!scope.signal.aborted && error instanceof Error) {
		if (error.name === "TimeoutError") return { kind: "timeout", message: "The search request timed out." };
		if (error.name === "AbortError")
			return {
				kind: "cancelled",
				message: "The search request was cancelled.",
			};
	}
	return failureOf(error, scope.signal);
}

export async function search(request: SearchRequest, scope: RequestScope): Promise<SearchResult> {
	if (!request.queries.length || request.queries.length > 8 || request.queries.some((query) => !query.trim()))
		throw new WebkitError("config", "Search requires between one and eight nonempty queries.");
	const result: SearchResult = {
		kind: "search",
		queries: [],
		documents: [],
		fetchFailures: [],
	};
	let controls: SearchControls;
	let providers: Transport[];
	try {
		controls = normalizeControls(request.controls);
		providers = routes(request, scope);
	} catch (error) {
		result.queries = request.queries.map((_query, index) => ({
			index,
			status: "failed",
			failure: failure(error, scope),
		}));
		return result;
	}
	let next = 0;
	async function work(): Promise<void> {
		while (next < request.queries.length) {
			const index = next++;
			const query = request.queries[index]!;
			let fallback: QueryResults["fallback"];
			for (const transport of providers) {
				try {
					scope.signal.throwIfAborted();
					const response =
						transport === "openai"
							? await searchOpenAI(query, controls, scope)
							: {
									hits: (await searchExa(query, controls, scope))
										.filter((hit) => allowsDomain(hit, controls.domainFilter))
										.slice(0, controls.numResults),
								};
					const value: QueryResults = { query, transport, ...response, ...(fallback ? { fallback } : {}) };
					result.queries[index] = { index, status: "ok", value };
					break;
				} catch (error) {
					const reason = failure(error, scope);
					const message = fallback ? `${reason.message} Before that: ${fallback.failure.message}` : reason.message;
					result.queries[index] = { index, status: "failed", failure: { ...reason, message } };
					if (reason.kind === "cancelled") break;
					fallback = { from: transport, failure: reason };
				}
			}
		}
	}
	await Promise.all(Array.from({ length: Math.min(3, request.queries.length) }, work));
	if (request.includeContent && !scope.signal.aborted) {
		const hits = result.queries.flatMap((item) => (item.status === "ok" ? item.value.hits : []));
		const urls = [...new Set(hits.map((hit) => hit.url))];
		if (urls.length) {
			const fetched = await fetchPages({ urls, mode: "readable", forceClone: false, redirects: "follow" }, scope);
			result.documents = fetched.documents;
			const documentIndexes = new Map<string, number>();
			for (const item of fetched.items) {
				const url = fetched.requestedUrls[item.index]!;
				if (item.status === "ok") documentIndexes.set(url, item.value);
				else result.fetchFailures.push({ url, failure: item.failure });
			}
			for (const hit of hits) {
				const documentIndex = documentIndexes.get(hit.url);
				if (documentIndex !== undefined) hit.documentIndex = documentIndex;
			}
		}
	}
	return result;
}
