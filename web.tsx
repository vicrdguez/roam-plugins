// The place owns the switch. Each review lives in its own request, in both the conversation and the Inbox.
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
import { type Decision, NOTES_LIMIT, type Offer, Review, Skiff } from "./contract.ts";
import { messages } from "./messages.ts";

const READ = ["enabled"] as const;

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
	requestForm(self, Review, ReviewForm, { icon: DescriptionIcon, keepDraft: true });
});

type Props = MakeProps<InputOf<typeof Skiff>>;

/** Override here starts with the inherited switch. With no readable setting, Skiff starts off. */
function Make({ overrides, ...props }: Props) {
	return overrides === undefined ? <MakeForm {...props} start={false} /> : <Override {...props} thing={overrides} />;
}

function Override({ thing, ...props }: Props & { thing: ThingId }) {
	const { start } = useOverriddenStart(Skiff, props.workspace, thing, READ, ({ enabled }) => enabled, false);
	return start === undefined ? null : <MakeForm {...props} start={start} />;
}

function MakeForm({ blocked, onState, prefill, start }: Props & { start: boolean }) {
	const { t } = useMessages(messages);
	const [enabled, setEnabled] = useState(prefill?.enabled ?? start);
	useMakeState(onState, () => ({ kind: "ready", input: { enabled } }), [enabled]);
	return (
		<>
			<RowNote>{t("note")}</RowNote>
			<RowList>
				<CheckRow label={t("enabled")} checked={enabled} disabled={blocked} onChange={setEnabled} />
			</RowList>
		</>
	);
}

function Settings({ held, readOnly }: ThingSettingsProps<typeof Skiff, typeof READ>) {
	const { t } = useMessages(messages);
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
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
		</>
	);
}

// Elanor normally lets the reader tick a Markdown checklist. A review must show the ticks as offered.
const asWritten: MarkdownTasks = { ticked: new Map(), onChange: () => {} };
const selectable = { WebkitUserSelect: "text", userSelect: "text", overflowWrap: "anywhere" } as const;
const verdict = { accept: "accepted", revise: "requested", cancel: "cancelled" } as const;

/** Only the full form shows the document and offers decisions. A reread keeps the person's own draft, not stale input. */
function ReviewForm(form: RequestFormProps<Offer, Decision>) {
	const { t } = useMessages(messages);
	const { compact, openSheet, input, mine, status, canAnswer, refreshing, pending, failed, draft, setDraft, answer } =
		form;
	if (compact)
		return (
			<Button disabled={refreshing || pending} onClick={openSheet}>
				{t("show")}
			</Button>
		);
	const notes = draft?.notes ?? "";
	const revision: Decision = { choice: "revise", notes };
	const tooLong = checkValue(Review.answer, revision) !== undefined;
	const hasNotes = notes !== "";
	return (
		<Stack align="stretch" gap="medium">
			{!refreshing && (
				<div data-selectable="" style={selectable}>
					<Markdown components={imageLinks} tasks={asWritten} text={input.markdown} />
				</div>
			)}
			{!refreshing && status === "resolved" && mine && (
				<>
					<Separator />
					<Text>{t(verdict[mine.choice])}</Text>
					{mine.notes && <Text style={{ ...selectable, whiteSpace: "pre-wrap" }}>{mine.notes}</Text>}
				</>
			)}
			{status === "open" && (canAnswer || refreshing) && (
				<Stack align="stretch" gap="small" aria-busy={pending || refreshing}>
					<Separator />
					<Text>{t(hasNotes ? "clear" : "scope")}</Text>
					<TextArea
						aria-label={t("notes")}
						placeholder={t("notes")}
						value={notes}
						onValueChange={(notes) => setDraft({ choice: "revise", notes })}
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
									onClick={() => void answer({ choice: "cancel" })}
								>
									{t("cancel")}
								</Button>
								<Button
									hierarchy={hasNotes ? "primary" : "secondary"}
									disabled={pending || tooLong}
									onClick={() => void answer(revision)}
								>
									{t("revise")}
								</Button>
								<Button
									hierarchy={hasNotes ? "secondary" : "primary"}
									disabled={pending || hasNotes}
									onClick={() => void answer({ choice: "accept" })}
								>
									{t("accept", input.version)}
								</Button>
							</Stack>
						</Stack>
					)}
				</Stack>
			)}
		</Stack>
	);
}
