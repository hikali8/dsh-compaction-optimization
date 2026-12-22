/**
 * dsh-compaction-optimization — HANDOFF prompt template and in-memory edit helpers.
 *
 * The HANDOFF document lives inside the conversation: it is the text between
 * <compacted-summary> and </compacted-summary>. Nothing here touches the disk.
 */

/** Name of the tool the compaction model uses to edit the existing HANDOFF. */
export const HANDOFF_TOOL_NAME = "handoff_edit";

/** Section skeleton shared by the write and edit instructions. */
export const HANDOFF_TEMPLATE = [
	"## 1. Task and Hard Constraints",
	"- Goal: <the user's request and intent; quote key wording verbatim>",
	"- Hard constraints: <explicit must / must-not requirements, one per line>",
	"- Superseded: <requirements that no longer apply>",
	"",
	"## 2. Current State and Next Step",
	"- Done: <what is finished and verified>",
	"- In progress: <what is underway>",
	"- Next step: <the single next executable action or command>",
	"- Read first: <abs/path[:line]> — <why>",
	"",
	"## 3. Decisions and Key Facts",
	"- Decision: <what was decided> (Why: <reason>)",
	"- Fact: <paths, interfaces, versions, numbers — verbatim>",
	"",
	"## 4. File Map",
	"- <abs/path:line> — <changed or to change> (verified: passed / unverified / failed)",
	"- Verify: <command>",
	"",
	"## 5. Dead Ends and Errors",
	"- Tried: <approach> → error: `<error string>` → conclusion: <why it failed> (do not retry)",
	"- Fix: error `<error string>` → <how it was fixed>",
	"",
	"## 6. Open Questions, Assumptions, Risks",
	"- To confirm: <unresolved questions for the user>",
	"- Unverified: <assumptions> (how to verify: <method>)",
	"- Risks: <known risks>"
].join("\n");

/** Shared strictness rules appended to both instructions. */
export const HANDOFF_RULES = [
	"Rules:",
	"- Record only facts needed to continue this work: one line per item, terse bullets; no textbook concepts and no restatement of recent messages that remain after compaction.",
	"- Preserve paths, commands, error strings, identifiers, numbers, and function signatures verbatim.",
	"- Never present guesses as facts: put anything unverified in section 6 marked \"(unverified)\"; write \"(unknown)\" when truly unknown.",
	"- No code blocks except critical fragments of at most 3 lines; use `path:line` pointers instead.",
	"- Keep the document compact: aim for at most one quarter of the compacted span's estimated tokens and never exceed 8 KB.",
	"- Write in English; keep proper nouns, paths, commands, and error strings exactly as they appear in the conversation.",
	"- Never mention this compaction request or that the conversation was compacted."
].join("\n");

/** First compaction: write the HANDOFF document from scratch as the only output. */
export const HANDOFF_WRITE_INSTRUCTION = [
	"You are the compaction engine for this AI coding assistant. The conversation above is about to be replaced by a durable HANDOFF document that lets another model continue the work with no loss of essential context.",
	"",
	"Output ONLY the HANDOFF document in exactly this Markdown structure, keeping every section and its order. Write \"(none)\" for an empty section.",
	"",
	HANDOFF_TEMPLATE,
	"",
	HANDOFF_RULES,
	"- Output only the document itself: no preamble, no closing remarks, and do not call any tool."
].join("\n");

/** Later compactions: edit the existing in-memory HANDOFF through the tool. */
export const HANDOFF_EDIT_INSTRUCTION = [
	"You are the compaction engine for this AI coding assistant. A HANDOFF document already exists in this conversation: it is the text between the most recent <compacted-summary> and </compacted-summary> tags above. The messages after it are newer.",
	"",
	"Update that document IN PLACE with the `" + HANDOFF_TOOL_NAME + "` tool — do NOT paste or rewrite the whole document unless a full rewrite is truly necessary:",
	"- `replace`: old_str (must match the current document exactly once) and new_str;",
	"- `append`: text to add at the end of the document;",
	"- `rewrite`: text to replace the whole document;",
	"- `view`: return the current document text.",
	"",
	"Keep the document's existing 6-section structure and order (Task and Hard Constraints / Current State and Next Step / Decisions and Key Facts / File Map / Dead Ends and Errors / Open Questions, Assumptions, Risks), with \"(none)\" for an empty section. Merge the new information: update state and next step, add new decisions, files, errors and dead ends, delete superseded lines instead of keeping both, and keep constraints that still hold.",
	"",
	HANDOFF_RULES,
	"- When the document is updated, reply with one short line such as \"Handoff updated.\" and stop calling tools. Do not paste the document in your reply."
].join("\n");

/** Tool schema offered to the compaction model when a prior HANDOFF exists. */
export const HANDOFF_TOOL = {
	name: HANDOFF_TOOL_NAME,
	description: "Edit the in-memory HANDOFF document (the text between the most recent <compacted-summary> and </compacted-summary> tags above). Actions: replace (old_str -> new_str, old_str must match exactly once), append (text at end), rewrite (replace the whole document), view (return the current document).",
	parameters: {
		type: "object",
		additionalProperties: false,
		required: ["action"],
		properties: {
			action: { type: "string", enum: ["view", "replace", "append", "rewrite"], description: "Edit operation to apply to the HANDOFF document." },
			old_str: { type: "string", description: "replace: exact text to find in the current document; must match exactly once." },
			new_str: { type: "string", description: "replace: replacement text for old_str." },
			text: { type: "string", description: "append: text added at the end of the document. rewrite: the complete new document." }
		}
	}
};

/**
 * Concatenate the text blocks of one message.
 * @param {unknown} message - RequestMessage-like object with role and content blocks.
 * @returns {string}
 */
export function messageText(message) {
	if (!message || typeof message !== "object" || !Array.isArray(message.content)) return "";
	return message.content.filter((block) => block && block.type === "text" && typeof block.text === "string").map((block) => block.text).join("");
}

/**
 * Extract the previous HANDOFF text from the replayed summarizer messages.
 * @param {readonly unknown[]} messages - replay input messages (system + shadowed region).
 * @returns {string | null} inner summary text, or null when this is the first compaction.
 */
export function extractPriorSummary(messages) {
	if (!Array.isArray(messages)) return null;
	for (let index = messages.length - 1; index >= 0; index -= 1) {
		const message = messages[index];
		if (!message || message.role !== "user") continue;
		const match = /<compacted-summary>([\s\S]*?)<\/compacted-summary>/.exec(messageText(message));
		if (match !== null) return match[1].replace(/^\s*\n/, "").trimEnd();
	}
	return null;
}

/**
 * Apply one in-memory HANDOFF edit request.
 * @param {string} doc - current HANDOFF document text.
 * @param {unknown} rawArgs - parsed tool arguments.
 * @returns {{ doc: string, result: string, isError: boolean }}
 */
export function applyHandoffEdit(doc, rawArgs) {
	const args = rawArgs && typeof rawArgs === "object" ? rawArgs : {};
	const action = args.action;
	if (action === "view") return { doc, result: doc.length === 0 ? "(empty)" : doc, isError: false };
	if (action === "replace") {
		const oldStr = typeof args.old_str === "string" ? args.old_str : typeof args.old_string === "string" ? args.old_string : undefined;
		const newStr = typeof args.new_str === "string" ? args.new_str : typeof args.new_string === "string" ? args.new_string : undefined;
		if (oldStr === undefined || oldStr.length === 0) return { doc, result: "replace failed: old_str is required and must be non-empty. Use action \"view\" to inspect the current document.", isError: true };
		if (newStr === undefined) return { doc, result: "replace failed: new_str is required (use \"\" to delete).", isError: true };
		let count = 0;
		let at = doc.indexOf(oldStr);
		while (at !== -1) { count += 1; at = doc.indexOf(oldStr, at + oldStr.length); }
		if (count === 0) return { doc, result: "replace failed: old_str was not found in the document. Use action \"view\" to inspect the current text (whitespace and newlines must match exactly).", isError: true };
		if (count > 1) return { doc, result: "replace failed: old_str matched " + count + " times; make it longer so it matches exactly once.", isError: true };
		const next = doc.replace(oldStr, () => newStr);
		return { doc: next, result: "OK: replaced " + oldStr.length + " characters with " + newStr.length + " characters (document is now " + next.length + " characters).", isError: false };
	}
	if (action === "append") {
		const text = typeof args.text === "string" ? args.text : undefined;
		if (text === undefined || text.length === 0) return { doc, result: "append failed: text is required and must be non-empty.", isError: true };
		const next = doc.length === 0 ? text : doc.endsWith("\n") ? doc + text : doc + "\n" + text;
		return { doc: next, result: "OK: appended " + text.length + " characters (document is now " + next.length + " characters).", isError: false };
	}
	if (action === "rewrite") {
		const text = typeof args.text === "string" ? args.text : undefined;
		if (text === undefined || text.trim().length === 0) return { doc, result: "rewrite failed: text is required and must be non-empty.", isError: true };
		return { doc: text, result: "OK: rewrote the document (" + text.length + " characters).", isError: false };
	}
	return { doc, result: "Unknown action \"" + String(action) + "\". Use one of: view, replace, append, rewrite.", isError: true };
}
