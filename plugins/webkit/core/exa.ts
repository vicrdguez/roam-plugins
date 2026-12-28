import { setTimeout } from "node:timers/promises";
import {
	type ErrorKind,
	type HttpResponse,
	type RequestScope,
	type SearchControls,
	type SearchHit,
	WebkitError,
} from "./domain.ts";

const advancedTool = "web_search_advanced_exa";

function record(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function invalid(): never {
	throw new WebkitError("invalid-response", "Exa returned an invalid response.");
}

function json(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return invalid();
	}
}

function errorKind(code: unknown, message: unknown): ErrorKind {
	if (code === 401 || code === 403) return "authentication";
	if (code === 402 || code === 429) return "quota";
	if (code === -32601 || code === 404) return "unsupported";
	if (code === -32602 || code === 400 || code === 422) return "config";
	if (code === 408 || code === 504) return "timeout";
	if (typeof code === "number" && code >= 500) return "network";
	const text = typeof message === "string" ? message.toLowerCase().replace(/_/g, " ") : "";
	if (/unauthorized|forbidden|invalid api key|authentication|permission denied/.test(text)) return "authentication";
	if (/rate limit|quota|too many requests|credits? exhausted/.test(text)) return "quota";
	if (/unknown tool|unsupported|not supported|tool not found/.test(text)) return "unsupported";
	if (/invalid (?:request|params|config)|bad request|missing (?:key|credential)/.test(text)) return "config";
	if (/timed out|timeout/.test(text)) return "timeout";
	return "invalid-response";
}

function providerError(code: unknown, message?: unknown): WebkitError {
	const kind = errorKind(code, message);
	if (kind === "quota")
		return new WebkitError(kind, "Exa's free search has reached its limit. Try again later or search with OpenAI.");
	return new WebkitError(kind, `Exa request failed (${kind}).`);
}

function checkStatus(response: HttpResponse, scope: RequestScope): void {
	if (response.status >= 200 && response.status < 300) return;
	const error = providerError(response.status);
	const retryAfter = response.headers["retry-after"];
	const seconds = retryAfter === undefined || retryAfter.trim() === "" ? NaN : Number(retryAfter);
	const milliseconds = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter ?? "") - scope.now();
	throw new WebkitError(
		error.failure.kind,
		error.message,
		Number.isFinite(milliseconds) ? { retryAfterMs: Math.max(0, milliseconds) } : {},
	);
}

function optionalString(item: Record<string, unknown>, key: string): string | undefined {
	const value = item[key];
	if (value === undefined) return undefined;
	if (typeof value !== "string") return invalid();
	return value.trim() && value.trim() !== "N/A" ? value.trim() : undefined;
}

function resultUrl(value: unknown): string {
	if (typeof value !== "string") return invalid();
	try {
		const url = new URL(value);
		if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return invalid();
		return value;
	} catch {
		return invalid();
	}
}

function results(value: unknown): Record<string, unknown>[] {
	if (!record(value)) return invalid();
	if (value.error !== undefined) {
		if (!record(value.error)) return invalid();
		throw providerError(value.error.code, value.error.message);
	}
	if (!Array.isArray(value.results) || !value.results.every(record)) return invalid();
	return value.results;
}

function metadata(
	item: Record<string, unknown>,
): Pick<SearchHit, "publishedDate" | "author" | "citationCount" | "doi"> {
	let publishedDate = optionalString(item, "publishedDate");
	let author = optionalString(item, "author");
	let citationCount: number | undefined;
	let doi: string | undefined;
	if (item.entities !== undefined) {
		if (!Array.isArray(item.entities) || !item.entities.every(record)) return invalid();
		const entity = item.entities.find((entry) => entry.type === "publication");
		if (entity !== undefined) {
			if (!record(entity.properties)) return invalid();
			const paper = entity.properties;
			const date = optionalString(paper, "date");
			if (paper.year !== undefined && (typeof paper.year !== "number" || !Number.isFinite(paper.year)))
				return invalid();
			publishedDate ??= date ?? (typeof paper.year === "number" ? String(paper.year) : undefined);
			if (paper.authors !== undefined) {
				if (!Array.isArray(paper.authors) || !paper.authors.every(record)) return invalid();
				const names = paper.authors.flatMap((entry) => optionalString(entry, "name") ?? []);
				if (names.length) author = names.join(", ");
			}
			if (paper.citationCount !== undefined) {
				if (
					typeof paper.citationCount !== "number" ||
					!Number.isFinite(paper.citationCount) ||
					paper.citationCount < 0
				)
					return invalid();
				citationCount = paper.citationCount;
			}
			doi = optionalString(paper, "doi");
		}
	}
	if (author) {
		const names = author
			.split(", ")
			.map((name) => name.trim())
			.filter(Boolean);
		author = names.slice(0, 3).join(", ") + (names.length > 3 ? " et al." : "");
	}
	return {
		...(publishedDate ? { publishedDate } : {}),
		...(author ? { author } : {}),
		...(citationCount !== undefined ? { citationCount } : {}),
		...(doi ? { doi } : {}),
	};
}

function mapHit(item: Record<string, unknown>): SearchHit {
	const url = resultUrl(item.url);
	const title = optionalString(item, "title") ?? new URL(url).hostname;
	const text = optionalString(item, "text") ?? "";
	if (
		item.highlights !== undefined &&
		(!Array.isArray(item.highlights) || !item.highlights.every((value) => typeof value === "string"))
	)
		return invalid();
	const highlights = (item.highlights as string[] | undefined)?.filter((value) => value.trim()).join(" ");
	return {
		url,
		title,
		snippet: highlights || text.slice(0, 1000),
		...metadata(item),
	};
}

function mcpPayload(body: string): unknown {
	let envelope: unknown;
	if (body.trimStart().startsWith("{")) envelope = json(body);
	else {
		for (const event of body.replace(/\r\n/g, "\n").split(/\n\n+/)) {
			const data = event
				.split("\n")
				.filter((line) => line.startsWith("data:"))
				.map((line) => line.slice(5).replace(/^ /, ""))
				.join("\n");
			if (!data || data === "[DONE]") continue;
			const candidate = json(data);
			if (record(candidate) && ("result" in candidate || "error" in candidate)) {
				envelope = candidate;
				break;
			}
		}
	}
	if (!record(envelope)) return invalid();
	if (envelope.jsonrpc !== undefined && envelope.jsonrpc !== "2.0") return invalid();
	if (envelope.id !== undefined && envelope.id !== 1) return invalid();
	if (envelope.error !== undefined) {
		if (!record(envelope.error)) return invalid();
		throw providerError(envelope.error.code, envelope.error.message);
	}
	const result = envelope.result;
	if (!record(result)) return invalid();
	if (result._meta !== undefined && !record(result._meta)) return invalid();
	if (record(result._meta)) {
		const limited = result._meta["ai.exa/rateLimited"];
		if (limited !== undefined && typeof limited !== "boolean") return invalid();
		if (limited) throw providerError(429);
	}
	if (result.isError !== undefined && typeof result.isError !== "boolean") return invalid();
	if (!Array.isArray(result.content) || !result.content.every((part) => record(part) && typeof part.type === "string"))
		return invalid();
	const text = result.content
		.filter((part) => part.type === "text")
		.map((part) => {
			if (typeof part.text !== "string") return invalid();
			return part.text;
		})
		.join("\n");
	if (result.isError) throw providerError(undefined, text);
	return json(text);
}

/** Exa's free search often refuses a request and takes the same one seconds later, so a short limit is waited out. */
export async function searchExa(query: string, controls: SearchControls, scope: RequestScope): Promise<SearchHit[]> {
	for (const wait of scope.settings.exaRetryMs) {
		try {
			return await searchOnce(query, controls, scope);
		} catch (error) {
			if (!(error instanceof WebkitError) || error.failure.kind !== "quota") throw error;
			if ((error.failure.retryAfterMs ?? 0) > wait) throw error;
			await setTimeout(wait, undefined, { signal: scope.signal });
		}
	}
	return searchOnce(query, controls, scope);
}

async function searchOnce(query: string, controls: SearchControls, scope: RequestScope): Promise<SearchHit[]> {
	const includeDomains = controls.domainFilter.filter((domain) => !domain.startsWith("-"));
	const excludeDomains = controls.domainFilter
		.filter((domain) => domain.startsWith("-"))
		.map((domain) => domain.slice(1));
	const days = { day: 1, week: 7, month: 30, year: 365 };
	const args = {
		query,
		type: "auto",
		numResults: controls.numResults,
		...(includeDomains.length ? { includeDomains } : {}),
		...(excludeDomains.length ? { excludeDomains } : {}),
		...(controls.recencyFilter
			? {
					startPublishedDate: new Date(scope.now() - days[controls.recencyFilter] * 86400000).toISOString(),
				}
			: {}),
	};
	const endpoint = new URL(scope.endpoints.exaMcp);
	endpoint.searchParams.set("tools", advancedTool);
	const url = endpoint.href;
	const headers = {
		"Content-Type": "application/json",
		Accept: "application/json, text/event-stream",
		"x-exa-source": "roam-webkit",
	};
	const body = {
		jsonrpc: "2.0",
		id: 1,
		method: "tools/call",
		params: {
			name: advancedTool,
			arguments: { ...args, enableHighlights: true, textMaxCharacters: 3000 },
		},
	};
	const response = await scope.http.request(
		{ url, method: "POST", headers, body: JSON.stringify(body) },
		scope.signal,
	);
	scope.signal.throwIfAborted();
	checkStatus(response, scope);
	const text = new TextDecoder().decode(response.body);
	return results(mcpPayload(text)).map(mapHit);
}
