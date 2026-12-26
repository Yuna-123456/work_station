# SCHEMA · 知识库协作规范

本目录是微芯生物「西格列他钠片（双洛平）」新媒体投放的 LLM Wiki（卡帕西 LLM Wiki 模式本地化）。
人负责选资料、提问、拍板；AI 负责整理、互链、维护、体检。AI 写知识页，人读、只确认。

## 目录

- `raw/` 原始资料（只读、不可变）：说明书/临床原文、平台规则原文、审核原稿、文案与视频转录、竞品截图等。
- `wiki/` 知识页（AI 写、人读），按页类型分目录：
  - `产品事实/` 机制、适应症与用法、临床与安全性、禁用说法与边界（`status: locked`）
  - `竞品/` 一竞品一页，另设与双洛平的对比页
  - `案例/` 爆款拆解、好文案/视频样本、审核典型案例（一条一页）
  - `方法/` 审核口径、选题判断、拆解方法、投放复盘结论（可演进）
  - `规律/` 从投放数据提炼的规律（必须带时间范围与样本量）
- `_templates/` 页模板：新建页先套模板。
- `index.md` 导航：分类 + 每页一行摘要。每次 ingest 必须更新，AI 查询先读它。
- `log.md` 时间线：只追加。每条以 `## [YYYY-MM-DD] ingest|query|lint | 标题` 开头。
- `proposals/` 待用户拍板的提案（lint 结果、规则修改建议）。
- 配套 Skills：`../.workbuddy/skills/`。

## 页面格式

```markdown
---
title: 页面标题
type: product | competitor | case | method | pattern
status: draft | reviewed | locked | deprecated
updated: YYYY-MM-DD
summary: 一句话摘要（≤40 字；index 和 AI 先读它）
sources:
  - raw/xxx.md
tags: 标签1, 标签2
related:
  - 另一页的文件名（不含 .md）
---

## 小节标题
正文。引用原文写 [[raw/文件名]]，引用知识页写 [[页名]]。
```

## 命名

- 中文短名，全库唯一，不含空格与 `/ \ : * ? " < > |`。
- 产品页：`西格列他钠-主题.md`；案例页：`YYYY-MM-DD-平台-一句话.md`；竞品页：`竞品名.md`；方法页：用途命名。

## 三条操作

### Ingest（新资料进来）

1. 原文放进 `raw/` 新文件，写清来源、日期、获取方式；已有 raw 不改。
2. 读 `index.md` 找受影响的页，读 `_templates/` 对应模板。
3. 写/改 `wiki/` 页，带 `sources` 与 `related`。
4. 新结论与旧页冲突：不静默覆盖，旧页加 `> ⚠ 冲突：…` 并在回复里提出。
5. 更新 `index.md`、`log.md`。
6. 运行 `python scripts/sync_knowledge.py` 同步到云端 `knowledge` 表（页面展示用）。

### Query（找答案）

先读 `index.md` 定位 2–3 页 → 读正文 → 带引用回答（页名或 raw 出处）。有价值的回答可归档成 wiki 页（`type: method` 或 `case`）。

### Lint（体检）

- 机械检查：`python scripts/sync_knowledge.py --check`（frontmatter、断链、索引漏项、raw 出处、重名）。
- 语义检查（AI）：页面矛盾、过期（说明书/医保/平台规则）、孤儿页、缺页、方法页与审核规则是否一致。
- 产出：`proposals/YYYY-MM-DD-lint.md`，最多 5 条，每条含证据与建议；规则只提案，人确认后才改。

## 护栏（药企专用）

1. 产品事实锁定：机制/数据/适应症/用法/禁忌只能从 `raw/` 摘录，不得改写数值、不得泛化；`locked` 页改动需人确认。
2. 禁止联网搜索补产品事实；lint 不得用外部信息覆盖 raw。
3. 方法与审核标准可演进，但只能「提案 → 人确认 → 修改」，AI 不得自动改。
4. 案例页只追加、可标 `deprecated`，不删除；所有页注明来源与更新时间。
5. 竞品/其他适应症资料不得套用到本品。
6. 审核规则唯一来源仍是 `assets/pages-work.js` 的 `REVIEW_RULES` / `REVIEW_SYSTEM`；本库方法页只做索引摘要，规则改动后需同步更新方法页并记 log。

## 回流

- 审核结果、修改前后、是否采纳、后续投放数据 → 写成 `wiki/案例/` 一页（套案例页模板）。
- 飞书投放数据每月复盘一次 → 规律写入 `wiki/规律/`，并回写 `wiki/方法/` 中受影响的判断标准。
