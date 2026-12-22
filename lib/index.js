/**
 * dsh-compaction-optimization — host plugin that switches every compaction engine in
 * the process to the HANDOFF-in-conversation summarizer.
 *
 * Every shipped/third-party DSH preset (standard, ptc, minimal, cordis, and
 * plugin-declared presets such as liangshen) mounts `@deepseek-ai/dsh-compaction-basic`
 * inside its own isolated group. Instead of editing preset files, this plugin
 * replaces the methods on the shared compaction-basic class prototype, so every
 * existing and future engine instance uses the optimized definition.
 */
import BasicCompactionEngine from "@deepseek-ai/dsh-compaction-basic";
import { CompactOptimizedEngine, summarizeWithHandoff } from "./engine.js";

const PATCHED = Symbol.for("dsh-compaction-optimization.patched");

/** Replace one CompactionEngine prototype with the optimized methods (idempotent). */
export function patchEnginePrototype(proto) {
	if (!proto || proto[PATCHED] === true) return false;
	const source = CompactOptimizedEngine.prototype;
	for (const key of Object.getOwnPropertyNames(source)) {
		if (key === "constructor") continue;
		Object.defineProperty(proto, key, Object.getOwnPropertyDescriptor(source, key));
	}
	Object.defineProperty(proto, PATCHED, { value: true });
	return true;
}

// Patch the shared class immediately at module import, so already-created and
// future BasicCompactionEngine instances all resolve the optimized methods.
let patchedShared = false;
try {
	patchedShared = patchEnginePrototype(BasicCompactionEngine.prototype);
} catch (error) {
	console.error("dsh-compaction-optimization: failed to patch BasicCompactionEngine:", error);
}

export const name = "compaction-optimization";

/** Host plugin entry: also catches compaction services from any other copy of the engine class. */
export function apply(ctx) {
	ctx.on("internal/service", (serviceName, value) => {
		if (serviceName !== "compaction" || !value || typeof value !== "object") return;
		try {
			const proto = Object.getPrototypeOf(value);
			if (patchEnginePrototype(proto)) ctx.logger?.info?.("dsh-compaction-optimization: patched a compaction engine class");
		} catch (error) {
			ctx.logger?.warn?.(`dsh-compaction-optimization: failed to patch compaction service: ${error instanceof Error ? error.message : String(error)}`);
		}
	}, { global: true });
	ctx.logger?.info?.(patchedShared
		? "dsh-compaction-optimization: compaction engine patched for all presets"
		: "dsh-compaction-optimization: patcher active");
}

export default { name, apply };
export { CompactOptimizedEngine, summarizeWithHandoff };
