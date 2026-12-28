// The place owns the switch and model lists. Each decision lives in its own request, in both the conversation and the Inbox.
import { imageLinks, Markdown, type MarkdownTasks } from "@earendil-works/elanor-markdown/react";
import { Button, Separator, Stack, Text, TextArea } from "@earendil-works/elanor-react";
import { checkValue, defineFacet, type InputOf, type ThingId, Translations } from "@earendil-works/pi-roam/v1";
import {
	CheckRow,
	DescriptionIcon,
	ErrorLine,
	type MakeProps,
	type RequestFormProps,
	RowList,
	RowNote,
	requestForm,
	SwitchRow,
	type ThingSettingsProps,
	thingPage,
	useAction,
	useMakeState,
	useMessages,
	useOverriddenStart,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import {
	type Decision,
	EMPTY_POOLS,
	NOTES_LIMIT,
	type Offer,
	Review,
	Skiff,
	type StallDecision,
	Stalled,
	type StallInput,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { ModelSettings } from "./model-settings.tsx";

const READ = ["enabled", "models", "verification"] as const;
const DEFAULTS: Required<InputOf<typeof Skiff>> = { enabled: false, models: EMPTY_POOLS, verification: [] };

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	thingPage(self, Skiff, {
		title: messages.message("title"),
		icon: DescriptionIcon,
		views: [],
		configuration: true,
		settings: { component: Settings, read: READ },
		make: { component: Make },
		hiddenLine: messages.message("hidden"),
	});
	const options = { icon: DescriptionIcon, keepDraft: true };
	requestForm(self, Review, (form) => <DecisionForm kind="review" form={form} />, options);
	requestForm(self, Stalled, (form) => <DecisionForm kind="stalled" form={form} />, {
		...options,
		description: StallDescription,
	});
});

type Props = MakeProps<InputOf<typeof Skiff>>;

/** An override starts from the inherited switch and model lists, then keeps its own draft. */
function Make({ overrides, ...props }: Props) {
	return overrides === undefined ? (
		<MakeForm {...props} start={DEFAULTS} />
	) : (
		<Override {...props} thing={overrides} />
	);
}

function Override({ thing, ...props }: Props & { thing: ThingId }) {
	const { start } = useOverriddenStart(Skiff, props.workspace, thing, READ, (data) => data, DEFAULTS);
	return start === undefined ? null : <MakeForm {...props} start={start} />;
}

function MakeForm({ blocked, workspace, onState, prefill, start }: Props & { start: typeof DEFAULTS }) {
	const { t } = useMessages(messages);
	const [enabled, setEnabled] = useState(prefill?.enabled ?? start.enabled);
	const [models, setModels] = useState(prefill?.models ?? start.models);
	const [verification, setVerification] = useState(prefill?.verification ?? start.verification);
	useMakeState(onState, () => ({ kind: "ready", input: { enabled, models, verification } }), [
		enabled,
		models,
		verification,
	]);
	return (
		<>
			<RowNote>{t("note")}</RowNote>
			<RowList>
				<CheckRow label={t("enabled")} checked={enabled} disabled={blocked} onChange={setEnabled} />
			</RowList>
			<ModelSettings
				workspace={workspace}
				models={{ ...models, verification }}
				blocked={blocked}
				onChange={(role, list) =>
					role === "verification" ? setVerification(list) : setModels({ ...models, [role]: list })
				}
			/>
		</>
	);
}

function Settings({ workspace, held, readOnly }: ThingSettingsProps<typeof Skiff, typeof READ>) {
	const { t } = useMessages(messages);
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	const previous = { ...held.data.models, verification: held.data.verification };
	return (
		<>
			<RowNote>{t("note")}</RowNote>
			<RowList>
				<SwitchRow
					label={t("enabled")}
					checked={held.data.enabled}
					disabled={action.pending}
					onChange={edit === undefined ? undefined : (enabled) => action.run((ctx) => edit.set({ enabled }, ctx))}
				/>
			</RowList>
			<ErrorLine text={action.error} />
			<ModelSettings
				workspace={workspace}
				models={previous}
				blocked={action.pending}
				onChange={
					edit === undefined
						? undefined
						: (role, models) =>
								action.run((ctx) =>
									role === "verification"
										? edit.setVerification({ models, previous: previous[role] }, ctx)
										: edit.setModels({ role, models, previous: previous[role] }, ctx),
								)
				}
			/>
		</>
	);
}

// Elanor normally lets the reader tick a Markdown checklist. A review must show the ticks as offered.
const asWritten: MarkdownTasks = { ticked: new Map(), onChange: () => {} };
const selectable = { WebkitUserSelect: "text", userSelect: "text", overflowWrap: "anywhere" } as const;
const plain = { ...selectable, whiteSpace: "pre-wrap" } as const;
const verdict = {
	accept: "accepted",
	build: "building",
	revise: "requested",
	continue: "continued",
	cancel: "cancelled",
} as const;

// Keep agent-supplied text out of Inbox headings. Quote it verbatim in the full form.
function StallDescription() {
	return useMessages(messages).t("unresolved");
}

type DecisionProps =
	| { kind: "review"; form: RequestFormProps<Offer, Decision> }
	| { kind: "stalled"; form: RequestFormProps<StallInput, StallDecision> };

/** Only the full form offers decisions. A reread keeps the person's own draft, not stale input. */
function DecisionForm({ kind, form }: DecisionProps) {
	const { t } = useMessages(messages);
	const review = kind === "review";
	const { compact, openSheet, mine, status, canAnswer, refreshing, pending, failed, draft } = form;
	if (compact)
		return (
			<Button disabled={refreshing || pending} onClick={openSheet}>
				{t(review ? "show" : "showProblem")}
			</Button>
		);
	const notes = draft?.notes ?? "";
	const hasNotes = notes !== "";
	const revision: Decision = { choice: "revise", notes };
	const resume: StallDecision = hasNotes ? { choice: "continue", notes } : { choice: "continue" };
	const tooLong = (review ? checkValue(Review.answer, revision) : checkValue(Stalled.answer, resume)) !== undefined;
	const label = t(review ? "notes" : "guidance");
	const action = review ? form.input.onAccept : undefined;
	const scope = action === "build" ? "buildScope" : action === "finish" ? "finishScope" : "scope";
	const hint = review ? t(hasNotes ? "clear" : scope) : t(hasNotes ? "clearGuidance" : "resume");
	return (
		<Stack align="stretch" gap="medium">
			{!refreshing &&
				(review ? (
					<div data-selectable="" style={selectable}>
						<Markdown components={imageLinks} tasks={asWritten} text={form.input.markdown} />
						{action === "build" && (
							<details>
								<summary>{t("viewSource")}</summary>
								<pre style={plain} dir="auto">
									{form.input.markdown}
								</pre>
							</details>
						)}
					</div>
				) : (
					<Stack align="stretch" gap="small">
						<Text>{t("reported")}</Text>
						<Text render={<blockquote />} data-selectable="" style={plain} dir="auto">
							{form.input.problem}
						</Text>
					</Stack>
				))}
			{!refreshing && status === "resolved" && mine && (
				<>
					<Separator />
					<Text>{t(verdict[mine.choice])}</Text>
					{mine.notes && <Text style={plain}>{mine.notes}</Text>}
				</>
			)}
			{status === "open" && (canAnswer || refreshing) && (
				<Stack align="stretch" gap="small" aria-busy={pending || refreshing}>
					<Separator />
					<Text>{hint}</Text>
					<TextArea
						aria-label={label}
						placeholder={label}
						value={notes}
						onValueChange={(notes) =>
							review ? form.setDraft({ choice: "revise", notes }) : form.setDraft({ choice: "continue", notes })
						}
						aria-invalid={tooLong}
						disabled={pending}
						rows={4}
					/>
					{!refreshing && (
						<Stack align="end" gap="small">
							{tooLong ? (
								<ErrorLine text={t("tooLong", NOTES_LIMIT)} />
							) : (
								failed && <ErrorLine text={t("failed")} />
							)}
							<Stack align="center" direction="row" gap="small" wrap="wrap">
								<Button
									hierarchy="tertiary"
									semantic="negative"
									disabled={pending || hasNotes}
									onClick={() => void form.answer({ choice: "cancel" })}
								>
									{t("cancel")}
								</Button>
								<Button
									hierarchy={hasNotes || !review ? "primary" : "secondary"}
									disabled={pending || tooLong}
									onClick={() => void (review ? form.answer(revision) : form.answer(resume))}
								>
									{t(review ? "revise" : "continue")}
								</Button>
								{review && (
									<Button
										hierarchy={hasNotes ? "secondary" : "primary"}
										disabled={pending || hasNotes}
										onClick={() => void form.answer({ choice: action === "build" ? "build" : "accept" })}
									>
										{action ? t(action) : t("accept", form.input.version)}
									</Button>
								)}
							</Stack>
						</Stack>
					)}
				</Stack>
			)}
		</Stack>
	);
}
