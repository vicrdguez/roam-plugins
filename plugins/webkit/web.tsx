// The setting's page and the web tools' lines in the transcript.
import { agentTool, defineFacet, type InputOf, type ThingId, Translations } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	type MakeProps,
	PickRow,
	PublicIcon,
	RowList,
	RowNote,
	type ThingSettingsProps,
	thingPage,
	useAction,
	useMakeState,
	useMessages,
	useOverriddenStart,
} from "@earendil-works/pi-roam/v1/web";
import { type CardCall, type Label, type ToolCard, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { useState } from "react";
import { PROVIDERS, type Provider, Web } from "./contract.ts";
import { messages } from "./messages.ts";

const READ = ["provider"] as const;

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	thingPage(self, Web, {
		title: messages.message("title"),
		icon: PublicIcon,
		views: [],
		configuration: true,
		settings: { component: Settings, read: READ },
		make: { component: Make },
		hiddenLine: messages.message("hidden"),
	});
	toolCard(self, agentTool(Web.name, "search"), card("query", "searching", "searched"));
	toolCard(self, agentTool(Web.name, "fetch"), card("url", "fetching", "fetched"));
	toolCard(self, agentTool(Web.name, "check"), card("claim", "checking", "checked"));
	toolCard(self, agentTool(Web.name, "read"), {
		describe: () => ({ kind: "tool", verb: messages.message("readResults") }),
		running: () => ({ kind: "tool", verb: messages.message("reading") }),
	});
});

type Props = MakeProps<InputOf<typeof Web>>;

function Make({ overrides, ...props }: Props) {
	return overrides === undefined ? <MakeForm {...props} start="auto" /> : <Override {...props} thing={overrides} />;
}

/** An override starts from the choice it replaces. */
function Override({ thing, ...props }: Props & { thing: ThingId }) {
	const { start } = useOverriddenStart(
		Web,
		props.workspace,
		thing,
		READ,
		({ provider }) => provider,
		"auto" as Provider,
	);
	return start === undefined ? null : <MakeForm {...props} start={start} />;
}

function MakeForm({ blocked, onState, prefill, start }: Props & { start: Provider }) {
	const [provider, setProvider] = useState(prefill?.provider ?? start);
	useMakeState(onState, () => ({ kind: "ready", input: { provider } }), [provider]);
	return <Choice provider={provider} onPick={blocked ? undefined : setProvider} />;
}

function Settings({ held, readOnly }: ThingSettingsProps<typeof Web, typeof READ>) {
	const edit = readOnly ? undefined : held.can.edit;
	const action = useAction(held);
	return (
		<Choice
			provider={held.data.provider}
			pending={action.pending}
			error={action.error}
			onPick={
				edit === undefined ? undefined : (provider) => action.run((ctx) => edit.setProvider({ provider }, ctx))
			}
		/>
	);
}

function Choice({
	provider,
	onPick,
	pending,
	error,
}: {
	provider: Provider;
	onPick: ((provider: Provider) => void) | undefined;
	pending?: boolean;
	error?: string | undefined;
}) {
	const { t } = useMessages(messages);
	return (
		<>
			<RowNote>{t("note")}</RowNote>
			<RowList>
				<PickRow
					label={t("provider")}
					description={t(`${provider}Line`)}
					options={PROVIDERS.map((value) => ({ value, label: t(value) }))}
					value={provider}
					onPick={onPick}
					pending={pending}
					presentation="dropdown"
				/>
			</RowList>
			<ErrorLine text={error} />
		</>
	);
}

/** What a call is about: its settled record's `subject`, else its arguments (the first of a list). */
function subjectOf(call: CardCall, field: "query" | "url" | "claim"): string | undefined {
	const args = call.args.kind === "object" ? call.args.value : undefined;
	const list = field === "query" ? args?.queries : field === "url" ? args?.urls : undefined;
	const found = call.subject?.[field] ?? (Array.isArray(list) ? list[0] : args?.[field]);
	return typeof found === "string" && found !== "" ? found : undefined;
}

type Verb = "searching" | "searched" | "fetching" | "fetched" | "checking" | "checked";

function card(field: "query" | "url" | "claim", running: Verb, done: Verb): ToolCard {
	const label = (call: CardCall, verb: Verb): Label => {
		const object = subjectOf(call, field);
		return object === undefined
			? { kind: "search", verb: messages.message(`${verb}Nothing`) }
			: { kind: "search", verb: messages.message(verb, object), object };
	};
	return { describe: (call) => label(call, done), running: (call) => label(call, running) };
}
