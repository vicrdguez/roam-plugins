import type { OpenAIAccess } from "./openai.ts";
import type { Packages } from "./packages.ts";
export type Provider = "auto" | "openai" | "exa";
export type Transport = Exclude<Provider, "auto">;
export type ErrorKind =
	| "cancelled"
	| "timeout"
	| "quota"
	| "authentication"
	| "invalid-response"
	| "blocked-url"
	| "network"
	| "extraction"
	| "unsupported"
	| "not-found"
	| "config";
export interface Failure {
	kind: ErrorKind;
	message: string;
	retryAfterMs?: number;
}
export class WebkitError extends Error {
	readonly failure: Failure;
	constructor(kind: ErrorKind, message: string, details: { retryAfterMs?: number } = {}) {
		super(message);
		this.name = "WebkitError";
		this.failure = { kind, message, ...details };
	}
}
export function failureOf(error: unknown, signal?: AbortSignal): Failure {
	if (signal?.aborted) {
		if (signal.reason instanceof WebkitError && signal.reason.failure.kind === "timeout")
			return signal.reason.failure;
		return { kind: "cancelled", message: "The web request was cancelled." };
	}
	if (error instanceof WebkitError) return error.failure;
	return { kind: "network", message: "The web request failed." };
}
export const DEFAULT_LIMITS = { timeoutMs: 60_000, maxResponseBytes: 5_242_880, exaRetryMs: [2000, 4000] };
export interface Settings {
	provider: Provider;
	timeoutMs: number;
	maxResponseBytes: number;
	/** How long to wait before each new try when Exa's free search is over its limit. */
	exaRetryMs: readonly number[];
}
export interface HttpRequest {
	url: string;
	method?: "GET" | "POST";
	headers?: Record<string, string>;
	body?: string;
	maxBytes?: number;
	pdfMaxBytes?: number;
	redirects?: "follow" | "same-origin";
}
export interface HttpResponse {
	url: string;
	status: number;
	headers: Record<string, string>;
	body: Uint8Array;
}
export interface HttpClient {
	request(request: HttpRequest, signal: AbortSignal): Promise<HttpResponse>;
}
export interface Endpoints {
	exaMcp: string;
	github: string;
}
export const PRODUCTION: Endpoints = { exaMcp: "https://mcp.exa.ai/mcp", github: "https://api.github.com" };
export interface RequestScope {
	packages: Packages;
	openai?: OpenAIAccess;
	settings: Settings;
	signal: AbortSignal;
	http: HttpClient;
	endpoints: Endpoints;
	now: () => number;
	tempRoot?: string;
}
export interface SearchControls {
	numResults: number;
	domainFilter: string[];
	recencyFilter?: "day" | "week" | "month" | "year";
}
export interface SearchRequest {
	queries: string[];
	provider?: Provider;
	controls: SearchControls;
	includeContent: boolean;
}
export interface SearchHit {
	url: string;
	title: string;
	snippet: string;
	generated?: true;
	publishedDate?: string;
	author?: string;
	citationCount?: number;
	doi?: string;
	documentIndex?: number;
}
export interface QueryResults {
	query: string;
	transport: Transport;
	hits: SearchHit[];
	answer?: string;
	fallback?: { from: Transport; failure: Failure };
}
export type ItemOutcome<T> =
	| { index: number; status: "ok"; value: T }
	| { index: number; status: "failed"; failure: Failure };
export interface SourceDocument {
	url: string;
	title: string;
	text: string;
	format: "markdown" | "text" | "raw";
	extractor: "readability" | "rsc" | "defuddle" | "pdf" | "github-api" | "github-clone" | "http";
	truncated: boolean;
	publishedDate?: string;
	localPath?: string;
}
export interface FetchRequest {
	urls: string[];
	mode: "readable" | "raw";
	forceClone: boolean;
	redirects: "follow" | "same-origin";
}
export interface SearchResult {
	kind: "search";
	documents: SourceDocument[];
	queries: ItemOutcome<QueryResults>[];
	fetchFailures: { url: string; failure: Failure }[];
}
export interface FetchResult {
	kind: "fetch";
	requestedUrls: string[];
	documents: SourceDocument[];
	items: ItemOutcome<number>[];
}
export interface Passage {
	url: string;
	text: string;
	start?: number;
	end?: number;
	contentHash: string;
	origin: "page" | "snippet";
}
export interface EvidenceRequest {
	claim: string;
	queries: string[];
	provider?: Provider;
	controls: SearchControls;
}
export interface EvidenceResult {
	kind: "evidence";
	claim: string;
	assessment: "unassessed";
	documents: SourceDocument[];
	queries: ItemOutcome<QueryResults>[];
	passages: Passage[];
	fetchFailures: Failure[];
}
export type ResearchResult = SearchResult | FetchResult | EvidenceResult;
export interface Snapshot {
	id: string;
	createdAt: string;
	result: ResearchResult;
}
export interface RetrievalRequest {
	responseId: string;
	query?: string;
	queryIndex?: number;
	url?: string;
	urlIndex?: number;
	offset: number;
	limit: number;
	findText?: string[];
	findMode: "exact" | "case-insensitive" | "fuzzy";
}
export interface Retrieval {
	text: string;
	truncated: boolean;
	nextOffset?: number;
	total?: number;
}

export function allowsDomain(hit: SearchHit, filters: string[]): boolean {
	const hostname = new URL(hit.url).hostname.toLowerCase().replace(/\.$/, "");
	const matches = (domain: string) => hostname === domain || hostname.endsWith(`.${domain}`);
	const included = filters.filter((domain) => !domain.startsWith("-"));
	const excluded = filters.filter((domain) => domain.startsWith("-")).map((domain) => domain.slice(1));
	return (!included.length || included.some(matches)) && !excluded.some(matches);
}
