import test from "node:test";
import assert from "node:assert/strict";
import { HANDOFF_TOOL, HANDOFF_TOOL_NAME, HANDOFF_WRITE_INSTRUCTION, HANDOFF_EDIT_INSTRUCTION, HANDOFF_TEMPLATE, HANDOFF_RULES, extractPriorSummary, applyHandoffEdit } from "../lib/handoff.js";

test("template is the 6-section English handoff structure", () => {
  const sections = HANDOFF_TEMPLATE.split("\n").filter((line) => line.startsWith("## "));
  assert.deepEqual(sections, [
    "## 1. Task and Hard Constraints",
    "## 2. Current State and Next Step",
    "## 3. Decisions and Key Facts",
    "## 4. File Map",
    "## 5. Dead Ends and Errors",
    "## 6. Open Questions, Assumptions, Risks"
  ]);
  assert.ok(HANDOFF_WRITE_INSTRUCTION.includes(HANDOFF_TEMPLATE));
  assert.ok(HANDOFF_WRITE_INSTRUCTION.includes(HANDOFF_RULES));
  assert.ok(HANDOFF_EDIT_INSTRUCTION.includes(HANDOFF_TOOL_NAME));
  assert.ok(HANDOFF_EDIT_INSTRUCTION.includes("in place".toUpperCase()) || HANDOFF_EDIT_INSTRUCTION.includes("IN PLACE"));
  assert.equal(HANDOFF_TOOL.name, HANDOFF_TOOL_NAME);
  assert.ok(Array.isArray(HANDOFF_TOOL.parameters.properties.action.enum));
});

test("extractPriorSummary finds the inner text of the last compacted-summary", () => {
  const prior = "## 1. Task and Hard Constraints\n- Goal: keep working";
  const messages = [
    { role: "system", content: [{ type: "text", text: "sys" }] },
    { role: "user", content: [{ type: "text", text: "earlier user message" }] },
    { role: "user", content: [
      { type: "text", text: "This is an automatically generated checkpoint ...\n\n<compacted-summary>" },
      { type: "text", text: prior },
      { type: "text", text: "</compacted-summary>" }
    ] }
  ];
  assert.equal(extractPriorSummary(messages), prior);
});

test("extractPriorSummary returns null when no checkpoint exists", () => {
  assert.equal(extractPriorSummary([{ role: "user", content: [{ type: "text", text: "hello" }] }]), null);
  assert.equal(extractPriorSummary([]), null);
});

test("applyHandoffEdit replace requires a unique exact match", () => {
  const doc = "## 2. Current State and Next Step\n- Done: old\n- Next step: run tests";
  const ok = applyHandoffEdit(doc, { action: "replace", old_str: "- Done: old", new_str: "- Done: new" });
  assert.equal(ok.isError, false);
  assert.equal(ok.doc, "## 2. Current State and Next Step\n- Done: new\n- Next step: run tests");

  const missing = applyHandoffEdit(doc, { action: "replace", old_str: "nope", new_str: "x" });
  assert.equal(missing.isError, true);
  assert.equal(missing.doc, doc);

  const dupDoc = "a\na";
  const dup = applyHandoffEdit(dupDoc, { action: "replace", old_str: "a", new_str: "b" });
  assert.equal(dup.isError, true);
  assert.equal(dup.doc, dupDoc);

  const emptyOld = applyHandoffEdit(doc, { action: "replace", old_str: "", new_str: "x" });
  assert.equal(emptyOld.isError, true);
});

test("applyHandoffEdit supports append, rewrite, view and rejects unknown actions", () => {
  const doc = "## 1. Task and Hard Constraints\n- Goal: x";
  const appended = applyHandoffEdit(doc, { action: "append", text: "- New line" });
  assert.equal(appended.isError, false);
  assert.equal(appended.doc, doc + "\n- New line");

  const rewritten = applyHandoffEdit(doc, { action: "rewrite", text: "## fresh" });
  assert.equal(rewritten.isError, false);
  assert.equal(rewritten.doc, "## fresh");

  const view = applyHandoffEdit(doc, { action: "view" });
  assert.equal(view.isError, false);
  assert.equal(view.result, doc);

  const bad = applyHandoffEdit(doc, { action: "delete" });
  assert.equal(bad.isError, true);
  assert.equal(bad.doc, doc);
});
