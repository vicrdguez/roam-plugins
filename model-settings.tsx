import { IconButton, Stack } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ArrowDownwardIcon,
	ArrowUpwardIcon,
	CloseIcon,
	ErrorLine,
	RowHeading,
	RowList,
	RowNote,
	useMessages,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { MODEL_LIMIT, type ModelPools } from "./contract.ts";
import { messages } from "./messages.ts";

type Pools = ModelPools & { verification: ModelChoice[] };
type Role = keyof Pools;
type Change = (role: Role, list: ModelChoice[]) => void;

export function ModelSettings({
	workspace,
	models,
	blocked,
	onChange,
}: {
	workspace: WorkspaceId;
	models: Pools;
	blocked: boolean;
	onChange: Change | undefined;
}) {
	const { t } = useMessages(messages);
	const place = useWorkspace(workspace, ["info"]);
	const ready = place.kind === "ready";
	const offered = useSessionModels(
		ready ? workspace : undefined,
		ready && place.held.data.info.kind === SessionWorkspace.name ? "own" : "new",
	);
	const status = ready ? offered : place;
	const rows = status.kind === "ready" ? status.rows : status.kind === "loading" ? undefined : [];
	return (
		<div inert={blocked}>
			<ErrorLine
				text={status.kind === "failed" ? status.error : status.kind === "unavailable" ? status.why : undefined}
			/>
			{onChange && status.kind === "ready" && !status.rows.some((row) => row.models.length) && (
				<RowNote>{t("noModels")}</RowNote>
			)}
			{(["workers", "competing", "verification"] as const).map((role) => (
				<ModelList key={role} pool={role} list={models[role]} rows={rows} onChange={onChange} />
			))}
		</div>
	);
}

/** A chosen model stays in its own picker, but not in another slot of the same list. */
export function ModelList({
	pool: role,
	list,
	rows,
	onChange,
}: {
	pool: Role;
	list: ModelChoice[];
	rows: readonly ProviderRows[] | undefined;
	onChange: Change | undefined;
}) {
	const { t } = useMessages(messages);
	const ordered = role === "workers";
	function available(current: ModelChoice | null) {
		return rows?.map((row) => ({
			...row,
			models: row.models.filter(
				({ model }) =>
					!list.some((item) => item !== current && item.provider === row.provider && item.model === model),
			),
		}));
	}

	function controls(index: number, label: string) {
		if (!onChange || rows === undefined) return undefined;
		const rest = list.toSpliced(index, 1);
		const button = { hierarchy: "tertiary", density: "compact" } as const;
		const move = (to: number) => onChange(role, rest.toSpliced(to, 0, list[index]));
		return (
			<Stack direction="row" gap="xSmall">
				{ordered && list.length > 1 && (
					<>
						<IconButton
							{...button}
							aria-label={t("up", label)}
							disabled={index === 0}
							onClick={() => move(index - 1)}
						>
							<ArrowUpwardIcon />
						</IconButton>
						<IconButton
							{...button}
							aria-label={t("down", label)}
							disabled={index === list.length - 1}
							onClick={() => move(index + 1)}
						>
							<ArrowDownwardIcon />
						</IconButton>
					</>
				)}
				<IconButton {...button} aria-label={t("remove", label)} onClick={() => onChange(role, rest)}>
					<CloseIcon />
				</IconButton>
			</Stack>
		);
	}

	const remaining = onChange && list.length < MODEL_LIMIT ? available(null) : undefined;
	return (
		<section aria-label={t(role)}>
			<RowHeading>{t(role)}</RowHeading>
			<RowNote>{t(`${role}Note`)}</RowNote>
			{list.map((choice, index) => {
				const label = ordered ? (index === 0 ? t("primary") : t("fallback", index)) : t("option", index + 1);
				return (
					<div key={`${choice.provider}:${choice.model}`}>
						<RowNote end={controls(index, label)}>{label}</RowNote>
						<RowList>
							<ModelPicker
								variant="rows"
								models={available(choice)}
								value={choice}
								onChange={onChange && ((next) => onChange(role, list.with(index, next)))}
							/>
						</RowList>
					</div>
				);
			})}
			{onChange && remaining?.some((row) => row.models.length) && (
				<>
					<RowNote>{t("addModel")}</RowNote>
					<RowList>
						<ModelPicker
							variant="rows"
							models={remaining}
							value={null}
							onChange={(next) => onChange(role, [...list, next])}
						/>
					</RowList>
				</>
			)}
			{list.length === MODEL_LIMIT && <RowNote>{t("full", MODEL_LIMIT)}</RowNote>}
		</section>
	);
}
