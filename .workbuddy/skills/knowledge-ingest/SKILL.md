---
name: knowledge-ingest
description: 把新资料入库到 E:\work_station\knowledge 的 LLM Wiki：原文进 raw，整理成 wiki 页，更新 index.md 与 log.md，同步云端 knowledge 表。当用户说「入库」「记进知识库」「存为案例」「新建知识页」，或贴来产品资料、竞品信息、文案/视频转录、审核记录、投放复盘结论时使用。
---

# 知识入库（Ingest）

先完整阅读 `E:\work_station\knowledge\SCHEMA.md`，严格按它执行。

1. 判断类型：产品事实 / 竞品 / 案例 / 方法 / 规律。
2. 原文进 `knowledge/raw/`：新资料一律**新建**文件，文件名 `YYYY-MM-DD-简述.md`，写清来源（链接 / 文件 / 资料库 / 乐享 / ima / 审核记录）与日期。已有 raw 不改。
3. 读 `knowledge/index.md` 找受影响的既有页，读 `knowledge/_templates/` 对应模板。
4. 写/改 `knowledge/wiki/<类别>/<页名>.md`，带 `sources` 与 `related`：
   - 产品事实页 `status: locked`：只能从 raw 摘录，不改数值、不补 raw 没有的内容。
   - 案例页：原文/转录、为什么有效、可迁移点、合规风险；视频没转录稿不假装看过画面。
   - 新结论与旧页冲突：不静默覆盖，旧页加 `> ⚠ 冲突：…`，并在回复里提出。
5. 更新 `index.md`（一行链接 + 摘要）与 `log.md`（`## [YYYY-MM-DD] ingest | 标题`）。
6. 运行 `python scripts/sync_knowledge.py` 同步到云端 `knowledge` 表；失败重试一次，仍失败如实报告。
7. 回复：新增/更新了哪些文件，待确认或冲突事项（≤3 条）。

禁止：改 raw 原文；联网搜索补产品事实；把 Skill 写成知识页；把无出处的推断写成事实；删除案例页（只能标 `deprecated`）。
