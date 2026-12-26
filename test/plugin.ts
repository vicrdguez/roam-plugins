// Test the folder as shipped. The SDK in node_modules contains nested plugin roots which Roam rightly rejects.
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import type { TestContext } from "node:test";
import { fileURLToPath } from "node:url";

export async function fixture(t: TestContext) {
	const dir = await mkdtemp(join(tmpdir(), "skiff-test-"));
	t.after(() => rm(dir, { recursive: true, force: true }));
	const root = fileURLToPath(new URL("../", import.meta.url));
	const path = join(dir, "skiff");
	await cp(root, path, {
		recursive: true,
		filter: (source) => ![".git", "node_modules", "test"].includes(basename(source)),
	});
	return path;
}
