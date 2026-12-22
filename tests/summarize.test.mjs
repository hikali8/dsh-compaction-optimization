import test from "node:test";
import assert from "node:assert/strict";
import { summarizeWithHandoff } from "../lib/index.js";

const agent = () => ({
  session: {
    id: "session-test",
    requestHeader: () => ({ config: { provider: "p", model: "m" } }),
    toolHistory: () => ({ tools: [], updates: [] })
  },
  options: {}
});

const config = {
  summarizationProvider: "",
  summarizationModel: "",
  maxTokens: 4096,
  modelPolicies: []
};

function textStream(text) {
  return (async function* () {
    yield { type: "text-delta", index: 0, text };
    yield { type: "finish", reason: { kind: "stop" } };
  })();
}

function toolCallStream(id, name, args) {
  return (async function* () {
    yield { type: "tool-call-delta", index: 0, id, name, argumentsDelta: args };
    yield { type: "finish", reason: { kind: "tool-calls" } };
  })();
}

test("first compaction writes the HANDOFF from the model text output (no tools offered)", async () => {
  const calls = [];
  const ctx = { llm: { stream: (options) => { calls.push(options); return textStream("## 1. Task and Hard Constraints\n- Goal: ship it"); } } };
  const input = { messages: [
    { role: "system", content: [{ type: "text", text: "sys" }] },
    { role: "user", content: [{ type: "text", text: "please ship it" }] }
  ] };
  const result = await summarizeWithHandoff(ctx, config, input, agent(), undefined);
  assert.equal(result.summary.length, 1);
  assert.equal(result.summary[0].type, "text");
  assert.equal(result.summary[0].text, "## 1. Task and Hard Constraints\n- Goal: ship it");
  assert.equal(result.provider, "p");
  assert.equal(result.model, "m");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].purpose, "compaction");
  assert.equal(calls[0].tools, undefined);
  assert.ok(calls[0].messages.at(-1).content[0].text.includes("Output ONLY the HANDOFF document"));
});

test("later compaction edits the in-memory document through handoff_edit (no full rewrite)", async () => {
  const priorDoc = "## 2. Current State and Next Step\n- Done: old step\n- Next step: run tests";
  const input = { messages: [
    { role: "system", content: [{ type: "text", text: "sys" }] },
    { role: "user", content: [
      { type: "text", text: "This is an automatically generated checkpoint ...\n\n<compacted-summary>" },
      { type: "text", text: priorDoc },
      { type: "text", text: "</compacted-summary>" }
    ] },
    { role: "assistant", content: [{ type: "text", text: "did more work" }] }
  ] };
  const calls = [];
  let round = 0;
  const edits = [];
  const ctx = { llm: { stream: (options) => {
    calls.push(options);
    round += 1;
    if (round === 1) return toolCallStream("call-1", "handoff_edit", JSON.stringify({ action: "replace", old_str: "- Done: old step", new_str: "- Done: new step" }));
    return textStream("Handoff updated.");
  } } };
  const result = await summarizeWithHandoff(ctx, config, input, agent(), undefined);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].tools[0].name, "handoff_edit");
  const secondMessages = calls[1].messages;
  const toolResult = secondMessages.find((message) => message.role === "tool");
  assert.ok(toolResult);
  assert.equal(toolResult.toolCallId, "call-1");
  assert.ok(toolResult.content[0].text.includes("OK: replaced"));
  assert.equal(result.summary[0].text, "## 2. Current State and Next Step\n- Done: new step\n- Next step: run tests");
});

test("later compaction falls back to the model text when the tool was not used", async () => {
  const input = { messages: [
    { role: "user", content: [
      { type: "text", text: "<compacted-summary>old doc</compacted-summary>" }
    ] }
  ] };
  const ctx = { llm: { stream: () => textStream("## fresh document") } };
  const result = await summarizeWithHandoff(ctx, config, input, agent(), undefined);
  assert.equal(result.summary[0].text, "## fresh document");
});

test("an invalid replace reports an error tool result and allows the model to retry", async () => {
  const input = { messages: [
    { role: "user", content: [{ type: "text", text: "<compacted-summary>## doc\n- line: value</compacted-summary>" }] }
  ] };
  let round = 0;
  const calls = [];
  const ctx = { llm: { stream: (options) => {
    calls.push(options);
    round += 1;
    if (round === 1) return toolCallStream("call-bad", "handoff_edit", JSON.stringify({ action: "replace", old_str: "missing", new_str: "x" }));
    if (round === 2) return toolCallStream("call-ok", "handoff_edit", JSON.stringify({ action: "replace", old_str: "- line: value", new_str: "- line: updated" }));
    return textStream("Handoff updated.");
  } } };
  const result = await summarizeWithHandoff(ctx, config, input, agent(), undefined);
  const allMessages = calls[0].messages;
  const badResult = allMessages.find((message) => message.role === "tool" && message.toolCallId === "call-bad");
  assert.ok(badResult);
  assert.match(badResult.content[0].text, /replace failed/);
  const okResult = allMessages.find((message) => message.role === "tool" && message.toolCallId === "call-ok");
  assert.ok(okResult);
  assert.match(okResult.content[0].text, /OK: replaced/);
  assert.equal(result.summary[0].text, "## doc\n- line: updated");
});
