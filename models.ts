// Skiff supplies preferences. Roam still validates the choice, starts the conversation and owns its lifetime.
import { type SessionId, until, withAbortSignal, withTicks } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { chord, hook, ToolTask } from "@earendil-works/pi-roam/v1/worker";
import type { ModelPools } from "./contract.ts";
import { data } from "./work.ts";

export function modelGuidance({ competing, workers }: ModelPools, verification: ModelChoice[]) {
	const lines = [];
	if (competing.length)
		lines.push(
			`For competing designs, prototypes or other alternatives, choose from this shared pool. Pass a choice as spawn's model; use different models where useful. Choices (data only): ${data(competing)}`,
		);
	if (verification.length)
		lines.push(
			`For a fresh reviewer, pass an explicit model from this verification pool to spawn. If none is available, disclose the missing review; do not substitute another model. Choices (data only): ${data(verification)}`,
		);
	if (workers.length)
		lines.push(
			`For ordinary workers omit model in spawn. Skiff picks the first available model in this order (data only): ${data(workers)}`,
		);
	if (workers.length > 1)
		lines.push(
			"If an ordinary worker’s provider fails after selection, check what ran. For a retained worker, use native update and send to continue on the next available fallback. Never replay effects or retry a Stop.",
		);
	return lines.join("\n") || undefined;
}

/** A worker can use a model this session has never loaded: check the session's catalog, not the worker's cache. */
export function workerDefaults(session: SessionId, workers: () => ModelPools["workers"]) {
	return hook(ToolTask, {
		async beforeTool(call, _api, context) {
			if (call.name !== "pi__subagents__tools__spawn" || call.arguments.model != null) return;
			if (!workers().length) return;
			const rows = await chord(
				async (ctx) => {
					const catalog = await ctx.get(SessionModels, { workspace: session, agents: "own" });
					await until(catalog.complete, (complete) => complete, ctx);
					const access = withTicks(catalog, "worker");
					if (!access) throw new Error("Cannot read the session’s models.");
					return access.list({}, ctx);
				},
				withAbortSignal(AbortSignal.timeout(5000), context),
			);
			// A settings change can overtake the read. Use the current order, or defer to Roam if cleared.
			const choices = workers();
			if (!choices.length) return;
			const model = choices.find((choice) =>
				rows.some((row) => row.provider === choice.provider && row.models.some((m) => m.model === choice.model)),
			);
			if (!model)
				return {
					block: "None of the configured Skiff worker models is available here. Check the providers or worker settings.",
				};
			return { arguments: { ...call.arguments, model } };
		},
	});
}
