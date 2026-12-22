# dsh-compaction-optimization

DeepSeek Harness 的通用压缩改造插件。**不依赖任何特定 preset**：安装一次，所有模式（standard / ptc / minimal / cordis / 梁神模式 / 其他第三方 preset）的 `@deepseek-ai/dsh-compaction-basic` 引擎都会自动换成新的压缩方式。

## 它做什么

1. **全进程替换压缩引擎**：插件导入 `@deepseek-ai/dsh-compaction-basic` 的 `BasicCompactionEngine`，把 `CompactOptimizedEngine` 的方法装到它的 prototype 上（`patchEnginePrototype`，幂等）。每个 preset 的压缩组里本来挂的就是这个类，因此**已存在和之后创建的实例全部生效**，不需要改任何 preset 文件；另有 `internal/service` 监听兜底别的 engine 类副本。
2. **英文 6 段 HANDOFF 模板**（首次压缩从零写，直接落入对话的 `<compacted-summary>…</compacted-summary>`，不落盘）：
   Task and Hard Constraints / Current State and Next Step / Decisions and Key Facts / File Map / Dead Ends and Errors / Open Questions, Assumptions, Risks。
3. **之后的压缩 = 原地编辑内存文档**：摘要模型通过内部工具 `handoff_edit`（`view` / `replace`（old_str 必须唯一匹配）/ `append` / `rewrite`）修改上一份 `<compacted-summary>` 文本（最多 8 轮工具回环）；不用工具直接输出文本时回退为整篇替换。该工具只存在于压缩调用的 tools 里，主代理看不到。
4. **去掉 shrink 校验**：不再要求摘要 token 数小于被遮蔽区段；`compactPressure` 一次成功后直接返回（不再重试/抛错），并用 `autoStalled`（按 `surface.replaceGeneration`）避免对同一份摘要反复自动压缩。

## 文件

- `lib/index.js` — host 插件入口（默认导出 `{ name, apply }`）：导入时修补 `BasicCompactionEngine.prototype`，`apply` 里挂 `internal/service` 兜底监听
- `lib/engine.js` — `CompactOptimizedEngine`（从 dsh-compaction-basic 0.2.2-rc.1 复制修改）与 `summarizeWithHandoff`
- `lib/handoff.js` — 英文模板/指令、`handoff_edit` 工具 schema、`extractPriorSummary`、`applyHandoffEdit`（无 dsh 依赖，可单测）
- `tests/` — node:test：模板/解析/编辑操作、首写/工具编辑/回退/重试、prototype 补丁
- `install.mjs` — 把插件复制进 `~/.dsh/profiles/<每个 profile>/node_modules/dsh-compaction-optimization` 并往各 profile 的 `cordis.patch.yml` 插入 host 行（处理 `[]` 空文件）
- `cordis.patch.yml` + `package.json` 的 `dsh.bundle.patch` — 让本包可直接作为 bundle 被其他 DSH 安装使用

## 安装到任意 DSH（不含梁神插件的也行）

方式 A（bundle）：把本包放进 profile（`dsh plugin --profile <名> add <本包路径/包名>` 或手动拷到 `~/.dsh/profiles/<名>/node_modules/dsh-compaction-optimization`），再把 `"dsh-compaction-optimization"` 加进该 profile `package.json` 的 `dsh.profile.bundles` 数组——包自带的 `cordis.patch.yml` 会自动插入 host 行。

方式 B（手动插行）：在该 profile 的 `cordis.patch.yml` 里追加：

```yaml
- insert:
    - id: compaction-optimization
      name: dsh-compaction-optimization
```

（若该文件只有 `[]`，把 `[]` 换成上面的列表。）

然后重启 dsh host（或等待配置重载）。插件在 host 根上下文激活，与使用哪个 preset 无关。

## 本机

```powershell
node D:\你要记住我\工具\dsh-compaction-optimization\install.mjs
```

会同步到 `profiles/web` 与 `profiles/headless` 各自 node_modules 并改各自的 `cordis.patch.yml`；此前对梁神 preset `agent.cordis.yml` 的修改已还原（`compaction-basic` 原样保留）。

## 测试

```powershell
cd D:\你要记住我\工具\dsh-compaction-optimization
node --test tests/*.test.mjs
```

（`node_modules/@deepseek-ai` 是指向 dsh 安装目录的 junction，仅供本地 node 测试解析 `@deepseek-ai/*`。）
