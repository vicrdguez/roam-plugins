import { themePlugin } from "./plugin.ts";

export const messages = themePlugin.messages({
	en: {
		// Roam's own word: rows with the same group text share a heading.
		appearance: "Appearance",
		enabled: "Iosevka theme",
		enabledHint: "Iosevka fonts for controls, replies and code.",
	},
});
