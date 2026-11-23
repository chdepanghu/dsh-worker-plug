# 工作台功能升级迭代方案设计

> 目标：把外部开源 AI 开发工作台里**真正被验证好用**的能力，映射到现有 DSH 工作台（`dsh-requirement-dev-workbench`）的改造上，形成可分阶段落地、每阶段可验收的迭代计划。
>
> 调研时间：2026-11。所有外部结论都附了来源链接，标注为「外部证据」；对现有工作台的判断标注为「现状」。

---

## 一、调研结论：开源 AI 开发工作台在哪些地方真正好用

分五类，每类只保留「用户反复提到有用」的，剔除营销话术。

### 1. 规范驱动 + 状态机（最被推崇）

**外部证据**
- [OpenSpec 三阶段工作流](https://developer.aliyun.com/article/1746061)：Propose → Apply → Archive 强制工作流，宣称把返工率降到 1/3 以下。关键点不在"写文档"，而在**规范是写给 AI 读的**：模型能在生成时引用它、对照它自检、在新会话里借它恢复上下文。
- [OpenSpec 进阶（Core / Expanded 双模式）](https://cloud.tencent.cn/developer/article/2663958)：制品之间有 DAG 依赖，每个制品有 `BLOCKED / READY / DONE` 三态；复杂变更走逐步确认，简单需求走一步创建。
- [temple8](https://pypi.org/project/temple8/8.5.0/)：用状态机替代自由发挥的 agent 编排——每个状态声明**谁负责、能读什么、必须产出什么、什么条件才能进入下一状态**，"没有 agent 靠猜决定下一步，没有步骤能被跳过"。
- [vibe-ipd](https://pypi.org/project/vibe-ipd/1.0.5/)：在 Spec Kit 基础上加 IPD 阶段门禁（TR0–TR6）。

**值得抄的**：把流程做成**有状态、有门禁、可中断续跑**的机器，而不是一段提示词。制品有依赖关系和状态，而不是一堆散文件。

**现状**：工作台有「AI 全流程」模块（四段流水线 + 阶段指令），也有 `/spec-scan`、`/spec-read` 能读 spec 制品。但：
- 阶段推进靠人点「发送指令」，**没有状态机**，刷新/关掉就不知道停在哪
- 制品没有 BLOCKED/READY/DONE 概念，没有归档环节
- 没有「变更意图判断」（该更新现有变更还是新建一个）

---

### 2. 多角色流水线 + 审查与执行分离（可靠性核心）

**外部证据**
- [Forge](https://pypi.org/project/forge-orchestrator/0.1.0b10/)：把 CLI agent 编排成固定角色序列 Critic → Architect → Planner → Executor → Tester → Reviewer，强调**差分优先的对抗式评审**、真实运行时验证、完整人在环（human-in-the-loop）。
- [Reviewer Agent: Separate Builder from Marker](https://github.com/rohitg00/ai-engineering-from-scratch/blob/8afa245ebc2e8861480edf8c4911a2b6d9769688/phases/14-agent-engineering/39-reviewer-agent/docs/en.md)：**写代码的 agent 不能给自己打分**。评审必须是第二个回路：不同 system prompt、不同目标、只读访问 builder 的产物。builder 与 reviewer 之间的差距正是可靠性的来源。
- [Factory / Devin 类平台](https://globalaiproductindex.com/pt/alternatives/jules/)：ticket → PR、并行任务、企业级权限与审计。

**值得抄的**：角色可以少，但**审查必须独立于实现**，且评审要输出结构化结论（维度打分 + 结论），而不是口头"看起来没问题"。

**现状**：刚建的「工作台功能开发组」（产品经理 → 资深开发 → 测试工程师）方向正确。但：
- 仍是**软约束**：流程写在提示词里，没有任何机制阻止开发跳过产品经理直接改代码
- 没有结构化评审产物落盘，报告是聊天记录，不可检索、不可对比
- 测试环节没有强制"通过/不通过/未验证"三分类的机读格式

---

### 3. 可观测性：轨迹、成本、评测（被低估但高频提及）

**外部证据**
- [Veekshana](https://pypi.org/project/veekshana-server/0.2.0/)：开源 AI agent 可观测性——traces、cost/token 统计、eval 打分；支持标准 OTLP/HTTP，可接任意 OpenTelemetry exporter。
- [AgentTracer](https://pypi.org/project/agenttracer-ai/)：记录子 agent 分支（fork_span）、模型调用、工具调用、合并点，形成完整轨迹树。
- [Agent Control Room](https://pypi.org/project/agentcontrolroom/)：一行装饰器开启追踪，兼容多种框架。

**值得抄的**：每次 AI 执行的**输入、工具调用、产出、耗时、token 成本**都要留痕，且能按任务/模块聚合。没有这个，"哪一步最烧钱/最容易出错"永远靠猜。

**现状**：工作台有 `runs.jsonl` 执行记录（任务级），但只有状态和结论，**没有 token/耗时/工具调用轨迹**，无法回答"这次需求一共跑了多少轮、花了多少"。

---

### 4. 并发与隔离（规模化前提）

**外部证据**
- [Sandcastle](https://pypi.org/project/sandcastle-ai/0.40.4/)：本地样板起来是 SQLite + 进程内队列 + 本地文件，加连接串就能升级到 Postgres + Redis + S3 的分布式形态——**同一套代码不同规模**。
- Cursor / Devin Desktop 类产品：云端子 agent、并行任务。

**值得抄的**：并发要有，但**本地优先、可降级**。个人工作台不需要一上来就上队列和数据库。

**现状**：工作台是单实例本地服务，表读取有内存+磁盘缓存与并发合并（`inflightReads`）。但没有任务级的并发执行，一次只能跑一条流水线。

---

### 5. 人机协作的"可介入点"（信任前提）

**外部证据**
- [KDnuggets 实测](https://www.kdnuggets.com/i-tested-5-ai-coding-assistants-for-a-month-heres-what-i-actually-found)：自主性在明确任务上很有效，在模糊任务上很危险——"会悄悄改动我没让它动的东西"。
- Forge：完整人在环；OpenSpec：任何产物写出前必须与用户确认。

**值得抄的**：默认**关键节点必须停下来等人确认**（改代码前、写数据前、跨模块影响前），而不是跑完再说。

**现状**：工作台已有"回写飞书先弹确认"、"模块设置只改自己"等局部约束，但没有统一的介入点机制。

---

## 二、现状盘点：工作台已经有什么

| 能力 | 现状 | 缺口 |
|---|---|---|
| 需求/任务表读写 | ✅ 飞书多维表格，模块级数据源 | 无 |
| 视图（清单/看板/进度） | ✅ 三种视图 + 筛选分组 | 无 |
| 专家与专家团 | ✅ 别名·职务，全局/项目双作用域 | 无 |
| AI 全流程 | ⚠️ 四段流水线，提示词驱动 | 无状态机、无续跑、无归档 |
| spec 制品 | ⚠️ `/spec-scan`、`/spec-read` 只读 | 不产出、不校验、不归档 |
| 执行记录 | ⚠️ `runs.jsonl` 任务级 | 无轨迹、无成本、无工具调用 |
| 质量门禁 | ❌ | 全靠提示词约束 |
| 并发执行 | ❌ | 单流水线串行 |
| 数据可靠性 | ⚠️ 配置文件直写 | 无版本、无回滚、无备份 |

> 数据可靠性单独强调：本周期已经踩到「改一个模块目录影响到别人」「验证时污染真实数据」。升级方案必须把**数据安全**列为第一优先级，而不是事后补。

---

## 三、升级方案总览

按「先修地基 → 再上能力 → 后做体验」排序，共 4 个阶段。每个阶段独立可交付、可回滚。

```
阶段 0  数据安全与可回溯      ← 必须最先做
阶段 1  规范驱动状态机        ← 核心能力
阶段 2  质量门禁与独立评审    ← 可靠性
阶段 3  可观测性与并发        ← 规模化
```

优先级依据：阶段 0 是其他一切的前提（没有可靠数据，其余都是空中楼阁）；阶段 1 是用户感知最强的差异点；阶段 2 决定"AI 产出能不能被信任"；阶段 3 在单人场景收益递减，最后做。

---

## 四、阶段 0：数据安全与可回溯

### 目标
任何一次配置变更都可审计、可回滚；任何验证都不污染真实数据。

### 设计

**0.1 配置变更日志与快照**

- 所有写 `view.json` / `settings.json` 的操作，先写一份快照到 `snapshots/<UTC时间戳>-<操作>.json`
- 保留最近 N 份（默认 50），超出按时间清理
- 新增接口：
  - `GET /snapshots` — 列出快照
  - `POST /snapshots/restore` — 恢复到指定快照（恢复前先给当前状态再打一份快照，保证可反悔）

**0.2 变更来源标记**

- 每次写配置时记录 `source`: `ui:module-dir` / `ui:settings` / `api` / `test`
- 快照与日志都带来源，排查时能直接看出"是谁改的"

**0.3 测试隔离护栏**

- 服务端启动时读取 `DSH_RDW_ROOT`，若存在则整体切到该数据根
- smoke 测试与任何自动化验证**必须**带这个变量，否则拒绝运行写操作的用例
- 这条直接来自本周期的事故：验证脚本读写到了用户真实配置

**0.4 恢复入口**

- 设置页加「数据快照」区：列出快照、显示每次改了什么字段（diff）、一键恢复
- 模块工作区弹窗里显示"上次变更时间与来源"

### 验收标准

| 编号 | 场景 | 期望 |
|---|---|---|
| 0-1 | 改模块目录 | 生成一份快照，含 diff 与来源 |
| 0-2 | 快照恢复到上一版 | 模块目录回退，其他模块不受影响 |
| 0-3 | 设置 `DSH_RDW_ROOT` 后跑测试 | 真实配置文件的 mtime 不变 |
| 0-4 | 连续改 60 次 | 快照只保留最近 50 份 |

### 风险
- 快照体积：配置是小 JSON，忽略不计
- 恢复的原子性：先写临时文件再 rename，避免半截文件

---

## 五、阶段 1：规范驱动状态机

### 目标
把「AI 全流程」从提示词驱动升级为**有状态、有门禁、可续跑**的流水线。

### 设计

**1.1 流水线状态机**

数据模型（`flows.jsonl` 升级）：

```json
{
  "id": "flow-20261123-xxx",
  "requirementId": "recxxx",
  "profile": "feature | fix | refactor",
  "stage": "propose",
  "artifacts": [
    { "kind": "proposal", "status": "done", "path": "...", "hash": "..." },
    { "kind": "specs",    "status": "blocked", "dependsOn": ["proposal"] },
    { "kind": "design",   "status": "blocked", "dependsOn": ["proposal"] },
    { "kind": "tasks",    "status": "blocked", "dependsOn": ["specs", "design"] }
  ],
  "state": "running | awaiting-confirm | blocked | done | aborted",
  "updatedAt": "..."
}
```

制品三态：`blocked`（依赖未完成）/ `ready`（可创建）/ `done`（文件已存在且校验通过）。

**1.2 制品 DAG 与并行**

- `proposal` 完成后，`specs` 与 `design` 可**并行**生成
- `tasks` 依赖 `specs` 与 `design` 都完成
- 状态转换由服务端统一判定，前端只展示，不自行推进

**1.3 断点续跑**

- 每条流水线可在任意阶段关闭页面，重新打开时从 `state` 与 `artifacts` 恢复
- 新增 `POST /flow/resume`：检查制品完整性，跳到第一个未完成阶段

**1.4 变更意图判断**

落地 OpenSpec 的判断原则：

| 情况 | 动作 |
|---|---|
| 意图没变、范围缩小、实现中发现偏差 | **更新现有变更** |
| 意图根本变化、范围膨胀成另一件事 | **新建变更** |

界面上给一次明确选择，并给出建议理由（不强制，但默认高亮推荐项）。

**1.5 归档**

- 全部制品 `done` 且验收通过后，`archive` 阶段把变更目录移到 `archive/<日期>-<id>/`
- 归档前校验规格与代码一致性，不一致则阻止并提示

**1.6 轻/重双模式**

- `core`：proposal → apply → archive（简单需求）
- `expanded`：逐步创建 + 每步确认（复杂需求）
- 由需求体量自动建议，用户可覆盖

### 验收标准

| 编号 | 场景 | 期望 |
|---|---|---|
| 1-1 | 创建流水线 | `proposal` 为 ready，其余为 blocked |
| 1-2 | proposal 完成 | specs 与 design 同时变 ready |
| 1-3 | 中途关页面再打开 | 恢复到原阶段，制品状态不丢 |
| 1-4 | 意图膨胀 | 提示"建议新建变更"并给出理由 |
| 1-5 | 归档时规格与代码不一致 | 阻止归档并指出不一致项 |

### 风险
- 状态机与提示词可能冲突：**状态机是唯一权威**，提示词只描述"本阶段该做什么"
- 制品校验需要读工程文件，注意权限与路径越界

---

## 六、阶段 2：质量门禁与独立评审

### 目标
让"AI 说做完了"变成"有证据证明做完了"。

### 设计

**2.1 门禁模型**

每个阶段出口设门禁，未通过不能进入下一阶段：

| 阶段 | 门禁 |
|---|---|
| 实现完成 | 语法检查通过 + 测试通过数上报 + 改动文件清单 |
| 评审 | 独立 reviewer 输出结构化结论 |
| 测试 | 按验收标准逐条：通过/不通过/未验证，不通过含复现步骤 |
| 交付 | 无阻塞缺陷 + 证据齐全（日志/截图路径） |

**2.2 评审独立性**

- reviewer 使用**不同角色定义**，且**只读**访问实现产物
- 评审输出结构化 JSON：`{ verdict, dimensions: [{name, score, note}], findings: [{id, severity, problem, requiredFix}] }`
- `needs_revision` / `reject` 必须附 findings，空 findings 拒绝通过

**2.3 测试证据留存**

- 测试报告落盘 `<root>/reports/<flowId>-<日期>.md`
- 截图路径必须真实存在，否则视为未验证
- 报告在「AI 全流程」模块里可回看、可对比历次结果

**2.4 门禁可视化**

- 流水线卡片显示每个门禁的状态（未到/进行中/通过/不通过）
- 不通过时显示 findings 摘要与"回到修复"

### 验收标准

| 编号 | 场景 | 期望 |
|---|---|---|
| 2-1 | 实现未跑测试就要进入评审 | 被门禁挡住 |
| 2-2 | reviewer 返回 needs_revision 但无 findings | 视为无效，驳回 |
| 2-3 | 测试报告引用不存在的截图路径 | 标记为未验证 |
| 2-4 | 修复后重跑门禁 | findings 逐条闭环 |

### 风险
- 门禁过严会拖慢小改动：用 `profile=fix` 走轻量门禁（只要求回归测试）
- 门禁判定必须在服务端，前端只展示

---

## 七、阶段 3：可观测性与并发

### 目标
知道每次执行花了多少、卡在哪；多人/多任务时不互相阻塞。

### 设计

**3.1 执行轨迹**

- 每次 AI 执行记录：开始/结束时间、阶段、角色、工具调用序列、token 与成本
- 存储 `<root>/traces/<flowId>.jsonl`，一行一个 span
- 兼容 OTLP 语义（`span`、`parent_span`、`attributes`），未来可接外部观测系统

**3.2 成本与耗时看板**

- 「AI 全流程」模块增加一栏：本次需求的轮数、耗时、token、成本
- 按模块/角色聚合，找出最贵的一环

**3.3 任务并发**

- 同模块内串行，跨模块可并行
- 并发上限默认 2，可配置
- 冲突检测：两条流水线改同一文件时提示

**3.4 降级策略**

- 无数据库、无队列的纯本地形态照常工作
- 并发调度用进程内队列，重启后未完成任务标为 `interrupted` 并提示续跑

### 验收标准

| 编号 | 场景 | 期望 |
|---|---|---|
| 3-1 | 跑完一条流水线 | trace 文件含完整 span 树 |
| 3-2 | 看板 | 显示本次 token/耗时/成本 |
| 3-3 | 两个模块同时跑 | 都完成，互不阻塞 |
| 3-4 | 并发改同一文件 | 提示冲突，不静默覆盖 |

---

## 八、优先级与实施建议

| 阶段 | 价值 | 成本 | 建议 |
|---|---|---|---|
| 0 数据安全 | 极高（地基） | 低（1 周量级） | **立刻做** |
| 1 状态机 | 高（差异点） | 中（2–3 周） | 紧随其后 |
| 2 质量门禁 | 高（信任） | 中（2 周） | 与阶段 1 交叉进行 |
| 3 可观测性 | 中 | 中（2 周） | 有真实使用量后再做 |

**不建议照搬的**：
- 云端子 agent / 分布式队列：单人工作台用不上，徒增运维
- 节点式可视化编排（如 Ollama Workbench 的 node editor）：对"一条固定流水线"是过度设计
- 完整 IPD TR0–TR6 门禁：企业级流程，个人/小团队会被拖死

**建议抄但需改造的**：
- OpenSpec 的 DAG + 三态：**照抄**，但要适配"制品是本地文件"的现状
- Forge 的角色序列：**简化**成 3 个角色（已有），不要 7 个
- Veekshana 的 OTLP：**只抄数据结构**，不引入完整采集栈

---

## 九、附：外部来源清单

| 主题 | 来源 |
|---|---|
| OpenSpec 三阶段工作流 | [阿里云开发者社区](https://developer.aliyun.com/article/1746061) |
| OpenSpec Core/Expanded 与 DAG | [腾讯云开发者社区](https://cloud.tencent.cn/developer/article/2663958) |
| 状态机式 agent 编排 | [temple8 (PyPI)](https://pypi.org/project/temple8/8.5.0/) |
| IPD 阶段门禁 | [vibe-ipd (PyPI)](https://pypi.org/project/vibe-ipd/1.0.5/) |
| 多角色流水线 + 对抗式评审 | [Forge (PyPI)](https://pypi.org/project/forge-orchestrator/0.1.0b10/) |
| 评审与实现分离 | [Reviewer Agent](https://github.com/rohitg00/ai-engineering-from-scratch/blob/8afa245ebc2e8861480edf8c4911a2b6d9769688/phases/14-agent-engineering/39-reviewer-agent/docs/en.md) |
| agent 可观测性 | [Veekshana](https://pypi.org/project/veekshana-server/0.2.0/)、[AgentTracer](https://pypi.org/project/agenttracer-ai/) |
| 本地优先可升级架构 | [Sandcastle](https://pypi.org/project/sandcastle-ai/0.40.4/) |
| AI 编程助手实测优劣 | [KDnuggets](https://www.kdnuggets.com/i-tested-5-ai-coding-assistants-for-a-month-heres-what-i-actually-found) |
| 工具横评 | [AI Coding Tools Comparison](https://github.com/Lay4U/awesome-ai-rules/blob/main/guides/cross-tool-comparison.md) |
| 工作台类产品功能清单 | [Ollama Workbench 2](https://github.com/marc-shade/Ollama-Workbench-2)、[aide-sovereign-workbench](https://github.com/vortsghost2025/aide-sovereign-workbench) |
| AI 工具索引 | [awesome-ai-tools](https://github.com/qainsights/awesome-ai-tools) |