// The setting lives in a place. A review belongs to the session that asked, never to the shared setting.
import {
	admin,
	arr,
	bool,
	int,
	invalid,
	method,
	nul,
	obj,
	oneOf,
	opt,
	type RequestId,
	type Static,
	str,
	viewer,
} from "@earendil-works/pi-roam/v1";
import { AgentTools, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { skiff } from "./plugin.ts";

export const SkiffV1 = skiff.thing("work", {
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

export const MODEL_LIMIT = 16;
export const ModelList = arr(ModelChoice, { max: MODEL_LIMIT });
export const ModelPools = obj({ workers: ModelList, competing: ModelList });
export type ModelPools = Static<typeof ModelPools>;
export const EMPTY_POOLS: ModelPools = { workers: [], competing: [] };

export const SkiffV2 = SkiffV1.evolve(
	(e) =>
		e
			.addState("models", ModelPools)
			.addMethod(
				"setModels",
				obj({ role: oneOf("workers", "competing"), previous: ModelList, models: ModelList }),
				nul(),
			)
			.changeTick("read", { gives: ["enabled", "models"] })
			.changeTick("edit", { gives: ["read", "set", "setModels"] }),
	{ input: obj({ enabled: bool(), models: opt(ModelPools) }) },
);

// Keep the two-list models value and method intact for existing settings and version 2 holders.
export const Skiff = SkiffV2.evolve(
	(e) =>
		e
			.addState("verification", ModelList)
			.addMethod("setVerification", obj({ previous: ModelList, models: ModelList }), nul())
			.changeTick("read", { gives: ["enabled", "models", "verification"] })
			.changeTick("edit", { gives: ["read", "set", "setModels", "setVerification"] }),
	{ input: obj({ enabled: bool(), models: opt(ModelPools), verification: opt(ModelList) }) },
);

export const Artifact = {
	title: str({ min: 1, max: 120 }),
	markdown: str({ min: 1, max: 120_000 }),
	onAccept: opt(oneOf("build", "finish")),
};
export const NOTES_LIMIT = 8000;
const reviewInput = obj({ ...Artifact, version: int({ min: 1 }), previous: opt(str<RequestId>()) });
const reviewAnswer = obj({
	choice: oneOf("accept", "build", "revise", "cancel"),
	notes: opt(str({ max: NOTES_LIMIT })),
});
export type Offer = Static<typeof reviewInput>;
export type Decision = Static<typeof reviewAnswer>;

export const Review = skiff.request("review", {
	version: 2,
	title: messages.message("review"),
	input: reviewInput,
	answer: reviewAnswer,
	// Roam validates the migrated values. V1 had no onAccept and its accept must always close.
	migrate: { input: (old) => old as Offer, answer: (old) => old as Decision },
	validateAnswer: (input, answer) => {
		if (answer.choice === "build" && input.onAccept !== "build")
			throw invalid("args", "Only an implementation plan can start a build.");
		if (answer.choice === "accept" && input.onAccept === "build")
			throw invalid("args", "This plan requires an explicit Accept & build decision.");
		if (answer.choice !== "revise" && answer.notes !== undefined)
			throw invalid("args", "Only revision requests send notes.");
	},
	raisedBy: "agents",
	workerRaise: true,
	answeredBy: { atLeast: admin },
	// Only the durable task should wake the lead, and only for a checked revision or build.
	notice: false,
	describe: ({ title, version }) => `${title} · v${version}`,
});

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
