# 工作台开发专家团改造 + sino-dev-kit 对接方案

> 适用范围：`dsh-requirement-dev-workbench` 的「AI 全流程」与专家团；以及 `sino-skill/kits/sino-dev-kit` 的技能改造建议。
>
> 本文档回答四件事：① 专家团怎么加独立评审；② 怎么和 feature-dev / OpenSpec 对齐；③ 新建流水线默认 AgentTeams 的落点；④ sino-dev-kit 该改什么。

---

## 一、已完成的改造（可立即使用）

### 1.1 新增独立评审专家

| 项 | 值 |
|---|---|
| 标识 | `workbench-code-reviewer`（**未改动代码里的 agent 名约定**） |
| 别名 | 老严 |
| 职务 | 独立评审（代码复审） |
| 位置 | `C:\Users\EDY\.dsh\agents\workbench-code-reviewer.md`（全局） |

**设计要点**（来自 [Reviewer Agent 的结论](https://github.com/rohitg00/ai-engineering-from-scratch/blob/8afa245ebc2e8861480edf8c4911a2b6d9769688/phases/14-agent-engineering/39-reviewer-agent/docs/en.md)：写代码的 agent 不能给自己打分）：

- **只读**：不修改任何代码、配置、数据
- **独立目标**：只认规格与证据，不复用实现者的推理
- **每条结论必须有位置**：文件 + 行号或函数名，禁止「整体感觉有问题」
- **判不通过必须给可执行修复项**
- 规格本身有问题时单独列出，不替产品经理改需求

输出格式固定为：评审结论 / 逐条核对表 / 缺陷清单（含严重级、位置、修复项）/ 规格问题 / 通过的前提。

### 1.2 专家团升级为 4 人

`workbench-feature-team`「工作台功能开发组」：

```
产品经理 老周   →  资深开发 老陈  →  独立评审 老严  →  测试工程师 老卢
   (团长)
      ↓ OpenSpec 制品穿插其间 ↓
```

9 步流程（已写入 `C:\Users\EDY\.dsh\experts\teams.json`）：

1. 产品经理澄清需求并判断复杂度（简单/复杂两档）
2. 产品经理输出详细设计 + 带编号验收标准
3. **OpenSpec**：生成 `proposal / design / tasks`（`openspec-propose` → `openspec/changes/<change-name>/`）
4. 资深开发按 `tasks.md` 实现
5. **独立评审只读复审**，缺陷必须给文件行号与修复项，不通过退回实现
6. 测试逐条验证，界面相关必须截图
7. 测试出报告：通过/不通过/未验证三分类
8. **OpenSpec**：归档（`opsx-archive`），规格与实现不一致则阻止
9. 全程 AgentTeams 团队执行，阶段间需 Approve

### 1.3 「新建流水线默认 AgentTeams」的现状

**已经具备**，无需新开发：

- 设置页有全局默认 `flowTeamMode`
- 当前值：`true`（已生效）
- 新建流水线时 `teamMode` 初值取该全局默认，单条仍可覆盖

**需要补的**：`flowTeamMode` 默认为 `true` 这条目前依赖用户手动勾选过设置。**建议把默认值从「空 = 否」改为「未设置 = 是」**，让全新安装也默认团队执行。这是个一行的改动，风险很低。

---

## 二、工作台流水线与 feature-dev 的对齐

### 2.1 两者的阶段映射

| feature-dev（sino-dev-kit） | 工作台当前 | 差距 |
|---|---|---|
| 阶段 0：加载 `doc/standards/` | 无 | **缺规范加载** |
| 复杂度判断（简单 5 步 / 复杂 7 步） | 无 | **缺分支** |
| 影响范围分析（java-reviewer） | 无 | 缺 |
| openspec propose | 只有 `/spec-scan` 只读 | **缺生成** |
| 实现（java-developer） | 阶段指令给专家 | 基本对齐 |
| 测试（test-writer） | 测试专家 | 基本对齐 |
| 代码复审（java-reviewer） | **刚补齐**（老严） | ✅ |
| 归档（opsx-archive） | 无 | **缺归档** |

### 2.2 建议工作台流水线分档

照抄 feature-dev 的分档原则，但适配工作台的场景：

**简单档（4 步）**
```
产品经理详设 → openspec-propose → 实现 → 独立评审 → 归档
```
适用：单模块、无数据结构变更、无跨模块影响。

**复杂档（7 步）**
```
产品经理需求拆解 → 影响范围分析 → openspec-propose → 实现 → 独立评审 → 测试验证 → 归档
```
适用：涉及数据结构、多模块、共享状态（全局配置/缓存）、跨端交互。

**分支条件**（建议与 feature-dev 保持一致，另加工作台特有项）：

- 触及 `view.json` / `settings.json` 等**全局共享配置** → 走复杂档
- 涉及**模块级数据串改风险** → 走复杂档并强制测试覆盖「A 模块改动不影响 B 模块」
- 涉及**界面渲染** → 复杂档，测试必须截图

### 2.3 阶段 0 规范加载（必须补）

feature-dev 的做法值得完全照搬：

> 本流程所有阶段的判断、委派话术、验收依据都来自 `doc/standards/`（单一来源）。**本 skill 不复述任何规范条文**。

工作台对应做法：

- 流水线启动时先读 `<项目>/doc/standards/README.md` 与 `project/00-project-profile.md`
- 把「角色 → 必读文件映射」注入到每个阶段指令里
- 工作台**只引用章节号**，不在流水线里写死任何规范条文

---

## 三、sino-dev-kit 改造建议

以下建议按「收益/成本」排序。

### 建议 1：feature-dev 增加「工作台类项目」分支（高收益）

**现状**：feature-dev 的角色固定为 `java-reviewer / requirement-analyst / java-developer / test-writer`，全部是 Java 后端角色。

**问题**：用它开发 DSH 工作台（TypeScript/JS 前端插件）时，`java-developer` 根本不适用，使用者只能手动绕过，流程形同虚设。

**建议**：按项目档案里的技术栈选择角色集，而不是写死 Java：

```yaml
# doc/standards/project/00-project-profile.md 中声明
stack: node-plugin | java-backend | frontend
roles:
  analyst: requirement-analyst
  developer: workbench-senior-developer   # 或 java-developer
  reviewer: workbench-code-reviewer       # 或 java-reviewer
  tester: workbench-tester                # 或 test-writer
```

feature-dev 里所有 `java-developer` 之类的硬编码，改为读档案里的 `roles`。**这样一套流程能同时服务 Java 项目和工作台项目**。

### 建议 2：把「独立评审」从可选变成硬门禁（高收益）

**现状**：复杂流程里有「代码复审（java-reviewer）」，但简单流程（5 步）**没有复审**，且复审结果没有结构化落盘要求。

**建议**：

1. 简单流程也加复审（可以是轻量版：只看规格符合性与影响面）
2. 复审必须输出结构化结论：`verdict` + `findings[]`，`needs_revision` 必须附 findings
3. 引入**修复-复审闭环**：不通过 → 修复 → 复审，直到通过；建议上限 3 轮，超过则升级人工

**理由**：这正是 [Forge](https://pypi.org/project/forge-orchestrator/0.1.0b10/) 与独立评审理念的核心——没有门禁的复审等于建议。

### 建议 3：状态落盘，支持断点续跑（中收益）

**现状**：feature-dev 用 TodoList 记进度。会话一断、或换个会话继续，进度就丢了，只能靠人回忆「上次做到哪」。

**建议**：

- 进度写入文件（如 `openspec/changes/<name>/.flow-state.json`），记录当前阶段、已完成阶段、每阶段产物路径与时间
- 启动时若发现未完成的状态文件，提示「检测到未完成的流程，从第 N 步继续？」

**收益**：跨会话续跑，也是工作台流水线对接的前提（工作台要能读到你做到哪一步）。

### 建议 4：归档前加一致性校验（中收益）

**现状**：`opsx-archive` 直接归档。

**建议**：归档前校验三件事，任一不满足则阻止：

1. `tasks.md` 里的任务是否都勾选完成
2. 规格里的验收标准是否有对应测试覆盖
3. 变更涉及的规格是否已同步到主规格目录

**理由**：OpenSpec 的价值在于「规格是活的」；归档动作本身是最后一道闸，闸口松了就前功尽弃。

### 建议 5：阶段间确认话术统一（低收益，但体验好）

**现状**：各阶段结尾是「**等待用户确认继续**」，但没有统一格式，也没有说明「确认什么」。

**建议**：统一成固定格式，并在确认前给出**本阶段产物的关键摘要 + 下一阶段将做什么**：

```
━━━━━━━━━━━━━━━━━━━━━━
[2/5] 生成开发制品 —— 完成
产物：openspec/changes/add-xxx/{proposal.md, design.md, tasks.md}
要点：3 个影响模块、2 处数据结构变更
下一步：[3/5] 实现业务代码（java-developer，预计改动 6 个文件）
━━━━━━━━━━━━━━━━━━━━━━
回复「继续」进入下一步，或指出需要调整的地方
```

### 建议 6：openspec-propose 的制品校验前置（低收益）

**现状**：制品生成后没有自检。

**建议**：生成完立即检查三件事：

- `proposal.md` 是否写清了「要做什么、为什么」
- `design.md` 是否覆盖了异常与边界
- `tasks.md` 的每条是否**可独立执行**（避免「优化一下性能」这类无法验证的任务）

不达标就在原地补，别等到实现阶段才发现缺东西。

### 建议 7（可选，成本较高）：skill 与工作台双向同步

**现状**：`sino-dev-kit` 的技能与工作台流水线是两套独立实现，规则容易漂移。

**建议**：让工作台的「AI 全流程」直接**调用** kit 的技能（feature-dev / openspec-propose / opsx-archive），而不是各写一份。这样：
- 规则单一来源，改一处两边生效
- 工作台只负责「编排 + 可视化 + 门禁」，技能负责「怎么做」

**代价**：需要约定调用协议（技能输入/输出契约），属于架构级改动，建议放在工作台阶段 1 之后。

---

## 四、工作台侧还需要做的开发

结合上一份 `UPGRADE-PLAN.md`，这里只列与本次需求直接相关的：

| 项 | 说明 | 优先级 |
|---|---|---|
| `flowTeamMode` 默认改「未设置即 true」 | 让全新安装默认团队执行 | P0（一行） |
| 流水线加「简单/复杂」分支 | 对齐 feature-dev 分档 | P1 |
| 阶段 0 规范加载 | 读 `doc/standards/` 并把角色必读映射注入阶段指令 | P1 |
| 制品 DAG 与三态 | `proposal/design/tasks` 的 blocked/ready/done | P1 |
| 归档阶段 | 调 `opsx-archive`，加一致性校验 | P2 |
| 状态落盘与续跑 | 跨会话恢复 | P2 |

---

## 五、验收标准

### 5.1 专家团（已完成）

| 编号 | 场景 | 期望 | 状态 |
|---|---|---|---|
| T-1 | 打开专家与专家团 | 显示「工作台功能开发组（4 人）」 | ✅ |
| T-2 | 查看成员 | 含「老严 · 独立评审（代码复审）」 | ✅ |
| T-3 | 查看流程 | 含 OpenSpec 制品生成与归档两个环节 | ✅ |
| T-4 | 专家的标识未被改动 | `workbench-code-reviewer` 等与原约定一致 | ✅ |

### 5.2 待验证（需在真实流水线里跑一次）

| 编号 | 场景 | 期望 |
|---|---|---|
| F-1 | 新建流水线 | 默认即为团队执行（无需手动勾） |
| F-2 | 简单需求 | 走 4 步，不出现测试阶段 |
| F-3 | 触及全局配置的需求 | 强制走复杂档 |
| F-4 | 评审判不通过 | findings 逐条可闭环，回到实现 |
| F-5 | 归档时 tasks 未完成 | 阻止归档并列出未完成项 |

---

## 六、风险与注意事项

1. **团队人数增加到 4 人**：AgentTeams 每次调度有成本，小改动（改一行文案）走完整流程会显得笨重。建议保留「简单档」并在产品经理环节允许直接判定为「微改」跳过 OpenSpec 制品。

2. **OpenSpec 依赖 CLI**：`openspec-propose` 标注 `compatibility: Requires openspec CLI`。工作台调用前需确认项目里装了 openspec，没装则降级为「只生成 Markdown 制品，不跑 CLI」。

3. **规范加载的路径问题**：`doc/standards/` 在项目根目录，工作台的「项目目录」若指向子目录会读不到。需要按项目档案定位，不能假定 `settings.projectDir` 就是项目根。

4. **评审与测试的边界**：老严看「代码对不对」，老卢看「功能对不对」，两者都要但不能互相替代。流程里已按此划分，落地时注意不要让一个人兼两职。

---

## 七、参考

- 上一份方案：[UPGRADE-PLAN.md](./UPGRADE-PLAN.md)
- 独立评审理念：[Reviewer Agent](https://github.com/rohitg00/ai-engineering-from-scratch/blob/8afa245ebc2e8861480edf8c4911a2b6d9769688/phases/14-agent-engineering/39-reviewer-agent/docs/en.md)
- 多角色流水线：[Forge](https://pypi.org/project/forge-orchestrator/0.1.0b10/)
- OpenSpec 工作流：[阿里云开发者社区](https://developer.aliyun.com/article/1746061)、[腾讯云开发者社区](https://cloud.tencent.cn/developer/article/2663958)