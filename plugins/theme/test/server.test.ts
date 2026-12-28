// The server: it knows the switch, keeps each person's own, and still has it after a restart.
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { MyPreferences } from "@earendil-works/pi-roam/v1/preferences";
import { person as addPerson, owner, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { Enabled } from "../preference.ts";

type Person = Awaited<ReturnType<typeof owner>>;

it("saves one person's choice through a restart and leaves everyone else's off", async (t) => {
	let server = await testServer({ plugins: [fileURLToPath(new URL("../", import.meta.url))] }, context);
	t.after(() => server.close(context));
	const anna = await owner(server, context);
	const ben = await addPerson(server, { name: "Ben" }, context);
	const shows = async (who: Person, value: boolean) =>
		(await server.client(who, context)).root(async (ctx) => {
			const mine = await ctx.get(MyPreferences, { key: Enabled.name });
			// Version zero would mean that the server doesn't know the switch.
			await until(
				mine.current,
				(now) => now.version === Enabled.version && now.value === value,
				within(`the switch at ${value}`, ctx),
			);
		}, context);

	await shows(anna, false);
	await (await server.client(anna, context)).root(async (ctx) => {
		await (await ctx.get(MyPreferences, { key: Enabled.name })).set({ version: Enabled.version, value: true }, ctx);
	}, context);
	await shows(anna, true);
	await shows(ben, false);
	server = await server.restart(context);
	await shows(anna, true);
});
