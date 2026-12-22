import test from "node:test";
import assert from "node:assert/strict";
import BasicCompactionEngine from "@deepseek-ai/dsh-compaction-basic";
import { CompactOptimizedEngine, patchEnginePrototype } from "../lib/index.js";

test("importing the plugin patches BasicCompactionEngine.prototype to the optimized engine", () => {
  for (const key of ["summarize", "compactIfNeeded", "compactPressure", "compactRegion", "compactNow", "regionDependencies", "_registerAutomaticCompaction"]) {
    assert.equal(BasicCompactionEngine.prototype[key], CompactOptimizedEngine.prototype[key], key);
  }
  assert.equal(patchEnginePrototype(BasicCompactionEngine.prototype), false);
});

test("patchEnginePrototype patches any CompactionEngine-like prototype class once", () => {
  class Other { summarize() { return "old"; } }
  assert.notEqual(Other.prototype.summarize, CompactOptimizedEngine.prototype.summarize);
  assert.equal(patchEnginePrototype(Other.prototype), true);
  assert.equal(Other.prototype.summarize, CompactOptimizedEngine.prototype.summarize);
  assert.equal(Other.prototype.compactPressure, CompactOptimizedEngine.prototype.compactPressure);
  assert.equal(patchEnginePrototype(Other.prototype), false);
});
