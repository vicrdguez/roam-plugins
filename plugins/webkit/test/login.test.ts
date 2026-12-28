// Which login a search uses. Automatic search must never spend an API key's money.
import assert from "node:assert/strict";
import { it } from "node:test";
import { type Login, loginFor } from "../openai.ts";

/** Only what the choice reads. */
const login = (thing: string, info: Partial<Login["ref"]["info"]["value"]> = {}, use = true) =>
	({
		thing,
		granted: new Set(use ? ["use"] : []),
		ref: { info: { value: { providerType: "openai", method: "oauth", status: "signedIn", ...info } } },
	}) as unknown as Login;

const key = login("key", { method: "api_key" });
const chatgpt = login("chatgpt");

it("searches automatically with a ChatGPT sign-in only", () => {
	assert.equal(loginFor("auto", [chatgpt, key]), chatgpt);
	assert.equal(loginFor("auto", [key]), undefined);
});

it("takes an API key when OpenAI was chosen and there is no ChatGPT sign-in", () => {
	assert.equal(loginFor("openai", [key]), key);
	assert.equal(loginFor("openai", [chatgpt, key]), chatgpt);
});

it("takes the nearest usable login, and none for Exa", () => {
	const nearer = login("nearer");
	assert.equal(loginFor("auto", [chatgpt, nearer]), nearer);
	const unusable = [
		login("expired", { status: "signInAgain" }),
		login("other", { providerType: "anthropic" } as never),
		login("withheld", {}, false),
	];
	assert.equal(loginFor("auto", [chatgpt, ...unusable]), chatgpt);
	assert.equal(loginFor("openai", unusable), undefined);
	assert.equal(loginFor("exa", [chatgpt]), undefined);
});
