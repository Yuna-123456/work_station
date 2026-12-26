---
name: knowledge-lint
description: 知识库体检（Lint）：机械校验 + 语义检查，找页面矛盾、过期、孤儿页、缺口、方法页与审核规则不一致，输出待拍板提案。当用户说「知识库体检」「lint」「检查知识库」「知识库复盘」时使用。
---

先读 `knowledge/SCHEMA.md` 与 `knowledge/index.md`，再执行：

1. 机械检查：`python scripts/sync_knowledge.py --check`。
2. 语义检查：
   - 矛盾：页与页、页与 raw 是否冲突（尤其说明书数据、适应症边界、日期）。
   - 过期：竞品医保/价格、平台规则、说明书更新、sources 失效。
   - 孤儿/缺口：无入链的页；被提到却没有页的概念；长期为空的分类（竞品/案例/规律）。
   - 一致性：`assets/pages-work.js` 的 REVIEW_RULES 与 `wiki/方法/短视频脚本审核口径.md` 是否一致。
3. 产出：
   - 提案写入 `knowledge/proposals/YYYY-MM-DD-lint.md`，最多 5 条，每条：问题页 / 证据 / 建议动作 / 优先级。
   - `log.md` 追加 `## [YYYY-MM-DD] lint | 一句话结果`。
   - 回复：一句总结 + 需要用户拍板的提案（≤5 条）。

禁止：联网搜索补产品事实；自动改 locked 页或审核规则；为凑数提无证据的问题；一次提超过 5 条。
