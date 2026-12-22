import { cpSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";

const here = dirname(fileURLToPath(import.meta.url));
const home = process.env.USERPROFILE || homedir();
const target = join(home, ".dsh", "profiles", "web", "node_modules", "dsh-compaction-optimization");

export function sync() {
	mkdirSync(target, { recursive: true });
	for (const file of ["package.json", "README.md", "cordis.patch.yml"]) cpSync(join(here, file), join(target, file));
	const libTarget = join(target, "lib");
	rmSync(libTarget, { recursive: true, force: true });
	mkdirSync(libTarget, { recursive: true });
	for (const file of readdirSync(join(here, "lib"))) cpSync(join(here, "lib", file), join(libTarget, file));
	console.log("synced ->", target);
	return target;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) sync();
