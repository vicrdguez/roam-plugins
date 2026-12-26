// The setting lives in a place. A review belongs to the session that asked, never to the shared setting.
import {
	admin,
	bool,
	int,
	invalid,
	method,
	obj,
	oneOf,
	opt,
	type RequestId,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { AgentTools } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { skiff } from "./plugin.ts";

export const Skiff = skiff.thing("work", {
	version: 1,
	implements: AgentTools,
	override: true,
	make: { atLeast: admin, for: "people" },
	state: { enabled: bool() },
	methods: { set: method(obj({ enabled: bool() })) },
	ticks: {
		read: { label: messages.message("read"), gives: ["enabled"], atLeast: viewer },
		use: { label: messages.message("use"), gives: ["read"], atLeast: viewer, for: "agents" },
		edit: { label: messages.message("edit"), gives: ["read", "set"], atLeast: admin, for: "people" },
	},
	input: obj({ enabled: bool() }),
	seed: { name: "Skiff", input: { enabled: false } },
});

export const Artifact = { title: str({ min: 1, max: 120 }), markdown: str({ min: 1, max: 120_000 }) };
export const NOTES_LIMIT = 8000;
export const Review = skiff.request("review", {
	version: 1,
	title: messages.message("review"),
	input: obj({ ...Artifact, version: int({ min: 1 }), previous: opt(str<RequestId>()) }),
	answer: obj({ choice: oneOf("accept", "revise", "cancel"), notes: opt(str({ max: NOTES_LIMIT })) }),
	validateAnswer: (_, answer) => {
		if (answer.choice !== "revise" && answer.notes !== undefined)
			throw invalid("args", "Only revision requests send notes.");
	},
	raisedBy: "agents",
	workerRaise: true,
	answeredBy: { atLeast: admin },
	// A durable task receives the checked answer. A generic notice would start a turn even on acceptance.
	notice: false,
	describe: ({ title, version }) => `${title} · v${version}`,
});
export type Offer = Static<typeof Review.input>;
export type Decision = Static<typeof Review.answer>;

/** A stalled commitment can be continued or cancelled, never accepted as a finished artifact. */
export const Stalled = skiff.request("stalled", {
	version: 1,
	title: messages.message("stalled"),
	input: obj({ problem: str({ min: 1, max: 4000 }) }),
	answer: obj({ choice: oneOf("continue", "cancel"), notes: opt(str({ max: NOTES_LIMIT })) }),
	validateAnswer: (_, answer) => {
		if (answer.choice !== "continue" && answer.notes !== undefined)
			throw invalid("args", "Only Continue sends guidance.");
	},
	raisedBy: "agents",
	workerRaise: true,
	answeredBy: { atLeast: admin },
	notice: false,
	describe: () => "The lead stopped with work outstanding.",
});
export type StallInput = Static<typeof Stalled.input>;
export type StallDecision = Static<typeof Stalled.answer>;
