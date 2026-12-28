import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { ErrorLine, pageHold, SwitchRow, useAction } from "@earendil-works/pi-roam/v1/web";
import { type PreferenceControlProps, preferenceView, usePreference } from "@earendil-works/pi-roam/v1/web/preferences";
import { useLayoutEffect } from "react";
import { messages } from "./messages.ts";
import { Enabled } from "./preference.ts";
import styles from "./type.module.css";

function Typography() {
	const [enabled] = usePreference(Enabled);
	useLayoutEffect(() => {
		if (!enabled) return;
		const root = document.documentElement;
		root.classList.add(styles.active);
		return () => root.classList.remove(styles.active);
	}, [enabled]);
	return null;
}

function EnabledSwitch(row: PreferenceControlProps) {
	const [enabled, set] = usePreference(Enabled);
	const action = useAction();
	return (
		<>
			<SwitchRow
				{...row}
				checked={enabled}
				disabled={action.pending}
				onChange={(next) => action.run((ctx) => set(next, ctx))}
			/>
			<ErrorLine text={action.error} />
		</>
	);
}

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	pageHold(self, Typography);
	preferenceView(self, {
		preference: Enabled,
		title: messages.message("enabled"),
		group: messages.message("appearance"),
		description: messages.message("enabledHint"),
		component: EnabledSwitch,
	});
});
