import type { AssistantMessage, Context, StreamOptions } from "@earendil-works/pi-roam/v1/worker";
import {
	allowsDomain,
	type ErrorKind,
	type RequestScope,
	type SearchControls,
	type SearchHit,
	WebkitError,
} from "./domain.ts";

export type OpenAIRequestOptions = Pick<
	StreamOptions,
	"signal" | "onPayload" | "onProviderStreamEvent" | "onResponse" | "cacheRetention" | "maxRetries" | "timeoutMs"
>;
export interface OpenAIAccess {
	complete(context: Context, options: OpenAIRequestOptions): Promise<AssistantMessage>;
}

export function pickOpenAIModel(ids: readonly string[]): string | undefined {
	const candidates = ids
		.filter(
			(id) =>
				/^gpt-\d+(?:\.\d+)?(?:-|$)/.test(id) &&
				!/-(?:pro|ultra|cyber|healthcare|audio|realtime|image|transcribe|tts|codex|search|deep-research)(?:-|$)/.test(
					id,
				),
		)
		.sort((a, b) => b.localeCompare(a, "en", { numeric: true }));
	return (
		candidates.find((id) => /^gpt-\d+(?:\.\d+)?-luna$/.test(id)) ??
		candidates.find((id) => /^gpt-\d+(?:\.\d+)?$/.test(id)) ??
		candidates.find((id) => !id.includes("-luna-"))
	);
}

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function source(item: unknown, text?: string): SearchHit | undefined {
	if (!record(item) || typeof item.url !== "string") return;
	const url = URL.parse(item.url);
	if (!url || !["http:", "https:"].includes(url.protocol) || url.username || url.password) return;
	url.searchParams.delete("utm_source", "openai");
	const title = typeof item.title === "string" && item.title.trim() ? item.title : url.href;
	let snippet = "";
	const { start_index: start, end_index: end } = item;
	if (
		text &&
		typeof start === "number" &&
		typeof end === "number" &&
		start >= 0 &&
		end >= start &&
		end <= text.length
	) {
		snippet = text
			.slice(Math.max(0, start - 100), end + 100)
			.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
			.trim();
		if (snippet.length > 300) snippet = `${snippet.slice(0, 297)}...`;
	}
	return { title, url: url.href, snippet, ...(text !== undefined ? { generated: true } : {}) };
}

function failureKind(status: number | undefined, message: string): ErrorKind {
	if (status === 401 || status === 403) return "authentication";
	if (status === 429 || /usage[ _-]limit|rate[ _-]limit|quota/i.test(message)) return "quota";
	if (status === 408 || status === 504 || /timed? ?out/i.test(message)) return "timeout";
	if ((status && status >= 500) || /connection|network|fetch failed|server_error/i.test(message)) return "network";
	return "invalid-response";
}

export async function searchOpenAI(
	query: string,
	controls: SearchControls,
	scope: RequestScope,
): Promise<{ answer: string; hits: SearchHit[] }> {
	const access = scope.openai;
	if (!access)
		throw new WebkitError(
			"config",
			"There is no ChatGPT sign-in here. Sign in to an OpenAI model provider with ChatGPT. To use an API key instead, a person has to set web search to OpenAI.",
		);
	const allowed = controls.domainFilter.filter((d) => !d.startsWith("-"));
	const blocked = controls.domainFilter.filter((d) => d.startsWith("-")).map((d) => d.slice(1));
	const filters = {
		...(allowed.length ? { allowed_domains: allowed } : {}),
		...(blocked.length ? { blocked_domains: blocked } : {}),
	};
	const tool = { type: "web_search", ...(controls.domainFilter.length ? { filters } : {}) };
	const prompt = [
		"Search the web and give a concise answer based only on web results. Cite your sources with clickable links.",
		`Prefer around ${controls.numResults} distinct sources.`,
	];
	if (controls.recencyFilter)
		prompt.push(
			"Prefer sources from the past " +
				(controls.recencyFilter === "day" ? "24 hours" : controls.recencyFilter) +
				".",
		);
	if (allowed.length) prompt.push(`Only use sources from: ${allowed.join(", ")}.`);
	if (blocked.length) prompt.push(`Do not use sources from: ${blocked.join(", ")}.`);
	const context: Context = {
		messages: [{ role: "user", content: `${prompt.join(" ")}\n\n${query}`, timestamp: scope.now() }],
	};
	const citations: SearchHit[] = [];
	const sources: SearchHit[] = [];
	let searched = false;
	let status: number | undefined;
	const { timeoutMs } = scope.settings;
	const deadline = new AbortController();
	const timer = setTimeout(() => deadline.abort(), timeoutMs);
	const signal = AbortSignal.any([scope.signal, deadline.signal]);
	let message: AssistantMessage;
	try {
		signal.throwIfAborted();
		message = await access.complete(context, {
			cacheRetention: "none",
			maxRetries: 0,
			timeoutMs,
			signal,
			onResponse(response) {
				status = response.status;
			},
			onPayload(payload) {
				if (!record(payload)) throw new WebkitError("invalid-response", "Expected an OpenAI Responses payload.");
				const include = Array.isArray(payload.include) ? payload.include : [];
				return {
					...payload,
					store: false,
					tools: [tool],
					tool_choice: "required",
					include: [...include, "web_search_call.action.sources"],
				};
			},
			onProviderStreamEvent(event) {
				if (!record(event) || event.type !== "response.output_item.done" || !record(event.item)) return;
				const { item } = event;
				if (item.type === "web_search_call") {
					searched = true;
					if (record(item.action) && Array.isArray(item.action.sources)) {
						for (const entry of item.action.sources) {
							const hit = source(entry);
							if (hit) sources.push(hit);
						}
					}
				}
				if (item.type === "message" && Array.isArray(item.content)) {
					for (const part of item.content) {
						if (!record(part) || typeof part.text !== "string" || !Array.isArray(part.annotations)) continue;
						for (const annotation of part.annotations) {
							if (!record(annotation) || annotation.type !== "url_citation") continue;
							const hit = source(annotation, part.text);
							if (hit) citations.push(hit);
						}
					}
				}
			},
		});
		signal.throwIfAborted();
	} catch (error) {
		if (scope.signal.aborted) throw new WebkitError("cancelled", "OpenAI search was cancelled.");
		if (deadline.signal.aborted) throw new WebkitError("timeout", "OpenAI search timed out.");
		if (error instanceof WebkitError) throw error;
		throw new WebkitError("authentication", "OpenAI access was refused. Check your sign-in.");
	} finally {
		clearTimeout(timer);
	}
	if (message.stopReason === "aborted") throw new WebkitError("cancelled", "OpenAI search was cancelled.");
	if (message.stopReason === "error") {
		const kind = failureKind(status, message.errorMessage ?? "");
		// The access took credentials out of it. Its start says what to fix: a plan's limit, a model it doesn't include.
		const detail = (message.errorMessage ?? "").replace(/\s+/g, " ").trim().slice(0, 300);
		throw new WebkitError(kind, detail ? `OpenAI search failed: ${detail}` : "OpenAI search failed.");
	}
	if (!searched) throw new WebkitError("invalid-response", "OpenAI returned no web search call.");
	const hits: SearchHit[] = [];
	const seen = new Set<string>();
	for (const hit of [...citations, ...sources]) {
		if (seen.has(hit.url) || !allowsDomain(hit, controls.domainFilter)) continue;
		seen.add(hit.url);
		hits.push(hit);
		if (hits.length >= controls.numResults) break;
	}
	const answer = message.content
		.flatMap((part) => (part.type === "text" ? [part.text] : []))
		.join("\n")
		.trim();
	return { hits, answer };
}
