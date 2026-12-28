// The folder as people install it, with its own node_modules. Test files stay out: Roam builds only what ships.
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

export async function installed(): Promise<{ path: string; remove(): Promise<void> }> {
	const dir = await mkdtemp(join(tmpdir(), "webkit-test-"));
	const path = join(dir, "webkit");
	const root = fileURLToPath(new URL("../", import.meta.url));
	await cp(root, path, {
		recursive: true,
		filter: (source) => source !== join(root, "test") && basename(source) !== ".git",
	});
	return { path, remove: () => rm(dir, { recursive: true, force: true }) };
}
