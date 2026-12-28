// The texts people see: the setting and the transcript's lines.
import { webkit } from "./plugin.ts";

export const messages = webkit.messages({
	en: {
		title: "Web access",
		read: "See the web search setting",
		use: "Use the web",
		edit: "Change the web search setting",
		hidden: "Agents here and below don't get these web tools.",
		note: "Agents search the web, read pages, PDFs and public GitHub repositories, and gather sources about a claim.",
		provider: "Search with",
		auto: "Automatic",
		autoLine: "Your ChatGPT sign-in when there is one. Exa when there isn't, or when ChatGPT fails.",
		openai: "OpenAI",
		openaiLine: "Your OpenAI model provider only. An API key is billed for each search.",
		exa: "Exa",
		exaLine: "Exa's free search, without an account. It limits how often you can search.",
		searching: (query: string) => `Searching the web for ${query}`,
		searched: (query: string) => `Searched the web for ${query}`,
		searchingNothing: "Searching the web",
		searchedNothing: "Searched the web",
		fetching: (url: string) => `Reading ${url}`,
		fetched: (url: string) => `Read ${url}`,
		fetchingNothing: "Reading web pages",
		fetchedNothing: "Read web pages",
		reading: "Reading stored web results",
		readResults: "Read stored web results",
		checking: (claim: string) => `Gathering sources about ${claim}`,
		checked: (claim: string) => `Gathered sources about ${claim}`,
		checkingNothing: "Gathering sources",
		checkedNothing: "Gathered sources",
	},
});
