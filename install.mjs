import { readFileSync, writeFileSync, copyFileSync, existsSync, rmSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

const here = fileURLToPath(new URL(".", import.meta.url));
const home = process.env.USERPROFILE || homedir();
const profilesDir = join(home, ".dsh", "profiles");

function copyPlugin(target) {
	mkdirSync(target, { recursive: true });
	for (const file of ["package.json", "README.md", "cordis.patch.yml"]) copyFileSync(join(here, file), join(target, file));
	const libTarget = join(target, "lib");
	rmSync(libTarget, { recursive: true, force: true });
	mkdirSync(libTarget, { recursive: true });
	for (const file of readdirSync(join(here, "lib"))) copyFileSync(join(here, "lib", file), join(libTarget, file));
}

const INSERT = "# dsh-compaction-optimization: replace every compaction engine in this profile (all presets/modes)\n- insert:\n    - id: compaction-optimization\n      name: dsh-compaction-optimization\n";

for (const entry of readdirSync(profilesDir, { withFileTypes: true })) {
	if (!entry.isDirectory()) continue;
	const profileDir = join(profilesDir, entry.name);
	const patchFile = join(profileDir, "cordis.patch.yml");
	if (!existsSync(patchFile)) continue;

	copyPlugin(join(profileDir, "node_modules", "dsh-compaction-optimization"));
	console.log("synced ->", join(profileDir, "node_modules", "dsh-compaction-optimization"));

	let text = readFileSync(patchFile, "utf8");
	if (text.includes("dsh-compaction-optimization")) { console.log("already patched:", patchFile); continue; }
	if (/^\s*\[\]\s*$/m.test(text)) text = text.replace(/^\s*\[\]\s*$/m, INSERT);
	else text = text.replace(/\s*$/, "\n") + "\n" + INSERT;
	writeFileSync(patchFile, text, "utf8");
	console.log("patched:", patchFile);
}
