// The page: off until the person turns it on, and never shown on when it wasn't saved.
import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, Pi } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { useMessageText, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { PreferenceViews } from "@earendil-works/pi-roam/v1/web/preferences";
import { waitFor } from "@testing-library/dom";
import { Enabled } from "../preference.ts";
import styles from "../type.module.css";
import web from "../web.tsx";

/** The theme's row as Your settings draws it: from the registry, with its text as the person reads it. */
function Rows() {
	const text = useMessageText();
	return useRegistry(PreferenceViews)
		?.filter(({ preference }) => preference.name === Enabled.name)
		.map(({ component: Row, preference, title, description, group }) => (
			<section key={preference.name} aria-label={group && text(group)}>
				<Row label={text(title)} description={description && text(description)} />
			</section>
		));
}

const themed = () => document.documentElement.classList.contains(styles.active);
let page: PageStandIns;
beforeEach(async () => {
	assert.ok(styles.active, "the class has a name, or themed() proves nothing");
	page = await pageStandIns(
		{
			tree: { workspace: ids.workspace("root"), kind: Pi.name, name: "Root", things: [] },
			builtIns: ["things", "preferences"],
			facets: [{ name: "theme", facet: web }],
		},
		context,
	);
});
afterEach(() => page.close(context));

it("is off by default, and changes the page as the person switches it on and off", async () => {
	page.render(<Rows />);
	const toggle = await page.screen.findByRole("switch", { name: /^Iosevka theme/ });
	assert.equal(toggle.getAttribute("aria-checked"), "false");
	assert.equal(themed(), false);
	// Roam's own group: the same words put the row under its heading.
	assert.ok(page.screen.getByRole("region", { name: "Appearance" }).contains(toggle));
	await page.user.click(toggle);
	await waitFor(() => assert.equal(themed(), true));
	assert.equal(toggle.getAttribute("aria-checked"), "true");
	await page.user.click(toggle);
	await waitFor(() => assert.equal(themed(), false));
	assert.deepEqual(page.errors, []);
});

it("follows a change made in another browser", async () => {
	page.render(<Rows />);
	await page.screen.findByRole("switch");
	page.behavior.setPreference(Enabled, true);
	await waitFor(() => assert.equal(themed(), true));
});

it("says so and stays off when the choice can't be saved", async () => {
	page.behavior.failHolds(MyPreferences, "away");
	page.render(<Rows />);
	const toggle = await page.screen.findByRole("switch");
	await page.user.click(toggle);
	await page.screen.findByRole("alert");
	assert.equal(toggle.getAttribute("aria-checked"), "false");
	assert.equal(themed(), false);
});
