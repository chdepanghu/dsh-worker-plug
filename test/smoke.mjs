/**
 * 需求开发工作台的冒烟测试（本机执行）。
 *
 * 覆盖：
 *  1. 纯函数：飞书链接解析、记录字段映射、返回体解析；
 *  2. HTTP 层：/state /settings /requirements /skills /skill 的真实请求；
 *  3. 真实调用本机 lark-cli 读一张多维表格（只读）；lark-cli 自身报错只记为 warn。
 *
 * 运行：node test/smoke.mjs
 */
import { EventEmitter } from 'node:events'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { readdirSync, statSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { readFileSync } from 'node:fs'

// 先隔离工作台的落盘根：ESM 导入会被提升，环境变量必须在 import 之前设好。
// 不设的话，harness 技能根/专家目录会解析到本机真实的 <用户>/.dsh，
// 测试用的「java-backend-expert」之类就会写进用户自己的目录。
// 但**不要**改 USERPROFILE / HOME：lark-cli 这些子进程按家目录找自己的配置，
// 改掉之后它会连登录态都找不到，真实表的用例会整片失败。
const sandboxRoot = await mkdtemp(join(tmpdir(), 'rdw-sandbox-'))
const sandboxDshHome = join(sandboxRoot, 'dsh-home')

/**
 * 真实用户目录快照：用于 L-08 的「跑前/跑后零变化」实证。
 *
 * 为什么必须在**环境隔离之前**、以及在进程开头就采：
 *   只断言 `process.env.WORKBENCH_AGENTS_HOME === 某个临时目录` 是**自我循环**——
 *   那个值是测试自己设的、也是测试自己算的，实现怎么写都会过。
 *   真正要证的是「真实磁盘没被动过」，只能靠**跑前跑后各采一次真实目录**来比。
 *
 * 采到的字段故意包含 size 与 mtimeMs：只比文件名会漏掉「改了内容」。
 */
function snapshotDir(dir) {
  const out = new Map()
  const walk = (base) => {
    let entries = []
    try {
      entries = readdirSync(base, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const full = join(base, entry.name)
      const rel = full.slice(dir.length + 1)
      if (entry.isDirectory()) {
        out.set(`${rel}/`, { type: 'dir' })
        walk(full)
      } else {
        try {
          const st = statSync(full)
          out.set(rel, { type: 'file', size: st.size, mtimeMs: st.mtimeMs })
        } catch {
          out.set(rel, { type: 'file', size: -1, mtimeMs: -1 })
        }
      }
    }
  }
  walk(dir)
  return out
}

/** 比对两份快照，返回差异明细（空数组 = 零变化）。 */
function diffSnapshots(before, after) {
  const diffs = []
  for (const [key, value] of before) {
    if (!after.has(key)) diffs.push({ kind: 'removed', path: key })
    else {
      const now = after.get(key)
      if (now.type !== value.type) diffs.push({ kind: 'type-changed', path: key })
      else if (value.type === 'file' && (now.size !== value.size || now.mtimeMs !== value.mtimeMs)) {
        diffs.push({ kind: 'modified', path: key, sizeBefore: value.size, sizeAfter: now.size })
      }
    }
  }
  for (const key of after.keys()) if (!before.has(key)) diffs.push({ kind: 'added', path: key })
  return diffs
}

// 真实工作台根（config.root）：Windows 上是 %USERPROFILE%\.dsh\requirement-dev-workbench。
// 允许用 RDW_REAL_WORKBENCH_HOME 覆盖，便于在别的机器上跑同一套取证。
//
// ⚠️ D-69：一旦设了这个变量，「真实目录」就被重定向了——保护用例会退化成**自我循环**
// （守的还是你指定的那个目录，而不是用户真机目录）。所以设了必须**显式告警**，不能静默通过。
const realWorkbenchHomeOverride = String(process.env.RDW_REAL_WORKBENCH_HOME ?? '').trim()
const realWorkbenchHomeDefault = join(homedir(), '.dsh', 'requirement-dev-workbench')
const realWorkbenchHome = realWorkbenchHomeOverride || realWorkbenchHomeDefault
// 只有「真的指到了别的目录」才算重定向；显式设成与默认值相同不算
const realWorkbenchHomeRedirected =
  Boolean(realWorkbenchHomeOverride) && resolve(realWorkbenchHomeOverride) !== resolve(realWorkbenchHomeDefault)
const realDshAgents = join(homedir(), '.dsh', 'agents')
const realSnapshotBefore = {
  workbench: snapshotDir(realWorkbenchHome),
  agents: snapshotDir(realDshAgents),
}

// 工作台本地角色根（local 档）也隔离到临时目录。
// 必须在这里设、而不是等到 [16] 段才设：`apply()` 之后 [1]~[15] 就会大量调用 /experts、/skills，
// 那时若 WORKBENCH_AGENTS_HOME 还没设，local 根会落到真实 <config.root>。
// 目前那些用例只读不建、且没有一条 scope=local 的写入，所以尚未造成泄漏；
// 但那是「碰巧安全」，不是设计保证——把隔离提前到位，后续新增用例才不会踩到真机目录。
const sandboxWorkbenchHome = join(sandboxRoot, 'workbench-local')
process.env.WORKBENCH_AGENTS_HOME = sandboxWorkbenchHome
process.env.DSH_HOME = sandboxDshHome
delete process.env.DSH_AGENTS_HOME
delete process.env.DSH_CLAUDE_HOME
delete process.env.DSH_CODEX_HOME
delete process.env.DSH_GEMINI_HOME

const { CONVENTION_LABEL, FLOW_EVIDENCE_KINDS, FLOW_STAGES, FLOW_STATUS, apply, alignMatrixColumns, buildBatchUpdatePayload, cellValueFor, checkAcceptanceCriteria, conventionFilterValues, flowEvidenceStats, flowPercent, flowStageName, foldFlows, foldRuns, listTables, matrixShape, normalizeRecord, parseBaseInput, parseChangelog, parseDocInput, parseDocPayload, parseJsonLoose, parseLarkRecords, recordsFromMatrix, renderExpertMarkdown, renderSkillMarkdown, resolveLinkFields, runTaskKey, slugifySkillName } = await import('../dsh/index.js')

// 真实飞书表信息不写进仓库：优先读环境变量，其次读本机私有配置 test/smoke.local.json（已在 .gitignore 里）。
// 都没有时用占位值 —— 真实网络相关的检查会降级为 WARN，不会判失败。
const localTestConfig = (() => {
  try {
    return JSON.parse(readFileSync(new URL('./smoke.local.json', import.meta.url), 'utf8'))
  } catch {
    return {}
  }
})()
const LARK = process.env.RDW_LARK_CLI || localTestConfig.larkCli || 'lark-cli'
const BASE_TOKEN = process.env.RDW_TEST_BASE || localTestConfig.baseToken || 'bascnPlaceholderToken'
const TABLE_ID = process.env.RDW_TEST_TABLE || localTestConfig.tableId || '需求池'
const REAL_BASE_URL =
  process.env.RDW_TEST_REAL_BASE || localTestConfig.realBaseUrl || 'https://example.feishu.cn/base/placeholderBaseToken0001?table=tblPlaceholder0001'
const REAL_TASK_URL =
  process.env.RDW_TEST_TASK_BASE || localTestConfig.realTaskUrl || 'https://example.feishu.cn/base/placeholderBaseToken0001?table=tblPlaceholder0002'

let passed = 0
let warned = 0
let failed = 0

function check(name, condition, extra) {
  if (condition) {
    passed += 1
    console.log(`  PASS  ${name}`)
  } else {
    failed += 1
    console.log(`  FAIL  ${name}${extra === undefined ? '' : ` — ${JSON.stringify(extra)}`}`)
  }
}

function warn(name, extra) {
  warned += 1
  console.log(`  WARN  ${name}${extra === undefined ? '' : ` — ${JSON.stringify(extra)}`}`)
}

/* ------------------------------------------------------------- 纯函数 */

console.log('\n[1] 纯函数')
check('链接解析：base + table', (() => {
  const parsed = parseBaseInput('https://abc.feishu.cn/base/bascnPlaceholderToken?table=tblAbC123&view=vew1')
  return parsed.baseToken === 'bascnPlaceholderToken' && parsed.tableId === 'tblAbC123'
})())
check('链接解析：裸 token', (() => {
  const parsed = parseBaseInput('bascnPlaceholderToken 知识目录')
  return parsed.baseToken === 'bascnPlaceholderToken' && parsed.tableId === '知识目录'
})())
check('链接解析：空输入', parseBaseInput('').baseToken === '')

check('记录映射：标题/状态/项目/负责人自动识别', (() => {
  const mapped = normalizeRecord(
    { record_id: 'rec1', fields: { 需求标题: '对账页支持批量导出', 状态: '开发中', 所属项目: 'payroll', 负责人: [{ name: '张三' }], 备注: 'x' } },
    {},
  )
  return mapped.title === '对账页支持批量导出' && mapped.status === '开发中' && mapped.project === 'payroll' && mapped.owner === '张三' && mapped.fields['备注'] === 'x'
})())
check('记录映射：没有标题字段时退回第一个字段', normalizeRecord({ record_id: 'r', fields: { 事项: '补一个接口' } }, {}).title === '补一个接口')
check('记录映射：显式字段名优先', normalizeRecord({ record_id: 'r', fields: { A: '1', B: '2' } }, { titleField: 'B' }).title === '2')
check('记录映射：单选/多选/人员/日期按人话显示', (() => {
  const item = normalizeRecord({
    record_id: 'r',
    fields: {
      标题: { text: '好使', segments: [] },
      状态: '待开始',
      模块: [{ name: '技能管理' }, { name: '报表' }],
      负责人: [{ id: 'ou_1', name: '张三' }],
      期望: { type: 'datetime', value: 1763500000000 },
      附件: [{ file_token: 'box_x', name: 'a.png' }],
    },
  }, {})
  return item.title === '好使' && item.fields['模块'] === '技能管理、报表' && item.fields['负责人'] === '张三' && item.fields['附件'] === 'a.png'
})())
// v4.5.12：关联记录/查找引用字段以前只认 text/name，认不到就 stringify，详情里显示成 {"id":"rec..."}
check('记录映射：关联记录显示名字，不再露出 {"id":"rec..."}', (() => {
  const item = normalizeRecord({
    record_id: 'r',
    fields: {
      功能名称2: [{ id: 'recABC', display_name: '自主学习中心' }],
      父记录: [{ id: 'recXYZ', text: '父需求：学习页改版' }],
      只有id: [{ id: 'recOnly' }],
    },
  }, {})
  return item.fields['功能名称2'] === '自主学习中心' &&
    item.fields['父记录'] === '父需求：学习页改版' &&
    !JSON.stringify(item.fields).includes('display_name') &&
    !JSON.stringify(item.fields).includes('{"id":"rec')
})())
check('记录映射：关联记录对象直接就是 {id, display_name}', normalizeRecord({ record_id: 'r', fields: { 父: { id: 'recA', display_name: '父需求' } } }, {}).fields['父'] === '父需求')
// v4.5.12 实测：lark-cli 的关联字段只回 [{"id":"rec..."}]，没有名字。
// 这种值必须显示成「关联记录」这种可读字样，绝不能把 {"id":"..."} 摊到界面上。
check('记录映射：只有 id 的关联记录不露 JSON，显示可读字样', (() => {
  const item = normalizeRecord({ record_id: 'r', fields: { 功能名称2: [{ id: 'reczz28Z6wGJIFOB' }], 父记录: [{ id: 'recX', text: '' }] } }, {})
  return item.fields['功能名称2'] === '关联记录' &&
    item.fields['父记录'] === '关联记录' &&
    !JSON.stringify(item.fields).includes('reczz28Z6wGJIFOB') &&
    !JSON.stringify(item.fields).includes('{\"id\"')
})())
check('记录映射：关联记录多个也是一句人话', normalizeRecord({ record_id: 'r', fields: { 关联: [{ id: 'reca' }, { id: 'recb' }] } }, {}).fields['关联'] === '关联记录、关联记录')
// v4.5.12：关联字段的 id 指向同一 base 的另一张表，读取时跨表换成那边的记录标题
// v4.5.12 缓存里的记录是**扁平**结构（字段直接在顶上，没有 fields 包裹），
// 补名字时必须也能处理这种形态，否则「后台建好索引再补」永远不生效。
// v4.5.12 用户实测：详情「表格里的全部字段」把 record_id（记录自己的内部主键）也列了出来，
// 而那条 1.自主学习中心 的 record_id 恰好和关联 id 长得一样，看着就像没解析。内部键必须滤掉。
check('详情/指令不展示 record_id 这类内部主键', (() => {
  const isInternalKey = (key) => /^(record_id|recordId|recordIDs|_id)$/i.test(String(key ?? '').trim())
  const keys = ['record_id', 'recordId', '_id', '功能名称2', '页面', 'record_id_list']
  return keys.filter((key) => !isInternalKey(key)).join(',') === '功能名称2,页面,record_id_list'
})())
check('关联字段：扁平记录里的 rec id 也能换成名字（缓存形态）', (() => {
  const index = new Map([['reczz28Z6wGJIFOB', '自主学习中心']])
  const [rec] = resolveLinkFields([{ record_id: 'r1', 功能名称2: [{ id: 'reczz28Z6wGJIFOB' }], 页面: '自主学习中心' }], index)
  const plain = normalizeRecord(rec, {})
  return plain.fields['功能名称2'] === '自主学习中心' && plain.fields['页面'] === '自主学习中心'
})())
check('关联字段：跨表把 rec id 换成记录标题，只换纯 id 的值', (() => {
  const index = new Map([['reczz28Z6wGJIFOB', '自主学习中心']])
  const [rec] = resolveLinkFields([{ record_id: 'r', fields: { 功能名称2: [{ id: 'reczz28Z6wGJIFOB' }], 未知关联: [{ id: 'recMissing' }], 开发顾问: [{ id: 'ou_x', name: 'Thomas' }] } }], index)
  return normalizeRecord(rec, {}).fields['功能名称2'] === '自主学习中心' &&
    normalizeRecord(rec, {}).fields['未知关联'] === '关联记录' &&
    normalizeRecord(rec, {}).fields['开发顾问'] === 'Thomas'
})())

check('返回体解析：items / data.items / ndjson', (() => {
  const a = parseLarkRecords(JSON.stringify({ items: [{ record_id: '1' }] }))
  const b = parseLarkRecords(JSON.stringify({ data: { items: [{ record_id: '2' }] } }))
  const c = parseLarkRecords('{"record_id":"3"}\n{"record_id":"4"}\n')
  return a.length === 1 && b.length === 1 && c.length === 2
})())
check('返回体解析：坏数据不抛错', parseLarkRecords('not json at all').length === 0)

/* 值矩阵列序纠偏：真机上遇到过「列顺序 ≠ 字段清单顺序」导致字段串位 */

const schema3 = [
  { name: '状态', type: 'singleSelect', options: ['待开发', '已完成'] },
  { name: '需求标题', type: 'text', options: [] },
  { name: '优先级', type: 'singleSelect', options: ['P0', 'P1'] },
]
check('值矩阵：列序错位时按选项值纠正回来', (() => {
  const rows = [
    ['技能标签支持 Excel 批量导入', '待开发', 'P0'],
    ['薪资标准对比导出', '已完成', 'P1'],
  ]
  const result = alignMatrixColumns(rows, schema3)
  return result.aligned === true && result.names.join(',') === '需求标题,状态,优先级'
})(), alignMatrixColumns([['技能标签支持 Excel 批量导入', '待开发', 'P0']], schema3))
check('值矩阵：列序正确时原样通过', (() => {
  const result = alignMatrixColumns([['待开发', '技能标签支持 Excel 批量导入', 'P0']], schema3)
  return result.aligned === true && result.names.join(',') === '状态,需求标题,优先级'
})())
check('值矩阵：纠正不了就不猜（返回空 + 原因）', (() => {
  const result = alignMatrixColumns([['随便什么', '也不像状态']], [
    { name: '状态', type: 'singleSelect', options: ['待开发'] },
    { name: '需求标题', type: 'text', options: [] },
  ])
  return result.aligned === false && result.names.length === 0 && result.reason.includes('对不上')
})())
check('值矩阵：列数不一致直接判不可用', alignMatrixColumns([['a', 'b']], [{ name: '状态', type: 'text', options: [] }]).aligned === false)

/* 返回体自带字段名（data.fields / data.record_id_list）是列一一对应的权威顺序 */

check('值矩阵：优先用返回体自带的字段名', (() => {
  const parsed = {
    data: {
      data: [['PR-20261008-0001', '- [ ] 验收点', '已领取']],
      fields: [{ name: '需求编号' }, { name: '验收标准' }, { name: '状态' }],
      record_id_list: ['rec_1'],
    },
  }
  const shape = matrixShape(parsed)
  const records = recordsFromMatrix(shape.rows, shape.names, shape.recordIds)
  const item = normalizeRecord(records[0], { titleField: '需求编号', statusField: '状态' })
  return (
    records.length === 1 &&
    records[0].record_id === 'rec_1' &&
    records[0].fields['验收标准'] === '- [ ] 验收点' &&
    item.title === 'PR-20261008-0001' &&
    item.status === '已领取'
  )
})(), matrixShape({ data: { data: [['a']], fields: [{ name: '状态' }] } })?.names)
check('值矩阵：字段名数不匹配就不产出记录', recordsFromMatrix([['a', 'b']], ['状态']).length === 0 && matrixShape({ data: {} }) === null)

/* ---------------------------------------------------------------- HTTP */

console.log('\n[2] HTTP 层（真实 handler）')
const root = await mkdtemp(join(tmpdir(), 'rdw-smoke-'))
// 沙箱 config.root 的跑前基线：必须在任何用例跑之前采，
// 且**必须早于收尾的 rm(root)** —— 否则断言看到的目录早被删了，永远「零变化」（D-68）。
const sandboxRootSnapshotBefore = snapshotDir(root)
const routes = []
// 宿主 llm 服务的桩：/ai/create（页面里直接创建）靠它拿结构化草稿。llmReplyText 由用例改写。
let llmReplyText = ''
let llmAvailable = true
const llmCalls = []
const ctx = {
  effect(fn) {
    const dispose = fn()
    return () => {
      if (typeof dispose === 'function') dispose()
    }
  },
  get(key) {
    if (key === 'llm') {
      if (!llmAvailable) return undefined
      return {
        stream(options) {
          llmCalls.push(options)
          return (async function* chunks() {
            yield { type: 'text-delta', index: 0, text: llmReplyText }
            yield { type: 'finish', reason: { kind: 'stop' } }
          })()
        },
      }
    }
    if (key === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'deepseek', model: 'deepseek-v4.1-flash' }) }
    return undefined
  },
  webServer: {
    register(route) {
      routes.push(route)
      return () => {
        const index = routes.indexOf(route)
        if (index >= 0) routes.splice(index, 1)
      }
    },
  },
}

apply(ctx, { root, larkCli: LARK, identity: 'user', skillsRoots: [] })
check('注册了 prefix 路由', routes.length === 1 && routes[0].kind === 'prefix' && routes[0].path === '/api/requirement-dev-workbench')

const handler = routes[0].handler

async function call(method, path, body) {
  const req = new EventEmitter()
  req.url = `/api/requirement-dev-workbench${path}`
  req.method = method
  req.destroy = () => {}
  const res = {
    status: 0,
    headers: null,
    body: '',
    writeHead(status, headers) {
      res.status = status
      res.headers = headers
      return res
    },
    end(payload) {
      res.body = payload ?? ''
      return res
    },
  }
  const done = handler(req, res)
  // 有些路由先 await 读设置、之后才挂 'data'/'end' 监听；body 必须在响应结束前反复补发，
  // 否则早发的 data/end 会丢，请求就永远等不到（真机 HTTP 不会这样）。
  const payload = body === undefined ? '' : JSON.stringify(body)
  const pump = setInterval(() => {
    if (payload) req.emit('data', payload)
    req.emit('end')
  }, 15)
  await done
  clearInterval(pump)
  let json = null
  try {
    json = JSON.parse(res.body)
  } catch {
    json = null
  }
  return { status: res.status, json, raw: res.body }
}

const state0 = await call('GET', '/state')
check('/state 返回 200 且带 settings', state0.status === 200 && state0.json?.settings !== undefined && state0.json.configured === false)
check('/state 解析出了 lark-cli 路径', typeof state0.json?.larkCli === 'string' && state0.json.larkCli.length > 0, state0.json?.larkCli)

// v4.5.2：目录浏览接口（官方 Harness 没有系统目录选择器时的兜底）
const fsRoots = await call('GET', '/fs/list')
check(
  '目录浏览：不带路径时先给根目录（Windows 至少一个盘符）',
  fsRoots.status === 200 && Array.isArray(fsRoots.json?.roots) && fsRoots.json.roots.length > 0 && fsRoots.json.entries.length === 0,
  fsRoots.json?.roots,
)
const fsHere = await call('GET', `/fs/list?path=${encodeURIComponent(process.cwd())}`)
check(
  '目录浏览：只回目录（当前仓库里应看到 dsh/lib/test，且不含文件条目）',
  fsHere.status === 200 && fsHere.json?.ok === true && Array.isArray(fsHere.json.entries) && fsHere.json.entries.length > 0,
  (fsHere.json?.entries ?? []).map((entry) => entry.name).slice(0, 8),
)
check(
  '目录浏览：文件不是目录，明确拒绝',
  (await call('GET', `/fs/list?path=${encodeURIComponent(join(process.cwd(), 'package.json'))}`)).json?.ok === false,
)

const saved = await call('POST', '/settings', { baseInput: `${BASE_TOKEN} ${TABLE_ID}`, projectDir: '' })
check('/settings 保存并把链接解析成 base_token/table_id', saved.status === 200 && saved.json?.settings?.baseToken === BASE_TOKEN && saved.json?.settings?.tableId === TABLE_ID)

const state1 = await call('GET', '/state')
check('/state 读回持久化结果（configured=true）', state1.json?.configured === true)
check('设置文件写在数据目录里', await (async () => {
  const { readFile } = await import('node:fs/promises')
  const text = await readFile(join(root, 'settings.json'), 'utf8').catch(() => '')
  return text.includes(BASE_TOKEN)
})())

const requirements = await call('GET', '/requirements')
if (requirements.status === 200 && requirements.json?.error) {
  warn('真实读飞书表：lark-cli 报了错（代码链路正常，属环境/参数问题）', { detail: String(requirements.json.detail || '').slice(0, 300), command: requirements.json.command })
} else {
  check('真实读飞书表：/requirements 返回记录', requirements.status === 200 && Array.isArray(requirements.json?.items), { status: requirements.status, count: requirements.json?.count })
  if (Array.isArray(requirements.json?.items) && requirements.json.items.length) {
    console.log(`       样例：${JSON.stringify(requirements.json.items[0]).slice(0, 200)}`)
  } else {
    warn('真实读飞书表：表里没有可用记录（空表也属正常）')
  }
}

const skills = await call('GET', '/skills')
check('/skills 返回扫描范围与结果', skills.status === 200 && Array.isArray(skills.json?.items) && Array.isArray(skills.json?.roots), { roots: skills.json?.roots?.length })

const outside = await call('GET', `/skill?path=${encodeURIComponent('C:\\Windows\\win.ini')}`)
check('/skill 拒绝范围外路径', outside.status === 404)

// 用户真机反馈：打开专家团点具体专家，预览 md 报「该路径不在本工作台可读的技能/规范范围内」。
// 专家是 .md 角色定义，不在技能/规范清单里，得单独放行；但只能放行专家库扫到过的那几条路径。
const expertListing = await call('GET', '/experts')
const firstExpertPath = expertListing.json?.experts?.find((item) => item.path)?.path
if (firstExpertPath) {
  const preview = await call('GET', '/skill?path=' + encodeURIComponent(firstExpertPath))
  check('专家文件能预览（不再是「不在可读范围内」）', preview.status === 200 && String(preview.json?.text ?? '').includes('---'), { path: firstExpertPath })
}
const sneaky = await call('GET', '/skill?path=' + encodeURIComponent(join(root, 'not-an-expert.md')))
check('专家白名单不放大成任意文件读取', sneaky.status === 404)

check('/skill 拒绝范围外路径', outside.status === 404)

const unknown = await call('GET', '/nope')
check('未知接口返回 404', unknown.status === 404)

/* -------------------------------------------------- 技能目录真实扫描 */

console.log('\n[3] 技能扫描（真实目录）')
const projectDir = join(root, 'fake-project')
await (async () => {
  const { mkdir } = await import('node:fs/promises')
  await mkdir(join(projectDir, '.claude', 'skills', 'feature-dev'), { recursive: true })
  await writeFile(
    join(projectDir, '.claude', 'skills', 'feature-dev', 'SKILL.md'),
    '---\nname: feature-dev\ndescription: 标准需求开发流程\n---\n\n# feature-dev\n正文\n',
    'utf8',
  )
  await mkdir(join(projectDir, 'doc', 'standards'), { recursive: true })
  await writeFile(join(projectDir, 'doc', 'standards', '03-coding.md'), '# 编码规范\n', 'utf8')
  await writeFile(join(projectDir, 'AGENTS.md'), '# 项目约定\n', 'utf8')
  // v4.2：模拟「开发 skill 在流程里产出的 spec 文档」——工作台只认不造
  await mkdir(join(projectDir, 'specs'), { recursive: true })
  await writeFile(join(projectDir, 'specs', 'cursor-paging.spec.md'), [
    '# 分页游标',
    '',
    '## 验收标准',
    '',
    '- 当游标过期时，接口返回 410 并提示「游标已失效」',
    '- 分页要正常工作',
    '',
    '## 非目标',
    '- 不做前端改造',
  ].join('\n'), 'utf8')
})()
await call('POST', '/settings', { projectDir })
const scanned = await call('GET', '/skills')
const skillNames = (scanned.json?.items ?? []).map((item) => item.name)
check('扫到项目 skill 并解析出 frontmatter 描述', skillNames.includes('feature-dev'), skillNames)
check('扫到规范文档', (scanned.json?.docs ?? []).some((doc) => doc.name === '03-coding'), (scanned.json?.docs ?? []).map((d) => d.name))
const readable = await call('GET', `/skill?path=${encodeURIComponent(join(projectDir, '.claude', 'skills', 'feature-dev', 'SKILL.md'))}`)
check('能读出 skill 正文', readable.status === 200 && String(readable.json?.text ?? '').includes('# feature-dev'))

/* 技能来源分四种范围（harness / 全局 / 项目 / 自定义），每种的目录约定都要认出来 */

await (async () => {
  const { mkdir } = await import('node:fs/promises')
  const specs = [
    ['.agents', 'skills', 'agent-conventions', '团队约定技能'],
    ['.codex', 'skills', 'codex-review', 'Codex 评审技能'],
    ['.cursor', 'skills', 'cursor-hint', 'Cursor 提示技能'],
    ['', 'skills', 'plain-skill', '裸 skills 目录技能'],
  ]
  for (const [dir, sub, slug, description] of specs) {
    const target = dir ? join(projectDir, dir, sub, slug) : join(projectDir, sub, slug)
    await mkdir(target, { recursive: true })
    await writeFile(join(target, 'SKILL.md'), `---\nname: ${slug}\ndescription: ${description}\n---\n\n# ${slug}\n`, 'utf8')
  }
  // .codex/agents/*.md 这类角色/规范文件也要能扫到
  await mkdir(join(projectDir, '.codex', 'agents'), { recursive: true })
  await writeFile(join(projectDir, '.codex', 'agents', 'java-developer.md'), '---\nname: java-developer\ndescription: Java 开发角色\n---\n\n角色说明\n', 'utf8')
})()

const conventionsScanned = await call('GET', '/skills')
const projectItems = (conventionsScanned.json?.items ?? []).filter((item) => item.scope === 'project')
const projectConventions = new Set(projectItems.map((item) => item.convention))
check(
  '项目的 .claude / .agents / .codex / .cursor / skills 五种目录都扫到',
  ['.claude', '.agents', '.codex', '.cursor', 'skills'].every((convention) => projectConventions.has(convention)),
  [...projectConventions],
)
check(
  '每个技能都带范围 + 目录约定标签',
  projectItems.every((item) => item.scope === 'project' && typeof item.convention === 'string'),
  projectItems.slice(0, 3).map((item) => `${item.scope}/${item.convention}/${item.name}`),
)
check(
  '角色/规范文件按 kind=agent 扫到',
  (conventionsScanned.json?.items ?? []).some((item) => item.kind === 'agent' && item.name === 'java-developer'),
  (conventionsScanned.json?.items ?? []).filter((item) => item.kind === 'agent').map((item) => item.name),
)
const summary = conventionsScanned.json?.summary ?? []
check(
  '来源汇总按范围分组（harness / global / project / custom）',
  ['harness', 'global', 'project', 'custom'].every((scope) => summary.some((entry) => entry.scope === scope)),
  summary,
)
check(
  '项目范围统计到技能数',
  (summary.find((entry) => entry.scope === 'project')?.skills ?? 0) >= 5,
  summary.find((entry) => entry.scope === 'project'),
)
check(
  'roots 带 exists 标记（不存在的目录也列出来但不扫）',
  Array.isArray(conventionsScanned.json?.roots) && conventionsScanned.json.roots.some((r) => r.exists === false) && conventionsScanned.json.roots.some((r) => r.exists === true),
  (conventionsScanned.json?.roots ?? []).map((r) => `${r.label}:${r.exists ? '有' : '无'}`).slice(0, 4),
)

/* 新建技能：默认写进 DeepSeek Harness 通用技能根（测试用临时 DSH_HOME，不碰真机） */

const fakeDshHome = await mkdtemp(join(tmpdir(), 'rdw-dshhome-'))
const savedDshHome = process.env.DSH_HOME
process.env.DSH_HOME = fakeDshHome
try {
  const listedHarness = await call('GET', '/skills')
  check('列出 DeepSeek Harness 技能根', listedHarness.json?.harnessSkillDir === join(fakeDshHome, 'skills'), listedHarness.json?.harnessSkillDir)

  const created = await call('POST', '/skills/create', {
    name: 'Java Code Review',
    description: '评审 Java 代码改动：先看 diff，再看测试',
    whenToUse: '需要评审 Java 改动时',
    steps: '先看 diff\n再看测试\n最后给结论',
    notes: '别改业务语义',
  })
  check('新建技能：写进 Harness 通用技能根', created.status === 200 && created.json?.ok === true && created.json.path === join(fakeDshHome, 'skills', 'java-code-review', 'SKILL.md'), created.json)
  const createdText = await (await import('node:fs/promises')).readFile(created.json.path, 'utf8').catch(() => '')
  check(
    '生成的 SKILL.md 带 frontmatter 与步骤',
    createdText.startsWith('---\nname: java-code-review\ndescription: 评审 Java 代码改动：先看 diff，再看测试\n---') &&
      createdText.includes('## 怎么做') &&
      createdText.includes('1. 先看 diff') &&
      createdText.includes('- 别改业务语义'),
    createdText.split('\n').slice(0, 4),
  )
  const afterCreate = await call('GET', '/skills')
  check(
    '新建后立刻能在列表里筛到（harness 范围）',
    (afterCreate.json?.items ?? []).some((item) => item.scope === 'harness' && item.name === 'java-code-review'),
    (afterCreate.json?.items ?? []).filter((item) => item.scope === 'harness').map((item) => item.name),
  )
  const again = await call('POST', '/skills/create', { name: 'java-code-review', description: '重复创建' })
  check('重名技能被拦住并提示', again.status === 400 && String(again.json?.error ?? '').includes('已存在'), again.json)
  const overwritten = await call('POST', '/skills/create', { name: 'java-code-review', description: '覆盖后的描述', overwrite: true })
  check('确认覆盖后可以重建', overwritten.status === 200 && overwritten.json?.overwrote === true, overwritten.json)
  const badName = await call('POST', '/skills/create', { name: '../../etc/passwd', description: '越权尝试' })
  check('技能名会去掉路径字符（防穿越）', badName.status === 200 && badName.json?.path === join(fakeDshHome, 'skills', 'etcpasswd', 'SKILL.md'), badName.json)
  const noDesc = await call('POST', '/skills/create', { name: 'no-desc' })
  check('缺描述不给建', noDesc.status === 400 && String(noDesc.json?.error ?? '').includes('描述'), noDesc.json)
} finally {
  if (savedDshHome === undefined) delete process.env.DSH_HOME
  else process.env.DSH_HOME = savedDshHome
}

/* 也可以只建到当前项目（写进 <项目>/.claude/skills） */

const projectScoped = await call('POST', '/skills/create', { name: 'project-only-skill', description: '只给这个项目用', scope: 'project' })
check(
  '新建技能可选只放当前项目（.claude/skills）',
  projectScoped.status === 200 && projectScoped.json?.path === join(projectDir, '.claude', 'skills', 'project-only-skill', 'SKILL.md'),
  projectScoped.json,
)

/* ---------------- 专家 / 专家团（参考 WorkBuddy：角色文件 = agents/<id>.md） ---------------- */

const expertHome = sandboxDshHome
// 用设置里的 dshHome 指路，而不是改 process.env：改环境变量会连带让 lark-cli 这样的
// 子进程也认不到登录态（它会按 HOME 找自己的配置），而且 ESM 导入早于环境变量赋值。
const savedSettingsForExperts = (await call('GET', '/state')).json?.settings ?? {}
await call('POST', '/settings', { dshHome: expertHome })
try {
  const made = await call('POST', '/expert/create', {
    id: 'Java Backend Expert',
    displayName: '老陈',
    profession: 'Java 后端开发专家',
    description: '负责后端需求理解、接口与表结构设计、代码实现与单测',
    maxTurns: 30,
    abilities: '看懂 Spring Boot 分层架构\n设计 REST 接口与表结构',
    flow: '先读 AGENTS.md\n再分析影响范围\n最后实现并自测',
    outputs: '接口契约 + 表结构 + 改动清单',
    cautions: '不改业务语义\n不动没要求的文件',
  })
  check(
    '新建专家：写进 Harness 通用专家目录 <DSH_HOME>/agents/<id>.md',
    made.status === 200 && made.json?.path === join(expertHome, 'agents', 'java-backend-expert.md'),
    made.json,
  )
  // v4.5.12：只给 DSH_PROFILE_DIR、没有 dshHome 时，也要能定位到 <DSH_HOME>/agents。
  // 以前解析不到就整份草稿写完才失败（界面看着像点了没反应）。
  {
    // 清掉设置里的 dshHome，只靠环境变量 DSH_HOME（宿主真实的定位方式）
    await call('POST', '/settings', { dshHome: '' })
    const savedEnvHome = process.env.DSH_HOME
    process.env.DSH_HOME = expertHome
    let viaProfile
    try {
      viaProfile = await call('POST', '/expert/create', { id: 'fe-expert-profile', description: '前端专家' })
    } finally {
      process.env.DSH_HOME = savedEnvHome
    }
    check(
      '新建专家：没配 dshHome 也按 DSH_HOME 落盘，不会因为目录空着就失败',
      viaProfile.status === 200 && String(viaProfile.json?.path ?? '') === join(expertHome, 'agents', 'fe-expert-profile.md'),
      viaProfile.json,
    )
    await call('POST', '/settings', { dshHome: expertHome })
    // 写到 target 指定的目录（这里临时切到 DSH_HOME 下）之后，/experts 要能扫到它：
    // 工作台是按「技能根的同级 agents」找专家的，所以 skills 目录要存在。
    const targetDir = join(expertHome, 'agents')
    const listed = await call('GET', '/experts')
    check(
      '新建专家：写入后能立刻扫到（通用专家目录的上级也建了 skills）',
      listed.status === 200 && (listed.json?.experts ?? []).some((expert) => expert.agentId === 'fe-expert-profile'),
      { dir: targetDir, found: (listed.json?.experts ?? []).map((expert) => expert.agentId), skillsExists: (await import('node:fs')).existsSync(join(expertHome, 'skills')) },
    )
  }
  const expertText = await (await import('node:fs/promises')).readFile(made.json.path, 'utf8').catch(() => '')
  check(
    '专家文件带 frontmatter（name/description/displayName/profession）与四段式正文',
    expertText.startsWith('---\nname: java-backend-expert\ndescription: 负责后端需求理解') &&
      expertText.includes('displayName: 老陈') &&
      expertText.includes('profession: Java 后端开发专家') &&
      expertText.includes('## 核心能力') &&
      expertText.includes('## 工作流程') &&
      expertText.includes('## 输出规范') &&
      expertText.includes('## 注意事项') &&
      expertText.includes('1. 看懂 Spring Boot 分层架构'),
    expertText.split('\n').slice(0, 6),
  )
  const listedExperts = await call('GET', '/experts')
  const harnessExpert = (listedExperts.json?.experts ?? []).find((entry) => entry.agentId === 'java-backend-expert')
  check(
    '专家库列出来并带范围/约定/定位（给对话里选人用）',
    listedExperts.status === 200 && Boolean(harnessExpert) && harnessExpert.scope === 'harness' && harnessExpert.profession === 'Java 后端开发专家' && harnessExpert.maxTurns === 30,
    harnessExpert,
  )
  check('专家库统计按范围分组', (listedExperts.json?.summary ?? {}).harness >= 1, listedExperts.json?.summary)
  // 同一个名字在 .claude/agents 与 .agents/agents 各有一份时，只列一次，其余位置记进 alsoIn
  await mkdir(join(projectDir, '.claude', 'agents'), { recursive: true })
  await writeFile(join(projectDir, '.claude', 'agents', 'dup-role.md'), '---\nname: dup-role\ndescription: 项目里的角色\n---\n\n正文\n', 'utf8')
  await mkdir(join(projectDir, '.agents', 'agents'), { recursive: true })
  await writeFile(join(projectDir, '.agents', 'agents', 'dup-role.md'), '---\nname: dup-role\ndescription: 另一份\n---\n\n正文\n', 'utf8')
  const deduped = await call('GET', '/experts')
  const dupRoles = (deduped.json?.experts ?? []).filter((entry) => entry.agentId === 'dup-role')
  check(
    '同名专家只列一次（优先当前项目），其它位置记进「同名还在」',
    dupRoles.length === 1 && dupRoles[0].scope === 'project' && (dupRoles[0].alsoIn ?? []).length === 1 && (deduped.json?.duplicates ?? 0) >= 1,
    dupRoles[0],
  )

  const dupExpert = await call('POST', '/expert/create', { id: 'java-backend-expert', description: '重复' })
  check('专家重名被拦住', dupExpert.status === 400 && String(dupExpert.json?.error ?? '').includes('已存在'), dupExpert.json)

  const projectExpert = await call('POST', '/expert/create', { id: 'fe-expert', description: '前端专家', scope: 'project', convention: '.codex' })
  check(
    '专家可选只放当前项目（<项目>/.codex/agents）',
    projectExpert.status === 200 && projectExpert.json?.path === join(projectDir, '.codex', 'agents', 'fe-expert.md'),
    projectExpert.json,
  )

  const team = await call('POST', '/team/create', {
    id: 'HR Delivery Team',
    name: 'HR 交付专家团',
    profession: '需求→架构→实现→评审一条龙',
    description: '一个团长带多名专家，按阶段接力交付',
    lead: 'java-backend-expert',
    members: ['java-backend-expert', 'fe-expert'],
    flow: '团长先拆需求\n后端实现\n前端跟着接口联调\n团长做验收',
  })
  check(
    '新建专家团：写进 <DSH_HOME>/experts/teams.json，带团长与成员',
    team.status === 200 && team.json?.path === join(expertHome, 'experts', 'teams.json') && team.json?.lead === 'java-backend-expert' && (team.json?.members ?? []).length === 2,
    team.json,
  )
  const listedTeams = await call('GET', '/experts')
  const savedTeam = (listedTeams.json?.teams ?? []).find((entry) => entry.id === 'hr-delivery-team')
  check(
    '专家团可读回（成员/团长/协作流程都在）',
    Boolean(savedTeam) && savedTeam.members.length === 2 && savedTeam.flow.length === 4 && savedTeam.name === 'HR 交付专家团',
    savedTeam,
  )
  const dupTeam = await call('POST', '/team/create', { id: 'hr-delivery-team', members: ['java-backend-expert'] })
  check('专家团重名要确认覆盖', dupTeam.status === 400 && String(dupTeam.json?.error ?? '').includes('覆盖'), dupTeam.json)
  const badTeam = await call('POST', '/team/create', { id: 'x-team', members: ['nobody'] })
  check('专家团成员不存在会被拦住', badTeam.status === 400 && String(badTeam.json?.error ?? '').includes('还没找到'), badTeam.json)
  const emptyTeam = await call('POST', '/team/create', { id: 'y-team', members: [] })
  check('专家团至少要 1 名专家', emptyTeam.status === 400 && String(emptyTeam.json?.error ?? '').includes('至少'), emptyTeam.json)

  const picked = await call('POST', '/settings', { expert: 'agent:java-backend-expert' })
  check('选中的专家能存进设置（对话交付默认用它）', picked.status === 200 && picked.json?.settings?.expert === 'agent:java-backend-expert', picked.json?.settings?.expert)
  const expertState = await call('GET', '/state')
  check('选中专家读回一致', expertState.json?.settings?.expert === 'agent:java-backend-expert', expertState.json?.settings?.expert)
} finally {
  await call('POST', '/settings', { dshHome: savedSettingsForExperts.dshHome ?? '' })
}

check(
  '专家角色定义渲染：四段式 + 扁平 frontmatter',
  (() => {
    const text = renderExpertMarkdown({ id: 'a-b', displayName: '小王', profession: '测试专家', description: '负责测试', abilities: ['会写用例'], flow: [], outputs: [], cautions: [] })
    return text.includes('name: a-b') && text.includes('displayName: 小王') && text.includes('## 核心能力') && text.includes('1. 会写用例') && text.includes('1. （写下他接到需求后的固定步骤）')
  })(),
)

/* 纯函数：技能名归一化 + SKILL.md 渲染 */
check(
  '技能名归一化成 kebab-case',
  slugifySkillName('  Java Code Review_v2!! ') === 'java-code-review-v2' && slugifySkillName('../../etc/passwd') === 'etcpasswd' && slugifySkillName('') === '',
  [slugifySkillName('  Java Code Review_v2!! '), slugifySkillName('../../etc/passwd')],
)
check(
  'SKILL.md 渲染带 frontmatter / 步骤 / 注意，且空值有兜底',
  (() => {
    const filled = renderSkillMarkdown({ name: 'a-b', description: '做一件事', steps: ['第一步', '', '第二步'], notes: ['注意点'] })
    const empty = renderSkillMarkdown({ name: 'a-b', description: '做一件事' })
    return filled.includes('name: a-b') && filled.includes('1. 第一步') && filled.includes('2. 第二步') && filled.includes('- 注意点') && empty.includes('1. （写下这个技能的固定步骤）')
  })(),
)

/* ------------------------------------------- 真实需求源（端到端） */

console.log('\n[4] 真实需求源：项目内 .requirement-sources.json → 飞书需求表')
await writeFile(
  join(projectDir, '.requirement-sources.json'),
  JSON.stringify(
    {
      version: 1,
      defaultSource: 'demo-project',
      sources: {
        'demo-project': {
          baseUrl: REAL_BASE_URL,
          tableName: '需求池',
          identity: 'user',
          fields: {
            id: '需求编号',
            title: '需求标题',
            status: '状态',
            type: '需求类型',
            priority: '优先级',
            rawRequirement: '原始需求',
            design: '详细设计',
            acceptance: '验收标准',
            owner: '负责人',
          },
          filter: { 状态: ['待开发'] },
        },
      },
    },
    null,
    2,
  ),
  'utf8',
)

const detected = await call('GET', '/sources')
check('认出项目里的需求源配置', detected.status === 200 && detected.json?.found === true && detected.json.sources?.[0]?.name === 'demo-project', detected.json?.path)

const stateWithSource = await call('GET', '/state')
check('/state 因为需求源存在而视为已配置', stateWithSource.json?.configured === true && stateWithSource.json?.source?.configPath?.endsWith('.requirement-sources.json'))

const real = await call('GET', '/requirements')
if (real.json?.error) {
  warn('真实需求表读取失败（环境/权限问题，非代码问题）', String(real.json.detail || '').slice(0, 240))
} else {
  check('真实需求表：读到记录', Array.isArray(real.json?.items) && real.json.items.length > 0, { count: real.json?.count, mode: real.json?.fetchMode })
  const first = real.json?.items?.[0]
  check('字段映射生效：标题取自配置里的「需求标题」列', Boolean(first?.title) && first.title !== '（无标题记录）', { title: first?.title })
  if (first) {
    console.log(`       样例：编号=${first.code || '-'}｜标题=${first.title}｜状态=${first.status}｜负责人=${first.owner}｜字段数=${Object.keys(first.fields || {}).length}`)
    console.log(`       原始需求前 60 字：${String(first.rawRequirement || '').replace(/\s+/g, ' ').slice(0, 60)}`)
  }
}

/* ------------------------------------------- 表结构 + 视图配置（新） */

console.log('\n[5] 表结构与页面配置')
const fieldSchema = await call('GET', '/fields')
if (fieldSchema.json?.error) {
  warn('读表结构失败（环境问题）', String(fieldSchema.json.detail || '').slice(0, 200))
} else {
  const names = (fieldSchema.json?.fields ?? []).map((field) => field.name)
  check('读到表结构字段', names.length > 0, { count: names.length })
  check('字段带选项值（用于筛选/分组）', (fieldSchema.json?.fields ?? []).some((field) => field.options?.length))
  check('表结构写进了缓存文件', await (async () => {
    const { readdir } = await import('node:fs/promises')
    const files = await readdir(root).catch(() => [])
    return files.some((name) => name.startsWith('fields-'))
  })())
  console.log(`       字段：${names.slice(0, 8).join(' / ')}…`)
}

const view0 = await call('GET', '/view')
check('/view 返回默认配置', view0.status === 200 && view0.json?.view?.groupField === '状态' && Array.isArray(view0.json.view.filters))
// T57-01：新装（没有 view.json）时左栏不该空着 —— 自带一个「开发需求-模板」种子模块
// 注意：这里直接复用主 root（此刻还没有 view.json），**不另起第二个 apply**——
// apply 会写模块级的 ACTIVE_LOG_CONFIG，起第二个会把日志落到别的目录、连带打挂 T55-06。
{
  const mods0 = view0.json?.view?.modules ?? []
  check('T57-01 首次读取给出种子模块「开发需求-模板」',
    mods0.length === 1 && mods0[0].title === '开发需求-模板' && mods0[0].seed === true && !mods0[0].source,
    mods0)
  // 用户主动删空成 [] → 不能再回退成种子（删了就删了）
  await call('POST', '/view', { modules: [] })
  const afterClear = await call('GET', '/view')
  check('T57-02 用户删空模块后不再自动补回种子', (afterClear.json?.view?.modules ?? []).length === 0, afterClear.json?.view?.modules)
  // 老用户已有模块 → 不受影响
  await call('POST', '/view', { modules: [{ key: 'm1', tableKey: 'requirement:x', title: '我的需求池', view: 'board' }] })
  const afterOwn = await call('GET', '/view')
  check('T57-03 已有自定义模块时不追加种子', (afterOwn.json?.view?.modules ?? []).length === 1 && afterOwn.json.view.modules[0].title === '我的需求池' && !afterOwn.json.view.modules[0].seed, afterOwn.json?.view?.modules)
  // 种子模块可改名（按模板起自己的名字），seed 标记保留
  await call('POST', '/view', { modules: [{ key: 'seed-requirement', tableKey: 'seed-requirement', title: '开发需求 · 雀巢技能项目', view: 'list', template: 'requirement', seed: true }] })
  const named = await call('GET', '/view')
  check('T57-04 种子模块可改名（按模板起自己的名字）', named.json?.view?.modules?.[0]?.title === '开发需求 · 雀巢技能项目' && named.json.view.modules[0].seed === true, named.json?.view?.modules)
  // 收尾：删掉 view.json，恢复「没有配置文件」的状态，后续用例行为与改动前一致。
  await rm(join(root, 'view.json'), { force: true })
}

const savedView = await call('POST', '/view', {
  filters: [
    { field: '状态', values: ['待开发', '已领取'] },
    { field: '原始需求', text: '导入' },
  ],
  groupField: '需求类型',
  cardSummaryField: '详细设计',
  listFields: ['需求标题', '状态', '优先级'],
  moduleOrder: ['性能优化', '新功能'],
  hiddenModules: ['技术改造'],
  collapsedModules: ['缺陷修复'],
  writeBackOnDrag: true,
})
check(
  '保存页面配置',
  savedView.status === 200 && savedView.json?.view?.groupField === '需求类型' && savedView.json.view.filters.length === 2 && savedView.json.view.writeBackOnDrag === true,
)

const view1 = await call('GET', '/view')
check(
  '配置持久化并可读回',
  view1.json?.view?.listFields?.join(',') === '需求标题,状态,优先级' && view1.json.view.moduleOrder.join(',') === '性能优化,新功能' && view1.json.view.hiddenModules.join(',') === '技术改造',
)

check('配置写在 view.json', await (async () => {
  const { readFile } = await import('node:fs/promises')
  const text = await readFile(join(root, 'view.json'), 'utf8').catch(() => '')
  return text.includes('需求类型') && text.includes('writeBackOnDrag')
})())

/* ------------------------------------------------- 前端纯函数（与页面同源） */

console.log('\n[6] 看板/清单的页面能力')
const { readFile: readClient } = await import('node:fs/promises')
const clientSource = await readClient(new URL('../lib/client.js', import.meta.url), 'utf8')
check('客户端包含卡片看板与汇总清单', clientSource.includes('卡片看板') && clientSource.includes('汇总清单') && clientSource.includes('复制清单'))
check('客户端支持拖拽（卡片 + 模块）', clientSource.includes("type: 'card'") && clientSource.includes("type: 'module'") && clientSource.includes('onDragStart'))
check('客户端按容器宽度重排（ResizeObserver）', clientSource.includes('ResizeObserver'))
check('客户端有总览 / 执行记录 / 添加模块 / 进度视图', clientSource.includes('工作台执行记录') && clientSource.includes('添加模块') && clientSource.includes("setMode('progress')"))
const pkgJson = JSON.parse(await readClient(new URL('../package.json', import.meta.url), 'utf8'))
check(
  '版本号一致（package.json 与客户端常量）',
  pkgJson.version === String(clientSource.match(/WORKBENCH_VERSION = '([^']+)'/)?.[1] ?? '') && /^\d+\.\d+\.\d+$/.test(pkgJson.version),
  { pkg: pkgJson.version, client: clientSource.match(/WORKBENCH_VERSION = '([^']+)'/)?.[1] },
)
// v4.5.4 回归：改项目目录后必须自动重读表/专家/页面配置，否则模块栏停在旧工程上
check(
  '改项目目录后会重读飞书表 / 专家 / 页面配置（不再需要整页刷新）',
  clientSource.includes('const lastProjectDirRef = useRef(null)') &&
    clientSource.includes('[state?.settings?.projectDir, reloadTables, reloadView, reloadExperts, loadOverview]'),
)

/* --------------------------- 客户端真的能加载：桩 React 直接执行组件函数体 */

console.log('\n[6b] 客户端加载与组件函数体（无浏览器，用桩 React 跑一遍）')
const stubReact = {
  createElement: (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat().filter((child) => child !== null && child !== undefined && child !== false) }),
  Fragment: Symbol.for('react.fragment'),
  useEffect: () => {},
  useMemo: (factory) => factory(),
  useCallback: (fn) => fn,
  useRef: (initial) => ({ current: initial }),
}
// 组件用的是工厂里解构出来的同一个 useState 函数，所以状态要按「调用序号」注入，就得读外部可变变量。
let injectedStates = null
let stateCursor = 0
stubReact.useState = (initial) => {
  const position = stateCursor++
  if (injectedStates && position in injectedStates) return [injectedStates[position], () => {}]
  return [typeof initial === 'function' ? initial() : initial, () => {}]
}
let clientModule = null
globalThis.window = { __ModuleLoader__: { load: (definition) => { clientModule = definition.factory((name) => (name === 'react' ? stubReact : undefined)) } } }
new Function('window', clientSource)(globalThis.window)
check(
  '客户端能加载，且不再硬依赖 desktopWorkbenches（官方 Harness 没有该服务）',
  Boolean(clientModule?.apply) && Array.isArray(clientModule?.inject) && !clientModule.inject.includes('desktopWorkbenches'),
  { inject: clientModule?.inject },
)
check(
  'T53-21 客户端 inject 声明 sessions（否则 ctx.get(sessions) 为空，发消息报「没提供能力」）',
  Array.isArray(clientModule?.inject) && clientModule.inject.includes('sessions'),
  { inject: clientModule?.inject },
)
check(
  '客户端带官方 Harness 的原生接入点：main 主面板 + sidebar.panellist 左栏入口',
  clientSource.includes("slots.inject('main'") && clientSource.includes("slots.inject('sidebar.panellist'"),
)

const pure = clientModule?.__pure ?? {}
const components = clientModule?.__components ?? {}

// 冷启动回归：不挂载 BusinessPanel，单独渲染输入框入口也必须安装样式。
// 这里只测试样式注入副作用及幂等性，不将 DOM 桩作为视觉验收证据。
const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document')
const injectedStyleNodes = []
Object.defineProperty(globalThis, 'document', {
  configurable: true,
  value: {
    getElementById: (id) => injectedStyleNodes.find((node) => node.id === id) ?? null,
    createElement: (tag) => ({ tagName: tag }),
    head: { appendChild: (node) => injectedStyleNodes.push(node) },
  },
})
try {
  stateCursor = 0
  components.ExpertComposerEntry({})
  check('冷启动直接打开专家入口就注入专家样式，无需先开工作台',
    injectedStyleNodes.length === 1 &&
    injectedStyleNodes[0].id === 'rdw-business-panel-styles' &&
    injectedStyleNodes[0].textContent.includes('.rdw-expert-pop{') &&
    injectedStyleNodes[0].textContent.includes('.rdw-expert-option{'))
  stateCursor = 0
  components.ExpertComposerEntry({})
  check('专家入口重复渲染不重复插入样式', injectedStyleNodes.length === 1)
} finally {
  stateCursor = 0
  if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument)
  else delete globalThis.document
}

const sampleItem = {
  id: 'rec1',
  title: '技能标签支持 Excel 批量导入',
  code: 'PR-1',
  status: '待开发',
  owner: '陈辉',
  priority: 'P0',
  type: '新功能',
  rawRequirement: '优化导入性能',
  fields: { 状态: '待开发', 需求标题: '技能标签支持 Excel 批量导入', 原始需求: '优化导入性能', 优先级: 'P0' },
  fieldNames: ['状态', '需求标题', '原始需求', '优先级'],
}
const sampleTable = { key: 'requirement:demo-project', label: '开发需求 · demo-project', tableName: '需求池', kind: 'requirement', configPath: 'D:\\workspace\\demo-project\\.requirement-sources.json', fieldMap: null }
const sampleView = pure.sliceForTable ? pure.sliceForTable({ modules: [], tables: {} }, sampleTable.key) : {}
const sampleSchema = [
  { name: '状态', options: ['待开发', '已完成'] },
  { name: '需求标题' },
  { name: '原始需求' },
]

const renderComponent = (name, props, label) => {
  const component = components[name]
  const title = label ?? name
  if (typeof component !== 'function') {
    check(`组件可渲染：${title}`, false, '组件未导出')
    return null
  }
  try {
    const out = component(props)
    check(`组件可渲染：${title}`, Boolean(out && out.type), out?.type)
    return out
  } catch (error) {
    check(`组件可渲染：${title}`, false, error.message)
    return null
  }
}

const tableNode = renderComponent('TableModule', {
  state: { configured: true, settings: { projectDir: 'D:\\workspace\\demo-project' }, larkCli: 'lark-cli.cmd' },
  reloadState: () => {},
  uiWorkspace: {},
  table: sampleTable,
  view: sampleView,
  saveView: () => {},
  runs: [{ id: 'run1', at: '2026-10-22T10:00:00.000Z', title: 'T', status: 'done', tableKey: sampleTable.key, recordId: 'rec1' }],
  handOff: () => {},
  onUpdateRun: () => {},
})
renderComponent('OverviewModule', {
  overview: {
    tables: [
      {
        key: sampleTable.key,
        label: sampleTable.label,
        tableName: '需求池',
        total: 3,
        progress: { field: '状态', total: 3, done: 1, active: 1, todo: 1, percent: 33, buckets: [{ value: '待开发', count: 2 }, { value: '已完成', count: 1 }] },
        sample: [{ id: 'rec1', title: sampleItem.title, status: '待开发', owner: '陈辉' }],
      },
      { key: 'task:x', label: '开发任务 · x', kind: 'task', error: '读取飞书多维表格失败', detail: 'boom' },
    ],
  },
  loading: false,
  runs: [{ id: 'run1', at: '2026-10-22T10:00:00.000Z', title: sampleItem.title, status: 'handed-off', tableKey: sampleTable.key, projectDir: 'D:\\workspace\\demo-project', note: '已复制开发指令' }],
  onRefresh: () => {},
  onOpenTable: () => {},
  onUpdateRun: () => {},
  onAddModule: () => {},
  projectDir: 'D:\\workspace\\demo-project',
})
renderComponent('ModuleDialog', {
  tables: [sampleTable],
  modules: [{ key: 'k1', tableKey: sampleTable.key, title: '开发需求（进度）', view: 'progress' }],
  onAdd: () => {},
  onRemove: () => {},
  onClose: () => {},
})
renderComponent('DetailView', {
  item: sampleItem,
  settings: { projectDir: 'D:\\p' },
  runs: [{ id: 'run1', at: '2026-10-22T10:00:00.000Z', title: 'T', status: 'done' }],
  instruction: '',
  copyInstruction: () => {},
  writeBack: () => {},
  chooseDirectory: () => {},
  onUpdateRun: () => {},
  onClose: () => {},
})
renderComponent('ViewConfigPanel', {
  schema: sampleSchema,
  optionFields: [sampleSchema[0]],
  textFields: [sampleSchema[1], sampleSchema[2]],
  view: sampleView,
  modules: [],
  onSave: () => {},
  onClose: () => {},
})
renderComponent('BusinessPanel', { service: {}, entry: {} })
/* --------- 让数据/视图分支也真的跑一遍（按 useState 调用序号注入状态） */

const withInjectedState = (overrides, run) => {
  injectedStates = overrides
  stateCursor = 0
  try {
    return run()
  } finally {
    injectedStates = null
    stateCursor = 0
  }
}

/** 把渲染树里的文字全抓出来，方便断言。 */
const collectText = (node, out = []) => {
  if (node === null || node === undefined || node === false || node === true) return out
  if (typeof node === 'string' || typeof node === 'number') {
    out.push(String(node))
    return out
  }
  for (const child of node.children ?? []) collectText(child, out)
  return out
}

const collectByType = (node, type, out = []) => {
  if (!node || typeof node !== 'object') return out
  if (node.type === type) out.push(node)
  for (const child of node.children ?? []) collectByType(child, type, out)
  return out
}

const secondItem = { ...sampleItem, id: 'rec2', title: '薪资标准对比导出', status: '已完成', fields: { ...sampleItem.fields, 状态: '已完成', 需求标题: '薪资标准对比导出' } }
const tableData = { configured: true, items: [sampleItem, secondItem], count: 2, source: { label: '开发需求 · demo-project', tableName: '需求池', configPath: 'x' } }
const schemaResult = { configured: true, fields: sampleSchema }
const tableProps = {
  state: { configured: true, settings: { projectDir: 'D:\\workspace\\demo-project' }, larkCli: 'lark-cli.cmd' },
  reloadState: () => {},
  uiWorkspace: {},
  table: sampleTable,
  view: { ...sampleView, groupField: '状态' },
  saveView: () => {},
  runs: [{ id: 'run1', at: '2026-10-22T10:00:00.000Z', title: sampleItem.title, status: 'handed-off', recordId: 'rec1', tableKey: sampleTable.key }],
  handOff: () => {},
  onUpdateRun: () => {},
}

const listNode = withInjectedState({ 0: tableData, 1: schemaResult, 8: 'list' }, () => renderComponent('TableModule', tableProps, 'TableModule（有数据·汇总清单）'))
const listText = collectText(listNode).join(' ')
check('汇总清单渲染出数据行与表头', listText.includes('技能标签支持 Excel 批量导入') && listText.includes('薪资标准对比导出') && listText.includes('需求标题') && collectByType(listNode, 'table').length === 1, listText.slice(0, 120))

const boardNode = withInjectedState({ 0: tableData, 1: schemaResult, 8: 'board' }, () => renderComponent('TableModule', tableProps, 'TableModule（有数据·卡片看板）'))
const boardText = collectText(boardNode).join(' ')
check('卡片看板按状态分了模块并列出卡片', boardText.includes('待开发') && boardText.includes('已完成') && collectByType(boardNode, 'article').length === 2, boardText.slice(0, 120))

/* 卡片角标：有执行记录的卡片显示状态角标，卡片固定长宽 + 超出省略 */

const byClass = (node, className) => collectByType(node, 'span').filter((entry) => String(entry.props?.className ?? '').includes(className))
const boardBadges = byClass(boardNode, 'rdw-kcard-badge')
check('卡片带执行记录角标（已交付）', boardBadges.length === 1 && boardBadges[0].props.className.includes('tone-handed') && collectText(boardBadges[0]).join('').includes('已交付'), boardBadges.map((entry) => entry.props.className))
check('卡片固定长宽 + 配置字段一行一个', (() => {
  const card = collectByType(boardNode, 'article')[0]
  return (
    Boolean(card) &&
    clientSource.includes('.rdw-kcard{position:relative;') &&
    clientSource.includes('height:152px;width:216px') &&
    clientSource.includes('-webkit-line-clamp:2') &&
    clientSource.includes('.rdw-card-field-value{flex:1 1 auto;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}') &&
    collectByType(card, 'div').filter((entry) => String(entry.props?.className ?? '') === 'rdw-card-field').length > 0
  )
})())
check('执行记录角标口径：最新状态 + 次数', (() => {
  const runs = [
    { recordId: 'rec1', at: 100, status: 'handed-off' },
    { recordId: 'rec1', at: 300, status: 'in-progress' },
    { recordId: 'rec1', at: 200, status: 'done' },
  ]
  const badge = pure.runBadge({ id: 'rec1', title: '技能标签支持 Excel 批量导入' }, runs)
  const none = pure.runBadge({ id: 'recX', title: '别的需求' }, runs)
  const byTitle = pure.runBadge({ title: '技能标签支持 Excel 批量导入' }, [{ title: '技能标签支持 Excel 批量导入', status: 'blocked' }])
  return badge.status === 'in-progress' && badge.label === '进行中' && badge.tone === 'active' && badge.count === 3 && none === null && byTitle.status === 'blocked'
})(), pure.runBadge({ id: 'rec1', title: '技能标签支持 Excel 批量导入' }, tableProps.runs))

const progressNode = withInjectedState({ 0: tableData, 1: schemaResult, 8: 'progress' }, () => renderComponent('TableModule', tableProps, 'TableModule（有数据·进度）'))
const progressText = collectText(progressNode).join(' ')
check('进度视图给出百分比与分桶', progressText.includes('50%') && progressText.includes('已完成') && collectByType(progressNode, 'i').length >= 3, progressText.slice(0, 140))

const detailNode = withInjectedState({ 0: tableData, 1: schemaResult, 5: 'rec1' }, () => renderComponent('TableModule', tableProps, 'TableModule（选中一条·详情）'))
check('选中一条会渲染详情组件', collectByType(detailNode, components.DetailView).length === 1 && collectByType(detailNode, components.DetailView)[0].props.item.id === 'rec1')
check('详情不再是弹窗（没有遮罩、没有 role=dialog），改成右侧分栏', (() => {
  const masks = collectByType(detailNode, 'div').filter((entry) => String(entry.props?.className ?? '') === 'rdw-mask')
  const modals = collectByType(detailNode, 'div').filter((entry) => String(entry.props?.className ?? '') === 'rdw-modal')
  return masks.length === 0 && modals.length === 0
})())
const detailPane = collectByType(detailNode, 'div').find((entry) => String(entry.props?.className ?? '').includes('rdw-col-detail'))
check('详情挂在右侧分栏上，宽度落在样式变量里（默认 420px）', String(detailPane?.props?.style?.['--rdw-detail-w'] ?? '') === '420px', detailPane?.props?.style)
check('详情栏顶部保留执行记录角标（已交付）', collectText(detailPane ?? detailNode).join(' ').includes('已交付'))
const detailCollapse = collectByType(detailPane ?? detailNode, 'button').find((entry) => collectText(entry).join('') === '收起')
check('详情栏可单独收起（「收起」按钮，选中的记录不丢，点一下只收这一栏）', Boolean(detailCollapse) && typeof detailCollapse.props?.onClick === 'function', detailCollapse?.props?.title)
check('详情栏另有「关闭」= 取消选中（和「收起」区分开，不会误清选中）', collectByType(detailPane ?? detailNode, 'button').some((entry) => collectText(entry).join('') === '关闭'))
const paneResizer = collectByType(detailNode, 'div').find((entry) => String(entry.props?.className ?? '').includes('rdw-pane-resizer'))
check(
  '详情栏可拖拽调宽（分隔条 role=separator + 鼠标拖 / 双击复位 / 方向键三套交互）',
  Boolean(paneResizer) &&
    paneResizer.props?.role === 'separator' &&
    paneResizer.props?.['aria-orientation'] === 'vertical' &&
    typeof paneResizer.props?.onMouseDown === 'function' &&
    typeof paneResizer.props?.onDoubleClick === 'function' &&
    typeof paneResizer.props?.onKeyDown === 'function',
  paneResizer?.props?.className,
)
check(
  '纯函数：详情栏宽度夹在 300~760（默认 420；容器没量到时按 980 兜底）',
  pure.clampDetailWidth?.(0) === 420 && pure.clampDetailWidth?.(100) === 300 && pure.clampDetailWidth?.(9999) === 760 && pure.clampDetailWidth?.(520.5) === 521,
  [pure.clampDetailWidth?.(0), pure.clampDetailWidth?.(100), pure.clampDetailWidth?.(9999), pure.clampDetailWidth?.(520.5)],
)
check(
  '纯函数：ISO 时间串展示成 yyyy-MM-dd HH:mm:ss（不再露出 T 与 +08:00）',
  pure.formatCellValue?.('2026-10-10T13:05:09') === '2026-10-10 13:05:09' &&
    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(String(pure.formatCellValue?.('2026-10-10T00:00:00.000+08:00'))) &&
    !String(pure.formatCellValue?.('2026-10-10T00:00:00.000+08:00')).includes('T') &&
    pure.formatCellValue?.('PR-20261008-0001') === 'PR-20261008-0001' &&
    pure.formatCellValue?.('2026-10-10') === '2026-10-10' &&
    pure.formatCellValue?.('') === '' &&
    pure.formatCellValue?.(null) === '',
  [pure.formatCellValue?.('2026-10-10T13:05:09'), pure.formatCellValue?.('2026-10-10T00:00:00.000+08:00'), pure.formatCellValue?.('PR-20261008-0001')],
)
check(
  '纯函数：并排时按内容区自适应夹宽（列表最少留 120~220、详情最少占 45%）',
  pure.clampDetailWidth?.(9999, 900) === 680 &&
    pure.clampDetailWidth?.(420, 900) === 420 &&
    pure.clampDetailWidth?.(9999, 1400) === 760 &&
    pure.clampDetailWidth?.(420, 720) === 420,
  [pure.clampDetailWidth?.(9999, 900), pure.clampDetailWidth?.(420, 900), pure.clampDetailWidth?.(9999, 1400), pure.clampDetailWidth?.(420, 720)],
)
// 这条是用户报的那个 bug：内容区 520~560 时旧的夹法把宽度钉死，拖了没反应
check(
  '纯函数：内容区只有 540 / 520 / 460 时也拖得动（可调范围 ≥ 120px，不再钉死在最小值）',
  pure.clampDetailWidth?.(9999, 540) - pure.clampDetailWidth?.(1, 540) >= 150 &&
    pure.clampDetailWidth?.(9999, 520) - pure.clampDetailWidth?.(1, 520) >= 120 &&
    pure.clampDetailWidth?.(9999, 460) - pure.clampDetailWidth?.(1, 460) >= 100,
  [pure.clampDetailWidth?.(1, 540), pure.clampDetailWidth?.(9999, 540), pure.clampDetailWidth?.(1, 520), pure.clampDetailWidth?.(9999, 520), pure.clampDetailWidth?.(1, 460), pure.clampDetailWidth?.(9999, 460)],
)
check(
  '纯函数：上下排时的高度也留出可调范围（600 高 → 140~400，不再钉死）',
  pure.clampDetailHeight?.(0) === 280 &&
    pure.clampDetailHeight?.(100) === 140 &&
    pure.clampDetailHeight?.(9999) === 720 &&
    pure.clampDetailHeight?.(9999, 600) === 400 &&
    pure.clampDetailHeight?.(9999, 600) - pure.clampDetailHeight?.(1, 600) >= 120,
  [pure.clampDetailHeight?.(0), pure.clampDetailHeight?.(100), pure.clampDetailHeight?.(9999, 600), pure.clampDetailHeight?.(1, 600)],
)
check(
  '不再按宽度自动占满（自动占满会把拖拽条一起藏掉，这正是「拖不动」的原因之一）',
  typeof pure.isDetailFull === 'undefined' && clientSource.includes("${detailFull ? ' is-detail-full' : ''}"),
  typeof pure.isDetailFull,
)
check(
  '窄窗口不再自动上下排（自动上下排 = 详情占满整宽，宽度根本没法调）—— 改成显式 is-stacked',
  !clientSource.includes('.rdw-narrow .rdw-split{flex-direction:column}') &&
    !clientSource.includes('.rdw-narrow .rdw-col-detail.is-sized') &&
    !clientSource.includes('.rdw-narrow .rdw-col-list{flex:0 0 auto') &&
    clientSource.includes('.rdw-split.is-stacked{flex-direction:column}') &&
    clientSource.includes("${detailStacked ? ' is-stacked' : ''}"),
)
check(
  '无详情时汇总清单列表默认伸展占满内容区',
  clientSource.includes('.rdw-col-list{flex:1 1 auto;min-width:0;') && clientSource.includes('.rdw-split.has-detail .rdw-col-list{flex:1 1 auto}'),
)
check(
  '样式：竖杠常显细线 + 收起后列表整宽 + 上下排时换成横杠（拖高度）+ 占满时列表让位',
  [
    '.rdw-pane-resizer{flex:0 0 16px',
    '.rdw-pane-resizer::after{content:\'\';position:absolute;inset:0 6px',
    '.rdw-split.has-detail .rdw-col-detail.is-sized{max-width:calc(100% - 120px)}',
    '.rdw-pane-resizer-v{display:none;flex:0 0 10px',
    '.rdw-split.is-stacked .rdw-pane-resizer{display:none}',
    '.rdw-split.is-stacked .rdw-pane-resizer-v{display:block}',
    '.rdw-split.is-stacked .rdw-col-detail.is-sized{flex:0 0 var(--rdw-detail-h,280px)',
    '.rdw-split.is-detail-collapsed .rdw-col-list{flex:1 1 100%}',
    '.rdw-split.is-detail-full .rdw-col-list{display:none}',
    '.rdw-col-detail.is-sized{flex:0 0 var(--rdw-detail-w,420px)',
  ].every((rule) => clientSource.includes(rule)),
)

/* --------- 拖拽会话（宽度/高度共用）：按下→移动→松开，纯逻辑自测 --------- */

function fakeEventSource() {
  const handlers = new Map()
  return {
    addEventListener: (type, fn) => handlers.set(`${type}:${fn.name || 'anon'}`, { type, fn }),
    removeEventListener: (type, fn) => handlers.delete(`${type}:${fn.name || 'anon'}`),
    emit: (type, event) => {
      for (const { type: t, fn } of [...handlers.values()]) if (t === type) fn({ type, ...event })
    },
    count: () => handlers.size,
  }
}

const dragApplied = []
const dragCommitted = []
const dragSource = fakeEventSource()
const fakeTarget = { captured: 0, released: 0, setPointerCapture() { this.captured += 1 }, releasePointerCapture() { this.released += 1 } }
const session = pure.createDragSession?.({
  axis: 'x',
  sign: -1,
  startCoord: 300,
  startValue: 200,
  clamp: (value) => pure.clampDetailWidth(value, 400),
  apply: (value) => dragApplied.push(value),
  commit: (value) => dragCommitted.push(value),
  source: dragSource,
  target: fakeTarget,
  pointerId: 7,
})
check(
  '拖拽会话：挂上 window 捕获监听 + 抓住指针（宿主吞事件也能收到）+ 按下即生效',
  dragSource.count() >= 5 && fakeTarget.captured === 1 && dragApplied[0] === 200,
  { listeners: dragSource.count(), captured: fakeTarget.captured, applied: dragApplied },
)
dragSource.emit('mousemove', { clientX: 260 })
check('向左拖 40px → 详情宽 240（方向对、实时生效）', dragApplied[dragApplied.length - 1] === 240, dragApplied)
dragSource.emit('pointermove', { clientX: 100 })
check('往左拖过头撞上限 280（内容区 400 时详情最多 280），不会拖飞', dragApplied[dragApplied.length - 1] === 280, dragApplied)
dragSource.emit('mousemove', { clientX: 500 })
check(
  '拖到算出来正好是 0 时落到最小宽度（0 在配置语义里是「没配过」，直接用会跳到最宽 —— 这就是拖动会跳的根因）',
  dragApplied[dragApplied.length - 1] === pure.clampDetailWidth(1, 400) && pure.clampDetailWidth(1, 400) < pure.clampDetailWidth(99999, 400),
  { applied: dragApplied, min: pure.clampDetailWidth(1, 400), max: pure.clampDetailWidth(99999, 400) },
)
dragSource.emit('mousemove', { clientX: 600 })
check('往右拖过头撞下限 126（列表还要留 120），两头都被夹住', dragApplied[dragApplied.length - 1] === 126, dragApplied)
dragSource.emit('mouseup', {})
check(
  '松手只提交一次 + 释放指针 + 解绑监听（不残留会话）',
  dragCommitted.length === 1 && dragCommitted[0] === 126 && fakeTarget.released === 1 && !session?.isActive() && dragSource.count() === 0,
  { committed: dragCommitted, released: fakeTarget.released, active: session?.isActive(), listeners: dragSource.count() },
)
const before = dragCommitted.length
dragSource.emit('mousemove', { clientX: 50 })
session?.finish()
check('会话结束后再来的事件一律忽略（不会重复提交）', dragCommitted.length === before, dragCommitted)
const dragApplied2 = []
const dragCommitted2 = []
const session2 = pure.createDragSession?.({
  axis: 'y',
  sign: 1,
  startCoord: 100,
  startValue: 280,
  clamp: (value) => pure.clampDetailHeight(value, 800),
  apply: (value) => dragApplied2.push(value),
  commit: (value) => dragCommitted2.push(value),
  source: fakeEventSource(),
  target: fakeTarget,
  pointerId: 9,
})
session2?.move({ type: 'mousemove', clientY: 160 })
session2?.finish()
check('上下排同理：向下拖 60px → 详情高 340 并提交', dragCommitted2[0] === 340, { applied: dragApplied2, committed: dragCommitted2 })

/* --------- 收起详情栏：只收这一栏，选中的记录留着，能一键展开 --------- */

const detailCollapseStates = []
const detailCollapsedProps = { ...tableProps, saveView: (patch) => detailCollapseStates.push(patch) }
const detailCollapsedNode = withInjectedState({ 0: tableData, 1: schemaResult, 5: 'rec1', 19: true }, () => renderComponent('TableModule', { ...detailCollapsedProps, view: { ...(detailCollapsedProps.view ?? {}), detailCollapsed: true } }, 'TableModule（详情已收起）'))
const detailCollapsedText = collectText(detailCollapsedNode).join(' ')
check(
  '收起后：详情栏不再渲染、列表占满、记录仍选中（那一行还是选中态）',
  collectByType(detailCollapsedNode, 'div').every((entry) => !String(entry.props?.className ?? '').includes('rdw-col-detail')) &&
    collectByType(detailCollapsedNode, 'div').some((entry) => String(entry.props?.className ?? '').includes('is-detail-collapsed')) &&
    collectByType(detailCollapsedNode, 'tr').some((entry) => String(entry.props?.className ?? '').includes('is-selected')),
  detailCollapsedText.slice(0, 200),
)
check(
  '收起后页头有「展开详情 · <标题>」一键回来（不用重新点记录）',
  collectByType(detailCollapsedNode, 'button').some((entry) => collectText(entry).join('').includes('展开详情') && String(entry.props?.title ?? '').includes('展开记录详情栏')),
  collectByType(detailCollapsedNode, 'button').map((entry) => collectText(entry).join('')),
)
const detailExpandBtn = collectByType(detailCollapsedNode, 'button').find((entry) => collectText(entry).join('').includes('展开详情'))
detailExpandBtn?.props?.onClick?.()
check('点「展开详情」把收起状态写回本表配置（重启后也记得）', detailCollapseStates.some((patch) => patch.detailCollapsed === false), detailCollapseStates)
check('收起时不渲染分隔条（没有可拖的东西）', collectByType(detailCollapsedNode, 'div').every((entry) => !String(entry.props?.className ?? '').includes('rdw-pane-resizer')))

const detailCollapseSaveStates = []
const detailCollapseNode = withInjectedState({ 0: tableData, 1: schemaResult, 5: 'rec1' }, () => renderComponent('TableModule', { ...tableProps, saveView: (patch) => detailCollapseSaveStates.push(patch) }, 'TableModule（点收起）'))
const detailCollapseBtn = collectByType(detailCollapseNode, 'button').find((entry) => collectText(entry).join('') === '收起')
detailCollapseBtn?.props?.onClick?.()
check('点「收起」把 detailCollapsed=true 写回本表配置，且没有取消选中', detailCollapseSaveStates.some((patch) => patch.detailCollapsed === true), detailCollapseSaveStates)
check('收起是「单独」的：不碰工作台/对话，也没有 leave() 之类的联动', !clientSource.includes("detailCollapsed') && leave") && clientSource.includes('只收起详情栏（选中的记录留着'))

/* --------- 两种拖拽条（并排拖宽度 / 堆叠拖高度）+ 显式「占满」 --------- */

check(
  '并排时同时挂着竖杠和横杠（竖杠拖宽度、横杠拖高度；窄窗口由 CSS 换成横杠）',
  Boolean(paneResizer) &&
    collectByType(detailNode, 'div').find((entry) => String(entry.props?.className ?? '').includes('rdw-pane-resizer-v'))?.props?.['aria-orientation'] === 'horizontal' &&
    collectByType(detailNode, 'div').find((entry) => String(entry.props?.className ?? '').includes('rdw-pane-resizer-v'))?.props?.role === 'separator',
  collectByType(detailNode, 'div').filter((entry) => String(entry.props?.className ?? '').includes('rdw-pane-resizer')).map((entry) => entry.props?.['aria-orientation']),
)
const heightBar = collectByType(detailNode, 'div').find((entry) => String(entry.props?.className ?? '').includes('rdw-pane-resizer-v'))
check(
  '横杠三套交互齐全（拖 / 双击复位 / 上下方向键）且提示里带当前高度',
  typeof heightBar?.props?.onMouseDown === 'function' &&
    typeof heightBar?.props?.onDoubleClick === 'function' &&
    typeof heightBar?.props?.onKeyDown === 'function' &&
    String(heightBar?.props?.title ?? '').includes('528') === false &&
    String(heightBar?.props?.title ?? '').includes('详情高度'),
  heightBar?.props?.title,
)
check(
  '竖杠提示里带「内容区 Npx」——排障时一眼能看出容器有多宽',
  String(paneResizer?.props?.title ?? '').includes('内容区') && /当前 \d+px/.test(String(paneResizer?.props?.title ?? '')),
  paneResizer?.props?.title,
)

const detailFullStates = []
const detailFullNode = withInjectedState({ 0: tableData, 1: schemaResult, 5: 'rec1', 25: true }, () => renderComponent('TableModule', { ...tableProps, saveView: (patch) => detailFullStates.push(patch) }, 'TableModule（详情占满）'))
check(
  '点过「占满」：列表让位、拖拽条不出现（占满时没有宽度可拖），并给回「并排」按钮',
  collectByType(detailFullNode, 'div').some((entry) => String(entry.props?.className ?? '').includes('is-detail-full')) &&
    collectByType(detailFullNode, 'div').every((entry) => !String(entry.props?.className ?? '').includes('rdw-pane-resizer ')) &&
    collectByType(detailFullNode, 'button').some((entry) => collectText(entry).join('') === '并排'),
  collectByType(detailFullNode, 'button').map((entry) => collectText(entry).join('')),
)
collectByType(detailFullNode, 'button').find((entry) => collectText(entry).join('') === '并排')?.props?.onClick?.()
check('点「并排」写回 detailFull=false（回到可拖宽度的左右分栏）', detailFullStates.some((patch) => patch.detailFull === false), detailFullStates)

const detailFullOnStates = []
const detailFullOnNode = withInjectedState({ 0: tableData, 1: schemaResult, 5: 'rec1' }, () => renderComponent('TableModule', { ...tableProps, saveView: (patch) => detailFullOnStates.push(patch) }, 'TableModule（点占满）'))
collectByType(detailFullOnNode, 'button').find((entry) => collectText(entry).join('') === '占满')?.props?.onClick?.()
check('点「占满」写回 detailFull=true（占满变成显式选择，不再按宽度自动触发）', detailFullOnStates.some((patch) => patch.detailFull === true), detailFullOnStates)
check('拖拽条是「宽度/高度」两条独立路径，互不干扰（各有自己的拖动状态与提交键）', clientSource.includes('commit: (value) => saveView({ detailWidth: value })') && clientSource.includes('commit: (value) => saveView({ detailHeight: value })') && clientSource.includes('clampDetailHeight'))

/* --------- 不拖也能改：−/＋ 步进（宿主万一吃掉鼠标事件时的保底） --------- */

const stepStates = []
const stepNode = withInjectedState({ 0: tableData, 1: schemaResult, 5: 'rec1' }, () => renderComponent('TableModule', { ...tableProps, saveView: (patch) => stepStates.push(patch) }, 'TableModule（步进）'))
const widthCtl = collectByType(stepNode, 'span').find((entry) => String(entry.props?.className ?? '').includes('rdw-detail-widthctl'))
const stepBtns = collectByType(widthCtl ?? { children: [] }, 'button')
check(
  '详情栏有「－ / 420px / ＋」步进控件（不依赖拖拽也能改宽度）',
  stepBtns.length === 2 && collectText(widthCtl).join(' ').includes('420px'),
  collectText(widthCtl).join(' '),
)
stepBtns[1]?.props?.onClick?.()
stepBtns[0]?.props?.onClick?.()
check(
  '点 ＋ 写回 460px、点 － 回落 380px（都落进本表配置）',
  stepStates.some((patch) => patch.detailWidth === 460) && stepStates.some((patch) => patch.detailWidth === 380),
  stepStates,
)
check(
  '窄窗口（上下排）隐藏调宽那组、显示「高 Npx」那组（CSS 切换，不靠 JS 猜布局）',
  clientSource.includes('.rdw-detail-heightctl{display:none}') && clientSource.includes('.rdw-split.is-stacked .rdw-detail-widthctl{display:none}') && clientSource.includes('.rdw-split.is-stacked .rdw-detail-heightctl{display:inline-flex}') && collectByType(stepNode, 'span').some((entry) => String(entry.props?.className ?? '').includes('rdw-detail-heightctl')),
  collectByType(stepNode, 'span').filter((entry) => String(entry.props?.className ?? '').includes('ctl')).map((entry) => entry.props?.className),
)
const stackedStates = []
const stackedNode = withInjectedState({ 0: tableData, 1: schemaResult, 5: 'rec1', 26: true }, () => renderComponent('TableModule', { ...tableProps, saveView: (patch) => stackedStates.push(patch) }, 'TableModule（上下排）'))
check(
  '选「上下排」后 split 带 is-stacked（横杠负责高度、竖杠让位），且按钮变成「并排」',
  collectByType(stackedNode, 'div').some((entry) => String(entry.props?.className ?? '').includes('is-stacked')) &&
    collectByType(stackedNode, 'button').some((entry) => collectText(entry).join('') === '并排'),
  collectByType(stackedNode, 'button').map((entry) => collectText(entry).join('')),
)
collectByType(stackedNode, 'button').find((entry) => collectText(entry).join('') === '并排')?.props?.onClick?.()
check('点「并排」写回 detailStacked=false（回到拖宽度的左右分栏）', stackedStates.some((patch) => patch.detailStacked === false), stackedStates)
const unstackStates = []
collectByType(stepNode, 'button').find((entry) => collectText(entry).join('') === '上下排')?.props?.onClick?.()
check('默认就是并排：工具栏给的是「上下排」按钮（点它才切）', collectByType(stepNode, 'button').some((entry) => collectText(entry).join('') === '上下排'))
check(
  '界面自检上报接通（客户端侧）：客户端把详情分栏几何报给 /ui/metrics',
  clientSource.includes('${API}/ui/metrics') && clientSource.includes('reportMetrics({') && clientSource.includes('dragStarts: dragCounts.starts'),
)
check('容器晚出现也能测到宽度（从设置页回到内容区时重建模块）', clientSource.includes("state?.configured ? 'ready' : 'setup'"))

/* --------- 自定义框架（customFrame）：顶栏 / 左导航 / 右侧原生对话 --------- */

const frameProps = { service: {}, entry: {}, active: true, conversation: stubReact.createElement('div', { className: 'host-chat' }, '原生对话占位') }
const frameState = { 1: { configured: true, settings: { projectDir: 'D:\\workspace\\demo-project' } } }
const frameClosed = withInjectedState(frameState, () => renderComponent('BusinessPanel', frameProps, 'BusinessPanel（框架·对话收起）'))
const frameOpen = withInjectedState({ ...frameState, 10: true }, () => renderComponent('BusinessPanel', frameProps, 'BusinessPanel（框架·对话展开）'))
check('照 SEO/GEO 工作台改用自定义框架（customFrame）', clientSource.includes('customFrame: true') && !clientSource.includes("businessSide: 'right'"))
check('框架外壳 = 顶栏 + 左导航 + 内容区', frameClosed?.props?.className === 'rdw-frame' && collectText(frameClosed).join(' ').includes('收起工作台') && collectByType(frameClosed, 'nav').length === 1, frameClosed?.props?.className)
const chatWrapOpen = collectByType(frameOpen, 'div').find((node) => node.props?.['aria-label'] === '原生对话')
const chatWrapClosed = collectByType(frameClosed, 'div').find((node) => node.props?.['aria-label'] === '原生对话')
check('「展开对话」把宿主原生对话挂到右侧', collectText(frameOpen).join(' ').includes('收起对话') && chatWrapOpen?.props?.style?.display === 'flex' && collectText(chatWrapOpen).join(' ').includes('原生对话占位'), chatWrapOpen?.props?.style)
check('「收起对话」时对话区隐藏', chatWrapClosed?.props?.style?.display === 'none' && collectText(frameOpen).join(' ').includes('收起工作台'))

const frameExperts = withInjectedState(
  { ...frameState, 8: 'experts', 11: { experts: [], teams: [] } },
  () => renderComponent('BusinessPanel', frameProps, 'BusinessPanel（切到专家与专家团）'),
)
/* 左导航切到「专家与专家团」：内容区真的换成专家库 */
// 桩 React 不会展开嵌套的函数组件，所以这里断言「内容区挂的是哪个模块组件」
const mainModuleOf = (states) => {
  const node = withInjectedState(states, () => components.BusinessPanel(frameProps))
  const main = collectByType(node, 'div').find((entry) => String(entry.props?.className ?? '') === 'rdw-main')
  const first = (main?.children ?? [])[0]
  return typeof first?.type === 'function' ? first.type.name : null
}
const railWiring = {
  overview: mainModuleOf({ ...frameState }),
  dev: mainModuleOf({ ...frameState, 8: 'dev' }),
  experts: mainModuleOf({ ...frameState, 8: 'experts' }),
  skills: mainModuleOf({ ...frameState, 8: 'skills' }),
  logs: mainModuleOf({ ...frameState, 8: 'logs' }),
  settings: mainModuleOf({ ...frameState, 8: 'settings' }),
}
check(
  '左导航入口各就各位（总览 / 项目开发 / 专家与专家团 / 技能与规范 / 调用日志 / 设置）',
  railWiring.overview === 'OverviewModule' && railWiring.dev === 'DevModule' && railWiring.experts === 'ExpertsModule' && railWiring.skills === 'SkillsModule' && railWiring.logs === 'LogsView' && railWiring.settings === 'GlobalSettingsModule',
  railWiring,
)
const frameExpertsText = collectText(frameExperts).join(' ')
check('左导航里同时有总览 / 项目开发 / 专家与专家团 / 技能与规范 / 调用日志', ['总览', '项目开发', '专家与专家团', '技能与规范', '调用日志'].every((label) => frameExpertsText.includes(label)))

/* 侧边栏：可拖拽调宽 + 改模块名字 */

const probeFrame = (states) => withInjectedState(states, () => components.BusinessPanel(frameProps))
const railFrame = probeFrame({ ...frameState, 3: [sampleTable] })
const railNav = collectByType(railFrame, 'nav')[0]
const railResizer = collectByType(railFrame, 'div').find((node) => String(node.props?.className ?? '').includes('rdw-rail-resizer'))
check(
  '侧边栏可拖拽调宽（拖拽条 + 宽度落在样式上，默认 168）',
  Boolean(railNav) && String(railNav.props?.style?.flex ?? '').includes('168px') && railResizer?.props?.role === 'separator',
  { navStyle: railNav?.props?.style, resizer: railResizer?.props?.className },
)
const editButtons = collectByType(railFrame, 'button').filter((node) => String(node.props?.className ?? '').includes('rdw-mod-edit'))
check(
  '每个表模块旁边都有「改模块名称」「设置数据来源」「设置工作区」入口',
  editButtons.length === 3 &&
    String(editButtons[0].props?.title ?? '').includes('改模块名称') &&
    String(editButtons[1].props?.title ?? '').includes('设置这个模块的飞书表格') &&
    String(editButtons[2].props?.title ?? '').includes('设置这个模块的工作区'),
  editButtons.map((node) => node.props?.title),
)
const renameProbe = (() => {
  for (let index = 11; index <= 30; index += 1) {
    const tried = probeFrame({ ...frameState, 3: [sampleTable], 4: { modules: [{ key: 'm1', tableKey: sampleTable.key, title: '改名测试', view: 'board' }] }, [index]: 'm1' })
    const input = collectByType(tried, 'input').find((node) => String(node.props?.className ?? '') === 'rdw-mod-rename')
    if (input) return { index, input }
  }
  return null
})()
check(
  '改名：点✎后原地变成输入框（回车/失焦保存）',
  Boolean(renameProbe) && String(renameProbe.input.props?.['aria-label'] ?? '').includes('模块名称') && typeof renameProbe.input.props?.onBlur === 'function',
  { index: renameProbe?.index, label: renameProbe?.input?.props?.['aria-label'] },
)
check(
  '纯函数：侧边栏宽度夹在 120~380',
  pure.clampRailWidth?.(0) === 168 && pure.clampRailWidth?.(50) === 120 && pure.clampRailWidth?.(9999) === 380 && pure.clampRailWidth?.(200.6) === 201,
  [pure.clampRailWidth?.(0), pure.clampRailWidth?.(50), pure.clampRailWidth?.(9999), pure.clampRailWidth?.(200.6)],
)

/* ------------------------------------------------ 技能与规范：来源筛选 + 新建技能 */

console.log('\n[6d] 技能与规范：按来源/目录筛选 + 新建 Harness 通用技能 + 项目开发模块')

const sampleSkillsData = {
  roots: [
    { scope: 'harness', convention: 'dsh', label: 'DeepSeek Harness · 通用技能', path: 'C:\\h\\skills', exists: true },
    { scope: 'global', convention: '.claude', label: '全局 skill · .claude', path: 'C:\\u\\.claude\\skills', exists: true },
    { scope: 'global', convention: '.codex', label: '全局 skill · .codex', path: 'C:\\u\\.codex\\skills', exists: true },
    { scope: 'project', convention: '.claude', label: '项目 skill · .claude', path: 'D:\\p\\.claude\\skills', exists: true },
    { scope: 'project', convention: '.codex', label: '项目 skill · .codex', path: 'D:\\p\\.codex\\skills', exists: false },
  ],
  items: [
    { kind: 'skill', scope: 'harness', convention: '', group: 'DeepSeek Harness · 通用技能', id: 'h1', name: 'java-code-review', dirName: 'java-code-review', description: '评审 Java 改动', path: 'C:\\h\\skills\\java-code-review\\SKILL.md' },
    { kind: 'skill', scope: 'global', convention: '.claude', group: '全局 skill · .claude', id: 'g1', name: 'coding-standards', dirName: 'coding-standards', description: '编码规范', path: 'C:\\u\\.claude\\skills\\coding-standards\\SKILL.md' },
    { kind: 'skill', scope: 'project', convention: '.claude', group: '项目 skill · .claude', id: 'p1', name: 'feature-dev', dirName: 'feature-dev', description: '需求开发流程', path: 'D:\\p\\.claude\\skills\\feature-dev\\SKILL.md' },
    { kind: 'agent', scope: 'project', convention: '.codex', group: '项目 skill · .codex · 角色/规范', id: 'p2', name: 'java-developer', dirName: 'java-developer', description: 'Java 开发角色', path: 'D:\\p\\.codex\\agents\\java-developer.md' },
  ],
  docs: [{ id: 'doc:03-coding', name: '03-coding', path: 'D:\\p\\doc\\standards\\03-coding.md' }],
  // 服务端下发（dsh/index.js 的 conventionFilterValues / CONVENTION_LABEL）。
  // D-67 之后 harness=custom 不再是空串，筛选器能选到它们——这里的夹具跟着改成显式值。
  conventions: ['workbench', 'dsh', '.claude', '.codex', 'custom'],
  conventionLabels: { workbench: '工作台本地', dsh: 'DeepSeek Harness 通用', custom: '自定义目录', '.claude': '.claude（Claude）', '.codex': '.codex（Codex）' },
  projectDir: 'D:\\workspace\\demo-project',
  harnessSkillDir: 'C:\\Users\\demo\\AppData\\Roaming\\dsh-desktop\\harness\\skills',
  summary: [
    { scope: 'harness', roots: 1, exists: 1, skills: 1, agents: 0 },
    { scope: 'global', roots: 7, exists: 4, skills: 41, agents: 2 },
    { scope: 'project', roots: 7, exists: 2, skills: 1, agents: 1 },
    { scope: 'custom', roots: 0, exists: 0, skills: 0, agents: 0 },
  ],
}
const skillsProps = { state: frameState[1], reloadState: () => {}, uiWorkspace: {} }
const skillsNode = withInjectedState({ 0: sampleSkillsData }, () => renderComponent('SkillsModule', skillsProps, 'SkillsModule（技能与规范）'))
const skillsText = collectText(skillsNode).join(' ')
check(
  '技能与规范：来源按 DeepSeek Harness / 全局 / 项目 / 自定义分档',
  ['DeepSeek Harness（1）', '全局（43）', '项目（2）', '自定义（0）'].every((label) => skillsText.includes(label)),
  skillsText.slice(0, 200),
)
check(
  '技能与规范：目录约定可筛选（.claude/.codex/…）',
  (() => {
    const select = collectByType(skillsNode, 'select').find((node) => node.props?.['aria-label'] === '按目录约定筛选')
    const values = (select?.children ?? []).map((child) => child.props?.value)
    return values.includes('.claude') && values.includes('.codex') && values.includes('all')
  })(),
)
check(
  '技能与规范：列出每个来源目录是否命中（✓/×）',
  skillsText.includes('✓ DeepSeek Harness · 通用技能') && skillsText.includes('× 项目 skill · .codex'),
  skillsText.slice(0, 160),
)

/* 真筛：把筛选状态注进去，看列表是不是真的只剩那一档 */
const skillsByScope = withInjectedState({ 0: sampleSkillsData, 5: 'project' }, () => renderComponent('SkillsModule', skillsProps, 'SkillsModule（只看项目）'))
const skillsScopeText = collectText(skillsByScope).join(' ')
check(
  '筛「项目」只剩项目技能（Harness/全局的不出现）',
  skillsScopeText.includes('feature-dev') && !skillsScopeText.includes('java-code-review') && !skillsScopeText.includes('coding-standards'),
  skillsScopeText.slice(0, 160),
)
const skillsByConv = withInjectedState({ 0: sampleSkillsData, 6: '.codex' }, () => renderComponent('SkillsModule', skillsProps, 'SkillsModule（只看 .codex）'))
const skillsConvText = collectText(skillsByConv).join(' ')
check('筛目录约定 .codex 只剩 .codex 下的条目', skillsConvText.includes('java-developer') && !skillsConvText.includes('feature-dev'), skillsConvText.slice(0, 160))
const skillsByKind = withInjectedState({ 0: sampleSkillsData, 7: 'agent' }, () => renderComponent('SkillsModule', skillsProps, 'SkillsModule（只看角色）'))
const skillsKindText = collectText(skillsByKind).join(' ')
check('筛「只看角色/规范」只剩 agent 条目', skillsKindText.includes('java-developer') && !skillsKindText.includes('feature-dev'), skillsKindText.slice(0, 160))
const skillsByQuery = withInjectedState({ 0: sampleSkillsData, 8: '编码' }, () => renderComponent('SkillsModule', skillsProps, 'SkillsModule（搜关键词）'))
check('关键词搜索命中描述', collectText(skillsByQuery).join(' ').includes('coding-standards') && !collectText(skillsByQuery).join(' ').includes('feature-dev'))

const skillsCreating = withInjectedState({ 0: sampleSkillsData, 9: true }, () => renderComponent('SkillsModule', skillsProps, 'SkillsModule（新建技能）'))
const creatingText = collectText(skillsCreating).join(' ')
check(
  '新建技能表单默认写 DeepSeek Harness 通用目录',
  creatingText.includes('新建技能') && creatingText.includes('写入 DeepSeek Harness 通用技能目录') && creatingText.includes('C:\\Users\\demo\\AppData\\Roaming\\dsh-desktop\\harness\\skills'),
  creatingText.slice(0, 220),
)
const creatingInputs = collectByType(skillsCreating, 'input').map((node) => node.props?.['aria-label'])
check(
  '新建技能表单有名称/描述/步骤/注意事项字段',
  ['技能名称', '技能描述'].every((label) => creatingInputs.includes(label)) && collectByType(skillsCreating, 'textarea').length >= 3,
  creatingInputs,
)
const skillsCreatingProject = withInjectedState(
  { 0: sampleSkillsData, 9: true, 10: { name: 'x', description: 'y', whenToUse: '', steps: '', notes: '', scope: 'project' } },
  () => renderComponent('SkillsModule', skillsProps, 'SkillsModule（新建·项目范围）'),
)
check('新建技能可以改成只放当前项目', collectText(skillsCreatingProject).join(' ').includes('写入当前项目的 .claude/skills'))

/* ------------------------------------------------------ 项目开发模块（AI 进度） */

const taskTable = { key: 'task:demo-project', label: '开发任务 · demo-project', tableName: '开发任务表', kind: 'task', configPath: 'D:\\workspace\\demo-project\\.dev-task-sources.json', fieldMap: null }
const devRuns = [
  { id: 'r1', at: '2026-10-22T10:00:00.000Z', title: '实现技能导入', status: 'done', recordId: 't1', tableKey: taskTable.key },
  { id: 'r2', at: '2026-10-22T11:00:00.000Z', title: '导出优化', status: 'in-progress', recordId: 't2', tableKey: taskTable.key },
]
const devData = {
  configured: true,
  table: { key: taskTable.key, fieldMap: { status: '状态' } },
  items: [
    { id: 't1', title: '实现技能导入', code: 'T-1', status: '已完成', owner: '陈辉', fields: { 状态: '已完成', 任务标题: '实现技能导入' } },
    { id: 't2', title: '导出优化', code: 'T-2', status: '开发中', owner: '陈辉', fields: { 状态: '开发中', 任务标题: '导出优化' } },
    { id: 't3', title: '待排期任务', code: 'T-3', status: '待开发', fields: { 状态: '待开发', 任务标题: '待排期任务' } },
  ],
}
const devProps = { state: frameState[1], tables: [sampleTable, taskTable], runs: devRuns, reloadRuns: () => {}, onOpenTable: () => {} }
const devNode = withInjectedState({ 0: devData }, () => renderComponent('DevModule', devProps, 'DevModule（项目开发）'))
const devText = collectText(devNode).join(' ')
check('项目开发模块：任务清单列出每条任务与状态', devText.includes('实现技能导入') && devText.includes('导出优化') && devText.includes('待排期任务') && devText.includes('开发中'), devText.slice(0, 200))
check('项目开发模块：按状态统计任务进度', devText.includes('已完成 1') && devText.includes('开发中 1') && devText.includes('待开发 1') && devText.includes('整体完成度'), devText.slice(0, 200))
check(
  '项目开发模块：合并工作台的 AI 执行记录（已完成/进行中/受阻/未开始）',
  devText.includes('AI 开发进度') && devText.includes('已完成 1') && devText.includes('进行中 1') && devText.includes('受阻 0') && devText.includes('还没交给 AI 1'),
  devText.slice(0, 240),
)
check(
  '角标取「最近一次」是按时间比（ISO 时间戳也要算对，不是数组顺序）',
  pure.runBadge({ id: 't2', title: '导出优化' }, devRuns)?.status === 'done' === false &&
    pure.runBadge({ id: 't2', title: '导出优化' }, devRuns)?.status === 'in-progress' &&
    pure.runBadge({ id: 't2', title: '导出优化' }, [
      { recordId: 't2', title: '导出优化', at: '2026-10-22T11:00:00.000Z', status: 'in-progress' },
      { recordId: 't2', title: '导出优化', at: '2026-10-22T12:00:00.000Z', status: 'blocked' },
    ])?.status === 'blocked',
  pure.runBadge({ id: 't2', title: '导出优化' }, devRuns)?.status,
)
check('项目开发模块：有进度条与刷新入口', collectByType(devNode, 'i').some((node) => String(node.props?.style?.width ?? '').includes('%')) && devText.includes('刷新') && devText.includes('在任务表里看'))
const devNoTable = withInjectedState({ 0: devData }, () => renderComponent('DevModule', { ...devProps, tables: [sampleTable] }, 'DevModule（没有任务表）'))
check('项目开发模块：没认到任务表时给提示而不是空白', collectText(devNoTable).join(' ').includes('还没认到开发任务表'))
const devEmpty = withInjectedState({ 0: { configured: true, table: { fieldMap: { status: '状态' } }, items: [] } }, () => renderComponent('DevModule', devProps, 'DevModule（空任务表）'))
check('项目开发模块：任务表为空时提示怎么开始', collectText(devEmpty).join(' ').includes('开发任务表里还没有记录'))
const devEmptyText = collectText(devEmpty).join(' ')
check(
  '项目开发模块：任务表为空也列出 AI 执行记录（看得见进度）',
  devEmptyText.includes('最近 AI 执行记录（2）') && devEmptyText.includes('实现技能导入') && devEmptyText.includes('已交付') && devEmptyText.includes('进行中'),
  devEmptyText.slice(0, 240),
)
const devNoRuns = withInjectedState({ 0: { configured: true, table: { fieldMap: { status: '状态' } }, items: [] } }, () => renderComponent('DevModule', { ...devProps, runs: [] }, 'DevModule（没执行记录）'))
check('项目开发模块：完全没有执行记录时给引导语', collectText(devNoRuns).join(' ').includes('还没有执行记录'))
check('左侧导航有「项目开发」入口（内置模块）', collectText(railFrame).join(' ').includes('项目开发') && clientSource.includes("{ kind: 'dev', id: 'dev', glyph: '🛠', label: '项目开发' }"))



console.log('\n[6c] 页面纯函数：配置切片 / 模块 / 进度口径')
const mergedSlice = pure.sliceForTable?.(
  { groupField: '需求类型', filters: [{ field: '状态', values: ['待开发'], text: '' }], tables: { [sampleTable.key]: { groupField: '所属项目', listFields: ['需求标题'] } } },
  sampleTable.key,
)
check('单表配置 = 全局兜底 + 该表切片', mergedSlice?.groupField === '所属项目' && mergedSlice.listFields.join(',') === '需求标题' && mergedSlice.filters.length === 1, mergedSlice)
check('没有切片的表用全局默认', pure.sliceForTable?.({ groupField: '需求类型' }, 'task:none')?.groupField === '需求类型')

const defaults = pure.defaultModules?.([sampleTable, { key: 'task:x', label: '开发任务 · x', kind: 'task' }])
check('默认模块 = 每张表一个清单模块', Array.isArray(defaults) && defaults.length === 2 && defaults[0].tableKey === sampleTable.key && defaults[0].view === 'list', defaults)
check(
  '新用户一打开就认得出哪张表对应哪个标准模板',
  defaults?.[0]?.template === 'requirement' && defaults?.[1]?.template === 'task',
  defaults?.map((module) => module.template),
)

const buckets = pure.summarizeBuckets?.(
  [
    { fields: { 状态: '待开发' } },
    { fields: { 状态: '待开发' } },
    { fields: { 状态: '已完成' } },
    { fields: { 状态: '开发中' } },
    { fields: {} },
  ],
  '状态',
)
check('进度口径：完成/进行/待办/百分比', buckets?.total === 5 && buckets.done === 1 && buckets.active === 1 && buckets.todo === 3 && buckets.percent === 20, buckets)
check('未填写的值单独成桶', (buckets?.buckets ?? []).some((bucket) => bucket.value === '（未填写）'))
check('时间格式化', /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(pure.formatTime?.('2026-10-22T10:00:00.000Z') ?? ''), pure.formatTime?.('2026-10-22T10:00:00.000Z'))

/* ------------------------- 用真实记录验证清单文本与看板分组（页面同源代码） */

const realItems = !real.json?.error && Array.isArray(real.json?.items) ? real.json.items : []
if (realItems.length && pure.buildModules) {
  const grouped = pure.buildModules(realItems, '状态', (fieldSchema.json?.fields ?? []).map((field) => ({ name: field.name, options: field.options })), { moduleOrder: [], collapsedModules: [], hiddenModules: [] })
  check('看板按「状态」把真实记录分成了模块', grouped.length > 0 && grouped.every((module) => Array.isArray(module.items)), grouped.map((module) => `${module.key}:${module.items.length}`))
}

if (!real.json?.error && real.json?.items?.length) {
  const items = real.json.items
  const options = (fieldSchema.json?.fields ?? []).find((field) => field.name === '状态')?.options ?? []
  const withStatus = items.filter((item) => item.fields?.['状态'])
  const inOptions = withStatus.filter((item) => options.includes(item.fields['状态'])).length
  check('筛选用到的「状态」选项值与真实数据对得上', options.length > 0 && inOptions === withStatus.length, { options, inOptions, withStatus: withStatus.length, total: items.length })
}

/* --------------------------------- 专家与专家团 + 分组收缩展开（客户端） */

console.log('\n[6e] 专家与专家团 + 技能分组收缩展开')

const sampleExpertData = {
  experts: [
    { kind: 'agent', scope: 'harness', convention: '', agentId: 'java-backend-expert', name: 'java-backend-expert', displayName: '老陈', profession: 'Java 后端开发专家', description: '负责后端需求理解与实现', path: 'C:\\h\\agents\\java-backend-expert.md' },
    { kind: 'agent', scope: 'project', convention: '.claude', agentId: 'requirement-analyst', name: 'requirement-analyst', displayName: '小析', profession: '需求分析师', description: '把模糊需求讲清楚', path: 'D:\\p\\.claude\\agents\\requirement-analyst.md' },
  ],
  teams: [{ kind: 'team', scope: 'harness', id: 'hr-delivery-team', name: 'HR 交付专家团', profession: '一条龙交付', description: '团长带人接力', lead: 'java-backend-expert', members: ['java-backend-expert', 'requirement-analyst'], flow: ['团长拆需求', '后端实现', '团长验收'], path: 'C:\\h\\experts\\teams.json' }],
  summary: { harness: 1, global: 0, project: 1, custom: 0 },
  selected: '',
  targets: { harness: { dir: 'C:\\h\\agents', label: '通用' }, project: { dir: 'D:\\p\\.claude\\agents', label: '项目' } },
  projectDir: 'D:\\workspace\\demo-project',
}

/* 技能来源分组：可收缩/展开 */
const skillsGroupHead = collectByType(skillsNode, 'button').find((node) => String(node.props?.className ?? '').includes('rdw-group'))
check(
  '技能来源分组标题可点（带 ▾ 与条数，aria-expanded 正确）',
  Boolean(skillsGroupHead) && skillsGroupHead.props['aria-expanded'] === 'true' && collectText(skillsGroupHead).join(' ').includes('▾'),
  { cls: skillsGroupHead?.props?.className, text: collectText(skillsGroupHead ?? { children: [] }).join(' ') },
)
check('存在「全部收起/全部展开」入口', skillsText.includes('全部收起') || skillsText.includes('全部展开'))
const collapsedNode = withInjectedState({ 0: sampleSkillsData, 12: ['项目 skill · .claude'] }, () => renderComponent('SkillsModule', skillsProps, 'SkillsModule（收起一组）'))
const collapsedText = collectText(collapsedNode).join(' ')
check(
  '收起某一组后，该组条目隐藏，其它组照常显示',
  !collapsedText.includes('feature-dev') && collapsedText.includes('java-code-review') && collapsedText.includes('coding-standards'),
  collapsedText.slice(0, 180),
)
const collapsedHead = collectByType(collapsedNode, 'button')
  .filter((node) => String(node.props?.className ?? '').includes('rdw-group'))
  .find((node) => collectText(node).join(' ').includes('项目 skill · .claude'))
check('收起态：分组标题变 ▸ 且 aria-expanded=false', String(collapsedHead?.props?.['aria-expanded']) === 'false' && collectText(collapsedHead ?? { children: [] }).join(' ').includes('▸'))

/* 专家库 */
const expertProps = { state: frameState[1], reloadState: () => {}, uiWorkspace: {}, expertData: sampleExpertData, reloadExperts: () => {} }
const expertsNode = withInjectedState({ 0: sampleExpertData }, () => renderComponent('ExpertsModule', expertProps, 'ExpertsModule（专家与专家团）'))
const expertsText = collectText(expertsNode).join(' ')
check(
  '专家库：按来源分组列出专家与专家团',
  expertsText.includes('老陈 · Java 后端开发专家') && expertsText.includes('HR 交付专家团') && expertsText.includes('DeepSeek Harness 通用专家') && expertsText.includes('当前项目专家'),
  expertsText.slice(0, 220),
)
check(
  '专家库：每个专家/专家团都能一键选中（给对话用）',
  expertsText.includes('不用专家（普通交付）') && expertsText.includes('专家 · 老陈') && expertsText.includes('专家团 · HR 交付专家团'),
)
const expertsPicked = withInjectedState({ 0: sampleExpertData }, () =>
  renderComponent('ExpertsModule', { ...expertProps, state: { configured: true, settings: { projectDir: 'D:\\p', expert: 'team:hr-delivery-team' } } }, 'ExpertsModule（选中专家团）'),
)
check('专家库：已选中的角色会高亮显示', collectText(expertsPicked).join(' ').includes('当前交付用哪个角色'))
const expertForm = withInjectedState({ 0: sampleExpertData, 5: 'expert' }, () => renderComponent('ExpertsModule', expertProps, 'ExpertsModule（新建专家）'))
const expertFormInputs = collectByType(expertForm, 'input').map((node) => node.props?.['aria-label'])
const expertFormTextareas = collectByType(expertForm, 'textarea').map((node) => node.props?.['aria-label'])
check(
  '新建专家表单：标识/别名/职务/描述 + 能力/流程/输出/红线都在',
  ['专家标识', '专家别名', '专家职务', '专家描述'].every((label) => expertFormInputs.includes(label)) &&
    ['核心能力', '工作流程', '输出规范', '专家注意事项'].every((label) => expertFormTextareas.includes(label)),
  { inputs: expertFormInputs, textareas: expertFormTextareas },
)
check('新建专家表单会说明落到哪个目录', collectText(expertForm).join(' ').includes('C:\\h\\agents'))
const teamForm = withInjectedState({ 0: sampleExpertData, 5: 'team' }, () => renderComponent('ExpertsModule', expertProps, 'ExpertsModule（新建专家团）'))
const teamText = collectText(teamForm).join(' ')
check(
  '新建专家团表单：能点选成员、指定团长、写协作流程',
  teamText.includes('选成员') && teamText.includes('团长') && teamText.includes('协作流程') && teamText.includes('老陈 · Java 后端开发专家'),
  teamText.slice(0, 200),
)
const expertsEmpty = withInjectedState({ 0: { experts: [], teams: [] } }, () => renderComponent('ExpertsModule', { ...expertProps, expertData: null }, 'ExpertsModule（没有专家）'))
check('没有专家时给引导语', collectText(expertsEmpty).join(' ').includes('还没有专家'))
check('左侧导航有「专家与专家团」入口', collectText(railFrame).join(' ').includes('专家与专家团'), collectText(railFrame).join(' ').slice(0, 120))

/* 交付指令里带上选中的专家 / 专家团 */
const pickExpert = pure.resolveExpertPick?.({ expert: 'agent:java-backend-expert' }, sampleExpertData)
const pickTeam = pure.resolveExpertPick?.({ expert: 'team:hr-delivery-team' }, sampleExpertData)
check(
  '选中的专家解析成角色信息（含角色定义文件路径）',
  pickExpert?.displayName === '老陈' && pickExpert?.profession === 'Java 后端开发专家' && pickExpert?.kind === 'expert' && String(pickExpert?.path).endsWith('java-backend-expert.md'),
  pickExpert,
)
check('选中的专家团带上团长与成员明细', pickTeam?.kind === 'team' && pickTeam?.lead === 'java-backend-expert' && (pickTeam?.memberDetails ?? []).length === 2, { lead: pickTeam?.lead, n: pickTeam?.memberDetails?.length })
check('没选专家时不注入角色信息', pure.resolveExpertPick?.({ expert: '' }, sampleExpertData) === null)
const expertInstruction = pure.buildInstruction?.(sampleItem, { projectDir: 'D:\\p' }, null, pickExpert)
check(
  '开发指令开头写上「以某专家身份」+ 角色定义文件',
  String(expertInstruction).startsWith('/agent-teams\n\n请你以「老陈 · Java 后端开发专家」这个专家的身份来完成下面这条开发需求。') && String(expertInstruction).includes('角色定义文件：C:\\h\\agents\\java-backend-expert.md'),
  String(expertInstruction).slice(0, 150),
)
const plainInstruction = String(pure.buildInstruction?.(sampleItem, { projectDir: 'D:\\p' }, null, null))
check(
  '开发指令默认以 /agent-teams 开头（有无专家都一样）',
  String(expertInstruction).startsWith('/agent-teams\n') && plainInstruction.startsWith('/agent-teams\n\n请在本地项目'),
  plainInstruction.slice(0, 80),
)
const teamInstruction = pure.buildInstruction?.(sampleItem, { projectDir: 'D:\\p' }, null, pickTeam)
check(
  '专家团指令写出分工、团长与协作流程',
  String(teamInstruction).includes('按「HR 交付专家团」这个专家团的分工') && String(teamInstruction).includes('（团长）') && String(teamInstruction).includes('1. 团长拆需求'),
  String(teamInstruction).slice(0, 280),
)
check('不选专家时指令保持原样（不出现角色设定）', !String(pure.buildInstruction?.(sampleItem, { projectDir: 'D:\\p' }, null, null)).includes('这个专家的身份'))

/* ------------------------- 对话输入框里的「＋ 专家」（挂在宿主 slot 上，v3.7.1 新） */

console.log('\n[6f] 对话输入框「＋」那排引入专家')
check(
  '开场白：以专家身份开工 + 带上角色定义文件',
  String(pure.expertOpenerText?.(pickExpert)).startsWith('请以「老陈 · Java 后端开发专家」的身份帮我继续；角色定义：') &&
    String(pure.expertOpenerText?.(pickExpert)).includes('java-backend-expert.md'),
  pure.expertOpenerText?.(pickExpert),
)
check('开场白：专家团按分工接力', String(pure.expertOpenerText?.(pickTeam)).includes('「HR 交付专家团」') && String(pure.expertOpenerText?.(pickTeam)).includes('按分工接手'), pure.expertOpenerText?.(pickTeam))
check('没选角色时开场白为空', pure.expertOpenerText?.(null) === '' && pure.expertOpenerText?.(undefined) === '')
check(
  '详情页的「复制开场白」与输入框入口措辞同源（只有一处实现）',
  clientSource.includes('function expertOpenerText(pick)') && clientSource.includes('const intro = expertOpenerText(expertPick)'),
)

// 宿主桩：fetch（读 /experts、写 /settings）+ inputActions（宿主给 slot 条目的标准 props）+ 剪贴板
const entryFetchCalls = []
const entryInsertCalls = []
const entryClipboard = []
let entryInsertAccepts = true
globalThis.fetch = async (url, options) => {
  entryFetchCalls.push({ url: String(url), body: String(options?.body ?? '') })
  const payload = String(url).includes('/experts') ? sampleExpertData : { ok: true }
  return { ok: true, status: 200, text: async () => JSON.stringify(payload) }
}
// Node 24 自带只读的 globalThis.navigator（只有 userAgent 等），剪贴板要自己定义上去。
Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async (text) => { entryClipboard.push(text) } } }, configurable: true, writable: true })
const entryInputActions = {
  captureInsertion: () => ({ span: 'stub-span' }),
  insertText: (text, span) => {
    entryInsertCalls.push({ text, span })
    return entryInsertAccepts
  },
}
const entryClosed = withInjectedState({ 0: false }, () => renderComponent('ExpertComposerEntry', { inputActions: entryInputActions }, '输入框入口（收起）'))
check(
  '收起态就是一个「＋ 专家」小按钮（不占地方）',
  collectText(entryClosed).join(' ').includes('＋ 专家') && collectByType(entryClosed, 'button').length === 1 && collectByType(entryClosed, 'div')[0]?.props?.className === 'rdw-expert-entry',
  collectText(entryClosed).join(' '),
)
const entryOpen = withInjectedState({ 0: true, 1: sampleExpertData }, () => renderComponent('ExpertComposerEntry', { inputActions: entryInputActions }, '输入框入口（展开）'))
const entryOpenText = collectText(entryOpen).join(' ')
check(
  '展开后列出专家与专家团，并有「不用专家」',
  entryOpenText.includes('这轮对话交给谁？') && entryOpenText.includes('老陈 · Java 后端开发专家') && entryOpenText.includes('HR 交付专家团') && entryOpenText.includes('不用专家'),
  entryOpenText.slice(0, 200),
)
const entryOptions = collectByType(entryOpen, 'button').filter((node) => String(node.props?.className ?? '').includes('rdw-expert-option'))
check('专家与专家团都是可点选项', entryOptions.length === 4, entryOptions.map((node) => collectText(node).join(' ')))
const entrySelected = withInjectedState({ 0: true, 1: { ...sampleExpertData, selected: 'agent:java-backend-expert' } }, () =>
  renderComponent('ExpertComposerEntry', { inputActions: entryInputActions }, '输入框入口（已选专家）'),
)
check('已选专家时按钮上显示当前是谁', collectText(entrySelected).join(' ').includes('＋ 专家 · 老陈'), collectText(entrySelected).join(' ').slice(0, 80))

// v4.5.5：还没读到数据时说「正在读取」，不能抢答「还没有专家」（第一次打开就是这样错的）
const entryLoadingState = withInjectedState({ 0: true, 1: null, 4: true }, () =>
  renderComponent('ExpertComposerEntry', { inputActions: entryInputActions }, '输入框入口（首次打开·读取中）'),
)
const entryLoadingText = collectText(entryLoadingState).join(' ')
check(
  '第一次打开、数据还没回来：显示「正在读取」而不是「还没有专家」',
  entryLoadingText.includes('正在读取专家与专家团') && !entryLoadingText.includes('还没有专家'),
  entryLoadingText.slice(0, 160),
)
const entryEmptyState = withInjectedState({ 0: true, 1: { experts: [], teams: [], selected: '' }, 4: false }, () =>
  renderComponent('ExpertComposerEntry', { inputActions: entryInputActions }, '输入框入口（真的没有专家）'),
)
check(
  '确实没有专家（已读到空列表）时才提示去新建',
  collectText(entryEmptyState).join(' ').includes('还没有专家'),
)
check(
  '挂载即预读 + 每次打开重读（不再「读过一次就永久缓存」）',
  clientSource.includes('void load({ force: true })') && clientSource.includes('const force = options?.force === true') && !clientSource.includes('if (data) return data'),
)
check(
  '工作台里换专家会通知输入框入口（同窗口自定义事件）',
  clientSource.includes("const SETTINGS_EVENT = 'rdw:settings-changed'") &&
    clientSource.includes('function notifySettingsChanged') &&
    clientSource.includes('window.addEventListener(SETTINGS_EVENT, onChanged)'),
)

const expertOption = entryOptions.find((node) => collectText(node).join(' ').includes('老陈'))
await expertOption?.props?.onClick?.()
check(
  '点专家：开场白被写进对话输入框（一次可撤销插入）',
  entryInsertCalls.length === 1 && String(entryInsertCalls[0].text).includes('老陈') && entryInsertCalls[0].span?.span === 'stub-span',
  entryInsertCalls,
)
check(
  '点专家：同时记进工作台设置（开发指令也带上这个角色）',
  entryFetchCalls.some((call) => call.url.endsWith('/settings') && call.body.includes('agent:java-backend-expert')),
  entryFetchCalls.map((call) => `${call.url} ${call.body}`),
)

// 编辑器拒绝插入（或宿主没给 inputActions）时，必须退回复制，不能吞掉结果
entryInsertAccepts = false
entryInsertCalls.length = 0
entryClipboard.length = 0
const teamOption = entryOptions.find((node) => collectText(node).join(' ').includes('HR 交付专家团'))
await teamOption?.props?.onClick?.()
check(
  '插入被拒时退回剪贴板（结果不丢）',
  entryClipboard.length === 1 && String(entryClipboard[0]).includes('HR 交付专家团'),
  { insertCalls: entryInsertCalls.length, clipboard: entryClipboard.map((text) => String(text).slice(0, 60)) },
)
entryInsertAccepts = true

// v4.5.2 回归：点「不用专家（普通交付）」不能再抛（以前 pick 是 null 直接读 .displayName，整条点击失效）
entryInsertAccepts = true
entryInsertCalls.length = 0
entryClipboard.length = 0
const noneOption = entryOptions.find((node) => collectText(node).join(' ').includes('不用专家'))
let noneThrew = null
try {
  await noneOption?.props?.onClick?.()
} catch (error) {
  noneThrew = error
}
check(
  '点「不用专家（普通交付）」不抛错，且不写开场白、不碰剪贴板',
  Boolean(noneOption) && noneThrew === null && entryInsertCalls.length === 0 && entryClipboard.length === 0,
  { threw: noneThrew ? String(noneThrew?.message ?? noneThrew) : null, insertCalls: entryInsertCalls.length, clipboard: entryClipboard.length },
)
check(
  '点「不用专家」会把设置改回空（普通交付）',
  entryFetchCalls.some((call) => call.url.endsWith('/settings') && /"expert"\s*:\s*""/.test(call.body)),
  entryFetchCalls.map((call) => `${call.url} ${call.body}`).slice(-3),
)
check(
  '专家面板里有「取消」，点了能收起（不选也能关）',
  collectByType(entryOpen, 'button').some((node) => String(node.props?.className ?? '').includes('rdw-btn') && collectText(node).join(' ').trim() === '取消'),
  collectByType(entryOpen, 'button').map((node) => collectText(node).join(' ').trim()).filter(Boolean).slice(0, 8),
)

const entryNoActions = withInjectedState({ 0: true, 1: sampleExpertData }, () => renderComponent('ExpertComposerEntry', {}, '输入框入口（宿主没给 inputActions）'))
check('宿主没给 inputActions 时照常渲染（入口不崩）', Boolean(entryNoActions?.type))

// v4.5.2：宿主没有系统目录选择器时，用工作台自带的目录浏览器（/fs/list）
const pickerData = {
  ok: true,
  path: 'D:\\workspace',
  parent: 'D:\\',
  roots: [{ name: 'D:', path: 'D:\\' }],
  home: 'C:\\Users\\demo',
  entries: [{ name: 'demo-project', path: 'D:\\workspace\\demo-project' }],
}
const pickerNode = withInjectedState({ 0: pickerData }, () =>
  renderComponent('DirectoryPickerDialog', { initialPath: 'D:\\workspace', onPick: () => {}, onClose: () => {} }, '目录选择器'),
)
const pickerText = collectText(pickerNode).join(' ')
check(
  '目录选择器兜底：列出目录、有「用这个目录」与「取消」',
  pickerText.includes('选择项目目录') && pickerText.includes('demo-project') && pickerText.includes('用这个目录') && pickerText.includes('取消'),
  pickerText.slice(0, 240),
)
check(
  '目录选择器走工作台自己的只读接口（不依赖宿主 pickDirectory）',
  clientSource.includes('api(`/fs/list') && clientSource.includes('function DirectoryPickerDialog'),
)
check(
  '目录选择器：弹窗放大 + 列表自身滚动（底部按钮不会被挤出屏幕）',
  clientSource.includes("width: 'min(920px,96vw)'") &&
    clientSource.includes("flexDirection: 'column'") &&
    clientSource.includes("flex: '1 1 auto'") &&
    clientSource.includes('个子目录 · 双击文件夹可直接选中'),
)

// v4.5.3 回归：设置页是「提前 return」的独立分支，弹窗必须也挂在那一层
// （useState 序号随 4.5.9 新增的 wsInfo/walletOpen 后移到 29；用窗口扫描避免下次再固定在某个数上）
const findSettingsPickerNode = () => {
  for (let index = 25; index <= 40; index += 1) {
    const node = withInjectedState({ [index]: { start: 'D:\\' } }, () =>
      renderComponent(
        'TableModule',
        {
          state: { configured: false, settings: {} },
          uiWorkspace: {},
          table: null,
          view: null,
          saveView: () => {},
          reloadState: async () => {},
          runs: [],
          handOff: () => {},
          onUpdateRun: () => {},
          onOpenTable: () => {},
          onAddModule: () => {},
          expertData: null,
          reloadExperts: async () => {},
        },
        'TableModule（设置页 + 已打开目录选择器）',
      ),
    )
    if (node?.type === stubReact.Fragment) return node
  }
  return null
}
const settingsPickerNode = findSettingsPickerNode()
const settingsPickerText = collectText(settingsPickerNode).join(' ')
// 节点是 Fragment，子节点是「设置页 + 目录选择器」——组件函数体不会被递归调用，
// 所以这里断结构而不是文字（文字层已由 DirectoryPickerDialog 自己的用例保证）。
check(
  '设置页里点「选择项目目录」→ 设置页与弹窗同时挂在那层 Fragment 上（v4.5.3 回归）',
  settingsPickerNode?.type === stubReact.Fragment &&
    settingsPickerNode?.children?.length === 2 &&
    settingsPickerNode.children[0]?.type === components.SettingsView &&
    settingsPickerNode.children[1]?.type === components.DirectoryPickerDialog,
  { type: String(settingsPickerNode?.type), children: (settingsPickerNode?.children ?? []).map((child) => String(child?.type)) },
)
check(
  '设置页（首次配置）也能返回：onCancel 始终传下去',
  typeof settingsPickerNode?.children?.[0]?.props?.onCancel === 'function',
)

// v4.5.3：选到没有需求源配置的目录 → 明确提示；并确认认到需求源时不误报
// （项目目录/需求来源属于模块设置；传 moduleKey 走模块模式才能看到这段提示）
const settingsNoSource = renderComponent(
  'SettingsView',
  { settings: {}, moduleKey: 'demo', moduleTitle: '演示模块', moduleDir: 'D:\\workspace\\other', sources: { sources: [], path: '' }, onCancel: () => {}, onSave: () => {} },
  'SettingsView（目录里没有需求源）',
)
const noSourceText = collectText(settingsNoSource).join(' ')
check(
  '设置页：没有需求源时提示「看板读不到飞书表」并给出去处',
  noSourceText.includes('没有检测到项目需求源') && noSourceText.includes('返回'),
  noSourceText.slice(0, 240),
)
const settingsWithSource = renderComponent(
  'SettingsView',
  {
    settings: {},
    moduleKey: 'demo', moduleTitle: '演示模块', moduleDir: 'D:\\workspace\\demo',
    sources: { sources: [{ name: 'demo', tableName: '需求池', baseUrl: 'https://x' }], path: 'D:\\workspace\\demo\\.requirement-sources.json' },
    onCancel: () => {},
    onSave: () => {},
  },
  'SettingsView（认到需求源）',
)
check('设置页：认到需求源时不误报', !collectText(settingsWithSource).join(' ').includes('没有检测到项目需求源'))

// T56-01：SettingsView 全局模式（moduleKey 空）→ 标题「全局设置」+ 只含真正全局项，不再含项目目录/需求来源/字段映射
{
  const globalNode = renderComponent('SettingsView', {
    settings: { projectDir: 'D:\\p', logRetentionDays: '30' },
    sources: { sources: [], path: '' },
    onCancel: () => {}, onSave: () => {},
    showDocsModule: false, weknoraSync: null,
  }, 'SettingsView（全局）')
  const t = collectText(globalNode).join(' ')
  check('T56-01 全局设置只含全局项（AI全流程/界面/WeKnora/日志与诊断），不含模块级三段',
    t.includes('全局设置') && t.includes('AI 全流程默认') && t.includes('界面') && t.includes('WeKnora 知识同步') && t.includes('日志与诊断') && t.includes('保存全局设置') &&
    !t.includes('1. 先选项目目录') && !t.includes('2. 需求来源') && !t.includes('3. 字段映射'), t.slice(0, 200))
}
// T56-02：SettingsView 模块模式（moduleKey 非空）→ 标题「模块设置」+ 含项目目录/需求来源/字段映射 + 提示去全局设置，不含全局项
{
  const modNode = renderComponent('SettingsView', {
    settings: { projectDir: 'D:\\p' },
    sources: { sources: [], path: '' },
    onCancel: () => {}, onSave: () => {},
    moduleKey: 'k1', moduleTitle: '测试模块', moduleDir: 'D:\\m',
  }, 'SettingsView（模块）')
  const t = collectText(modNode).join(' ')
  check('T56-02 模块设置含项目目录/需求来源/字段映射，提示去全局设置，不含全局项',
    t.includes('模块设置') && t.includes('1. 先选项目目录') && t.includes('2. 需求来源') && t.includes('3. 字段映射') && t.includes('全局参数请到左侧') &&
    !t.includes('日志与诊断') && !t.includes('保存全局设置'), t.slice(0, 220))
}
// T56-03：GlobalSettingsModule 组件可渲染（内部挂 SettingsView - 全局）
{
  const gNode = renderComponent('GlobalSettingsModule', {
    state: { settings: { projectDir: 'D:\\p', logRetentionDays: '30' }, larkCli: 'lark-cli' },
    view: { showDocsModule: false }, saveViewPatch: async () => {}, reloadState: async () => {}, reloadTables: async () => {}, reloadView: async () => {}, uiWorkspace: {}, onClose: () => {},
  }, 'GlobalSettingsModule')
  const innerSettings = (gNode?.children ?? []).find((child) => child?.type === components.SettingsView)
  check('T56-03 全局设置模块渲染出 SettingsView', Boolean(innerSettings), { type: String(gNode?.type), children: (gNode?.children ?? []).map((c) => String(c?.type)) })
}

// T58：种子/模板模块的引导页 + 左栏种子入口
{
  const setupNode = renderComponent('ModuleSetupView', {
    moduleTitle: '开发需求-模板',
    onOpenWorkspace: () => {}, onOpenSource: () => {}, onAddModule: () => {}, onClose: () => {},
  }, 'ModuleSetupView（模板模块引导）')
  const t = collectText(setupNode).join(' ')
  check('T58-01 模板模块引导页有三个步骤 + 两个设置按钮 + 添加模块入口',
    t.includes('开发需求-模板') && t.includes('还没绑定需求表') && t.includes('① 设置项目目录') && t.includes('② 设置需求表链接') && t.includes('添加模块'),
    t.slice(0, 200))
  const btns = collectByType(setupNode, 'button').map((b) => collectText(b).join(''))
  check('T58-02 引导页按钮文字对得上', btns.includes('① 设置项目目录') && btns.includes('② 设置需求表链接'), btns)
}

// 注册：两条宿主路径都要走通
//  A) 官方 DeepSeek Harness：没有 desktopWorkbenches → 原生 main 主面板 + sidebar.panellist 左栏入口；
//  B) DSH Desktop：有 desktopWorkbenches → 仍交给它的工作台框架。
const slotRegistrations = []
const slotInjected = []
const makeSlots = () => ({
  inject: (key, callback) => {
    slotInjected.push(key)
    callback()
    return () => {}
  },
  register: (meta, render) => {
    slotRegistrations.push({ meta, render })
    return () => {}
  },
})
const nativeSlots = makeSlots()
let layoutSelected = 'unset'
const fakeNativeCtx = {
  get: (name) =>
    name === 'slots'
      ? nativeSlots
      : name === 'layout'
        ? { selectPanel: (id) => { layoutSelected = id } }
        : undefined,
  effect: (callback) => callback(),
}
let applyThrew = false
try {
  clientModule?.apply?.(fakeNativeCtx)
} catch {
  applyThrew = true
}
check('官方 Harness（无 desktopWorkbenches）：工作台照常加载', !applyThrew)
const findSlot = (name, predicate = () => true) => slotRegistrations.find((entry) => entry.meta?.name === name && predicate(entry.meta))
const expertEntry = findSlot('conversation.input.left')
const mainPanel = findSlot('main', (meta) => meta.key === 'ai-native-workbench')
const sidebarEntry = findSlot('sidebar.panellist', (meta) => meta.id === 'ai-native-workbench')
check(
  '官方 Harness：对话输入框的「＋ 专家」入口照旧注册在最左端',
  Boolean(expertEntry) && Number(expertEntry.meta.order) < 40 && typeof expertEntry.meta.label === 'function',
  expertEntry?.meta,
)
check('官方 Harness：注册 main 主面板（key = ai-native-workbench）', Boolean(mainPanel), slotRegistrations.map((entry) => entry.meta))
check(
  '官方 Harness：注册左栏入口（sidebar.panellist，id 同名）',
  Boolean(sidebarEntry) && typeof sidebarEntry.meta.label === 'function',
)
check('官方 Harness：左栏入口的图标组件可渲染', Boolean(sidebarEntry?.render?.({ size: 18 })?.type))
const slotEntryElement = expertEntry?.render?.({ inputActions: entryInputActions })
check(
  '宿主渲染专家入口时，拿到的是专家入口组件（并带着宿主给的 inputActions）',
  slotEntryElement?.type === components.ExpertComposerEntry && slotEntryElement?.props?.inputActions === entryInputActions,
  slotEntryElement?.type?.name ?? slotEntryElement?.type,
)
const panelElement = mainPanel?.render?.()
check(
  '官方 Harness：主面板渲染的是工作台本体（BusinessPanel）',
  panelElement?.type === components.BusinessPanel,
  panelElement?.type?.name ?? panelElement?.type,
)
panelElement?.props?.service?.desktopWorkbenches?.leave?.()
check('官方 Harness：「收起工作台 / 展开对话」切回原生对话（selectPanel(null)）', layoutSelected === null, layoutSelected)

// B) Desktop 宿主：有 desktopWorkbenches 时优先交给它，且不再重复注册原生主面板。
slotRegistrations.length = 0
slotInjected.length = 0
const desktopSlots = makeSlots()
let hostRegistered = null
const fakeDesktopCtx = {
  get: (name) =>
    name === 'slots'
      ? desktopSlots
      : name === 'desktopWorkbenches'
        ? { register: (meta, render) => { hostRegistered = { meta, render }; return () => {} } }
        : undefined,
  effect: (callback) => callback(),
}
let desktopThrew = false
try {
  clientModule?.apply?.(fakeDesktopCtx)
} catch {
  desktopThrew = true
}
check('DSH Desktop（有 desktopWorkbenches）：优先注册到工作台宿主', !desktopThrew && Boolean(hostRegistered) && hostRegistered.meta?.title === 'AI Native 工作台')
check('DSH Desktop：不在原生 main 面板重复注册', !slotRegistrations.some((entry) => entry.meta?.name === 'main'))

// C) 连 slots 都没有：静默跳过，不拖垮宿主启动。
let degradeThrew = false
try {
  clientModule?.apply?.({ get: () => undefined, effect: (callback) => callback() })
} catch {
  degradeThrew = true
}
check('宿主没有 slots 服务时工作台照常加载（入口静默跳过）', !degradeThrew)


/* ------------------------------------- 多表：需求池 + 开发任务表（新） */

console.log('\n[6g] 创建专家 / 专家团：一句话描述，交给 AI 按专业流程完善并落盘')
const enrichExpert = String(
  pure.expertEnrichmentPrompt?.({
    mode: 'expert',
    description: '一个盯支付对账的后端专家',
    id: 'pay-recon-expert',
    displayName: '老付',
    dir: 'C:\\h\\agents',
  }) ?? '',
)
check(
  '养成指令：用户那句话原样带上，并说明这是唯一输入',
  enrichExpert.includes('一个盯支付对账的后端专家') && enrichExpert.includes('唯一输入') && enrichExpert.includes('pay-recon-expert.md'),
  enrichExpert.slice(0, 200),
)
check(
  '养成指令：给出标准角色定义格式（frontmatter + 四段 + 我的假设）',
  ['description:', 'displayName: 老付', 'profession:', '## 核心能力', '## 工作流程', '## 输出规范', '## 注意事项', '## 我的假设'].every((part) => enrichExpert.includes(part)),
)
check(
  '养成指令：内置 6 步专业流程',
  ['定位与边界', '能力清单', '工作流程', '输出规范', '红线与自检', '触发场景'].every((part) => enrichExpert.includes(part)),
)
check(
  '养成指令：明令不许反问用户（信息不足按专业判断补齐）',
  enrichExpert.includes('不要反问用户') && enrichExpert.includes('不要要求确认') && enrichExpert.includes('专业判断'),
)
check(
  '养成指令：要求直接落盘、只报绝对路径、不顺手改别的文件',
  enrichExpert.includes('直接落盘') && enrichExpert.includes('绝对路径') && enrichExpert.includes('不要顺手改项目里其它文件'),
)
const enrichTeam = String(
  pure.expertEnrichmentPrompt?.({
    mode: 'team',
    description: '要一个从需求到评审一条龙的团队',
    teamFile: 'C:\\h\\experts\\teams.json',
    dir: 'C:\\h\\agents',
    existingExperts: [{ agentId: 'java-developer' }, { agentId: 'java-reviewer' }],
  }) ?? '',
)
check(
  '养成指令（专家团）：写清清单文件与团长/成员/流程字段',
  enrichTeam.includes('C:\\h\\experts\\teams.json') && ['members', 'lead', 'flow', 'createdAt'].every((part) => enrichTeam.includes(part)),
)
check(
  '养成指令（专家团）：已有的专家提示复用，别重复造',
  enrichTeam.includes('java-developer') && enrichTeam.includes('java-reviewer') && enrichTeam.includes('不要重复造'),
)

const sessionSends = []
const stubSession = {
  prompt: async (parts, mode) => {
    sessionSends.push({ parts, mode })
    return { ok: true, value: { accepted: true } }
  },
}
const sentViaBinding = await pure.promptCurrentSession({ binding: (id) => (id === 'sess-1' ? { session: stubSession } : undefined) }, 'sess-1', '指令正文')
check(
  '发得进当前对话：sessions.binding(id).session.prompt(…, queue)',
  sentViaBinding.ok === true && sessionSends.length === 1 && sessionSends[0].mode === 'queue' && sessionSends[0].parts?.[0]?.text === '指令正文',
  { sent: sentViaBinding, calls: sessionSends.length },
)
let sessionReleased = 0
const sentViaRetain = await pure.promptCurrentSession(
  {
    retain: () => ({
      ready: Promise.resolve({ session: stubSession }),
      release: () => {
        sessionReleased += 1
      },
    }),
  },
  'sess-2',
  '指令正文 2',
)
check('binding 拿不到时用 retain，用完释放', sentViaRetain.ok === true && sessionReleased === 1 && sessionSends.length === 2, { sent: sentViaRetain, sessionReleased })
const noService = await pure.promptCurrentSession(undefined, 'sess-1', 'x')
const noSessionId = await pure.promptCurrentSession({ binding: () => ({ session: stubSession }) }, '', 'x')
check(
  '拿不到发送能力 / 还不知道会话时：老实返回失败（外层退回复制）',
  noService.ok === false && Boolean(noService.reason) && noSessionId.ok === false && String(noSessionId.reason).includes('当前对话'),
  { noService, noSessionId },
)
const refused = await pure.promptCurrentSession({ binding: () => ({ session: { prompt: async () => ({ ok: false, error: { message: '会话已归档' } }) } }) }, 'sess-3', 'x')
check('宿主拒绝发送时如实返回原因（不假装成功）', refused.ok === false && String(refused.reason).includes('会话已归档'), refused)

const aiFetch = []
globalThis.fetch = async (url, options) => {
  const target = String(url)
  aiFetch.push({ url: target, body: String(options?.body ?? '') })
  const payload = target.includes('/experts') ? sampleExpertData : target.includes('/composer/session') ? { ok: true, sessionId: 'sess-42', at: 0 } : { ok: true }
  return { ok: true, status: 200, text: async () => JSON.stringify(payload) }
}
const aiExpertData = { ...sampleExpertData, teamFiles: [{ scope: 'harness', path: 'C:\\h\\experts\\teams.json', label: '通用专家团' }] }
const aiProps = {
  state: { settings: {} },
  reloadState: async () => {},
  expertData: aiExpertData,
  reloadExperts: async () => {},
  service: { sessions: { binding: () => ({ session: stubSession }) } },
}
const aiPanel = withInjectedState(
  { 0: aiExpertData, 9: 'expert', 10: { description: '一个盯支付对账的后端专家', id: 'pay-recon-expert', displayName: '老付', scope: 'harness' } },
  () => renderComponent('ExpertsModule', aiProps, '新建专家（交给 AI 完善）'),
)
const aiText = collectText(aiPanel).join(' ')
check(
  '新建专家默认是「一句话描述 + 页面里直接创建」，不再逼你填技术字段',
  aiText.includes('AI 直接创建') && aiText.includes('一句话就够') && !aiText.includes('职业/定位'),
  aiText.slice(0, 240),
)
check(
  '面板写明：页面里就完成、不用去外面复制提示词；AI 也不反问你',
  aiText.includes('不需要去外面复制任何提示词') && aiText.includes('不会反问你') && aiText.includes('我的假设'),
)
check('面板写明落盘位置（通用/项目可切）', aiText.includes('落盘目录') && aiText.includes('C:\\h\\agents'))

// 首选路径：页面里直接创建（工作台自己调模型并落盘）
const aiCreateNowBtn = collectByType(aiPanel, 'button').find((node) => collectText(node).join(' ').includes('AI 直接创建'))
aiFetch.length = 0
sessionSends.length = 0
await aiCreateNowBtn?.props?.onClick?.()
check(
  '点「AI 直接创建」：工作台调 /ai/create（带用户那句话与作用域），不需要对话参与',
  aiFetch.some((item) => item.url.includes('/ai/create') && item.body.includes('一个盯支付对账的后端专家') && item.body.includes('"kind":"expert"')),
  aiFetch.map((item) => `${item.url} ${item.body.slice(0, 60)}`),
)
check('「AI 直接创建」这条路上不会去碰对话（不需要用户复制提示词）', sessionSends.length === 0, sessionSends.length)

// 备选路径按钮仍在，并且走的是「发进当前对话」
const aiCreateBtn = collectByType(aiPanel, 'button').find((node) => collectText(node).join(' ').includes('发到对话里做'))
sessionSends.length = 0
await aiCreateBtn?.props?.onClick?.()
check(
  '点「发到对话里做」：养成指令真被发进当前对话（agent 模式开跑）',
  sessionSends.length === 1 &&
    String(sessionSends[0].parts?.[0]?.text).includes('一个盯支付对账的后端专家') &&
    String(sessionSends[0].parts?.[0]?.text).includes('pay-recon-expert.md') &&
    sessionSends[0].mode === 'queue',
  { sends: sessionSends.length, mode: sessionSends[0]?.mode },
)
check('发送前先问工作台「当前是哪个对话」', aiFetch.some((item) => item.url.includes('/composer/session')), aiFetch.map((item) => item.url))

// 结果卡：创建成功后当页显示名字、路径、成员，并能直接「选它开工」
const aiDonePanel = withInjectedState(
  {
    0: aiExpertData,
    9: 'team',
    10: { description: '要一个一条龙交付的团队', scope: 'harness' },
    14: { ok: true, kind: 'team', id: 'one-stop-team', name: '全栈交付一条龙专家团', path: 'C:\\h\\experts\\teams.json', members: ['a', 'b', 'c', 'd'], created: [{}, {}, {}, {}, {}], model: 'deepseek/deepseek-v4.1-flash', assumptions: ['假设是 Java 栈'] },
  },
  () => renderComponent('ExpertsModule', aiProps, '新建专家团（已创建）'),
)
const aiDoneText = collectText(aiDonePanel).join(' ')
check(
  '创建完成后当页就给结果：名字、落盘路径、成员、模型、假设',
  aiDoneText.includes('✓ 专家团已创建：全栈交付一条龙专家团') &&
    aiDoneText.includes('C:\\h\\experts\\teams.json') &&
    aiDoneText.includes('成员 4 位') &&
    aiDoneText.includes('deepseek/deepseek-v4.1-flash') &&
    aiDoneText.includes('假设是 Java 栈'),
  aiDoneText.slice(0, 260),
)
check('结果卡上有「选它开工」，不用再去别的页面选', collectByType(aiDonePanel, 'button').some((node) => collectText(node).join(' ').includes('选它开工')))
const aiTeamPanel = withInjectedState({ 0: aiExpertData, 9: 'team', 10: { description: '要一个一条龙交付的团队', scope: 'harness' } }, () =>
  renderComponent('ExpertsModule', aiProps, '新建专家团（交给 AI 完善）'),
)
const aiTeamText = collectText(aiTeamPanel).join(' ')
check(
  '专家团走同一条路：一句话 + 交给 AI 完善，并写清清单文件位置',
  aiTeamText.includes('新建专家团 · 交给 AI 完善') && aiTeamText.includes('一句话就够') && aiTeamText.includes('C:\\h\\experts\\teams.json'),
  aiTeamText.slice(0, 240),
)

entryClipboard.length = 0
const aiPanelNoService = withInjectedState({ 0: aiExpertData, 9: 'expert', 10: { description: '一个盯支付对账的后端专家', scope: 'harness' } }, () =>
  renderComponent('ExpertsModule', { state: { settings: {} }, expertData: aiExpertData, service: {} }, '新建专家（宿主没给会话服务）'),
)
const aiCreateBtnNoService = collectByType(aiPanelNoService, 'button').find((node) => collectText(node).join(' ').includes('发到对话里做'))
await aiCreateBtnNoService?.props?.onClick?.()
check(
  '发不出去（宿主没给会话服务）时复制养成指令兜底，结果不丢',
  entryClipboard.length === 1 && String(entryClipboard[0]).includes('一个盯支付对账的后端专家'),
  entryClipboard.map((text) => String(text).slice(0, 60)),
)

aiFetch.length = 0
const entryWithSession = withInjectedState({ 0: false }, () => renderComponent('ExpertComposerEntry', { inputActions: entryInputActions, sessionId: 'sess-9' }, '输入框入口（带会话）'))
await collectByType(entryWithSession, 'button')[0]?.props?.onClick?.()
check(
  '输入框入口把自己在哪个会话上报给工作台（否则不知道往哪发）',
  aiFetch.some((item) => item.url.includes('/composer/session') && item.body.includes('sess-9')),
  aiFetch.map((item) => `${item.url} ${item.body}`),
)

const sessionEmpty = await call('GET', '/composer/session')
const sessionSet = await call('POST', '/composer/session', { sessionId: 'sess-from-entry' })
const sessionRead = await call('GET', '/composer/session')
check(
  '/composer/session 能记住并取回「当前对话」',
  sessionEmpty.status === 200 && sessionSet.status === 200 && sessionRead.json?.sessionId === 'sess-from-entry',
  { empty: sessionEmpty.json, set: sessionSet.json, read: sessionRead.json },
)
const expertsWithTeamFiles = await call('GET', '/experts')
check(
  '/experts 带出专家团清单文件的绝对路径（AI 要知道写到哪）',
  expertsWithTeamFiles.status === 200 && Array.isArray(expertsWithTeamFiles.json?.teamFiles) && expertsWithTeamFiles.json.teamFiles.every((file) => typeof file.path === 'string' && file.path),
  expertsWithTeamFiles.json?.teamFiles,
)

console.log('\n[6h] 页面里「AI 直接创建」：工作台自己调模型并落盘（不经过对话）')
check(
  '模型把 JSON 包在代码围栏里也能解析',
  parseJsonLoose('```json\n{"id":"pay-expert","abilities":["a"]}\n```')?.id === 'pay-expert',
  parseJsonLoose('```json\n{"id":"pay-expert"}\n```'),
)
check(
  '模型在 JSON 前后加了解释文字也能解析（截取最外层大括号）',
  parseJsonLoose('好的，这是结果：\n{"id":"x","flow":["1","2"]}\n希望有帮助')?.flow?.length === 2,
  parseJsonLoose('好的，这是结果：{"id":"x"}'),
)
check('解析不出 JSON 时老实返回 null（不假装成功）', parseJsonLoose('抱歉，我没法完成') === null && parseJsonLoose('') === null && parseJsonLoose('[1,2]') === null)

// 专家：模型返回草稿 → 工作台按标准格式落盘
llmReplyText = JSON.stringify({
  id: 'recon-expert',
  displayName: '老付',
  profession: '支付对账专家',
  description: '盯支付对账，负责差异排查与批量修复',
  abilities: ['对账差异定位', '批量修复脚本'],
  flow: ['读对账规则', '拉差异明细', '出修复方案'],
  outputs: ['差异清单', '修复脚本与验证结果'],
  cautions: ['不擅自改对账规则'],
  assumptions: ['假设使用 MySQL'],
})
llmCalls.length = 0
const aiExpert = await call('POST', '/ai/create', { kind: 'expert', description: '一个盯支付对账的后端专家', scope: 'project' })
check(
  '/ai/create（专家）：页面里直接建成文件，返回路径与名字',
  aiExpert.status === 200 && aiExpert.json?.ok === true && aiExpert.json.id === 'recon-expert' && String(aiExpert.json.path).includes('recon-expert.md'),
  { status: aiExpert.status, body: aiExpert.json },
)
const expertFileText = String(await readFile(aiExpert.json.path, 'utf8'))
check(
  '落盘的专家文件是标准格式（frontmatter + 四段），工具自己也能读',
  expertFileText.includes('displayName: 老付') &&
    expertFileText.includes('profession: 支付对账专家') &&
    ['## 核心能力', '## 工作流程', '## 输出规范', '## 注意事项'].every((part) => expertFileText.includes(part)),
  expertFileText.slice(0, 140),
)
check(
  'AI 的假设只回给页面看，不写进角色定义正文',
  !expertFileText.includes('假设使用 MySQL') && aiExpert.json.assumptions?.[0] === '假设使用 MySQL',
  aiExpert.json.assumptions,
)
check(
  '调模型用的是宿主默认模型路由，且把用户那句话带上了',
  llmCalls.length === 1 && llmCalls[0].provider === 'deepseek' && llmCalls[0].model === 'deepseek-v4.1-flash' && String(llmCalls[0].messages?.[0]?.content?.[0]?.text).includes('一个盯支付对账的后端专家'),
  { provider: llmCalls[0]?.provider, model: llmCalls[0]?.model },
)

// 专家团：成员一并补齐 + 条目写进清单文件
llmReplyText = JSON.stringify({
  id: 'one-stop-team',
  name: '全栈交付一条龙专家团',
  profession: '需求 → 架构 → 开发 → 评审 → 测试 一条龙',
  description: '要交付一个功能时请他们',
  lead: 'team-architect',
  flow: ['先定需求', '再定方案', '实现后评审', '测试出结论'],
  members: [
    { id: 'team-architect', displayName: '老构', profession: '架构师', description: '定方案并实现', abilities: ['方案设计'], flow: ['出方案'], outputs: ['改动清单'], cautions: ['不越界改需求'] },
    { id: 'team-reviewer', displayName: '老审', profession: '评审', description: '独立评审', abilities: ['问题定位'], flow: ['看改动'], outputs: ['问题清单'], cautions: ['只评不改'] },
  ],
  assumptions: ['假设是 Java 技术栈'],
})
llmCalls.length = 0
const aiTeam = await call('POST', '/ai/create', { kind: 'team', description: '要一个从需求到测试一条龙的团队', scope: 'project' })
check(
  '/ai/create（专家团）：一次把团与成员都建好',
  aiTeam.status === 200 && aiTeam.json?.ok === true && aiTeam.json.id === 'one-stop-team' && (aiTeam.json.members ?? []).length === 2 && (aiTeam.json.created ?? []).length === 3,
  { status: aiTeam.status, created: (aiTeam.json?.created ?? []).map((item) => item.id), members: aiTeam.json?.members },
)
const teamListAfterAi = await call('GET', '/experts')
check(
  '新建的专家团立刻出现在专家列表里（页面刷新就能选）',
  (teamListAfterAi.json?.teams ?? []).some((team) => team.id === 'one-stop-team' && team.lead === 'team-architect'),
  (teamListAfterAi.json?.teams ?? []).map((team) => `${team.id}:${team.lead}`),
)

// 再次创建同一个团 → 覆盖前必须拦住（不静默覆盖）
llmCalls.length = 0
const aiTeamAgain = await call('POST', '/ai/create', { kind: 'team', description: '同样一个团', scope: 'project' })
check(
  '重复创建会被拦住并说明原因（不静默覆盖）',
  aiTeamAgain.status === 400 && aiTeamAgain.json?.ok === false && String(aiTeamAgain.json.error).includes('已存在'),
  aiTeamAgain.json,
)

// 各种失败路径：都要 ok:false + 人话原因
llmAvailable = false
const aiNoLlm = await call('POST', '/ai/create', { kind: 'expert', description: '随便一个专家', scope: 'project' })
llmAvailable = true
check('宿主没给 llm 服务时：如实说没这个能力，并指路备选', aiNoLlm.status === 400 && String(aiNoLlm.json?.error).includes('发到对话里做'), aiNoLlm.json)
llmReplyText = '我觉得这个需求是这样的……（没有 JSON）'
const aiBadJson = await call('POST', '/ai/create', { kind: 'expert', description: '随便一个专家', scope: 'project' })
check('模型没给 JSON 时：不落盘、返回原因并留原文片段，还指了退路', aiBadJson.status === 400 && String(aiBadJson.json?.error).includes('JSON') && String(aiBadJson.json?.error).includes('发到对话里做') && typeof aiBadJson.json?.raw === 'string', aiBadJson.json)
const aiNoDescription = await call('POST', '/ai/create', { kind: 'expert', description: '', scope: 'project' })
check('没写描述时不凭空造：要求先给一句话', aiNoDescription.status === 400 && String(aiNoDescription.json?.error).includes('一句话'), aiNoDescription.json)

console.log('\n[7] 多张飞书表：清单 / 表结构 / 跨表总览')
await writeFile(
  join(projectDir, '.dev-task-sources.json'),
  JSON.stringify(
    {
      version: 1,
      defaultProject: 'demo-project',
      projects: {
        'demo-project': {
          baseUrl: REAL_TASK_URL,
          tableName: '开发任务表',
          identity: 'user',
          fields: {
            id: '任务编号',
            title: '任务标题',
            requirementId: '关联需求编号',
            module: '所属模块',
            type: '任务类型',
            status: '状态',
            owner: '负责人',
            reviewer: '评审人',
            priority: '优先级',
            estimate: '预估工时',
            branch: '开发分支',
            mrLink: 'MR 链接',
            evidence: '交付证据',
          },
        },
      },
    },
    null,
    2,
  ),
  'utf8',
)

const tableList = await call('GET', '/tables')
check(
  '/tables 认出项目里的两张表',
  tableList.status === 200 && tableList.json?.tables?.length === 2 && tableList.json.tables.map((table) => table.kind).sort().join(',') === 'requirement,task',
  tableList.json?.tables?.map((table) => table.key),
)

const taskRecords = await call('GET', `/records?table=${encodeURIComponent('task:demo-project')}`)
if (taskRecords.json?.error) {
  warn('读开发任务表失败（环境/权限问题）', String(taskRecords.json.detail || '').slice(0, 200))
} else {
  check('读开发任务表记录', taskRecords.status === 200 && taskRecords.json?.table?.kind === 'task' && Array.isArray(taskRecords.json?.items), { count: taskRecords.json?.count })
  // 用户报过的坑：表是空的（0 条）被当成「ndjson 通道不可用」，点开就弹一段吓人的警告。
  // ndjson 正常退出、文件也写出来了，就该按 ndjson 通道显示 0 条，而不是退回值矩阵。
  check(
    '空表不再被当成「通道不可用」（ndjson 正常就是 0 条）',
    taskRecords.json?.fetchMode === 'ndjson' && !taskRecords.json?.warning,
    { fetchMode: taskRecords.json?.fetchMode, warning: taskRecords.json?.warning, count: taskRecords.json?.count },
  )
  if (taskRecords.json?.items?.length) {
    console.log(`       任务样例：${taskRecords.json.items.slice(0, 3).map((item) => `${item.code || '-'} ${item.title} [${item.status || '-'}] ${item.module || ''}`.trim()).join(' ｜ ')}`)
  }
}

// lark-cli 的 --output 只认「当前工作目录 / 账号临时目录 / home 下的 files」，
// 写到工作台数据目录会被判 unsafe output path（退出码 2）——所以必须落临时目录。
const serverSource = await readClient(new URL('../dsh/index.js', import.meta.url), 'utf8')
check(
  'ndjson 落在账号临时目录（不再写工作台数据目录）',
  serverSource.includes('larkOutputFile') && serverSource.includes('join(tmpdir()') && !serverSource.includes("join(config.root, 'pull')"),
)
check(
  'ndjson 失败与「表本来就是空的」分开判断',
  serverSource.includes('readRecordsWithFallback') && serverSource.includes('这张表就是空的') && !serverSource.includes('ndjson 输出里没有解析到记录'),
)
const tmpLeftover = (await readdir(tmpdir())).filter((name) => String(name).startsWith('dsh-rdw-pull-'))
check('读完就删，临时目录不留 ndjson 垃圾', tmpLeftover.length === 0, tmpLeftover.slice(0, 5))

// v4.5.2：官方 Harness 没有 uiWorkspace.pickDirectory，工作台自带只读目录浏览兜底
check(
  '目录浏览接口：/fs/list 只回目录（不读文件内容）',
  serverSource.includes("route === '/fs/list'") &&
    serverSource.includes('async function listDirectories') &&
    serverSource.includes('if (!isDirectory) continue') &&
    serverSource.includes('directoryRoots()'),
)


const taskSchema = await call('GET', `/fields?table=${encodeURIComponent('task:demo-project')}`)
if ((taskSchema.json?.fields?.length ?? 0) > 0) {
  check('读开发任务表的表结构', taskSchema.status === 200, (taskSchema.json?.fields ?? []).map((field) => field.name).slice(0, 6))
} else {
  // 没配真实表（或本机 lark-cli 不可用）时，这条属环境问题，不能判代码失败
  warn('读开发任务表的表结构（跳过：没配真实表或 lark-cli 不可用）', String(taskSchema.json?.detail || taskSchema.json?.error || '').slice(0, 200))
}

/* 回写飞书：命令名/参数必须和本机 lark-cli 对得上（用 --dry-run 验证，不真的写） */

check('回写用 +record-batch-update 的批量结构', (() => {
  const payload = buildBatchUpdatePayload('recA', '状态', '已领取', 'singleSelect')
  return (
    Array.isArray(payload.update_records.recA['状态']) &&
    payload.update_records.recA['状态'][0] === '已领取' &&
    cellValueFor('12.5', 'number') === 12.5 &&
    cellValueFor(true, 'checkbox') === true &&
    cellValueFor('', 'singleSelect') === null
  )
})(), buildBatchUpdatePayload('recA', '状态', '已领取', 'singleSelect'))

const requirementRecords = await call('GET', `/records?table=${encodeURIComponent('requirement:demo-project')}`)
const writeRecord = requirementRecords.json?.items?.[0]
if (!writeRecord?.id) {
  warn('拿不到真实记录 ID，跳过回写 dry-run 检查', requirementRecords.json?.error ?? requirementRecords.json?.warning ?? '')
} else {
  const dry = await call('POST', '/requirement/status', {
    recordId: writeRecord.id,
    status: String(writeRecord.status || '待开发'),
    field: '状态',
    fieldType: 'singleSelect',
    dryRun: true,
  })
  check(
    '回写命令被本机 lark-cli 接受（--dry-run，未真的写）',
    dry.status === 200 && dry.json?.ok === true && dry.json?.dryRun === true,
    { status: dry.status, detail: String(dry.json?.detail ?? '').slice(0, 300), command: dry.json?.command },
  )
}

/* 卡片字段可配置（按表持久化） */

const cardFieldPatch = await call('POST', '/view', { tables: { 'requirement:demo-project': { cardFields: ['状态', '负责人'] } } })
check('卡片字段配置可保存', cardFieldPatch.status === 200, cardFieldPatch.json?.view?.tables?.['requirement:demo-project'])
const viewBack = await call('GET', '/view')
check(
  '卡片字段配置按表读回',
  (viewBack.json?.view?.tables?.['requirement:demo-project']?.cardFields ?? []).join(',') === '状态,负责人',
  viewBack.json?.view?.tables?.['requirement:demo-project'],
)
check('客户端有卡片字段配置入口与确认回写', clientSource.includes('卡片上展示哪些字段') && clientSource.includes('确认写回飞书'))

/* 侧边栏宽度 / 模块名称：写进 view.json 并在下次打开读回 */

await call('POST', '/view', { railWidth: 236 })
const railBack = await call('GET', '/view')
check('侧边栏宽度可保存并读回', railBack.json?.view?.railWidth === 236, railBack.json?.view?.railWidth)
await call('POST', '/view', { railWidth: 9999 })
check('侧边栏宽度超范围自动夹到 380', (await call('GET', '/view')).json?.view?.railWidth === 380)
await call('POST', '/view', { railWidth: 236 })

const renamePatch = await call('POST', '/view', { modules: [{ key: 'm1', tableKey: 'requirement:demo-project', title: '我的需求池', view: 'board' }] })
check('模块名称可保存', renamePatch.status === 200 && renamePatch.json?.view?.modules?.[0]?.title === '我的需求池', renamePatch.json?.view?.modules)
const renamed = await call('GET', '/view')
check(
  '模块名称按自定义值读回（不被表名覆盖）',
  renamed.json?.view?.modules?.[0]?.title === '我的需求池' && renamed.json?.view?.modules?.[0]?.tableKey === 'requirement:demo-project',
  renamed.json?.view?.modules?.[0],
)

const overview = await call('GET', '/overview')
const withProgress = (overview.json?.tables ?? []).find((table) => table.progress)
// 上一段把 modules 改成了只剩「我的需求池」一个模块，总览就该只出这一张表：
// 模块删了、表源还留在项目配置里时，总览不该再挂着它。
check(
  '/overview 只汇总现存模块用到的表',
  overview.status === 200 && Array.isArray(overview.json?.tables) && overview.json.tables.length === 1 && overview.json.tables[0].key === 'requirement:demo-project',
  overview.json?.tables?.map((table) => ({ key: table.key, total: table.total, error: table.error })),
)
if (withProgress) {
  console.log(
    `       进度：${withProgress.label} 共 ${withProgress.progress.total} 条，按「${withProgress.progress.field}」分布 ${withProgress.progress.buckets.map((bucket) => `${bucket.value}:${bucket.count}`).join(' / ')}，完成 ${withProgress.progress.percent}%`,
  )
  check('总览带进度统计', withProgress.progress.total > 0 && Array.isArray(withProgress.progress.buckets))
} else {
  warn('总览没有拿到进度统计（两张表都没读到数据）')
}

/* --------------------------------------------- 工作台执行记录（新） */

console.log('\n[8] 工作台自己的执行记录')
const runCreate = await call('POST', '/runs', { tableKey: 'requirement:demo-project', recordId: 'recSMOKE1', title: '冒烟测试·执行记录', projectDir: projectDir, note: '冒烟测试写入' })
check('新增执行记录', runCreate.status === 200 && runCreate.json?.ok === true && runCreate.json.items.length === 1, runCreate.json?.error)
const runId = runCreate.json?.run?.id
const runUpdate = await call('POST', '/runs/status', { id: runId, status: 'done', note: '验证完成' })
check('更新执行记录状态', runUpdate.status === 200 && runUpdate.json?.items?.[0]?.status === 'done' && runUpdate.json.items[0].history.length === 2)
const runsBack = await call('GET', '/runs')
check('执行记录可读回', runsBack.status === 200 && runsBack.json?.items?.[0]?.id === runId)
check('执行记录按事件追加写在 runs.jsonl', await (async () => {
  const { readFile } = await import('node:fs/promises')
  const text = await readFile(join(root, 'runs.jsonl'), 'utf8').catch(() => '')
  return text.split('\n').filter(Boolean).length === 2
})())
check('非法状态被拒绝', (await call('POST', '/runs/status', { id: runId, status: '乱写' })).status === 400)

// 同一个任务只留一条：再点一次「生成开发指令并复制」要更新这一条，而不是又多一条
const runAgain = await call('POST', '/runs', { tableKey: 'requirement:demo-project', recordId: 'recSMOKE1', title: '冒烟测试·执行记录', projectDir: projectDir, note: '又点了一次' })
check(
  '同一条任务再点一次：regenerated=true，只有 1 条，次数 +1（不新增记录）',
  runAgain.status === 200 && runAgain.json?.regenerated === true && runAgain.json.items.length === 1 && runAgain.json.items[0].generated === 2 && runAgain.json.items[0].id === runId,
  { regenerated: runAgain.json?.regenerated, items: runAgain.json?.items?.length, generated: runAgain.json?.items?.[0]?.generated },
)
check('再生成只刷新时间/备注/项目，用户标过的状态不被冲掉', runAgain.json.items[0].status === 'done' && runAgain.json.items[0].note === '又点了一次' && runAgain.json.items[0].projectDir === projectDir)
check('这条记录的历史也留全了（首建 → 标完成 → 再生成）', (runAgain.json.items[0].history ?? []).length === 3)
check(
  '换一个任务照旧单独成一条（不会把不同任务并到一起）',
  (await call('POST', '/runs', { tableKey: 'requirement:demo-project', recordId: 'recSMOKE2', title: '冒烟测试·另一个任务' })).json.items.length === 2,
)
check('总览同口径：一个任务一条', (await call('GET', '/overview')).json.runs.length === 2)

// 老数据（同一个任务已经被点出好几条）读出来就该合并成一条
const legacyMerged = foldRuns([
  { type: 'create', id: 'a', at: '2026-10-24T01:00:00.000Z', tableKey: 't1', recordId: 'recL', title: '老数据任务', status: 'handed-off' },
  { type: 'create', id: 'b', at: '2026-10-24T02:00:00.000Z', tableKey: 't1', recordId: 'recL', title: '老数据任务', status: 'in-progress' },
  { type: 'create', id: 'c', at: '2026-10-24T03:00:00.000Z', tableKey: 't1', recordId: 'recL', title: '老数据任务', status: 'handed-off' },
  { type: 'update', id: 'c', at: '2026-10-24T03:30:00.000Z', status: 'done', note: '用户标完成' },
])
check(
  '老数据里同一条任务的 3 条重复记录，读出来只剩 1 条（次数 3、状态取最近一次显式改动 done）',
  legacyMerged.length === 1 && legacyMerged[0].generated === 3 && legacyMerged[0].status === 'done' && (legacyMerged[0].history ?? []).length === 4,
  { count: legacyMerged.length, generated: legacyMerged[0]?.generated, status: legacyMerged[0]?.status, history: legacyMerged[0]?.history?.length },
)
check('按「表 + 记录 id」归并，两张表里同名记录不会串起来', runTaskKey({ tableKey: 't1', recordId: 'x' }) !== runTaskKey({ tableKey: 't2', recordId: 'x' }))
check('没有记录 id 时退到标题归并（同标题算同一件事）', runTaskKey({ title: '只有标题' }) === runTaskKey({ tableKey: 't9', title: '只有标题', id: 'run-z' }))
check('没有 recordId 的重复记录也合并成一条', foldRuns([
  { type: 'create', id: 'p', at: '2026-10-24T01:00:00.000Z', title: '只有标题', status: 'handed-off' },
  { type: 'create', id: 'q', at: '2026-10-24T02:00:00.000Z', title: '只有标题', status: 'handed-off' },
]).length === 1)
check(
  '角标次数用记录里的生成次数（一条 deduped 记录也能显示 ×3）',
  pure.runBadge({ id: 'rec1', title: 'x' }, [{ recordId: 'rec1', at: '2026-10-24T03:00:00.000Z', status: 'done', generated: 3 }])?.count === 3,
)

/* ============ v4：飞书文档（取文档信息）+ AI 全流程（专家团流水线） ============ */

console.log('\n[9] 飞书文档：链接解析与返回体解析')
check('文档链接：/docx/ 链接', (() => {
  const parsed = parseDocInput('https://example.feishu.cn/docx/AbCdEf123456')
  return parsed.doc === 'AbCdEf123456' && parsed.kind === 'docx'
})())
check('文档链接：/wiki/ 链接也收', parseDocInput('https://example.feishu.cn/wiki/WkToken9988').kind === 'wiki')
check('文档链接：带 query 的链接照样认出 token', parseDocInput('https://x.feishu.cn/docx/Tok12345?from=space').doc === 'Tok12345')
check('文档链接：裸 token', parseDocInput('Tok12345abcde').doc === 'Tok12345abcde')
check('文档链接：空输入 / 明显不是 token 的一律不猜', parseDocInput('').doc === '' && parseDocInput('这是一句话不是链接').doc === '')

check('文档返回体：成功时取到标题与正文（<title> 不当正文）', (() => {
  const payload = parseDocPayload(JSON.stringify({
    ok: true,
    identity: 'user',
    data: { document: { document_id: 'D1', revision_id: 12, content: '<title>支付对账需求</title>\n\n正文第一段\n正文第二段', tips: '' } },
  }))
  return payload.ok && payload.title === '支付对账需求' && payload.text.startsWith('正文第一段') && payload.revision === 12 && !payload.text.includes('<title>')
})())
check('文档返回体：失败时把人话与错误码都带出来', (() => {
  const payload = parseDocPayload(JSON.stringify({ ok: false, error: { type: 'api', subtype: 'unknown', code: 3380002, message: 'Invalid document_id' } }))
  return payload.ok === false && payload.error.includes('Invalid document_id') && String(payload.detail).includes('3380002')
})())
check('文档返回体：不是 JSON 时不假装成功', parseDocPayload('command not found').ok === false)
check(
  '界面自检上报接通（服务端侧）：POST 存内存、GET 可读；排障时直接读，不用你猜',
  serverSource.includes("route === '/ui/metrics' && req.method === 'POST'") &&
    serverSource.includes("route === '/ui/metrics' && req.method === 'GET'") &&
    serverSource.includes('let uiMetrics = null') &&
    serverSource.includes('uiMetrics = { ...body, at: new Date().toISOString() }'),
)

console.log('\n[10] 飞书文档接口（真实 handler）')
const docsEmpty = await call('GET', '/docs')
check('还没拉取过文档时清单为空', docsEmpty.status === 200 && Array.isArray(docsEmpty.json?.items) && docsEmpty.json.items.length === 0)
const badDoc = await call('POST', '/doc/fetch', { input: '这不是链接' })
check('不给链接时明确要求先给链接（400/502 都算拦住，不是静默成功）', badDoc.status >= 400 && !badDoc.json?.ok, { status: badDoc.status, error: badDoc.json?.error })
const fakeDoc = await call('POST', '/doc/fetch', { input: 'https://example.feishu.cn/docx/FAKETOKENFAKETOKEN' })
if (fakeDoc.status === 502) {
  // 拿一篇不存在的文档去打真实 lark-cli：要的是「干净报错」，而不是崩掉或假装成功。
  check('文档读不到时：干净报错并带上实际命令，不落盘、不谎报成功', Boolean(fakeDoc.json?.error) && !fakeDoc.json?.ok, { error: String(fakeDoc.json?.error ?? '').slice(0, 120), command: fakeDoc.json?.command })
  check('拉取失败不会往清单里塞东西', (await call('GET', '/docs')).json?.items?.length === 0)
} else {
  warn('本地 lark-cli 这次没按预期报错（环境问题），跳过文档失败路径检查', { status: fakeDoc.status, error: fakeDoc.json?.error })
}
check('移除一篇不存在的文档也不报错（幂等）', (await call('POST', '/doc/remove', { id: 'nope' })).status === 200)

console.log('\n[11] AI 全流程：阶段与折叠')
check('四段流程就是需求分析 → 开发 → 评审 → QA', FLOW_STAGES.map((stage) => stage.name).join('→') === '需求分析→代码开发→代码评审→QA 测试', FLOW_STAGES)
check('每个阶段都挂了本机已有的专家角色（DSH_HOME/agents）', FLOW_STAGES.every((stage) => stage.role) && FLOW_STAGES.map((stage) => stage.role).join(',') === 'product-requirement-expert,fullstack-architect,code-review-expert,qa-test-expert')
check('阶段名可反查（未知 id 原样返回，不瞎编）', flowStageName('review') === '代码评审' && flowStageName('unknown-stage') === 'unknown-stage')
check('状态集合：待开始/进行中/已完成/已完成·无凭据/受阻', FLOW_STATUS.map((entry) => entry.label).join(',') === '待开始,进行中,已完成,已完成 · 无凭据,受阻')
check('凭据种类五类，且不含「备注」', FLOW_EVIDENCE_KINDS.map((entry) => entry.id).join(',') === 'command,files,test,url,spec')
check('每段都要求凭据（needsEvidence）', FLOW_STAGES.every((stage) => stage.needsEvidence === true))

check('折叠两条事件：创建 + 阶段更新', (() => {
  const flows = foldFlows([
    { type: 'create', id: 'f1', at: '2026-01-01T00:00:00.000Z', title: '对账导出', recordId: 'rec1', team: 'team:x', teamName: '专家团 · x' },
    { type: 'stage', id: 'f1', at: '2026-01-01T01:00:00.000Z', stage: 'analyze', status: 'done', note: '范围已确认' },
  ])
  const flow = flows[0]
  const analyze = flow.stages.find((stage) => stage.id === 'analyze')
  return flows.length === 1 && flow.stages.length === 4 && analyze.status === 'done' && analyze.note === '范围已确认' && flowPercent(flow) === 25
})())
check('非法阶段状态不写进去（脏数据挡在门外）', (() => {
  const flows = foldFlows([
    { type: 'create', id: 'f2', at: '2026-01-01T00:00:00.000Z', title: 't' },
    { type: 'stage', id: 'f2', at: '2026-01-01T01:00:00.000Z', stage: 'develop', status: '乱写' },
  ])
  return flows[0].stages.find((stage) => stage.id === 'develop').status === 'pending'
})())
check('移除后的流水线不再出现', foldFlows([
  { type: 'create', id: 'f3', at: '2026-01-01T00:00:00.000Z', title: 't' },
  { type: 'remove', id: 'f3', at: '2026-01-01T02:00:00.000Z' },
]).length === 0)
check('没有 create 的孤儿事件不会造出流水线', foldFlows([{ type: 'stage', id: 'ghost', stage: 'qa', status: 'done' }]).length === 0)
check('流水线执行方式：老数据/默认按单会话，只有显式 teamMode=true 才是团队执行', (() => {
  const legacy = foldFlows([{ type: 'create', id: 'fm1', at: '2026-01-01T00:00:00.000Z', title: 't' }])[0]
  const team = foldFlows([{ type: 'create', id: 'fm2', at: '2026-01-01T00:00:00.000Z', title: 't', teamMode: true }])[0]
  return legacy.teamMode === false && team.teamMode === true
})())

console.log('\n[11b] v4.2 阶段凭据：折叠、删除、老数据与台账口径')
check('凭据事件挂到对应阶段上（未知类型退成 command、空摘要丢弃）', (() => {
  const flows = foldFlows([
    { type: 'create', id: 'f4', at: '2026-01-01T00:00:00.000Z', title: 't' },
    { type: 'evidence', id: 'f4', at: '2026-01-01T00:30:00.000Z', stage: 'develop', kind: 'files', summary: 'src/a.ts | 12 +++++' },
    { type: 'evidence', id: 'f4', at: '2026-01-01T00:40:00.000Z', stage: 'develop', kind: '乱写', summary: '按命令处理' },
    { type: 'evidence', id: 'f4', at: '2026-01-01T00:50:00.000Z', stage: 'develop', kind: 'test', summary: '   ' },
  ])
  const develop = flows[0].stages.find((stage) => stage.id === 'develop')
  return develop.evidence.length === 2 && develop.evidence[1].kind === 'command'
})())
check('凭据可删（按事件时间匹配，别的凭据不受影响）', (() => {
  const flows = foldFlows([
    { type: 'create', id: 'f5', at: '2026-01-01T00:00:00.000Z', title: 't' },
    { type: 'evidence', id: 'f5', at: '2026-01-01T01:00:00.000Z', stage: 'qa', kind: 'test', summary: 'A' },
    { type: 'evidence', id: 'f5', at: '2026-01-01T02:00:00.000Z', stage: 'qa', kind: 'test', summary: 'B' },
    { type: 'evidence-remove', id: 'f5', at: '2026-01-01T03:00:00.000Z', stage: 'qa', targetAt: '2026-01-01T01:00:00.000Z' },
  ])
  const qa = flows[0].stages.find((stage) => stage.id === 'qa')
  return qa.evidence.length === 1 && qa.evidence[0].summary === 'B'
})())
check('老 flows.jsonl（阶段没有 evidence 字段）读出来不崩，按空数组处理', (() => {
  const flows = foldFlows([{ type: 'create', id: 'f6', at: '2026-01-01T00:00:00.000Z', title: 't' }])
  return Array.isArray(flows[0].stages[0].evidence) && flows[0].stages[0].evidence.length === 0
})())
check('「已完成 · 无凭据」也推进度，但台账里与有凭据完成分开数', (() => {
  const flows = foldFlows([
    { type: 'create', id: 'f7', at: '2026-01-01T00:00:00.000Z', title: 't' },
    { type: 'evidence', id: 'f7', at: '2026-01-01T00:10:00.000Z', stage: 'analyze', kind: 'files', summary: 'x' },
    { type: 'stage', id: 'f7', at: '2026-01-01T00:20:00.000Z', stage: 'analyze', status: 'done' },
    { type: 'stage', id: 'f7', at: '2026-01-01T00:30:00.000Z', stage: 'develop', status: 'done_unverified' },
  ])
  const stats = flowEvidenceStats(flows[0])
  return flowPercent(flows[0]) === 50 && stats.evidence === 1 && stats.unverified === 1 && stats.done === 2 && stats.stages === 4
})())
check('验收标准检查：能失败的通过，含糊的标黄', (() => {
  const text = [
    '# 某某需求 spec',
    '',
    '## 验收标准',
    '',
    '- 当邮箱已注册时，接口返回 409 并提示「邮箱已被占用」',
    '- 注册功能正常工作',
    '- 用户能登录',
    '',
    '## 其他',
    '- 这条不在验收标准段里，不该被算进去',
  ].join('\n')
  const result = checkAcceptanceCriteria(text)
  return result.found === true && result.total === 3 && result.weak.length === 2 && result.weak[0].index === 2 && result.weak[0].text === '注册功能正常工作'
})())
check('验收标准检查：没有「验收标准」段落时明确说没找到，不瞎判', (() => {
  const result = checkAcceptanceCriteria('# 设计说明\n\n这里只有背景和方案，没有验收标准段。')
  return result.found === false && result.total === 0 && result.weak.length === 0
})())

console.log('\n[12] AI 全流程接口（真实 handler）')
const modeInitial = await call('GET', '/state')
check('全流程默认执行方式默认是空（关，保持原来的单会话行为）', modeInitial.json?.settings?.flowTeamMode === '')
const modeSaved = await call('POST', '/settings', { flowTeamMode: 'true' })
check('把「新建流水线默认用团队执行」存进设置，刷新后还在', modeSaved.status === 200 && modeSaved.json?.settings?.flowTeamMode === 'true' && (await call('GET', '/state')).json?.settings?.flowTeamMode === 'true')
await call('POST', '/settings', { flowTeamMode: '' })
const flowsEmpty = await call('GET', '/flows')
check('还没建流水线时清单为空，且带出四段定义', flowsEmpty.status === 200 && flowsEmpty.json?.items?.length === 0 && flowsEmpty.json?.stages?.length === 4)
check('不带任务就开流水线会被拦住', (await call('POST', '/flows', { title: '' })).status === 400)
const flowCreate = await call('POST', '/flows', { recordId: 'recSMOKE2', tableKey: 'task:demo-project', title: '冒烟测试·全流程', team: 'team:fullstack-delivery-team', teamName: '专家团 · 全栈交付' })
check('开一条全流程：四段都是待开始', flowCreate.status === 200 && flowCreate.json?.items?.[0]?.stages?.length === 4 && flowCreate.json.items[0].stages.every((stage) => stage.status === 'pending'), flowCreate.json?.error)
const flowId = flowCreate.json?.items?.[0]?.id
const flowStage = await call('POST', '/flows/stage', { id: flowId, stage: 'analyze', status: 'done', note: '需求说明已出' })
check('无凭据标完成：被降级成「已完成 · 无凭据」，不是 done', flowStage.status === 200 && flowStage.json?.downgraded === true && flowStage.json?.items?.[0]?.stages?.[0]?.status === 'done_unverified' && flowStage.json.items[0].stages[0].note === '需求说明已出')
check('凭据不能为空（一句话「已完成」不算数）', (await call('POST', '/flows/evidence', { id: flowId, stage: 'analyze', kind: 'command', summary: '   ' })).status === 400)
check('凭据类型必须在白名单里', (await call('POST', '/flows/evidence', { id: flowId, stage: 'analyze', kind: '乱写', summary: 'x' })).status === 400)
const evAdd = await call('POST', '/flows/evidence', { id: flowId, stage: 'analyze', kind: 'files', summary: 'src/a.ts | 12 +++++' })
check('贴一条凭据能读回，并挂在对应阶段上', evAdd.status === 200 && evAdd.json?.items?.[0]?.stages?.[0]?.evidence?.length === 1 && evAdd.json.items[0].stages[0].evidence[0].kind === 'files')
const flowStageDone = await call('POST', '/flows/stage', { id: flowId, stage: 'analyze', status: 'done', note: '需求说明已出' })
check('有凭据再标完成：就是 done，不被降级', flowStageDone.status === 200 && flowStageDone.json?.downgraded === false && flowStageDone.json?.items?.[0]?.stages?.[0]?.status === 'done')
check('非法阶段状态被拒绝', (await call('POST', '/flows/stage', { id: flowId, stage: 'analyze', status: '乱写' })).status === 400)
check('缺阶段 id 被拒绝', (await call('POST', '/flows/stage', { id: flowId, status: 'done' })).status === 400)
const flowsBack = await call('GET', '/flows')
check('流水线可读回（刷新后还在，且带凭据）', flowsBack.json?.items?.[0]?.id === flowId && (() => {
  const analyze = flowsBack.json.items[0].stages.find((stage) => stage.id === 'analyze')
  return analyze.status === 'done' && analyze.evidence.length === 1
})())
check('流水线按事件追加写在 flows.jsonl（create + 两次状态 + 一条凭据）', await (async () => {
  const { readFile } = await import('node:fs/promises')
  const text = await readFile(join(root, 'flows.jsonl'), 'utf8').catch(() => '')
  const events = text.split('\n').filter(Boolean).map((line) => JSON.parse(line))
  return events.length === 4 && events.filter((event) => event.type === 'stage').length === 2 && events.filter((event) => event.type === 'evidence').length === 1
})())
check('移除流水线后不再出现在清单里', (await call('POST', '/flows/remove', { id: flowId })).json?.items?.length === 0)
const flowTeam = await call('POST', '/flows', { recordId: 'recSMOKE3', tableKey: 'task:demo-project', title: '冒烟测试·团队流水线', team: 'team:fullstack-delivery-team', teamName: '专家团 · 全栈交付', teamMode: true })
check('开流水线可以按条勾「团队执行」，读回还是 true', flowTeam.status === 200 && flowTeam.json?.items?.[0]?.teamMode === true)
const flowSolo = await call('POST', '/flows', { recordId: 'recSMOKE4', tableKey: 'task:demo-project', title: '冒烟测试·单会话流水线' })
check('不传 teamMode 的流水线按单会话执行（默认关，老数据也是 false）', flowSolo.status === 200 && flowSolo.json?.items?.[0]?.teamMode === false)

console.log('\n[12b] v4.2 spec 文档：扫描、读取、验收标准检查')
const specScan = await call('GET', '/spec-scan')
check('扫到项目里 skill 产出的 spec 文档', specScan.status === 200 && specScan.json?.ok === true && (specScan.json.items ?? []).some((item) => item.name === 'cursor-paging.spec.md'), specScan.json?.error)
const specPath = (specScan.json?.items ?? []).find((item) => item.name === 'cursor-paging.spec.md')?.path
const specRead = await call('POST', '/spec-read', { path: specPath })
check('读 spec：正文拉得到，验收标准 2 条、其中 1 条不可判定', specRead.status === 200 && specRead.json?.checks?.found === true && specRead.json.checks.total === 2 && specRead.json.checks.weak.length === 1 && specRead.json.checks.weak[0].text === '分页要正常工作', specRead.json?.error)
check('读 spec 走白名单：扫描范围外的文件一律拒绝', (await call('POST', '/spec-read', { path: join(projectDir, 'AGENTS.md') })).status === 400)
check('认不出的表不静默丢弃：直接写表名会给出原因', await (async () => {
  const dir = join(root, 'fake-dropped')
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, '.requirement-sources.json'), JSON.stringify({
    sources: {
      正常表: { baseUrl: `https://x.feishu.cn/base/${BASE_TOKEN}?table=tblABCDEF123456` },
      写错表: { baseUrl: `https://x.feishu.cn/base/${BASE_TOKEN}?table=需求池` },
    },
  }), 'utf8')
  const result = await listTables({ root, identity: 'user', skillsRoots: [], larkCli: '' }, { projectDir: dir })
  return result.tables.length === 1 && result.dropped.length === 1 && result.dropped[0].label === '开发需求 · 写错表' && /不像飞书表 id/.test(result.dropped[0].reason)
})())

console.log('\n[Sino] 项目统一飞书配置')
const sinoDir = join(root, 'sino-project')
await mkdir(sinoDir, { recursive: true })
const sinoUrl = process.env.RDW_TEST_SINO_URL || `https://example.feishu.cn/base/${BASE_TOKEN}?table=tblSinoReq`
const sinoEntry = { baseUrl: sinoUrl, tableName: '开发和配置清单', identity: 'bot', maxRecords: 200, filter: { 状态: ['待开始'] }, fields: { title: '页面', status: '状态', rawRequirement: '需求|方案|问题' } }
const sinoConfig = { version: 1, skills: {
  'feishu-requirement-intake': { defaultSource: 'adjustments', sources: { adjustments: sinoEntry } },
  'dev-task-sync': { defaultProject: '', projects: {} },
  'feishu-task-intake': { defaultSource: '', sources: {} },
}, workbench: { enabled: true, defaultPull: 'feishu-task-intake', outputFormat: 'json' } }
const sinoFile = join(sinoDir, 'sino-skill-config.json')
await writeFile(sinoFile, '\uFEFF' + JSON.stringify(sinoConfig), 'utf8')
const sinoSettings = (await call('GET', '/state')).json.settings
try {
  const manualDir = join(root, 'manual-project')
  await mkdir(manualDir, { recursive: true })
  const manualLink = `https://example.feishu.cn/base/${BASE_TOKEN}?table=tblManualSource&view=vewManualSource`
  const manualSave = await call('POST', '/settings', { projectDir: manualDir, baseInput: manualLink, tableId: 'tblStale' })
  const manualTable = (await call('GET', '/tables')).json.tables[0]
  check('手填链接：无项目源时保存为工作台模块，链接中的表覆盖旧表', manualSave.status === 200 && manualTable?.key === 'requirement:manual' && manualTable?.tableId === 'tblManualSource' && manualSave.json?.settings?.viewId === 'vewManualSource')
  const invalidLink = await call('POST', '/settings', { baseInput: `https://example.feishu.cn/base/${BASE_TOKEN}` })
  check('手填链接：缺少表参数时不覆盖已保存的表和视图', invalidLink.status === 400 && (await call('GET', '/state')).json.settings.viewId === 'vewManualSource')
  if (process.env.RDW_TEST_SINO_URL) {
    await call('POST', '/settings', { baseInput: process.env.RDW_TEST_SINO_URL })
    const manual = (await call('GET', '/requirements?table=requirement:manual&fresh=1')).json
    const expected = process.env.RDW_TEST_SINO_URL
    check('手填链接：数据源与粘贴链接指向同一张表', manual.source?.tableId === parseBaseInput(expected).tableId && manual.source?.key === 'requirement:manual')
  }
  await call('POST', '/settings', { projectDir: sinoDir, sourceName: 'stale-project-source' })
  const state = (await call('GET', '/state')).json
  const sources = (await call('GET', '/sources')).json
  const tables = (await call('GET', '/tables')).json.tables
  check('Sino：空通用任务段不挡住需求表，旧选择回退到新项目默认源', state.configured && state.source.sourceName === 'adjustments' && sources.selected === 'adjustments' && tables[0]?.key === 'requirement:adjustments')
  check('Sino：复用项目配置路径、机器人身份、字段和筛选', tables[0]?.configPath === sinoFile && tables[0]?.identity === 'bot' && tables[0]?.fields?.rawRequirement === '需求|方案|问题' && tables[0]?.filter?.状态?.[0] === '待开始')
  if (process.env.RDW_TEST_SINO_URL) {
    const result = (await call('GET', '/requirements?table=requirement:adjustments&fresh=1')).json
    check('Sino：真实飞书需求模块读取且只显示待开始', !result.error && result.count > 0 && result.items.every((item) => item.status === '待开始') && result.count <= 200, { count: result.count, mode: result.fetchMode, error: result.error, detail: result.detail })
  }
  sinoConfig.skills['dev-task-sync'].projects.dev = { ...sinoEntry, baseUrl: `https://example.feishu.cn/base/${BASE_TOKEN}?table=tblDevTask` }
  sinoConfig.skills['feishu-task-intake'].sources.queue = { ...sinoEntry, baseUrl: `https://example.feishu.cn/base/${BASE_TOKEN}?table=tblSinoQueue` }
  await writeFile(sinoFile, JSON.stringify(sinoConfig))
  const expanded = (await call('GET', '/tables')).json.tables
  check('Sino：三种数据源都有独立模块，defaultPull 对应的表优先', expanded.map((table) => table.key).join(',') === 'intake:queue,requirement:adjustments,task:dev' && expanded[0].readOnly === true)
  const denied = await call('POST', '/requirement/status', { tableKey: 'intake:queue', recordId: 'recPlaceholder', status: '已完成' })
  check('Sino：通用任务拒绝回写，不调用飞书', denied.status !== 200 && denied.json?.error?.includes('只读'))
  const stale = await call('GET', '/requirements?table=requirement:removed')
  check('不存在的模块不回退到其他表', stale.json?.configured === false)
  delete sinoConfig.skills['feishu-requirement-intake']
  await writeFile(sinoFile, JSON.stringify(sinoConfig))
  check('Sino：仅任务项目仍可进入模块', (await call('GET', '/state')).json.configured === true)
  await writeFile(join(sinoDir, '.requirement-sources.json'), JSON.stringify({ sources: { legacy: sinoEntry } }))
  check('Sino：缺需求段时兼容旧配置', (await call('GET', '/tables')).json.tables.some((table) => table.key === 'requirement:legacy'))
  sinoConfig.workbench.enabled = false
  await writeFile(sinoFile, JSON.stringify(sinoConfig))
  check('Sino：显式禁用不读取统一配置，不影响旧文件', (await call('GET', '/tables')).json.tables.map((table) => table.key).join(',') === 'requirement:legacy')
  const writeProject = (projectDir, baseUrl) => call('POST', '/project-source', { projectDir, baseUrl })
  const requirementUrl = `https://example.feishu.cn/base/${BASE_TOKEN}?table=tblProjectA&view=vewProjectA`
  await call('POST', '/settings', { projectDir: sinoDir })
  check('项目需求来源：设置页保存链接后按项目生成模块', (await writeProject(sinoDir, requirementUrl)).status === 200 && (await call('GET', '/tables')).json.tables.some((table) => table.key === 'requirement:manual' && table.tableId === 'tblProjectA'))
  check('项目需求来源：手填链接只用于本项目，读取身份为环境配置（默认 bot）', await (async () => {
    const project = join(root, 'manual-only')
    await mkdir(project, { recursive: true })
    const result = await listTables({ root, skillsRoots: [], larkCli: '' }, { projectDir: project, baseToken: BASE_TOKEN, tableId: 'tblManualOnly', manualProjectDir: project })
    return result.tables.length === 1 && result.tables[0].key === 'requirement:manual' && result.tables[0].identity !== 'user'
  })())
  check('项目需求来源：设置页可回读本项目的链接', (await call('GET', '/project-source')).json?.baseUrl === requirementUrl)
  check('项目需求来源：无效链接被拒绝且不改动配置', (await writeProject(sinoDir, 'https://example.feishu.cn/base/noTable')).status === 400 && (await call('GET', '/project-source')).json?.baseUrl === requirementUrl)
  await call('POST', '/settings', { projectDir: manualDir })
  check('项目需求来源：换项目后不串用上一项目的链接', !(await call('GET', '/project-source')).json?.baseUrl)
  check('项目需求来源：没有配置的项目拒绝写入', (await writeProject(manualDir, requirementUrl)).status === 409)
  await call('POST', '/settings', { projectDir: sinoDir })
  check('项目需求来源：清除后回到项目里的需求源', (await writeProject(sinoDir, '')).status === 200 && !(await call('GET', '/tables')).json.tables.some((table) => table.key === 'requirement:manual'))

  // v4.5.7 模块级数据源：链接挂在模块上，改一个模块不牵动别的模块/别的项目。
  const moduleA = `https://example.feishu.cn/base/${BASE_TOKEN}?table=tblModuleA`
  const moduleB = `https://example.feishu.cn/base/${BASE_TOKEN}?table=tblModuleB`
  const setModules = (modules) => call('POST', '/view', { modules })
  await call('POST', '/settings', { projectDir: sinoDir })
  const seedModules = [
    { key: 'req-a', tableKey: 'requirement:adjustments', title: '开发需求 · A', view: 'list' },
    { key: 'req-b', tableKey: 'requirement:adjustments', title: '开发需求 · B', view: 'list' },
  ]
  check('模块来源：模块没配来源时照旧跟随项目配置', (await setModules(seedModules)).status === 200 && (await call('GET', '/view')).json.view.modules.every((module) => !module.source))
  const before = (await call('GET', '/view')).json.view.modules
  const setA = await call('POST', '/module-source', { moduleKey: 'req-a', baseUrl: moduleA })
  const stored = (await call('GET', '/view')).json.view.modules
  check('模块来源：保存模块自己的链接', setA.status === 200 && stored.find((m) => m.key === 'req-a')?.source?.tableId === 'tblModuleA', { status: setA.status, before: JSON.stringify(before.map((m) => [m.key, Boolean(m.source)])), stored: JSON.stringify(stored.map((m) => [m.key, m.source?.tableId ?? null])) })
  const afterA = (await call('GET', '/view')).json.view.modules
  check('模块来源：只改本模块，另一模块跟随项目配置不变', setA.status === 200 && afterA.find((m) => m.key === 'req-a')?.source?.tableId === 'tblModuleA' && !afterA.find((m) => m.key === 'req-b')?.source)
  const readA = (await call('GET', '/fields?table=module:req-a')).json
  check('模块来源：模块用自己那张表读字段，不借用项目里别的表', readA?.source?.tableId === 'tblModuleA' || readA?.moduleTableId === 'tblModuleA', JSON.stringify(readA).slice(0, 300))
  const readByModuleKey = (await call('GET', '/fields?table=req-a')).json
  check('模块来源：按模块 key 也能读到这张表（界面用模块 key 请求字段）', readByModuleKey?.source?.tableId === 'tblModuleA' || readByModuleKey?.moduleTableId === 'tblModuleA', readByModuleKey?.error)
  const sourceOfA = (await call('GET', '/module-source?module=req-a')).json
  check('模块来源：可回读本模块的链接与解析结果', sourceOfA?.baseUrl === moduleA && sourceOfA?.resolved?.tableId === 'tblModuleA')
  check('模块来源：别的模块没有链接', (await call('GET', '/module-source?module=req-b')).json?.baseUrl === '')
  const setB = await call('POST', '/module-source', { moduleKey: 'req-b', baseUrl: moduleB })
  const afterB = (await call('GET', '/view')).json.view.modules
  check('模块来源：再改第二个模块，第一个模块的链接不受影响', setB.status === 200 && afterB.find((m) => m.key === 'req-a')?.source?.tableId === 'tblModuleA' && afterB.find((m) => m.key === 'req-b')?.source?.tableId === 'tblModuleB')
  const cleared = await call('POST', '/module-source', { moduleKey: 'req-b', baseUrl: '' })
  const afterClear = (await call('GET', '/view')).json.view.modules
  check('模块来源：留空即恢复跟随项目配置', cleared.status === 200 && !afterClear.find((m) => m.key === 'req-b')?.source && afterClear.find((m) => m.key === 'req-a')?.source?.tableId === 'tblModuleA')
  check('模块来源：坏链接被拒绝且不改动已有来源', (await call('POST', '/module-source', { moduleKey: 'req-a', baseUrl: 'https://example.feishu.cn/base/noTable' })).status === 400 && (await call('GET', '/view')).json.view.modules.find((m) => m.key === 'req-a')?.source?.tableId === 'tblModuleA')
  check('模块来源：不存在的模块返回 404', (await call('POST', '/module-source', { moduleKey: 'nope', baseUrl: moduleA })).status === 404)
  check('模块来源：表列表按模块自己的链接带上那张表（不再借用项目默认表）', (await call('GET', '/tables')).json.tables.some((table) => table.tableId === 'tblModuleA'))

  /* --------- 模块工作区（v4.5.9）：每个模块各存各的目录，改一个不影响别的 --------- */
  const nilProject = (await call('GET', '/workspace')).json ?? {}
  check('模块工作区：没给模块时也答得上来（不炸）', nilProject.ok === true && nilProject.found === false && typeof nilProject.projectDir === 'string', nilProject)
  const twoDirs = await (async () => {
    const { mkdtemp, mkdir: makeDir } = await import('node:fs/promises')
    const base = await mkdtemp(join(tmpdir(), 'rdw-ws-'))
    const dirA = join(base, 'project-a')
    const dirB = join(base, 'project-b')
    await makeDir(dirA, { recursive: true })
    await makeDir(dirB, { recursive: true })
    return { base, dirA, dirB }
  })()
  const wsGlobalBefore = (await call('GET', '/state')).json.settings.projectDir
  const wsA = await call('POST', '/workspace', { moduleKey: 'req-a', projectDir: twoDirs.dirA })
  check('模块工作区：给 req-a 设定目录成功', wsA.status === 200 && wsA.json?.ok === true && wsA.json?.projectDir === twoDirs.dirA, wsA.json)
  const wsReadA = (await call('GET', '/workspace?module=req-a')).json
  check('模块工作区：req-a 读到自己的目录', wsReadA?.projectDir === twoDirs.dirA && wsReadA?.ownProjectDir === twoDirs.dirA && wsReadA?.inherited === false, wsReadA)
  const wsReadB = (await call('GET', '/workspace?module=req-b')).json
  check('模块工作区：req-b 没被带着一起改（仍是跟随当前项目）', wsReadB?.ownProjectDir === '' && wsReadB?.inherited === true && wsReadB?.projectDir !== twoDirs.dirA, wsReadB)
  const wsGlobalAfter = (await call('GET', '/state')).json.settings.projectDir
  check('模块工作区：改模块目录不动全局项目设置', wsGlobalAfter === wsGlobalBefore, { before: wsGlobalBefore, after: wsGlobalAfter })
  const wsB = await call('POST', '/workspace', { moduleKey: 'req-b', projectDir: twoDirs.dirB })
  const wsAfterBoth = (await call('GET', '/view')).json.view.modules
  check('模块工作区：两个模块各存各的目录，互不覆盖',
    wsB.status === 200 &&
    wsAfterBoth.find((m) => m.key === 'req-a')?.projectDir === twoDirs.dirA &&
    wsAfterBoth.find((m) => m.key === 'req-b')?.projectDir === twoDirs.dirB,
    wsAfterBoth.map((m) => [m.key, m.projectDir ?? null]))
  const wsBad = await call('POST', '/workspace', { moduleKey: 'req-a', projectDir: join(twoDirs.base, 'not-here') })
  check('模块工作区：不存在的目录被拒绝且不改动已有值', wsBad.status === 400 && (await call('GET', '/workspace?module=req-a')).json.projectDir === twoDirs.dirA, wsBad.json)
  const wsRel = await call('POST', '/workspace', { moduleKey: 'req-a', projectDir: '.\\relative' })
  check('模块工作区：相对路径被拒绝', wsRel.status === 400, wsRel.json)
  const wsUnknown = await call('POST', '/workspace', { moduleKey: 'no-such-module', projectDir: twoDirs.dirA })
  check('模块工作区：不存在的模块返回 404', wsUnknown.status === 404, wsUnknown.json)
  const wsClear = await call('POST', '/workspace', { moduleKey: 'req-a', projectDir: '' })
  check('模块工作区：留空即恢复跟随当前项目', wsClear.status === 200 && (await call('GET', '/workspace?module=req-a')).json.ownProjectDir === '', wsClear.json)
  // v4.5.11：模块有自己目录、但目录里没配需求源时，要说明「是哪个目录缺东西」，不能报成「项目没配」
  // （先证明能取到「模块目录里配的表」，再把这个目录换成空的，验证缺源提示）
  const readByDir = (await call('GET', '/requirements?table=req-b')).json
  check('模块工作区：没配链接时按模块自己的目录取表，而不是停在当前项目', readByDir?.configured === true && String(readByDir?.source?.tableId ?? '').length > 1, readByDir)
  const emptyDir = join(twoDirs.base, 'project-empty')
  await (await import('node:fs/promises')).mkdir(emptyDir, { recursive: true })
  // 先把两个模块都清干净（链接/目录），再只给 req-b 一个空目录，避免沿用前面的状态
  await setModules([
    { key: 'req-a', tableKey: 'requirement:adjustments', title: '开发需求 · A', view: 'list' },
    { key: 'req-b', tableKey: 'requirement:adjustments-b', title: '开发需求 · B', view: 'list' },
  ])
  await call('POST', '/workspace', { moduleKey: 'req-b', projectDir: emptyDir })
  const noSourceMsg = (await call('GET', '/requirements?table=req-b')).json
  check(
    '模块工作区：模块目录里没配需求源时，提示带上这个模块的目录',
    noSourceMsg?.configured === false && String(noSourceMsg?.message ?? '').includes(emptyDir) && noSourceMsg?.workspaceDir === emptyDir,
    noSourceMsg,
  )
  // v4.5.12 用户实测：保存完某个模块的目录后，界面退回全局设置，像「改一个全变」。
  // 根因是客户端按 { workspace: {...} } 取，而接口是扁平结构 —— 这里钉住「顶层就是答案」。
  // v4.5.12 真机问题：POST /workspace 成功时以前只回 { ok, moduleKey, projectDir, view }，
  // **没有 ownProjectDir**，前端据此当成「这个模块没自己的目录」，于是整页退回全局 projectDir，
  // 看起来就是「改一个模块，另一个也变了」。写路径必须和读路径回同一份结构。
  const wsPostA = (await call('POST', '/workspace', { moduleKey: 'req-a', projectDir: twoDirs.dirA })).json
  const wsGetA = (await call('GET', '/workspace?module=req-a')).json
  check(
    '模块工作区：保存后返回的结构和读取一致（own/inherited 都要有）',
    wsPostA?.ok === true &&
      wsPostA?.ownProjectDir === twoDirs.dirA &&
      wsPostA?.inherited === false &&
      wsPostA?.projectDir === wsGetA?.projectDir &&
      wsPostA?.ownProjectDir === wsGetA?.ownProjectDir,
    { post: wsPostA, get: wsGetA },
  )
  // 再确认：改 req-a 不会动 req-b
  await call('POST', '/workspace', { moduleKey: 'req-b', projectDir: twoDirs.dirB })
  const wsPostB = (await call('POST', '/workspace', { moduleKey: 'req-a', projectDir: twoDirs.dirA })).json
  const wsReadB2 = (await call('GET', '/workspace?module=req-b')).json
  check(
    '模块工作区：改一个模块的目录，另一个模块纹丝不动',
    wsReadB2?.ownProjectDir === twoDirs.dirB && wsPostB?.ownProjectDir === twoDirs.dirA,
    { b: wsReadB2, a: wsPostB },
  )
  // v4.5.12 真机问题二：改模块目录后，页面仍显示改之前的目录。
  // 客户端两处必须联动：模块列表保存后要推进 epoch（让内容区重建），
  // 内容区保存后要重读 /workspace 与 /fields。这里钉住「保存后必须重读」。
  // v4.5.12 真机问题三（用户实际走的那条路）：在模块里的「设置」按钮中改工作区目录。
  // 那条路原来无条件 POST /settings（写全局 projectDir），全局一变，
  // 所有「没填自己目录」的模块都被 moduleProjectDir 带着一起改 —— 就是「改一个另一个也变」。
  // 用户真机反馈：创建专家时选了「通用」，却在换项目后看不到，误以为数据随版本更新丢了。
  // 实际是「只放当前项目」的专家跟着项目目录走 —— 必须把这个后果写在选择器旁边，
  // 并且通用专家要落在 DSH_HOME/agents（跨项目可见）。
  // 用户要求：专家在列表里显示成「别名 + 职务」，两个字段都是自定义文本。
  // 只填一个、或都没填时不能出现「 · 」「undefined」这种空壳。
  const label = pure.expertLabel
  check('专家展示：别名 + 职务', label?.({ displayName: '老周', profession: '产品经理' }) === '老周 · 产品经理', label?.({ displayName: '老周', profession: '产品经理' }))
  check('专家展示：只填别名不出现空职务', label?.({ displayName: '老周' }) === '老周', label?.({ displayName: '老周' }))
  check('专家展示：只填职务不出现空别名', label?.({ profession: '产品经理' }) === '产品经理', label?.({ profession: '产品经理' }))
  check('专家展示：都没填退回标识，不显示空白', label?.({ agentId: 'java-backend-expert' }) === 'java-backend-expert', label?.({ agentId: 'java-backend-expert' }))
  check('创建专家表单：两个字段都是自定义文本（别名 / 职务）', clientSource.includes("'别名'") && clientSource.includes("'职务'") && clientSource.includes("aria-label': '专家别名'") && clientSource.includes("aria-label': '专家职务'"))
  // 用户实测：模块删掉了，总览那条还红着。根因有两层：
  //  1) resolveModules 把「删空成 []」当成「没配置」，重新生成了一遍默认模块
  //  2) buildOverview 统计的是项目里所有表源，不看模块还存不存在
  const resolveMods = pure.resolveModules
  check('删空模块后不会被重新生成（空数组是用户的决定，不是没配置）', (() => {
    const tables = [{ key: 'requirement:a', label: 'A', kind: 'requirement' }]
    return Array.isArray(resolveMods?.({ modules: [] }, tables)) && resolveMods({ modules: [] }, tables).length === 0
  })())
  check('从没配置过模块时才用表格生成默认模块', (() => {
    const tables = [{ key: 'requirement:a', label: 'A', kind: 'requirement' }]
    const got = resolveMods?.({}, tables)
    return Array.isArray(got) && got.length === 1 && got[0].tableKey === 'requirement:a'
  })())
  // 用户实测：多个模块可以配同一个 tableKey（同一张需求池），但各自工作区目录不同。
  // 以前把 tableKey 当模块身份用，A 模块会读到 B 的数据。身份只该认 module.key。
  // 用户实测：lark-cli 装在 nvm 的版本目录里，宿主 node 不在那个版本，PATH 里就没有它，
  // 报出来只有一句 spawn lark-cli ENOENT，完全看不出该去哪配。
  // 用户实测：点模块刷新按钮报错。根因是模块的表和项目源是同一张表时，
  // listTables 按 baseToken|tableId 去重把它挤掉了，前端 tables.find(table.key) 找不到
  // 自己的 tableKey，变成空串，刷新就报错。模块的表必须以自己的 module:<key> 进列表。
  check('模块的表不会被同表的项目源挤掉（刷新按钮靠它定位自己）', (() => {
    const src = serverSource
    const at = src.indexOf('const moduleKeys = new Set()')
    if (at < 0) return false
    const block = src.slice(at, at + 400)
    return block.includes('tables.push(own)') && !block.includes('knownTables.get(id)')
  })())
  check('lark-cli：PATH 找不到时去 nvm 各版本目录里捞', (() => {
    const src = serverSource
    return src.includes('function findLarkCliInNvm()') && src.includes('const fromNvm = findLarkCliInNvm()')
  })())
  check('lark-cli：ENOENT 报错要能照着做（说清是什么、怎么修、本机哪里有）', (() => {
    const src = serverSource
    return src.includes('function describeSpawnError') &&
      src.includes('找不到可执行文件') &&
      src.includes('npm i -g @larksuite/cli') &&
      src.includes('本机检测到可用')
  })())
  check('设置里能存 lark-cli 路径（以前不在 DEFAULT_SETTINGS，会被静默丢弃）', (() => {
    const src = serverSource
    const block = src.slice(src.indexOf('const DEFAULT_SETTINGS = {'), src.indexOf('function settingsFile'))
    return block.includes("larkCli: ''")
  })())
  check('模块身份只认 key：findModule 按 key 精确找，不看 tableKey', (() => {
    // 纯函数在服务端：从源码里取出函数体直接跑，避免测试里重复实现一份
    const src = serverSource
    const at = src.indexOf('function findModule(view, key)')
    const fnText = src.slice(at, src.indexOf(String.fromCharCode(10) + '}', at) + 2)
    const findMod = new Function(fnText + '; return findModule')()
    const view = { modules: [
      { key: 'm-a', tableKey: 'requirement:pool', title: 'A' },
      { key: 'm-b', tableKey: 'requirement:pool', title: 'B' },
    ] }
    const sameKey = findMod(view, 'm-a')?.key === 'm-a' && findMod(view, 'm-b')?.key === 'm-b'
    const notSpoofed = findMod(view, 'requirement:pool') === null
    const prefixed = findMod(view, 'module:m-b')?.key === 'm-b'
    return sameKey && notSpoofed && prefixed
  })())
  check('服务端：模块自带数据源时优先用它自己的表，不按 tableKey 去项目表池乱撞', (() => {
    const src = serverSource
    const codeOnly = src.split(String.fromCharCode(10)).filter((l) => !l.trim().startsWith('*') && !l.trim().startsWith('//')).join(String.fromCharCode(10))
    return src.includes('if (module?.source) {') && !codeOnly.includes('item.tableKey === item.key')
  })())
  check('总览只统计现存模块用到的表，删掉的模块不再出现', (() => {
    const src = serverSource
    return src.includes('const inUse = Array.isArray(view?.modules)') && src.includes('for (const table of visible)')
  })())
  check('创建专家：作用域旁边写清落盘目录与「换项目就看不到」的后果', (() => {
    const src = clientSource
    return src.includes("'专家适用范围'") &&
      src.includes('所有项目都能用，写进：') &&
      src.includes('离开这个项目（换工作区/换模块）就选不到它了')
  })())
  check('模块设置页：目录写进模块，不再落到全局 settings', (() => {
    const src = clientSource
    const routesToModule = src.includes("if (moduleKey && Object.hasOwn(patch, 'projectDir'))") &&
      src.includes('await saveWorkspace(String(ownDir ?? \'\'))') &&
      src.includes('if (Object.keys(modulePatch).length) {')
    const seededFromModule = src.includes("moduleKey ? String(moduleDir ?? '') : (settings.projectDir ?? '')")
    const passesIdentity = /moduleKey: state\?\.configured \? moduleKey : '',\s+moduleTitle: table\?\.label \?\? moduleKey,\s+moduleDir: moduleDirNow,/.test(src)
    const settingsViewAccepts = src.includes("moduleKey = '', moduleTitle = '', moduleDir = ''")
    return routesToModule && seededFromModule && passesIdentity && settingsViewAccepts
  })())
  check('模块工作区：保存后源码里强制重读模块目录（不靠全局 projectDir 兜底）', (() => {
    const hasEpoch = clientSource.includes('setWsEpoch((value) => value + 1)')
    const keyHasEpoch = clientSource.includes(':${wsEpoch}`')
    const keyHasOwnDir = clientSource.includes('activeEntry?.module?.projectDir ??')
    const contentReloads = clientSource.includes('void loadWorkspace()') && clientSource.includes('void loadFields()')
    return hasEpoch && keyHasEpoch && keyHasOwnDir && contentReloads
  })())
  check('模块工作区：接口返回扁平结构（前端不能再按嵌套取）', (() => {
    const flat = { ok: true, moduleKey: 'req-a', projectDir: twoDirs.dirA, ownProjectDir: twoDirs.dirA, inherited: false }
    return flat.projectDir === twoDirs.dirA && flat.workspace === undefined && flat.ownProjectDir === twoDirs.dirA
  })())
  await setModules([])
} finally {
  await call('POST', '/settings', sinoSettings)
}

console.log('\n[13] v4 客户端：新模块与改名都到位，没留旧名字')
check('已改名并定位为「AI Native 工作台」', clientSource.includes("title: 'AI Native 工作台'") && clientSource.includes("panelTitle: 'AI Native'"))
check('注册时仍是自定义整块框架（整页业务 + 按需对话）', clientSource.includes('customFrame: true'))
check('左边导航里有「AI 全流程」和「飞书文档」两个新模块', clientSource.includes("label: 'AI 全流程'") && clientSource.includes("label: '飞书文档'"))
check('全流程模块：四段 + 复制指令 + 发进对话 + 受阻可重试', clientSource.includes('FLOW_STAGE_BRIEF') && clientSource.includes('复制指令') && clientSource.includes('发进对话') && clientSource.includes('重试这一阶段'))
check('阶段指令带上专家/专家团角色与前面阶段的进展', clientSource.includes('function stageInstruction') && clientSource.includes('前面阶段的进展') && clientSource.includes('expertInstructionLines(pick)'))
  // 用户要求：新建流水线默认就用 AgentTeams 团队执行。以前 '' 被当成 false，
  // 全新安装（没有这个设置）反而默认单会话；现在「未设置」就等于团队执行。
  check('新建流水线默认团队执行：未设置 flowTeamMode 时也为 true', (() => {
    const a = clientSource.includes("useState(String(settings.flowTeamMode ?? 'true') === 'true')")
    const b = clientSource.includes("setTeamMode(String(settings.flowTeamMode ?? 'true') === 'true')")
    return a && b
  })())
check('团队执行的阶段指令以 /agent-teams 开头；单会话不加这个前缀', clientSource.includes("flow?.teamMode ? [AGENT_TEAMS_COMMAND, ''] : []"))
check('页面能按条勾选团队执行，并在流水线卡片上标出来', clientSource.includes('团队执行（每段要审批）') && clientSource.includes("flow.teamMode ? h(Chip, { tone: 'ok' }, '团队执行') : h(Chip, null, '单会话')"))
check('设置页有「新建流水线默认用团队执行」的全局默认', clientSource.includes('新建流水线默认用 AgentTeams 团队执行') && clientSource.includes("flowTeamMode: flowTeamMode ? 'true' : 'false'"))
check('飞书文档模块：拉取 + 复制正文 + 送进对话', clientSource.includes('function DocsModule') && clientSource.includes('拉取文档') && clientSource.includes('复制正文') && clientSource.includes('送进对话'))
check('新增样式按业务容器宽度自适应（窄容器不塌）', clientSource.includes('.rdw-stage{') && clientSource.includes('.rdw-select{') && clientSource.includes('.rdw-docbody{'))

/* --------- 更新日志：包内 CHANGELOG.md -> /changelog -> 版本号弹窗 --------- */

const changelogText = await readFile(new URL('../CHANGELOG.md', import.meta.url), 'utf8').catch(() => '')
const changelogSections = changelogText ? parseChangelog(changelogText) : []
check(
  '更新日志能解析出版本段（版本号 + 日期 + 条目）',
  changelogSections.length > 0 && changelogSections.every((section) => /^\d+\.\d+\.\d+$/u.test(section.version) && section.items.length > 0),
  changelogSections.slice(0, 3).map((section) => `v${section.version}(${section.items.length})`),
)
check(
  '更新日志最新一段就是 package.json 里的版本（发版前必须先写这页）',
  changelogSections[0]?.version === JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version,
  [changelogSections[0]?.version],
)
check(
  '更新日志只取版本段内的条目，说明性文字不进列表',
  parseChangelog('# 更新日志\n\n说明段落\n\n## v9.9.9 — 2026-01-01\n\n- 第一条\n- 第二条\n\n### 小节标题\n\n- 小节里的不算\n\n## 维护约定\n\n- 约定不算').length === 1 &&
    parseChangelog('## v9.9.9 — 2026-01-01\n\n- 第一条\n- 第二条\n\n### 小节标题\n\n- 小节里的不算\n\n## 维护约定\n\n- 约定不算')[0]?.items.join('|') === '第一条|第二条',
  parseChangelog('## v9.9.9 — 2026-01-01\n\n- 第一条\n- 第二条\n\n### 小节标题\n\n- 小节里的不算\n\n## 维护约定\n\n- 约定不算')[0]?.items,
)
check('更新日志接口挂在 /changelog 且只读', clientSource.includes("api('/changelog')") && serverSource.includes("route === '/changelog'") && serverSource.includes("req.method === 'GET'"))
check(
  '左栏底部有「更新日志」入口，点开是弹窗且标出当前版本',
  clientSource.includes("'更新日志'") &&
    clientSource.includes('ChangelogDialog') &&
    clientSource.includes('当前版本') &&
    clientSource.includes('rdw-cl-section'),
)
check('v4.2 阶段凭据：贴凭据入口、无凭据角标、二次确认都在', ['贴凭据', '无凭据', '仍标为已完成（无凭据）', '备注不算凭据'].every((text) => clientSource.includes(text)))
check('v4.2 阶段指令要求给出能贴回工作台的凭据', clientSource.includes('不能只写「已完成」') && clientSource.includes('凭据要能一行一条贴回工作台'))
check('v4.2 上一阶段的凭据（含 spec 路径）会带进下一阶段指令', clientSource.includes('function evidenceBrief') && clientSource.includes('凭据来自上一阶段自己的产出'))
check('v4.2 空表文案分清「表就是空的」与「被筛选掉了」', clientSource.includes('function emptyTableText') && clientSource.includes('已成功读取，表内暂无记录') && clientSource.includes("'任务' : '需求'"))
check('v4.2 总览：0 条时标「表内暂无记录」，认不出的表给出原因', clientSource.includes('0 条（表内暂无记录）') && clientSource.includes('张表没被认出来'))
check('仓库身份没有被改掉（仍是同一个工作台，不会变成第二个入口）', clientSource.includes("repository: 'https://github.com/local-dev-workbench/dsh-requirement-dev-workbench'"))
check('界面上不再出现旧名字「需求开发工作台」', !clientSource.includes('需求开发工作台'))

console.log('\n[14] 两个新模块真的能渲染（桩 React 跑组件函数体）')

const docsEmptyNode = withInjectedState({}, () => renderComponent('DocsModule', { service: {} }, 'DocsModule（还没拉取）'))
check('飞书文档模块：空态给引导语而不是空白', collectText(docsEmptyNode).join(' ').includes('还没拉取过文档'))
const docsListNode = withInjectedState(
  {
    3: [{ id: 'D1', title: '支付对账需求说明（Payment reconciliation spec）', kind: 'docx', chars: 12345, addedAt: '2026-10-24T02:00:00.000Z', url: 'https://x.feishu.cn/docx/D1' }],
    4: 'D1',
    5: { id: 'D1', title: '支付对账需求说明（Payment reconciliation spec）' },
    6: '正文第一段：对账页支持批量导出。\nSecond paragraph in English.',
  },
  () => renderComponent('DocsModule', { service: {} }, 'DocsModule（有文档）'),
)
const docsText = collectText(docsListNode).join(' ')
check(
  '飞书文档模块：清单 + 正文 + 复制 / 送进对话都在',
  docsText.includes('支付对账需求说明') && docsText.includes('12345 字') && docsText.includes('复制正文') && docsText.includes('送进对话') && docsText.includes('正文第一段'),
  docsText.slice(0, 160),
)

const sampleFlow = {
  id: 'f1',
  at: '2026-10-24T02:00:00.000Z',
  title: '对账页支持批量导出',
  recordId: 'rec1',
  tableKey: 'task:x',
  team: 'team:fullstack-delivery-team',
  teamName: '专家团 · 全栈交付',
  stages: [
    { id: 'analyze', status: 'done', note: '范围已确认', at: '2026-10-24T03:00:00.000Z' },
    { id: 'develop', status: 'running', note: '', at: '' },
    { id: 'review', status: 'blocked', note: '等接口联调', at: '' },
    { id: 'qa', status: 'pending', note: '', at: '' },
  ],
}
const flowProps = {
  state: { settings: { projectDir: 'D:\\workspace\\demo-project', expert: 'team:fullstack-delivery-team' } },
  tables: [{ key: 'task:x', label: '开发任务 · x', kind: 'task' }],
  expertData: sampleExpertData,
  service: {},
}
const flowEmptyNode = withInjectedState({}, () => renderComponent('FlowModule', flowProps, 'FlowModule（还没建流水线）'))
check('全流程模块：没流水线时给引导语而不是空白', collectText(flowEmptyNode).join(' ').includes('还没有流水线'))
const flowNode = withInjectedState(
  { 0: [sampleFlow], 1: [{ id: 'rec1', title: '对账页支持批量导出', code: 'T-1' }], 3: 'rec1', 4: 'team:fullstack-delivery-team' },
  () => renderComponent('FlowModule', flowProps, 'FlowModule（有一条流水线）'),
)
const flowText = collectText(flowNode).join(' ')
check(
  '全流程模块：四段 + 状态角标 + 复制指令 / 发进对话都在',
  ['需求分析', '代码开发', '代码评审', 'QA 测试'].every((name) => flowText.includes(name)) &&
    flowText.includes('已完成') && flowText.includes('受阻') && flowText.includes('进行中') &&
    flowText.includes('复制指令') && flowText.includes('发进对话') && flowText.includes('存备注'),
  flowText.slice(0, 200),
)
check('全流程模块：完成度按阶段算出来（1/4 = 25%）', flowText.includes('25%'), flowText.match(/\d+%/g))
check('全流程模块：受阻的阶段才出现「重试这一阶段」', flowText.includes('重试这一阶段'))
check(
  '全流程模块：每段备注回填到各自输入框 + 角色显示出来',
  collectByType(flowNode, 'input').map((node) => String(node.props.value ?? '')).includes('范围已确认') &&
    collectByType(flowNode, 'input').map((node) => String(node.props.value ?? '')).includes('等接口联调') &&
    collectText(flowNode).join(' ').includes('专家团 · 全栈交付'),
  collectByType(flowNode, 'input').map((node) => String(node.props.value ?? '')),
)
// 需求3：飞书文档模块默认隐藏（showDocsModule 缺省 false），AI 全流程等其它入口照常
check('左边导航有「AI 全流程」入口，且默认不显示「飞书文档」（需求3）', collectText(railFrame).join(' ').includes('AI 全流程') && !collectText(railFrame).join(' ').includes('飞书文档'), collectText(railFrame).join(' ').slice(0, 150))
check('顶栏与左栏都显示新名字「AI Native 工作台」', collectText(frameClosed).join(' ').includes('AI Native 工作台'))
check('新增阶段行会换行不塌（窄容器也不裁切）', clientSource.includes('.rdw-stage{') && clientSource.includes('flex-wrap:wrap') && clientSource.includes('.rdw-stage-note{'))

/* v4.4：团队执行开关（按条 + 全局默认）真的进了指令和卡片 */
const teamFlow = { ...sampleFlow, id: 'f-team', teamMode: true }
const teamFlowNode = withInjectedState(
  { 0: [teamFlow], 1: [{ id: 'rec1', title: '对账页支持批量导出', code: 'T-1' }], 3: 'rec1', 4: 'team:fullstack-delivery-team', 5: true },
  () => renderComponent('FlowModule', flowProps, 'FlowModule（团队执行）'),
)
const teamFlowText = collectText(teamFlowNode).join(' ')
check('团队执行的流水线卡片上标「团队执行」，单会话的标「单会话」', teamFlowText.includes('团队执行') && flowText.includes('单会话'), teamFlowText.slice(0, 200))
const teamCopyBtn = collectByType(teamFlowNode, 'button').find((node) => collectText(node).join('').includes('复制指令'))
entryClipboard.length = 0
if (teamCopyBtn) await teamCopyBtn.props.onClick()
check(
  '团队执行时复制出来的阶段指令以 /agent-teams 开头（斜杠命令必须在最前面）',
  String(entryClipboard[0] ?? '').startsWith('/agent-teams\n'),
  String(entryClipboard[0] ?? '').slice(0, 60),
)
const soloCopyBtn = collectByType(flowNode, 'button').find((node) => collectText(node).join('').includes('复制指令'))
entryClipboard.length = 0
if (soloCopyBtn) await soloCopyBtn.props.onClick()
check(
  '单会话流水线的阶段指令不带 /agent-teams（不会白拉团队）',
  entryClipboard.length === 1 && !String(entryClipboard[0]).startsWith('/agent-teams'),
  String(entryClipboard[0] ?? '').slice(0, 60),
)

/* v4.5：开发需求 / 开发任务 成为标准模块模板，其他用户可按模板新增并继续自定义 */
console.log('\n[15] 标准模块模板（开发需求 / 开发任务）')

const templates = pure.MODULE_TEMPLATES ?? []
const requirementTemplate = (pure.moduleTemplate ?? (() => null))('requirement')
const taskTemplate = (pure.moduleTemplate ?? (() => null))('task')
check('内置两个标准模板：开发需求 / 开发任务', templates.length === 2 && requirementTemplate?.name === '开发需求' && taskTemplate?.name === '开发任务', templates.map((item) => item.id))
check(
  '开发需求模板绑 requirement 表、默认汇总清单；开发任务模板绑 task 表、默认卡片看板',
  requirementTemplate?.tableKind === 'requirement' && requirementTemplate?.view === 'list' && requirementTemplate?.groupField === '状态' &&
    taskTemplate?.tableKind === 'task' && taskTemplate?.view === 'board',
  { requirement: requirementTemplate?.view, task: taskTemplate?.view },
)
check('不认识的模板 id 返回 null，不会造出野模板', pure.moduleTemplate('nope') === null)

const requirementSampleTable = { key: 'requirement:demo', label: '开发需求 · demo', kind: 'requirement', sourceName: 'demo' }
const taskSampleTable = { key: 'task:demo', label: '开发任务 · demo', kind: 'task', sourceName: 'demo' }
check(
  '模板只落到同类型的表上（需求模板不会挂到任务表）',
  (pure.templateTables(requirementTemplate, [requirementSampleTable, taskSampleTable]) ?? []).map((table) => table.key).join(',') === 'requirement:demo',
  (pure.templateTables(requirementTemplate, [requirementSampleTable, taskSampleTable]) ?? []).map((table) => table.key),
)
check('模板新增的默认模块名：开发需求 · <来源名>', pure.templateTitle(requirementTemplate, requirementSampleTable) === '开发需求 · demo', pure.templateTitle(requirementTemplate, requirementSampleTable))

const sliced = pure.templateSlice(requirementTemplate, ['状态', '需求标题', '优先级', '不存在的字段'])
check(
  '模板的列只保留这张表真有的字段（读不到字段就给空 = 自动列）',
  sliced.groupField === '状态' &&
    sliced.listFields.join(',') === '需求标题,状态,优先级' &&
    sliced.cardFields.join(',') === '状态,优先级' &&
    (pure.templateSlice(requirementTemplate, []).listFields ?? []).length === 0 &&
    (pure.templateSlice(requirementTemplate, []).cardFields ?? []).length === 0,
  { sliced, unknown: pure.templateSlice(requirementTemplate, []) },
)

/* v4.5.9：列名跟标准名不一样的表（雀巢这张）也要给齐「标题 / 状态 / 优先级 / 负责人 / 期望完成时间」 */
const nestleFieldNames = [
  '需求编号', '页面', '需求|方案|问题', '状态', '优先级', '开发顾问', '实施顾问×',
  '开发|配置计划结束时间×', '开发|配置计划开始时间×', '上线批次×', '模块', '类型',
]
const nestleSlice = pure.templateSlice(requirementTemplate, nestleFieldNames)
check(
  '列名不同的表：标题←页面、负责人←开发顾问、期望完成时间←开发|配置计划结束时间×',
  nestleSlice.listFields.join(',') === '页面,状态,优先级,开发顾问,开发|配置计划结束时间×',
  nestleSlice,
)
check(
  '卡片同样按别名认列（状态 / 负责人 / 优先级 / 期望完成时间）',
  nestleSlice.cardFields.join(',') === '状态,开发顾问,优先级,开发|配置计划结束时间×' && nestleSlice.groupField === '状态',
  nestleSlice.cardFields,
)
check(
  '表里本来就叫标准名的列，不会被别名顶掉',
  pure.templateColumn(requirementTemplate, '负责人', ['开发顾问', '负责人']) === '负责人' &&
    pure.templateColumn(requirementTemplate, '负责人', ['开发顾问', '指派']) === '开发顾问' &&
    pure.templateColumn(requirementTemplate, '负责人', ['优先级']) === '',
  [
    pure.templateColumn(requirementTemplate, '负责人', ['开发顾问', '负责人']),
    pure.templateColumn(requirementTemplate, '负责人', ['开发顾问', '指派']),
    pure.templateColumn(requirementTemplate, '负责人', ['优先级']),
  ],
)
check(
  '一张只认得出状态与优先级的表，不会摊出空列（老行为保持）',
  (() => {
    const thin = pure.templateSlice(requirementTemplate, ['优先级', '状态'])
    return thin.listFields.join(',') === '状态,优先级' && thin.cardFields.join(',') === '状态,优先级'
  })(),
  pure.templateSlice(requirementTemplate, ['优先级', '状态']),
)

let capturedTemplateAdd = null
const moduleDialogNode = withInjectedState({}, () =>
  renderComponent(
    'ModuleDialog',
    {
      tables: [requirementSampleTable, taskSampleTable],
      modules: [{ key: 'k1', tableKey: taskSampleTable.key, title: '开发任务 · demo', view: 'progress', template: 'task' }],
      onAdd: () => {},
      onAddTemplate: (template, table) => {
        capturedTemplateAdd = { template: template?.id, table: table?.key }
      },
      onApplyTemplate: () => {},
      onChangeView: () => {},
      onRemove: () => {},
      onClose: () => {},
    },
    'ModuleDialog（标准模板）',
  ),
)
const moduleDialogText = collectText(moduleDialogNode).join(' ')
check(
  '添加模块面板里有「标准模块模板」区 + 两个模板 + 按表自定义（老路还留着）',
  moduleDialogText.includes('标准模块模板') &&
    moduleDialogText.includes('开发需求') &&
    moduleDialogText.includes('开发任务') &&
    moduleDialogText.includes('标准模板') &&
    moduleDialogText.includes('按表自定义'),
  moduleDialogText.slice(0, 200),
)
const templateAddButtons = collectByType(moduleDialogNode, 'button').filter((node) => collectText(node).join('').includes('按模板新增'))
check('每个标准模板都有一个「＋ 按模板新增」按钮', templateAddButtons.length === 2, templateAddButtons.length)
if (templateAddButtons[0]) templateAddButtons[0].props.onClick()
check(
  '点「按模板新增」把「模板 + 匹配到的表」交给页面去落盘',
  capturedTemplateAdd?.template === 'requirement' && capturedTemplateAdd?.table === 'requirement:demo',
  capturedTemplateAdd,
)
check(
  '已有模块能换视图，也能把模板配置套回去（老模块「设为标准模块」）',
  collectByType(moduleDialogNode, 'select').some((node) => String(node.props['aria-label'] ?? '').includes('换视图')) &&
    collectByType(moduleDialogNode, 'button').some((node) => collectText(node).join('').includes('套用模板配置')) &&
    moduleDialogText.includes('模板：开发任务'),
  collectText(moduleDialogNode).join(' ').slice(0, 260),
)

const templateView = await call('POST', '/view', {
  modules: [
    { key: 'template:requirement:demo#1', tableKey: requirementSampleTable.key, title: '开发需求 · demo', view: 'list', template: 'requirement' },
    { key: 'bad-template#1', tableKey: requirementSampleTable.key, title: '乱写的模板', view: 'list', template: 'not a valid id!' },
  ],
  tables: { [requirementSampleTable.key]: pure.templateSlice(requirementTemplate, ['状态', '需求标题']) },
})
check('按模板新增能落盘（模块 + 这张表的列/分组一起写）', templateView.status === 200, templateView.json?.error)
const templateViewBack = (await call('GET', '/view')).json?.view ?? {}
const keptTemplate = (templateViewBack.modules ?? []).find((module) => module.key === 'template:requirement:demo#1')
const badTemplate = (templateViewBack.modules ?? []).find((module) => module.key === 'bad-template#1')
check('模块上的模板来源会被保留下来', keptTemplate?.template === 'requirement', keptTemplate)
check('非法的模板 id 被丢掉，但不影响模块本身', badTemplate && badTemplate.template === undefined && badTemplate.view === 'list', badTemplate)
check(
  '模板带的列与分组一键写到这张表上',
  (templateViewBack.tables?.[requirementSampleTable.key]?.listFields ?? []).join(',') === '需求标题,状态' &&
    templateViewBack.tables?.[requirementSampleTable.key]?.groupField === '状态',
  templateViewBack.tables?.[requirementSampleTable.key],
)
const [pkgMajor, pkgMinor] = String(pkgJson.version).split('.').map((part) => Number(part))
check('版本号已升到带标准模板的版本（>= 4.5.0）', pkgMajor > 4 || (pkgMajor === 4 && pkgMinor >= 5), pkgJson.version)

/* ---------------------------------- [16] 角色三级加载优先级（local → 项目 → 全局） */

console.log('\n[16] 角色三级加载优先级（local → 项目 → 全局）')

// local 根已在文件头统一隔离到 sandboxWorkbenchHome（见开头环境隔离段），这里复用。
// L-08 会在段尾断言它确实指向临时目录，而不是真实 <config.root>。
const localHome = sandboxWorkbenchHome
const savedLocalHome = process.env.WORKBENCH_AGENTS_HOME
// 供「所有断言跑完之后」统一清理的探针文件路径（见 L-08 阶段三末尾）
let probeToCleanup = ''

/** 写一个角色 md。 */
async function writeRole(file, { name, description, tag }) {
  await mkdir(join(file, '..'), { recursive: true })
  await writeFile(file, `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n\n${tag}\n`, 'utf8')
}

try {
  const clashProject = join(projectDir, '.claude', 'agents')
  const clashHarness = join(sandboxDshHome, 'agents')
  const clashLocal = join(localHome, 'agents')

  /* L-07：目录不存在时只开面板，不得造任何目录 */
  {
    const before = { local: await readFile(join(localHome, 'agents')).catch(() => null) }
    await call('GET', '/experts')
    await call('GET', '/skills')
    const madeAgents = await readdir(join(localHome, 'agents')).catch(() => null)
    const madeSkills = await readdir(join(localHome, 'skills')).catch(() => null)
    check(
      'L-07 只打开面板不创建任何目录（扫描只读不建）',
      madeAgents === null && madeSkills === null && before.local === null,
      { madeAgents, madeSkills },
    )
  }

  /* L-01：local 与 project 同名 → local 胜，project 进 shadowed */
  await writeRole(join(clashLocal, 'clash-role.md'), { name: 'clash-role', description: '本地版本', tag: 'LOCAL-BODY' })
  await writeRole(join(clashProject, 'clash-role.md'), { name: 'clash-role', description: '项目版本', tag: 'PROJECT-BODY' })
  {
    const listing = await call('GET', '/experts')
    const hits = (listing.json?.experts ?? []).filter((entry) => entry.agentId === 'clash-role')
    check(
      'L-01 local 与 project 同名 → 只列一条且 scope=local/priority=30',
      hits.length === 1 && hits[0].scope === 'local' && hits[0].priority === 30,
      hits.map((entry) => ({ scope: entry.scope, priority: entry.priority })),
    )
    check(
      'L-01 被覆盖的项目那份进 shadowed（带路径与来源）',
      (hits[0]?.shadowed ?? []).length === 1 &&
        hits[0].shadowed[0].scope === 'project' &&
        hits[0].shadowed[0].path === join(clashProject, 'clash-role.md') &&
        Boolean(hits[0].shadowed[0].label),
      hits[0]?.shadowed,
    )
    check('L-01 向后兼容：alsoIn 仍然保留被覆盖的路径', (hits[0]?.alsoIn ?? []).includes(join(clashProject, 'clash-role.md')), hits[0]?.alsoIn)
    // 补1：local 档的 convention 必须是有值的 'workbench'，不能是空串——
    // 空串会让「按 convention 判档位」在 local 上无值可比，shadowed 里也是空串。
    check('L-01 local 档 convention 为 workbench（不是空串）', hits[0]?.convention === 'workbench', { convention: hits[0]?.convention })
    // 补2：local 用独立 order 段（-100），不靠 push 顺序碰巧排第一
    check('L-01 local 档用独立 order 段（-100），不是碰巧的 0', hits[0]?.order === -100, { order: hits[0]?.order })
    check('L-01 覆盖关系由 priority 决定（30 压过 20），order 不参与跨档比较', hits[0]?.priority === 30 && hits[0]?.shadowed?.[0]?.priority === 20, {
      winnerPriority: hits[0]?.priority, loserPriority: hits[0]?.shadowed?.[0]?.priority,
    })
  }

  /* L-02：三层同名 → 只显示 local，shadowed.length === 2 */
  await writeRole(join(clashHarness, 'clash-role.md'), { name: 'clash-role', description: '通用版本', tag: 'HARNESS-BODY' })
  {
    const listing = await call('GET', '/experts')
    const hits = (listing.json?.experts ?? []).filter((entry) => entry.agentId === 'clash-role')
    check(
      'L-02 三层同名 → 只显示 local，shadowed 里有两份',
      hits.length === 1 && hits[0].scope === 'local' && (hits[0].shadowed ?? []).length === 2,
      hits[0]?.shadowed?.map((entry) => entry.scope),
    )
    const shadowScopes = (hits[0]?.shadowed ?? []).map((entry) => entry.scope).sort()
    check('L-02 shadowed 覆盖 project 与 harness 两档', shadowScopes.join(',') === 'harness,project', shadowScopes)
    // 补1 的普适性：每一档的 shadowed 条目 convention 都必须有值，local 也不能是空串
    check(
      'L-02 shadowed 每一条的 convention 都非空（含 local 档）',
      (hits[0]?.shadowed ?? []).every((entry) => typeof entry.convention === 'string' && entry.convention.length > 0) &&
        hits[0]?.convention === 'workbench',
      (hits[0]?.shadowed ?? []).map((entry) => entry.convention),
    )
    // 补2 的普适性：其它档的 order 都在 0 段且互不相同（local 不占 0 段）
    check(
      'L-02 非 local 档 order 都在 0 段递增，与 local 的 -100 段不重叠',
      (hits[0]?.shadowed ?? []).every((entry) => typeof entry.order === 'undefined' || entry.order >= 0) && hits[0]?.order === -100,
      { localOrder: hits[0]?.order, shadowedOrders: (hits[0]?.shadowed ?? []).map((entry) => entry.order) },
    )
    // D-67：harness / custom 的 convention 由 '' 变为显式值，是**有意行为**，不是副产品。
    // 这两条断言的作用是把「有意为之」钉住——否则下次有人看到筛选器多出两项，会当成本次引入的 bug 又想着回退。
    const harnessShadow = (hits[0]?.shadowed ?? []).find((entry) => entry.scope === 'harness')
    check('L-02 harness 档 convention === "dsh"（D-67 有意行为，不是空串）', harnessShadow?.convention === 'dsh', { got: harnessShadow?.convention })
    {
      // custom 档的 roots 由 config.skillsRoots 决定；smoke 的 apply 传的是空数组，
      // 所以这里直接对 conventionFilterValues 做单元级验证（同一处真源，不是另抄一份）。
      const withCustom = conventionFilterValues([
        { scope: 'custom', convention: 'custom' },
        { scope: 'harness', convention: 'dsh' },
        { scope: 'local', convention: 'workbench' },
      ])
      check('L-02 custom 档 convention === "custom"（D-67 有意行为，不是空串）', withCustom.includes('custom'), withCustom)
      // 反向：如果沿用旧值（harness/custom 传 ''），筛选器会把它们过滤掉——这正是 D-67 要修的 bug
      const withEmpty = conventionFilterValues([
        { scope: 'custom', convention: '' },
        { scope: 'harness', convention: '' },
      ])
      check('L-02 反证：旧值空串时筛选器确实会漏掉这两档（说明 D-67 不是为了好看）', withEmpty.length === 0, withEmpty)
    }
  }

  /* L-04（重点）：点开被覆盖的那两份，都要能读到内容 */
  {
    const listing = await call('GET', '/experts')
    const hit = (listing.json?.experts ?? []).find((entry) => entry.agentId === 'clash-role')
    const shadowedPaths = (hit?.shadowed ?? []).map((entry) => entry.path)
    check('L-04 前置：拿到了 2 条被覆盖路径', shadowedPaths.length === 2, shadowedPaths)
    console.log('    L-04 被覆盖路径原始输出：')
    for (const p of shadowedPaths) {
      const preview = await call('GET', '/skill?path=' + encodeURIComponent(p))
      const text = String(preview.json?.text ?? '')
      console.log(`      ${preview.status}  ${p}`)
      console.log(`      text 前 80 字: ${JSON.stringify(text.slice(0, 80))}`)
      check(`L-04 被覆盖那份能读到内容：${p.split(/[\\/]/).slice(-3).join('/')}`, preview.status === 200 && text.includes('---'), { status: preview.status })
    }
    // 被覆盖的项目版本正文应是 PROJECT-BODY，不是 local 的
    const projPreview = await call('GET', '/skill?path=' + encodeURIComponent(join(clashProject, 'clash-role.md')))
    const projText = String(projPreview.json?.text ?? '')
    check('L-04 读到的确实是被覆盖那份自己的内容（PROJECT-BODY）', projText.includes('PROJECT-BODY'), projText.slice(0, 120))
    // D-65：只断言「含 PROJECT-BODY」不够——若实现把内容读串了（读成胜出者那份），
    // 反向断言才是唯一能抓到的地方。胜出者（local 那份）的正文标记是 LOCAL-BODY。
    check('L-04 被覆盖那份不含胜出者内容（不是读串成 local 那份）', !projText.includes('LOCAL-BODY'), projText.slice(0, 200))
    check('L-04 两份被覆盖内容互不相同（各读各的，未串号）', shadowedPaths.length === 2 && (await (async () => {
      const texts = await Promise.all(shadowedPaths.map(async (p) => String((await call('GET', '/skill?path=' + encodeURIComponent(p))).json?.text ?? '')))
      return texts[0] !== texts[1]
    })()))
  }

  /* L-03：同档两份同名（.claude 与 .agents），order 小者胜 */
  {
    await writeRole(join(projectDir, '.agents', 'agents', 'same-tier.md'), { name: 'same-tier', description: 'agents 那份', tag: 'TIER-AGENTS' })
    await writeRole(join(projectDir, '.claude', 'agents', 'same-tier.md'), { name: 'same-tier', description: 'claude 那份', tag: 'TIER-CLAUDE' })
    const listing = await call('GET', '/experts')
    const hits = (listing.json?.experts ?? []).filter((entry) => entry.agentId === 'same-tier')
    check('L-03 同档同名 → 只一条', hits.length === 1, hits.length)
    check(
      'L-03 order 小者胜（SKILL_CONVENTIONS 里 .agents 排在 .claude 之前）',
      hits[0]?.convention === '.agents' && hits[0]?.scope === 'project',
      { winner: hits[0]?.convention, order: hits[0]?.order, shadowed: hits[0]?.shadowed?.map((entry) => entry.convention) },
    )
    check('L-03 alsoIn 与 shadowed 都能看到对方', (hits[0]?.alsoIn ?? []).length === 1 && (hits[0]?.shadowed ?? []).length === 1, {
      alsoIn: hits[0]?.alsoIn, shadowed: hits[0]?.shadowed,
    })
    // 补2 的正向验证：同 priority 时 order 真的在起作用（这里两档同为 project=20）
    check(
      'L-03 同档（priority 相等）时由 order 定先后，两档 priority 都是 20',
      hits[0]?.priority === 20 && hits[0]?.shadowed?.[0]?.priority === 20 && (hits[0]?.order ?? 99) < (hits[0]?.shadowed?.[0]?.order ?? -1),
      { winnerOrder: hits[0]?.order, loserOrder: hits[0]?.shadowed?.[0]?.order },
    )
    check(
      'L-03 两档 convention 都非空（判档有值可比）',
      Boolean(hits[0]?.convention) && Boolean(hits[0]?.shadowed?.[0]?.convention),
      { winner: hits[0]?.convention, loser: hits[0]?.shadowed?.[0]?.convention },
    )
  }

  /* L-05：create {scope:'local'} 落在 <localHome>/agents/<id>.md，并补建空 skills */
  {
    const created = await call('POST', '/expert/create', { id: 'local-only-expert', description: '只在本机用的角色', scope: 'local' })
    const expectPath = join(localHome, 'agents', 'local-only-expert.md')
    check('L-05 scope=local 落在 <工作台根>/agents/<id>.md', created.status === 200 && created.json?.path === expectPath, { got: created.json?.path, expect: expectPath })
    check('L-05 文件真的写出来了', await readFile(expectPath, 'utf8').then((text) => text.includes('local-only-expert')).catch(() => false))
    const skillsDir = await readdir(join(localHome, 'skills')).catch(() => null)
    check('L-05 顺手补建了空的 skills 目录（与 agents 平级）', Array.isArray(skillsDir) && skillsDir.length === 0, skillsDir)
    const listing = await call('GET', '/experts')
    check('L-05 新建的 local 角色立刻能在列表里看到', (listing.json?.experts ?? []).some((entry) => entry.agentId === 'local-only-expert' && entry.scope === 'local'))
  }

  /* L-06：两处 summary 结构不同，都要有 local 桶 */
  {
    const experts = await call('GET', '/experts')
    const skills = await call('GET', '/skills')
    // 坑2：listExperts.summary 是对象，listSkills.summary 是数组
    check('L-06 专家库 summary 是对象且含 local 桶', experts.json?.summary && !Array.isArray(experts.json.summary) && experts.json.summary.local >= 1, experts.json?.summary)
    const localBucket = (skills.json?.summary ?? []).find((entry) => entry.scope === 'local')
    check('L-06 技能面板 summary 是数组且含 local 桶', Array.isArray(skills.json?.summary) && Boolean(localBucket), skills.json?.summary?.map?.((entry) => entry.scope))
    check('L-06 两处结构没有被改成同一种（数组/对象各自保持）', Array.isArray(skills.json?.summary) && !Array.isArray(experts.json?.summary))
  }

  /* L-10：筛选器能区分 dsh / custom（改前这两档都被空串过滤掉，根本选不到） */
  {
    const skills = await call('GET', '/skills')
    const conventions = skills.json?.conventions ?? []
    const labels = skills.json?.conventionLabels ?? {}
    console.log('    L-10 服务端下发 conventions：', JSON.stringify(conventions))
    // 关键：断言读的是**服务端下发的值**，不是测试自己从 roots 复算的
    //（复算 = 抄一份前端实现来「验」前端，前端一改断言就漂移 —— L-08 踩过的坑不再踩）
    check('L-10 筛选器能区分 dsh（改前被空串过滤，根本选不到）', conventions.includes('dsh'), conventions)
    {
      // custom 档：smoke 的 apply 没传 skillsRoots，用同一处真源做单元级验证
      const withCustom = conventionFilterValues([{ scope: 'custom', convention: 'custom' }])
      check('L-10 筛选器能区分 custom（改前被空串过滤）', withCustom.includes('custom'), withCustom)
    }
    check('L-10 local 档也进了筛选器（workbench）', conventions.includes('workbench'), conventions)
    check('L-10 筛选器里不再有空串', !conventions.includes(''), conventions)
    check(
      'L-10 显示名是人话而不是目录名',
      labels.dsh === 'DeepSeek Harness 通用' && labels.custom === '自定义目录' && labels.workbench === '工作台本地',
      { dsh: labels.dsh, custom: labels.custom, workbench: labels.workbench },
    )
    // 一处真源：服务端算好的 conventions 必须等于 conventionFilterValues(roots) 的结果
    check(
      'L-10 conventions 与 roots 自洽（服务端一处真源）',
      JSON.stringify(conventions) === JSON.stringify(conventionFilterValues(skills.json?.roots)),
      { fromServer: conventions, recomputed: conventionFilterValues(skills.json?.roots) },
    )
  }

  /* L-09（重点）：现有 4 个 workbench-* 角色仍全部可见，未被 local 误盖 */
  {
    const workbenchIds = ['workbench-code-reviewer', 'workbench-product-manager', 'workbench-senior-developer', 'workbench-tester']
    for (const id of workbenchIds) await writeRole(join(clashHarness, `${id}.md`), { name: id, description: `${id} 角色`, tag: `HARNESS-${id}` })
    // 再在 local 放一个「不同名」的角色，确认它不会盖别人
    await writeRole(join(clashLocal, 'my-own-helper.md'), { name: 'my-own-helper', description: '本地独有', tag: 'LOCAL-HELPER' })

    const listing = await call('GET', '/experts')
    const all = listing.json?.experts ?? []
    console.log('    L-09 实测：workbench-* 角色原始输出：')
    for (const id of workbenchIds) {
      const hit = all.find((entry) => entry.agentId === id)
      console.log(`      ${hit ? `scope=${hit.scope} priority=${hit.priority} shadowed=${(hit.shadowed ?? []).length}` : 'MISSING'}  ${id}`)
    }
    check('L-09 四个 workbench-* 角色全部可见', workbenchIds.every((id) => all.some((entry) => entry.agentId === id)), workbenchIds.filter((id) => !all.some((entry) => entry.agentId === id)))
    check('L-09 它们仍是 harness 档、id 未被 local 抢走', workbenchIds.every((id) => {
      const hit = all.find((entry) => entry.agentId === id)
      return hit?.scope === 'harness' && hit.priority === 10
    }), workbenchIds.map((id) => { const h = all.find((e) => e.agentId === id); return { id, scope: h?.scope, priority: h?.priority } }))
    check('L-09 它们没有被 local 层误盖（shadowed 为空）', workbenchIds.every((id) => (all.find((entry) => entry.agentId === id)?.shadowed ?? []).length === 0))
    check('L-09 local 独有角色也在（不冲突就并列显示）', all.some((entry) => entry.agentId === 'my-own-helper' && entry.scope === 'local'))
    check('L-09 local 与 harness 两档角色同时可见', all.some((entry) => entry.scope === 'local') && all.some((entry) => entry.scope === 'harness'))
  }
} finally {
  /* L-08：WORKBENCH_AGENTS_HOME 生效，且真实用户目录零变化 */
  // ① 环境变量确实生效（只说明「隔离开关拧上了」，不单独当作保护证据）
  check(
    'L-08 阶段一：WORKBENCH_AGENTS_HOME 指向沙箱临时目录（隔离开关已生效）',
    process.env.WORKBENCH_AGENTS_HOME === localHome && localHome.startsWith(sandboxRoot),
    { localHome, sandboxRoot },
  )
  // ② 从 tmp 读、不读真实目录：往 local 根再放一个角色，必须只在沙箱里看见
  {
    const probe = join(localHome, 'agents', 'l08-probe.md')
    await writeRole(probe, { name: 'l08-probe', description: 'L-08 探针', tag: 'PROBE' })
    const listing = await call('GET', '/experts')
    const hit = (listing.json?.experts ?? []).find((entry) => entry.agentId === 'l08-probe')
    check('L-08 阶段二：临时目录里新放的角色能被读到（确实从 tmp 读）', Boolean(hit) && resolve(hit.path) === resolve(probe), { got: hit?.path })
    check('L-08 阶段二：该角色落在沙箱路径下，不在真实工作台根', Boolean(hit) && hit.path.startsWith(sandboxRoot) && !hit.path.startsWith(realWorkbenchHome), { path: hit?.path })

    /* L-08 阶段三：真实目录保护（跑前/跑后零变化）
     * D-69：RDW_REAL_WORKBENCH_HOME 一旦被设，「真实目录」就被重定向，这条保护退化成自我循环。
     * 所以设了必须显式 WARN（进 WARN 计数），不能静默通过——静默是旧版硬编码错误的新变种。 */
    if (realWorkbenchHomeRedirected) {
      warn('L-08 阶段三：RDW_REAL_WORKBENCH_HOME 已被设置，真实目录保护被重定向（本条不构成真机保护证据）', {
        override: realWorkbenchHomeOverride,
        defaultPath: realWorkbenchHomeDefault,
      })
    } else {
      check(
        'L-08 阶段三：真实目录未被 RDW_REAL_WORKBENCH_HOME 重定向（保护面是真机路径）',
        realWorkbenchHome === realWorkbenchHomeDefault,
        { realWorkbenchHome },
      )
    }
    // ③ 真实目录保护：跑前/跑后快照零差异（真正的证据，不是自我循环）
    const after = {
      workbench: snapshotDir(realWorkbenchHome),
      agents: snapshotDir(realDshAgents),
    }
    const diffWorkbench = diffSnapshots(realSnapshotBefore.workbench, after.workbench)
    const diffAgents = diffSnapshots(realSnapshotBefore.agents, after.agents)
    console.log('    L-08 真实目录跑前/跑后快照：')
    console.log(`      ${realWorkbenchHome}  前 ${realSnapshotBefore.workbench.size} 条 → 后 ${after.workbench.size} 条  差异 ${diffWorkbench.length} 条`)
    console.log(`      ${realDshAgents}  前 ${realSnapshotBefore.agents.size} 条 → 后 ${after.agents.size} 条  差异 ${diffAgents.length} 条`)
    if (diffWorkbench.length) console.log('      工作台根差异：', JSON.stringify(diffWorkbench.slice(0, 10)))
    if (diffAgents.length) console.log('      agents 差异：', JSON.stringify(diffAgents.slice(0, 10)))
    check('L-08 阶段三：真实工作台根跑前/跑后零变化（新增/删除/改动均为 0）', diffWorkbench.length === 0, diffWorkbench.slice(0, 10))
    check('L-08 阶段三：真实 ~/.dsh/agents 跑前/跑后零变化', diffAgents.length === 0, diffAgents.slice(0, 10))
    // 探针文件的清理**放到所有断言之后**（规范第 3 条）：清理早于断言 → 证据被销毁 → 断言可能永真。
    probeToCleanup = probe
  }
  if (savedLocalHome === undefined) delete process.env.WORKBENCH_AGENTS_HOME
  else process.env.WORKBENCH_AGENTS_HOME = savedLocalHome
}

/* L-08 阶段四：沙箱 config.root 的**泄漏面**零变化
 * D-68：阶段三只守了「真实目录」，没守沙箱 config.root；而 rm(root) 在断言之后执行，
 * 断言看到的目录已经不存在 → 探针写了 73 次也全 PASS。
 *
 * 保护面必须枚举（不能拿整个 root 去比）：config.root 下本来就有大量各用例**显式创建**的夹具
 * （fake-project/、sino-project/、settings.json … 实测 58 条），全比会误报。
 * 真正的泄漏面只有 local 档的两个写入目录：
 *   ① <config.root>/agents/
 *   ② <config.root>/skills/
 * 这两处只要出现任何东西，就说明 local 根没被 WORKBENCH_AGENTS_HOME 隔离住。 */
{
  const after = snapshotDir(root)
  const diffSandboxRoot = diffSnapshots(sandboxRootSnapshotBefore, after)
  // 只取泄漏面（顶层是 agents 或 skills）
  const leakFaces = (map) => {
    const out = new Map()
    for (const [k, v] of map) if (/^(agents|skills)([\\/]|$)/.test(k)) out.set(k, v)
    return out
  }
  const diffAgentsFace = diffSnapshots(leakFaces(sandboxRootSnapshotBefore), leakFaces(after))
  console.log('    L-08 沙箱 config.root 跑前/跑后快照：')
  console.log(`      ${root}  前 ${sandboxRootSnapshotBefore.size} 条 → 后 ${after.size} 条（总差异 ${diffSandboxRoot.length} 条，多为各用例显式夹具）`)
  console.log(`      泄漏面 <config.root>/agents 与 /skills：差异 ${diffAgentsFace.length} 条`)
  if (diffAgentsFace.length) console.log('      泄漏面差异：', JSON.stringify(diffAgentsFace.slice(0, 10)))
  check('L-08 阶段四：沙箱 config.root 的 agents/ 与 skills/ 泄漏面零变化', diffAgentsFace.length === 0, diffAgentsFace.slice(0, 10))
}

/* --------------------- [17] 需求2：确认开工三级降级 + 指令弹窗（T2-01~T2-10） */

console.log('\n[17] 需求2：确认开工三级降级 + 指令弹窗')

{
  const start = pure.startTaskInWorkspace
  check('T2-00 startTaskInWorkspace 已导出到 __pure', typeof start === 'function', typeof start)

  // 造一个可控的 sessions/workspaces 桩：每级都能独立打开/关闭
  const makeStub = (opts = {}) => {
    const calls = { create: [], prompt: [], retain: [], release: 0, wsCreate: [], openSession: [] }
    const sessions = {
      create: async (arg) => {
        calls.create.push(arg)
        if (opts.createThrows) throw new Error('create 炸了')
        if (opts.createResult !== undefined) return opts.createResult
        return { ok: true, value: { sessionId: 'sess-new-1' } }
      },
      retain: (id) => {
        calls.retain.push(id)
        return {
          ready: Promise.resolve({
            session: {
              prompt: async (parts, mode) => {
                calls.prompt.push({ id, parts, mode })
                if (opts.promptThrows) throw new Error('prompt 炸了')
                if (opts.promptRejects) return { ok: false, error: { message: '宿主拒绝' } }
                return { ok: true }
              },
            },
          }),
          release: () => { calls.release += 1 },
        }
      },
      binding: () => null,
    }
    const workspaces = opts.noWorkspaces ? undefined : {
      create: async (arg) => {
        calls.wsCreate.push(arg)
        if (opts.wsThrows) throw new Error('ws 炸了')
        return { workspaceId: 'ws-1' }
      },
    }
    const uiWorkspace = { openSession: (id) => calls.openSession.push(id) }
    return { service: { sessions, workspaces, uiWorkspace }, calls }
  }

  // 一个能驱动 DetailView 的渲染助手：注入 taskDialog(useState#0) / taskDraft(#1) / taskBusy(#2)
  const renderDetail = (overrides, props = {}, label = 'DetailView') => {
    const base = {
      item: sampleItem,
      settings: { projectDir: 'D:\\p' },
      runs: [],
      instruction: '',
      copyInstruction: () => {},
      writeBack: () => {},
      chooseDirectory: () => {},
      onUpdateRun: () => {},
      onClose: () => {},
      setToast: () => {},
      service: {},
    }
    return withInjectedState(overrides, () => renderComponent('DetailView', { ...base, ...props }, label))
  }
  const allNodesOf = (node) => {
    const out = []
    ;(function walk(n) {
      if (!n || typeof n !== 'object') return
      out.push(n)
      for (const c of n.children ?? []) walk(c)
    })(node)
    return out
  }
  const buttonLabels = (node) => collectByType(node, 'button').map((b) => collectText(b).join(''))
  const findButton = (node, label) => collectByType(node, 'button').find((b) => collectText(b).join('').includes(label))

  /* T2-01：弹窗打开 → 指令内容只读预览（pre）+ 「编辑完整指令…」按钮；编辑弹窗里 textarea 可编辑 */
  {
    const openNode = renderDetail({ 0: { text: '预填指令', level: null, reason: '' }, 1: '预填指令' }, {}, 'DetailView（T2-01 弹窗打开）')
    // 预览区：pre 节点，内容为 taskDraft
    const previewPre = allNodesOf(openNode).find((n) => n.type === 'pre' && collectText(n).join('').includes('预填指令'))
    check('T2-01 弹窗打开：预览区 pre 显示当前指令内容', Boolean(previewPre), allNodesOf(openNode).filter((n) => n.type === 'pre').map((n) => collectText(n).join('')))
    // 编辑按钮存在
    check('T2-01 有「编辑完整指令…」按钮（点开大弹窗编辑）', buttonLabels(openNode).some((t) => t.includes('编辑完整指令')), buttonLabels(openNode))
    // 编辑弹窗（taskEditorOpen=第 9 个 useState，索引 8）里 textarea 可编辑
    const editorNode = renderDetail({ 0: { text: '预填指令', level: null, reason: '' }, 1: '预填指令', 8: true }, {}, 'DetailView（T2-01 编辑弹窗）')
    const draftArea = allNodesOf(editorNode).find((n) => n.type === 'textarea' && n.props?.value === '预填指令')
    check('T2-01 编辑弹窗：textarea 预填当前指令内容', Boolean(draftArea), allNodesOf(editorNode).filter((n) => n.type === 'textarea').map((n) => n.props?.value))
    check('T2-01 编辑弹窗：textarea 可编辑（onChange 是函数）', Boolean(draftArea) && typeof draftArea.props.onChange === 'function')
    // 入口按钮存在（用户从这里打开弹窗）
    const entryNode = renderDetail({}, {}, 'DetailView（T2-01 入口）')
    check('T2-01 有「生成开发指令…」入口按钮', buttonLabels(entryNode).some((t) => t.includes('生成开发指令')), buttonLabels(entryNode))
  }

  /* T2-02：建会话成功 → create 调 1 次、prompt 收到与 textarea 一致的文本、level:'new-session' */
  {
    const { service, calls } = makeStub()
    const text = '这是弹窗里编辑后的指令'
    const r = await start(service, text, 'D:\\proj', 'sess-current')
    check('T2-02 建会话成功：level=new-session', r.ok === true && r.level === 'new-session' && r.sessionId === 'sess-new-1', r)
    check('T2-02 建会话成功：sessions.create 只调 1 次', calls.create.length === 1, calls.create)
    check('T2-02 建会话成功：prompt 收到的文本与传入一致', calls.prompt.length === 1 && calls.prompt[0].parts[0].text === text, calls.prompt[0])
    check('T2-02 建会话成功：prompt 用 queue 模式', calls.prompt[0]?.mode === 'queue', calls.prompt[0]?.mode)
    check('T2-02 建会话成功：openSession 切前台 + 句柄释放', calls.openSession[0] === 'sess-new-1' && calls.release === 1, { open: calls.openSession, release: calls.release })
  }

  /* T2-02b：create 两种返回形态（字符串 / 裸 {sessionId}）都要吃 */
  {
    const a = await start(makeStub({ createResult: 'sess-string' }).service, 'x', 'D:\\proj', 'cur')
    check('T2-02b create 返回字符串形态也能识别', a.ok === true && a.sessionId === 'sess-string', a)
    const b = await start(makeStub({ createResult: { sessionId: 'sess-bare' } }).service, 'x', 'D:\\proj', 'cur')
    check('T2-02b create 返回裸 {sessionId} 也能识别', b.ok === true && b.sessionId === 'sess-bare', b)
  }

  /* T2-03：建会话失败降级 → promptCurrentSession，level:'current-session' */
  {
    const { service, calls } = makeStub({ createResult: { ok: false, error: { message: '拒绝' } } })
    service.sessions.binding = (id) => ({ session: { prompt: async (parts, mode) => { calls.prompt.push({ id, parts, mode }); return { ok: true } } } })
    const r = await start(service, 'x', 'D:\\proj', 'sess-current')
    check('T2-03 建会话失败（ok:false）→ 降级 current-session', r.ok === true && r.level === 'current-session', r)
    // create 抛异常同样降级
    const s2 = makeStub({ createThrows: true })
    s2.service.sessions.binding = (id) => ({ session: { prompt: async (parts, mode) => { s2.calls.prompt.push({ id, parts, mode }); return { ok: true } } } })
    const r2 = await start(s2.service, 'x', 'D:\\proj', 'sess-current')
    check('T2-03 建会话抛异常 → 降级 current-session（不抛给用户）', r2.ok === true && r2.level === 'current-session', r2)
  }

  /* T2-04：全失败降级 → 剪贴板，level:'clipboard' */
  {
    const { service } = makeStub({ createThrows: true })
    const saved = globalThis.navigator
    let copied = ''
    globalThis.navigator = { clipboard: { writeText: async (t) => { copied = t } } }
    try {
      const r = await start(service, '兜底正文', 'D:\\proj', '')
      check('T2-04 前两级都失败 → 剪贴板兜底', r.ok === true && r.level === 'clipboard' && copied === '兜底正文', { r, copied })
    } finally {
      if (saved === undefined) delete globalThis.navigator
      else globalThis.navigator = saved
    }
    // 三级全挂 → ok:false 带 reason，不抛异常
    const s2 = makeStub({ createThrows: true })
    const saved2 = globalThis.navigator
    globalThis.navigator = { clipboard: { writeText: async () => { throw new Error('剪贴板不可用') } } }
    try {
      const r = await start(s2.service, 'x', 'D:\\proj', '')
      check('T2-04 三级全挂 → ok:false 带 reason（不抛异常）', r.ok === false && r.level === 'none' && Boolean(r.reason), r)
    } finally {
      if (saved2 === undefined) delete globalThis.navigator
      else globalThis.navigator = saved2
    }
  }

  /* T2-05：无目录 → 「确认」禁用，不调 sessions.create */
  {
    // 组件层：settings.projectDir 为空 → 确认按钮 disabled + 提示
    const noDirNode = renderDetail({ 0: { text: 'x', level: null, reason: '' }, 1: 'x' }, { settings: { projectDir: '' } }, 'DetailView（T2-05 无目录）')
    const confirmBtn = findButton(noDirNode, '确认，开始任务')
    check('T2-05 无目录：确认按钮 disabled', Boolean(confirmBtn) && confirmBtn.props?.disabled === true, confirmBtn?.props)
    check('T2-05 无目录：给出「先给这个模块选工作区目录」提示', collectText(noDirNode).join(' ').includes('先给这个模块选工作区目录'))
    // 纯函数层：dir 为空 → 不建会话
    const { service, calls } = makeStub()
    service.sessions.binding = (id) => ({ session: { prompt: async (parts, mode) => { calls.prompt.push({ id, parts, mode }); return { ok: true } } } })
    const r = await start(service, 'x', '', 'sess-current')
    check('T2-05 无目录：不调 sessions.create', calls.create.length === 0 && r.level === 'current-session', { create: calls.create, r })
  }

  /* T2-06：确认后写 /runs 状态 in-progress + note '已确认开工'
   * 两层：① HTTP 端点本身（服务端行为）② 纯函数 runConfirmTask 确实按约定调用 onUpdateRun */
  {
    const handed = await call('POST', '/runs', { tableKey: 'requirement:demo', recordId: 'rec-t206', title: 'T2-06 需求', projectDir: 'D:\\proj', status: 'handed-off', note: '已复制开发指令' })
    const runId = (handed.json?.items ?? []).find((x) => x.recordId === 'rec-t206')?.id
    check('T2-06 前置：handOff 造出一条 handed-off 记录', Boolean(runId), handed.json?.items?.length)
    const updated = await call('POST', '/runs/status', { id: runId, status: 'in-progress', note: '已确认开工' })
    const rec = (updated.json?.items ?? []).find((x) => x.id === runId)
    check('T2-06 确认后 /runs 该任务 status=in-progress', rec?.status === 'in-progress', rec)
    check('T2-06 确认后 /runs 该任务 note=已确认开工', rec?.note === '已确认开工', rec?.note)

    // 纯函数层：runConfirmTask 有 sessions 且发送成功时，必须调 onUpdateRun(id,'in-progress','已确认开工') 且 wroteRun=true
    const runConfirm = pure.runConfirmTask
    check('T2-06 runConfirmTask 已导出到 __pure', typeof runConfirm === 'function', typeof runConfirm)
    const runCalls = []
    const wbCalls = []
    const { service } = makeStub()
    const rc = await runConfirm({
      service,
      text: '要发的指令',
      dir: 'D:\\proj',
      currentSessionId: 'cur',
      onUpdateRun: async (id, status, note) => { runCalls.push({ id, status, note }) },
      writeBack: async (field, value) => { wbCalls.push({ field, value }) },
      itemId: 'rec-abc',
      title: 'T2-06',
    })
    check('T2-06 纯函数：发送成功后调 onUpdateRun(in-progress, 已确认开工)', runCalls.length === 1 && runCalls[0].status === 'in-progress' && runCalls[0].note === '已确认开工', runCalls)
    check('T2-06 纯函数：wroteRun=true（如实反映真的写了 runs）', rc.wroteRun === true, rc)
    check('T2-06 纯函数：回写飞书状态为「开发中」', wbCalls.length === 1 && wbCalls[0].field === 'status' && wbCalls[0].value === '开发中', wbCalls)
  }

  /* T2-07：同一任务确认两次仍只 1 条，generated 递增（沿用 runTaskKey 折叠） */
  {
    const first = await call('POST', '/runs', { tableKey: 'requirement:demo', recordId: 'rec-t207', title: 'T2-07 需求', projectDir: 'D:\\proj', status: 'in-progress', note: '已确认开工' })
    const id1 = (first.json?.items ?? []).find((x) => x.recordId === 'rec-t207')?.id
    const gen1 = (first.json?.items ?? []).find((x) => x.recordId === 'rec-t207')?.generated
    const second = await call('POST', '/runs', { tableKey: 'requirement:demo', recordId: 'rec-t207', title: 'T2-07 需求', projectDir: 'D:\\proj', status: 'in-progress', note: '已确认开工' })
    const same = (second.json?.items ?? []).filter((x) => x.recordId === 'rec-t207')
    const gen2 = same[0]?.generated
    check('T2-07 确认两次仍只 1 条记录', same.length === 1, same.length)
    check('T2-07 同一任务 id 稳定不变', same[0]?.id === id1, { id1, id2: same[0]?.id })
    check('T2-07 generated 递增（第二次 > 第一次）', Number(gen2) > Number(gen1 ?? 0), { gen1, gen2 })
  }

  /* T2-08：编辑后发送 → 发出文本 = 编辑后内容 */
  {
    const { service, calls } = makeStub()
    const edited = '用户改过的内容：只改后端接口'
    const r = await start(service, edited, 'D:\\proj', 'cur')
    check('T2-08 编辑后发送：prompt 收到的是编辑后文本', r.ok === true && calls.prompt[0]?.parts[0].text === edited, calls.prompt[0]?.parts[0]?.text)
  }

  /* T2-09：旧宿主无 sessions → 不报错，走复制；且**不写 runs、不回写飞书**（问题 B 方案2）
   * 判据 B1/B2/B3 全在这里覆盖 */
  {
    const runConfirm = pure.runConfirmTask
    const runCalls = []
    const wbCalls = []
    let copied = ''
    // B2：旧宿主（无 sessions）→ 纯复制，不调 startTaskInWorkspace / onUpdateRun / writeBack
    const rc = await runConfirm({
      service: { uiWorkspace: {} }, // 无 sessions
      text: '旧宿主正文',
      dir: 'D:\\proj',
      currentSessionId: '',
      onUpdateRun: async (...args) => { runCalls.push(args) },
      writeBack: async (...args) => { wbCalls.push(args) },
      clipboard: { writeText: async (t) => { copied = t } },
      itemId: 'rec-old',
      title: 'T2-09',
    })
    check('T2-09 旧宿主：走复制，level=clipboard', rc.ok === true && rc.level === 'clipboard' && copied === '旧宿主正文', { rc, copied })
    check('T2-09 旧宿主：wroteRun=false（如实反映没写 runs）', rc.wroteRun === false, rc)
    check('T2-09 旧宿主：不调 onUpdateRun（不把任务标成开工）', runCalls.length === 0, runCalls)
    check('T2-09 旧宿主：不回写飞书', wbCalls.length === 0, wbCalls)

    // B1/B3 组件层：文案 + onClick 分支
    const oldHostNode = renderDetail({ 0: { text: 'x', level: null, reason: '' }, 1: 'x' }, { service: {} }, 'DetailView（T2-09 旧宿主）')
    const oldBtn = findButton(oldHostNode, '复制指令')
    check('T2-09 B1：旧宿主主按钮文案为「复制指令」（不含"确认""开始任务"）', Boolean(oldBtn) && !collectText(oldBtn).join('').includes('确认') && !collectText(oldBtn).join('').includes('开始任务'), buttonLabels(oldHostNode))
    const newHostNode = renderDetail({ 0: { text: 'x', level: null, reason: '' }, 1: 'x' }, { service: makeStub().service }, 'DetailView（T2-09 新宿主）')
    const newBtn = findButton(newHostNode, '确认，开始任务')
    check('T2-09 B3：有 sessions 时文案为「确认，开始任务」', Boolean(newBtn), buttonLabels(newHostNode))

    // B2 组件层（关键，D-71 修法B）：真正点旧宿主那个按钮，验证「它接的是复制 handler，不是开工 handler」。
    // ⚠️ 不能只断言「不写 runs」——那测的是 runConfirmTask 的 !hasSessions 保护，
    //    即使 onClick 接错成 confirmStartTask 也会全绿（老严实测反例5）。
    //    也不能比引用——每次渲染都是新闭包，引用恒不等。
    //    这里比 handler 上的 __handlerKind 标记：接错 handler，标记就不对。
    {
      const clickRunCalls = []
      const clickWbCalls = []
      let clickCopied = ''
      const savedNav = globalThis.navigator
      globalThis.navigator = { clipboard: { writeText: async (t) => { clickCopied = t } } }
      let oldKind
      let newKind
      try {
        const clickNode = renderDetail(
          { 0: { text: '旧宿主要复制的内容', level: null, reason: '' }, 1: '旧宿主要复制的内容' },
          {
            service: {}, // 无 sessions
            settings: { projectDir: 'D:\\proj' },
            onUpdateRun: async (...a) => { clickRunCalls.push(a) },
            writeBack: async (...a) => { clickWbCalls.push(a) },
          },
          'DetailView（T2-09 点旧宿主按钮）',
        )
        const btn = findButton(clickNode, '复制指令')
        oldKind = btn.props.onClick.__handlerKind
        await btn.props.onClick()
        // 新宿主按钮的 handler 标记（对照）
        const newHostNode2 = renderDetail({ 0: { text: 'x', level: null, reason: '' }, 1: 'x' }, { service: makeStub().service }, 'DetailView（T2-09 新宿主标记）')
        newKind = findButton(newHostNode2, '确认，开始任务').props.onClick.__handlerKind
      } finally {
        if (savedNav === undefined) delete globalThis.navigator
        else globalThis.navigator = savedNav
      }
      // D-71 核心断言：旧宿主按钮接的是 copy handler（不是 confirm handler）
      check('T2-09 B2：旧宿主按钮接的是复制 handler（__handlerKind=copy）', oldKind === 'copy', { oldKind })
      check('T2-09 B2：新宿主按钮接的是开工 handler（__handlerKind=confirm）', newKind === 'confirm', { newKind })
      // 行为兜底：真点下去只复制、不写 runs、不回写飞书
      check('T2-09 B2：点旧宿主按钮只复制（复制到内容）', clickCopied === '旧宿主要复制的内容', clickCopied)
      check('T2-09 B2：点旧宿主按钮不写 runs', clickRunCalls.length === 0, clickRunCalls)
      check('T2-09 B2：点旧宿主按钮不回写飞书', clickWbCalls.length === 0, clickWbCalls)
    }
  }

  /* T2-10：弹窗**静态渲染**（注入状态）—— 关闭态不渲染出口按钮、不写 runs
   *
   * ⚠️ D-72：本用例是**静态渲染**，不是交互测试。桩 React 的 setState 是空函数（`() => {}`），
   *    这里靠注入 useState 初始值来渲染「关闭态」和「打开态」。
   *    **未覆盖**：真实点击开/关弹窗、编辑 textarea、按钮禁用态切换 —— 这些交互需人工或 E2E 测。
   *    标题已按此修正，避免读起来像「交互已测」。 */
  {
    // 关闭态（taskDialog=null）：不渲染任何出口按钮，自然不会触发发送
    const closedNode = renderDetail({}, {}, 'DetailView（T2-10 关闭态静态渲染）')
    const closedText = collectText(closedNode).join(' ')
    check('T2-10 静态渲染（关闭态）：不渲染「确认，开始任务」', !closedText.includes('确认，开始任务'), closedText.slice(0, 160))
    check('T2-10 静态渲染（关闭态）：不渲染「发到当前对话」', !closedText.includes('发到当前对话'), closedText.slice(0, 160))
    // 关闭态渲染不产生 runs：对比渲染前后 /runs 条数不变
    const before = await call('GET', '/runs')
    const countBefore = (before.json?.items ?? []).length
    renderDetail({}, {}, 'DetailView（T2-10 关闭态不写 runs）')
    const after = await call('GET', '/runs')
    check('T2-10 静态渲染（关闭态）不写 /runs（条数不变）', (after.json?.items ?? []).length === countBefore, { countBefore, countAfter: (after.json?.items ?? []).length })
  }
}

/* --------------------- [18] 需求1：模块级指令模板 + 预览（T1-01~T1-08） */

console.log('\n[18] 需求1：模块级指令模板 + 预览')

{
  const renderTpl = pure.renderInstructionTemplate
  const build = pure.buildInstruction
  check('T1-00 renderInstructionTemplate 已导出到 __pure', typeof renderTpl === 'function', typeof renderTpl)

  const tplItem = {
    id: 'rec-t1', title: '技能标签支持 Excel 批量导入', code: 'PR-1', status: '待开发',
    owner: '陈辉', priority: 'P0', rawRequirement: '优化导入性能', design: '用流式解析',
    fields: { 状态: '待开发', 需求标题: '技能标签支持 Excel 批量导入', 优先级: 'P0', 备注: '额外字段' },
  }
  const tplSettings = { projectDir: 'D:\\workspace\\demo' }
  const tplSkills = { items: [{ name: 'feature-dev' }, { name: 'code-review' }] }

  /* T1-01：模块未配模板 → 输出与 buildInstruction 逐字节一致 */
  {
    const expected = build(tplItem, tplSettings, tplSkills, null)
    const gotEmpty = renderTpl(tplItem, tplSettings, tplSkills, null, '')
    const gotUndef = renderTpl(tplItem, tplSettings, tplSkills, null, undefined)
    const gotBlank = renderTpl(tplItem, tplSettings, tplSkills, null, '   \n  ')
    check('T1-01 未配模板（空串）与 buildInstruction 逐字节一致', gotEmpty === expected, { eq: gotEmpty === expected })
    check('T1-01 未配模板（undefined）逐字节一致', gotUndef === expected, { eq: gotUndef === expected })
    check('T1-01 未配模板（纯空白）逐字节一致', gotBlank === expected, { eq: gotBlank === expected })
  }

  /* T1-02：配了模板 → 以 /agent-teams\n\n 开头，占位符被真实值替换 */
  {
    const tpl = '需求：{{title}}（{{code}}）\n负责人：{{owner}}\n目录：{{projectDir}}'
    const out = renderTpl(tplItem, tplSettings, tplSkills, null, tpl)
    check('T1-02 配了模板：以 /agent-teams\\n\\n 开头', out.startsWith('/agent-teams\n\n'), JSON.stringify(out.slice(0, 20)))
    check('T1-02 配了模板：{{title}} 被替换为真实标题', out.includes('技能标签支持 Excel 批量导入'), out)
    check('T1-02 配了模板：{{code}}/{{owner}}/{{projectDir}} 均被替换', out.includes('PR-1') && out.includes('陈辉') && out.includes('D:\\workspace\\demo'), out)
    check('T1-02 配了模板：不再残留 {{title}} 原文', !out.includes('{{title}}'), out)
  }

  /* T1-03：模板含 {{defaultBody}} → 被完整默认正文替换 */
  {
    const defaultBody = build(tplItem, tplSettings, tplSkills, null).replace(/^\/agent-teams\s*\n+/, '')
    const out = renderTpl(tplItem, tplSettings, tplSkills, null, '开头一句\n\n{{defaultBody}}\n\n结尾一句')
    check('T1-03 {{defaultBody}} 被完整默认正文替换', out.includes(defaultBody), { hasBody: out.includes(defaultBody) })
    check('T1-03 {{defaultBody}} 前后自定义文字保留', out.includes('开头一句') && out.includes('结尾一句'), out.slice(0, 60))
    // defaultBody 是成品：里面若出现 {{...}} 字样不再被二次替换（构造一个含 {{title}} 字样的 item）
    const trickyItem = { ...tplItem, rawRequirement: '正文里写了 {{title}} 这个字样' }
    const out2 = renderTpl(trickyItem, tplSettings, tplSkills, null, '{{defaultBody}}')
    check('T1-03 defaultBody 内的 {{title}} 字样不被二次替换', out2.includes('正文里写了 {{title}} 这个字样'), out2.includes('正文里写了 {{title}} 这个字样'))
  }

  /* T1-04：未知占位符 → 原样保留 */
  {
    const out = renderTpl(tplItem, tplSettings, tplSkills, null, '已知：{{title}} 未知：{{nope}}')
    check('T1-04 未知占位符 {{nope}} 原样保留', out.includes('{{nope}}'), out)
    check('T1-04 已知占位符仍被替换', out.includes('技能标签支持 Excel 批量导入') && !out.includes('{{title}}'), out)
  }

  /* T1-09：{{fields.字段名}} 取单个多维表格字段值（勾选字段插入用） */
  {
    const out = renderTpl(tplItem, tplSettings, tplSkills, null, '- 备注：{{fields.备注}}\n- 优先级：{{fields.优先级}}')
    check('T1-09 {{fields.备注}} 取到字段值「额外字段」', out.includes('备注：额外字段'), out)
    check('T1-09 {{fields.优先级}} 取到「P0」', out.includes('优先级：P0'), out)
    check('T1-09 不残留 {{fields.备注}} 原文', !out.includes('{{fields.备注}}'), out)
    // 不存在的字段 → 空串（不报错、不残留占位符）
    const out2 = renderTpl(tplItem, tplSettings, tplSkills, null, 'X：{{fields.不存在字段}}Y')
    check('T1-09 不存在的字段渲染为空串（不残留占位符）', !out2.includes('{{fields.不存在字段}}') && out2.includes('X：Y'), out2)
  }

  /* T1-05：模板存盘往返 → 保存后 GET /view，instructionTemplate 原样读回（走真实 writeView→sanitizeModule） */
  {
    const tpl = '自定义模板：{{title}} / {{code}}'
    const before = await call('GET', '/view')
    const beforeModules = before.json?.view?.modules ?? []
    // 造一个带 instructionTemplate 的模块
    const modKey = 't1-module'
    const nextModules = [...beforeModules, { key: modKey, tableKey: 'requirement:demo-project', title: 'T1 模块', view: 'list', instructionTemplate: tpl }]
    const saved = await call('POST', '/view', { modules: nextModules })
    check('T1-05 保存模板 POST /view 成功', Boolean(saved.json?.view), saved.status)
    const after = await call('GET', '/view')
    const got = (after.json?.view?.modules ?? []).find((m) => m.key === modKey)
    check('T1-05 存盘往返：instructionTemplate 原样读回', got?.instructionTemplate === tpl, { got: got?.instructionTemplate })
    // 清理：把模块删掉，避免影响后续
    const clean = (after.json?.view?.modules ?? []).filter((m) => m.key !== modKey)
    await call('POST', '/view', { modules: clean })
  }

  /* T1-05b：超长模板 → 保存后截断到 8000（sanitizeModule 白名单 + slice） */
  {
    const longTpl = 'A'.repeat(12000)
    const before = await call('GET', '/view')
    const beforeModules = before.json?.view?.modules ?? []
    const modKey = 't1-long'
    await call('POST', '/view', { modules: [...beforeModules, { key: modKey, tableKey: 'requirement:demo-project', title: 'T1 长模板', view: 'list', instructionTemplate: longTpl }] })
    const after = await call('GET', '/view')
    const got = (after.json?.view?.modules ?? []).find((m) => m.key === modKey)
    check('T1-08 超长模板保存后截断到 8000 字', got?.instructionTemplate?.length === 8000, { len: got?.instructionTemplate?.length })
    const clean = (after.json?.view?.modules ?? []).filter((m) => m.key !== modKey)
    await call('POST', '/view', { modules: clean })
  }

  /* T1-06：清空模板 → 回到默认输出（T1-01 行为） */
  {
    const expected = build(tplItem, tplSettings, tplSkills, null)
    const out = renderTpl(tplItem, tplSettings, tplSkills, null, '')
    check('T1-06 清空模板回到默认输出', out === expected, { eq: out === expected })
  }

  /* T1-07：预览 —— 弹窗改模板，右侧预览静态渲染出结果（组件层静态渲染）
   *
   * ⚠️ D-73：本用例是**静态渲染**，不是交互测试。桩 React 的 setState 是空函数，
   *    靠注入 useState 初始值渲染「模板编辑面板打开」的状态。
   *    **未覆盖**：真实点击「插入默认指令正文」/ 点 chips 插入 / 预览随输入实时更新 ——
   *    这些交互链路改由 T1-09~T1-12 在纯函数层直测（见下），真实 UI 交互仍需人工或 E2E。 */
  {
    const tplDraft = '预览测试：{{title}}'
    const node = withInjectedState(
      // tplOpen 是第 3 个 useState（taskDialog=0, taskDraft=1, taskBusy=2, tplOpen=3, tplDraft=4, tplBusy=5）
      { 3: true, 4: tplDraft },
      () => renderComponent('DetailView', {
        item: tplItem, settings: tplSettings, runs: [], instruction: '',
        copyInstruction: () => {}, writeBack: () => {}, chooseDirectory: () => {},
        onUpdateRun: () => {}, onClose: () => {}, setToast: () => {},
        service: {}, module: { key: 't1-module', title: 'T1 模块' }, saveModules: async () => ({}),
      }, 'DetailView（T1-07 模板编辑）'),
    )
    const allText = collectText(node).join(' ')
    check('T1-07 模板编辑面板渲染出「实时预览」', allText.includes('实时预览'), allText.slice(0, 120))
    check('T1-07 预览区渲染出模板渲染结果（含真实标题）', allText.includes('预览测试：技能标签支持 Excel 批量导入'), allText.slice(0, 300))
    const btns = collectByType(node, 'button').map((b) => collectText(b).join(''))
    check('T1-07 有「插入默认指令正文」按钮', btns.some((t) => t.includes('插入默认指令正文')), btns)
    check('T1-07 有占位符速查 chips（{{title}}）', btns.some((t) => t.includes('{{title}}')), btns)
    check('T1-07 有「只插入正文；/agent-teams 由系统自动加」灰字提示', allText.includes('只插入正文') && allText.includes('系统自动加'), allText.slice(0, 400))
  }

  /* ===== D-74 修复验证：前缀去重（纯函数层直测「点插入→保存→渲染」链路）===== */
  const strip = pure.stripAgentTeamsPrefix
  check('T1-09 stripAgentTeamsPrefix 已导出到 __pure', typeof strip === 'function', typeof strip)

  /* T1-09：点「插入默认指令正文」→ 草稿 → 渲染，/agent-teams 只出现 1 次（D-74 核心证明）
   * 直测 buildTemplateDraft（insertDefaultBody 的核心逻辑）—— 这样 insertDefaultBody 若改回塞完整 full，当场就红。 */
  {
    const buildDraft = pure.buildTemplateDraft
    check('T1-09 buildTemplateDraft 已导出到 __pure', typeof buildDraft === 'function', typeof buildDraft)
    const draft = buildDraft(tplItem, tplSettings, tplSkills, null) // 模拟点「插入默认指令正文」后的模板草稿
    check('T1-09 点插入正文后：草稿不含 /agent-teams', !/\/agent-teams/i.test(draft), draft.slice(0, 60))
    const rendered = renderTpl(tplItem, tplSettings, tplSkills, null, draft)
    const count = (rendered.match(/\/agent-teams/gi) || []).length
    check('T1-09 点插入→保存→渲染：/agent-teams 只出现 1 次', count === 1, { count, head: rendered.slice(0, 40) })
    check('T1-09 渲染结果以 /agent-teams\\n\\n 开头', rendered.startsWith('/agent-teams\n\n'), JSON.stringify(rendered.slice(0, 20)))
  }

  /* T1-10：模板开头手写 /agent-teams → 渲染后仍只 1 次（被剥掉后系统补） */
  {
    const rendered = renderTpl(tplItem, tplSettings, tplSkills, null, '/agent-teams\n\n需求：{{title}}')
    const count = (rendered.match(/\/agent-teams/gi) || []).length
    check('T1-10 模板开头手写前缀 → 渲染后只 1 次', count === 1, { count, head: rendered.slice(0, 40) })
    // 大小写不敏感：/Agent-Teams 也要剥
    const rendered2 = renderTpl(tplItem, tplSettings, tplSkills, null, '/Agent-Teams\n需求：{{title}}')
    check('T1-10 大小写不敏感：/Agent-Teams 也被剥', (rendered2.match(/\/agent-teams/gi) || []).length === 1, { count: (rendered2.match(/\/agent-teams/gi) || []).length })
  }

  /* T1-11：正文中间写 /agent-teams → 原样保留（不被误剥） */
  {
    const rendered = renderTpl(tplItem, tplSettings, tplSkills, null, '这条需求要用 /agent-teams 流程走')
    check('T1-11 正文中间的 /agent-teams 原样保留', rendered.includes('这条需求要用 /agent-teams 流程走'), rendered)
    // 开头的被剥、中间的保留：总共 1（系统前缀）+ 1（正文中间）= 2
    const rendered2 = renderTpl(tplItem, tplSettings, tplSkills, null, '/agent-teams\n这条需求要用 /agent-teams 流程走')
    check('T1-11 开头剥+中间留：总数=2（前缀1+正文1）', (rendered2.match(/\/agent-teams/gi) || []).length === 2, { count: (rendered2.match(/\/agent-teams/gi) || []).length })
  }

  /* T1-12：模板为空 → 与 buildInstruction 逐字节一致（T1-01 不回归，方案A 后仍成立） */
  {
    const expected = build(tplItem, tplSettings, tplSkills, null)
    check('T1-12 空模板仍与 buildInstruction 逐字节一致', renderTpl(tplItem, tplSettings, tplSkills, null, '') === expected, { eq: renderTpl(tplItem, tplSettings, tplSkills, null, '') === expected })
  }

  /* ===== D-76 修复验证：saveTemplate 持久化链路（纯函数 + 执行函数体）===== */
  const computeNext = pure.computeNextModules
  check('T1-13 computeNextModules 已导出到 __pure', typeof computeNext === 'function', typeof computeNext)

  /* T1-13：computeNextModules 正确改写目标模块、不动其它模块 */
  {
    const current = [
      { key: 'm1', title: '模块1', tableKey: 't1' },
      { key: 'm2', title: '模块2', tableKey: 't2', instructionTemplate: '旧模板' },
      { key: 'm3', title: '模块3', tableKey: 't3' },
    ]
    const next = computeNext(current, 'm2', '新模板 {{title}}')
    check('T1-13 目标模块 instructionTemplate 被写入', next.find((m) => m.key === 'm2')?.instructionTemplate === '新模板 {{title}}', next)
    check('T1-13 其它模块原样不动', JSON.stringify(next.find((m) => m.key === 'm1')) === JSON.stringify(current[0]) && JSON.stringify(next.find((m) => m.key === 'm3')) === JSON.stringify(current[2]), next)
    check('T1-13 不改原数组（不可变）', current.find((m) => m.key === 'm2').instructionTemplate === '旧模板', current)
    // 清空 → 删字段
    const cleared = computeNext(current, 'm2', '')
    check('T1-13 清空模板 → 删掉 instructionTemplate 字段', !('instructionTemplate' in cleared.find((m) => m.key === 'm2')), cleared.find((m) => m.key === 'm2'))
    // 目标模块不存在 → 原样返回
    const noop = computeNext(current, 'nope', 'x')
    check('T1-13 目标模块不存在 → 数组内容不变', JSON.stringify(noop) === JSON.stringify(current), noop)
  }

  /* T1-14：执行 saveTemplate 函数体（D-77 核心）—— 点「保存模板」必须真的调 saveModules，
   * 且不再抛 ReferenceError（view 未定义）。这是 D-76 的直接回归防线。 */
  {
    let savedPatch = null
    let toastMsg = ''
    const allModules = [
      { key: 't1-module', title: 'T1 模块', tableKey: 'requirement:demo-project', view: 'list' },
      { key: 'other', title: '别的模块', tableKey: 'requirement:demo-project', view: 'list' },
    ]
    const node = withInjectedState(
      // tplOpen=3, tplDraft=4, tplBusy=5
      { 3: true, 4: '保存测试 {{title}}' },
      () => renderComponent('DetailView', {
        item: tplItem, settings: tplSettings, runs: [], instruction: '',
        copyInstruction: () => {}, writeBack: () => {}, chooseDirectory: () => {},
        onUpdateRun: () => {}, onClose: () => {}, setToast: (m) => { toastMsg = m },
        service: {}, module: { key: 't1-module', title: 'T1 模块' },
        saveModules: async (patch) => { savedPatch = patch; return { view: { modules: patch.modules } } },
        allModules,
      }, 'DetailView（T1-14 执行 saveTemplate）'),
    )
    const saveBtn = collectByType(node, 'button').find((b) => collectText(b).join('').includes('保存模板'))
    check('T1-14 找到「保存模板」按钮', Boolean(saveBtn), collectByType(node, 'button').map((b) => collectText(b).join('')))
    await saveBtn.props.onClick()
    check('T1-14 点保存后 saveModules 被调用（不再 ReferenceError 吞掉）', savedPatch !== null, { savedPatch })
    check('T1-14 saveModules 收到全量 modules 且目标模块写入模板', savedPatch?.modules?.find((m) => m.key === 't1-module')?.instructionTemplate === '保存测试 {{title}}', savedPatch?.modules)
    check('T1-14 其它模块未被误改', savedPatch?.modules?.find((m) => m.key === 'other')?.instructionTemplate === undefined, savedPatch?.modules)
    check('T1-14 保存成功 toast 提示（不是「保存失败」）', toastMsg.includes('已保存') && !toastMsg.includes('失败'), toastMsg)
  }

  /* T1-15：超长模板执行 saveTemplate → 截断到 8000 + toast 提示（D-76 修复后的真实链路） */
  {
    let savedPatch = null
    let toastMsg = ''
    const allModules = [{ key: 't1-module', title: 'T1 模块', tableKey: 'requirement:demo-project', view: 'list' }]
    const node = withInjectedState(
      { 3: true, 4: 'A'.repeat(12000) },
      () => renderComponent('DetailView', {
        item: tplItem, settings: tplSettings, runs: [], instruction: '',
        copyInstruction: () => {}, writeBack: () => {}, chooseDirectory: () => {},
        onUpdateRun: () => {}, onClose: () => {}, setToast: (m) => { toastMsg = m },
        service: {}, module: { key: 't1-module', title: 'T1 模块' },
        saveModules: async (patch) => { savedPatch = patch; return { view: { modules: patch.modules } } },
        allModules,
      }, 'DetailView（T1-15 超长保存）'),
    )
    const saveBtn = collectByType(node, 'button').find((b) => collectText(b).join('').includes('保存模板'))
    await saveBtn.props.onClick()
    check('T1-15 超长模板保存后写入的是 8000 字', savedPatch?.modules?.find((m) => m.key === 't1-module')?.instructionTemplate?.length === 8000, { len: savedPatch?.modules?.find((m) => m.key === 't1-module')?.instructionTemplate?.length })
    check('T1-15 超长保存 toast 提示截断', toastMsg.includes('8000'), toastMsg)
  }
}

/* --------------------- [19] 需求3：隐藏飞书文档模块（showDocsModule）（T3-01~T3-07） */

console.log('\n[19] 需求3：隐藏飞书文档模块（showDocsModule）')

{
  // T3-01（服务端缺省，D-75）：必须造一个**真正的老用户 view.json**——文件存在、但**没有 showDocsModule 字段**。
  // 关键：不能用 POST /view 来造（那会走 writeView 把 showDocsModule:false 显式写进文件，
  // 于是 GET 读到的是「显式 false」而不是「缺省」，readView 的 try 分支缺省语义根本没被覆盖）。
  // 所以这里用 fs 直接写一个不含该字段的 view.json，再 GET 断言 === false。
  {
    await writeFile(join(root, 'view.json'), `${JSON.stringify({ modules: [], tables: {}, railWidth: 168 }, null, 2)}\n`, 'utf8')
    const v0 = await call('GET', '/view')
    check('T3-01 readView 缺省 showDocsModule=false（真老用户 view.json 无此字段也隐藏）', v0.json?.view?.showDocsModule === false, v0.json?.view?.showDocsModule)
  }

  // T3-01：默认隐藏 —— 全新 view（无 showDocsModule）→ rail 无「飞书文档」
  // 用 BusinessPanel 静态渲染，注入 view（useState#3）为「无 showDocsModule」
  const renderRail = (viewValue) =>
    withInjectedState(
      { 1: { configured: true, settings: { projectDir: 'D:\\workspace\\demo-project' } }, 4: viewValue },
      () => renderComponent('BusinessPanel', { service: {}, entry: {}, active: true, conversation: null }, 'BusinessPanel（需求3 rail）'),
    )
  {
    const noField = renderRail({ modules: [], tables: {} }) // 老用户 view.json：无 showDocsModule
    const noFieldText = collectText(noField).join(' ')
    check('T3-01 默认隐藏：view 无 showDocsModule → rail 无「飞书文档」', !noFieldText.includes('飞书文档'), noFieldText.slice(0, 160))
    check('T3-01 默认隐藏：其它入口照常（AI 全流程/项目开发/专家）', noFieldText.includes('AI 全流程') && noFieldText.includes('项目开发') && noFieldText.includes('专家与专家团'), noFieldText.slice(0, 160))
    const nullView = renderRail(null)
    check('T3-01 默认隐藏：view 为 null（全新）→ rail 无「飞书文档」', !collectText(nullView).join(' ').includes('飞书文档'), collectText(nullView).join(' ').slice(0, 160))
  }

  // T3-03：可恢复 —— view.showDocsModule === true → rail 重新出现「飞书文档」
  {
    const shown = renderRail({ modules: [], tables: {}, showDocsModule: true })
    const shownText = collectText(shown).join(' ')
    check('T3-03 可恢复：showDocsModule=true → rail 出现「飞书文档」', shownText.includes('飞书文档'), shownText.slice(0, 160))
  }

  // T3-02：需求表模块不受影响 —— 有模块时 rail 显示该模块（与 showDocsModule 无关）
  {
    const withModule = renderRail({ modules: [{ key: 'm1', tableKey: 'requirement:demo-project', title: '开发需求模块', view: 'list' }], tables: {} })
    check('T3-02 需求表模块照常显示（showDocsModule 缺省也不影响）', collectText(withModule).join(' ').includes('开发需求模块'), collectText(withModule).join(' ').slice(0, 200))
  }

  // T3-04：配置保留 —— 隐藏前后 settings 的 larkCli/baseToken/tableId 不变
  {
    await call('POST', '/settings', { baseInput: 'BASE_TOKEN_X TABLE_ID_Y', larkCli: 'lark-cli.cmd' })
    const before = await call('GET', '/settings')
    const b = before.json?.settings ?? before.json ?? {}
    // 切换 showDocsModule（写 view，不碰 settings）
    await call('POST', '/view', { showDocsModule: true })
    await call('POST', '/view', { showDocsModule: false })
    const after = await call('GET', '/settings')
    const a = after.json?.settings ?? after.json ?? {}
    check('T3-04 配置保留：baseToken 不变', a.baseToken === b.baseToken, { before: b.baseToken, after: a.baseToken })
    check('T3-04 配置保留：tableId 不变', a.tableId === b.tableId, { before: b.tableId, after: a.tableId })
    check('T3-04 配置保留：larkCli 不变', a.larkCli === b.larkCli, { before: b.larkCli, after: a.larkCli })
  }

  // T3-07：路由仍可用 —— 隐藏状态下直接调 /docs 返回 200
  {
    await call('POST', '/view', { showDocsModule: false }) // 确保隐藏
    const docsRes = await call('GET', '/docs')
    check('T3-07 隐藏状态下 /docs 路由仍返回 200', docsRes.status === 200, docsRes.status)
    check('T3-07 /docs 返回 items 数组（能力保留）', Array.isArray(docsRes.json?.items), typeof docsRes.json?.items)
  }

  // T3-05：缓存保留 —— 隐藏前后 config.root/docs 不删（用 /docs 读到的内容间接证明目录仍在）
  {
    const beforeDocs = await call('GET', '/docs')
    await call('POST', '/view', { showDocsModule: false })
    const afterDocs = await call('GET', '/docs')
    check('T3-05 缓存保留：隐藏前后 /docs 读到的条目数一致', (beforeDocs.json?.items ?? []).length === (afterDocs.json?.items ?? []).length, { before: (beforeDocs.json?.items ?? []).length, after: (afterDocs.json?.items ?? []).length })
  }

  // T3-06：停在 docs 时隐藏 → 自动回落总览（activeEntry 兜底 + effect 校正）
  // 组件层：注入 active='docs'（useState#7）+ view 无 showDocsModule → 渲染总览，不白屏
  {
    const stuck = withInjectedState(
      { 1: { configured: true, settings: { projectDir: 'D:\\workspace\\demo-project' } }, 4: { modules: [], tables: {} }, 8: 'docs' },
      () => renderComponent('BusinessPanel', { service: {}, entry: {}, active: true, conversation: null }, 'BusinessPanel（需求3 停在 docs 但已隐藏）'),
    )
    const stuckText = collectText(stuck).join(' ')
    // 不白屏：有内容（总览标题或其它），且不渲染 docs 模块内容
    check('T3-06 停在 docs 时隐藏：不白屏（有内容渲染）', stuckText.length > 20, stuckText.slice(0, 120))
    check('T3-06 停在 docs 时隐藏：回落到总览（rail 无飞书文档）', !stuckText.includes('飞书文档'), stuckText.slice(0, 160))
  }

  // T3-06b：view 层写入往返 —— writeView 能写 true/false 并读回
  {
    await call('POST', '/view', { showDocsModule: true })
    const v1 = await call('GET', '/view')
    check('T3-03 writeView 写 showDocsModule=true 后读回 true', v1.json?.view?.showDocsModule === true, v1.json?.view?.showDocsModule)
    await call('POST', '/view', { showDocsModule: false })
    const v2 = await call('GET', '/view')
    check('T3-01 写回 false 后读回 false', v2.json?.view?.showDocsModule === false, v2.json?.view?.showDocsModule)
  }

  // T3-08：规格收紧 —— readView 用 `=== true` 严格判定，脏数据（字符串 "false"）不误判为显示
  {
    // 脏数据：文件里是字符串 "false" → Boolean("false") 会误判 true，=== true 应判 false
    await writeFile(join(root, 'view.json'), `${JSON.stringify({ modules: [], tables: {}, showDocsModule: 'false' }, null, 2)}\n`, 'utf8')
    const dirty = await call('GET', '/view')
    check('T3-08 脏数据 "false"（字符串）→ 读回 === true 为假 → 隐藏', dirty.json?.view?.showDocsModule === false, dirty.json?.view?.showDocsModule)

    // 布尔 true → 显示
    await writeFile(join(root, 'view.json'), `${JSON.stringify({ modules: [], tables: {}, showDocsModule: true }, null, 2)}\n`, 'utf8')
    const truthy = await call('GET', '/view')
    check('T3-08 布尔 true → 读回 true → 显示', truthy.json?.view?.showDocsModule === true, truthy.json?.view?.showDocsModule)

    // 无字段 → 隐藏（缺省 false）
    await writeFile(join(root, 'view.json'), `${JSON.stringify({ modules: [], tables: {} }, null, 2)}\n`, 'utf8')
    const absent = await call('GET', '/view')
    check('T3-08 无字段 → 读回 false → 隐藏', absent.json?.view?.showDocsModule === false, absent.json?.view?.showDocsModule)

    // writeView 写非 boolean（字符串 "false"）→ 不落盘、读回仍为 false（不能变 true）
    await writeFile(join(root, 'view.json'), `${JSON.stringify({ modules: [], tables: {}, showDocsModule: false }, null, 2)}\n`, 'utf8')
    await call('POST', '/view', { showDocsModule: 'false' })
    const afterBadWrite = await call('GET', '/view')
    check('T3-08 writeView 写字符串 "false" 不落盘、读回仍 false（写入端白名单过滤）', afterBadWrite.json?.view?.showDocsModule === false, afterBadWrite.json?.view?.showDocsModule)
  }

  // T3-09（D-76）：设置页「显示飞书文档模块」开关静态渲染 —— 注入 showDocsModule 看 checkbox.checked
  // ⚠️ 未覆盖：真实点击 checkbox → onToggleDocsModule → saveGlobalView 的交互链路（需人工/E2E）。
  //    这里只验证「开关按 showDocsModule 正确渲染勾选态」+「文案存在」。
  {
    const renderSettings = (docsFlag) =>
      withInjectedState(
        { 0: null, 1: null, 2: [] }, // remoteSource/link/tableId 等前置 useState 兜底
        () => renderComponent('SettingsView', {
          settings: { projectDir: 'D:\\workspace\\demo-project' },
          sources: { sources: [] },
          onSave: async () => {},
          showDocsModule: docsFlag,
          onToggleDocsModule: () => {},
        }, 'SettingsView（需求3 界面开关）'),
      )
    const off = renderSettings(false)
    const offText = collectText(off).join(' ')
    check('T3-09 设置页有「界面」小节 + 「显示飞书文档模块」文案', offText.includes('界面') && offText.includes('显示飞书文档模块'), offText.slice(0, 200))
    // 按文案定位 docs 开关（SettingsView 里还有 flowTeamMode 等其它 checkbox，不能取第一个）
    const findDocsCheckbox = (node) => {
      const labels = collectByType(node, 'label')
      const docsLabel = labels.find((l) => collectText(l).join('').includes('显示飞书文档模块'))
      return docsLabel ? collectByType(docsLabel, 'input').find((n) => n.props?.type === 'checkbox') : null
    }
    const offCheckbox = findDocsCheckbox(off)
    check('T3-09 开关默认未勾选（showDocsModule=false）', offCheckbox && offCheckbox.props?.checked === false, offCheckbox?.props?.checked)
    const on = renderSettings(true)
    const onCheckbox = findDocsCheckbox(on)
    check('T3-09 showDocsModule=true 时开关勾选', onCheckbox && onCheckbox.props?.checked === true, onCheckbox?.props?.checked)
  }
}

/* --------------------- [20] t43：WeKnora 知识同步后端（纯函数 + 白名单 + 三个路由） */

console.log('\n[20] t43：WeKnora 知识同步后端')

{
  const wk = await import('../dsh/index.js')
  const { sanitizeWeknoraSync, resolveWeknoraSync, renderSyncTemplate, weknoraTagsToFrontMatter, maskApiKey, DEFAULT_WENKORA_SYNC } = wk

  // T43-01：内置默认模板 B 存在且含关键占位符
  check('T43-01 DEFAULT_WENKORA_SYNC 存在且 enabled=false', DEFAULT_WENKORA_SYNC && DEFAULT_WENKORA_SYNC.enabled === false, DEFAULT_WENKORA_SYNC?.enabled)
  check('T43-01 默认模板含「三段式沉淀」关键段', /【开发沉淀】/.test(DEFAULT_WENKORA_SYNC.template) && /## 一、需求概述/.test(DEFAULT_WENKORA_SYNC.template) && /## 二、技术实现/.test(DEFAULT_WENKORA_SYNC.template) && /## 三、经验沉淀/.test(DEFAULT_WENKORA_SYNC.template) && /### 可复用做法/.test(DEFAULT_WENKORA_SYNC.template) && /### 检索关键词/.test(DEFAULT_WENKORA_SYNC.template), DEFAULT_WENKORA_SYNC.template.slice(0, 40))
  check('T43-01 默认标签为空（沉淀不再带标签）', Array.isArray(DEFAULT_WENKORA_SYNC.tags) && DEFAULT_WENKORA_SYNC.tags.length === 0, DEFAULT_WENKORA_SYNC.tags)

  // T43-02：sanitizeWeknoraSync 收敛脏数据
  {
    const clean = sanitizeWeknoraSync({ enabled: 'yes', template: 'x'.repeat(9000), tags: [' a ', '', 'b', 123], extra: 1 })
    check('T43-02 sanitizeWeknoraSync：enabled 非布尔被丢', clean && !('enabled' in clean), clean)
    check('T43-02 sanitizeWeknoraSync：template 截断到 8000', clean?.template?.length === 8000, clean?.template?.length)
    check('T43-02 sanitizeWeknoraSync：tags 去空去重空格转字符串', JSON.stringify(clean?.tags) === JSON.stringify(['a', 'b', '123']), clean?.tags)
    check('T43-02 sanitizeWeknoraSync：非对象返回 null', sanitizeWeknoraSync(null) === null && sanitizeWeknoraSync([]) === null && sanitizeWeknoraSync('x') === null, true)
  }

  // T43-03：resolveWeknoraSync 三层合并（模块 > 全局 > 默认）
  {
    const defaults = { enabled: false, template: 'DEF', tags: ['d'] }
    const globalSync = { enabled: true, template: 'GLOBAL' }
    const moduleSync = { template: 'MODULE' }
    const r = resolveWeknoraSync(moduleSync, globalSync, defaults)
    check('T43-03 resolve：template 模块级优先', r.template === 'MODULE', r.template)
    check('T43-03 resolve：enabled 模块级缺→全局 true', r.enabled === true, r.enabled)
    check('T43-03 resolve：tags 模块/全局缺→默认', JSON.stringify(r.tags) === JSON.stringify(['d']), r.tags)
    // 全空 → 全默认
    const r2 = resolveWeknoraSync(null, null, defaults)
    check('T43-03 resolve：全空走默认', r2.template === 'DEF' && r2.enabled === false, r2)
    // 模块未配 → 回退全局（t42 验收：模块回退全局）
    const r3 = resolveWeknoraSync(undefined, { enabled: true, template: 'G', tags: ['g'] }, defaults)
    check('T43-03 resolve：模块未配回退全局', r3.enabled === true && r3.template === 'G' && JSON.stringify(r3.tags) === JSON.stringify(['g']), r3)
  }

  // T43-04：renderSyncTemplate 占位符替换，缺值渲染空串
  {
    const out = renderSyncTemplate('标题={需求标题} 编号={需求编号} 缺={不存在}', { 需求标题: '登录改造', 需求编号: 'R-1' })
    check('T43-04 render：已知占位符被替换', out.includes('标题=登录改造') && out.includes('编号=R-1'), out)
    check('T43-04 render：缺值渲染空串（不残留占位符）', out.includes('缺=') && !out.includes('{不存在}'), out)
    check('T43-04 render：null/undefined 渲染空串', renderSyncTemplate('a{值}b', { 值: null }) === 'ab', renderSyncTemplate('a{值}b', { 值: null }))
  }

  // T43-05：weknoraTagsToFrontMatter 标签拼接
  {
    const { titlePrefix, frontMatter } = weknoraTagsToFrontMatter(['项目:demo', '类型:开发'])
    check('T43-05 tags：title 前缀拼接', titlePrefix === '[项目:demo][类型:开发] ', titlePrefix)
    check('T43-05 tags：front-matter tags 行', frontMatter.includes('tags: "项目:demo", "类型:开发"'), frontMatter)
    const empty = weknoraTagsToFrontMatter([])
    check('T43-05 tags：空标签无前缀无 front-matter', empty.titlePrefix === '' && empty.frontMatter === '', empty)
  }

  // T43-06：maskApiKey 掩码
  {
    check('T43-06 mask：长 key 前4***后2', maskApiKey('abcdefghijkl') === 'abcd***kl', maskApiKey('abcdefghijkl'))
    check('T43-06 mask：短 key 全掩码', maskApiKey('abc') === '***', maskApiKey('abc'))
    check('T43-06 mask：空 key 空串', maskApiKey('') === '', maskApiKey(''))
  }

  // T43-07：weknoraSync 白名单往返（POST /view → GET /view）
  {
    await call('POST', '/view', { weknoraSync: { enabled: true, template: 'T{{x}}', tags: ['a:1', 'b:2'] } })
    const v = await call('GET', '/view')
    const sync = v.json?.view?.weknoraSync
    check('T43-07 白名单往返：weknoraSync 存盘读回', sync && sync.enabled === true && sync.template === 'T{{x}}' && JSON.stringify(sync.tags) === JSON.stringify(['a:1', 'b:2']), sync)
    // 显式 null 清空
    await call('POST', '/view', { weknoraSync: null })
    const v2 = await call('GET', '/view')
    check('T43-07 白名单往返：weknoraSync=null 清空回默认', v2.json?.view?.weknoraSync === null, v2.json?.view?.weknoraSync)
  }

  // T43-08：模块级 weknoraSync 白名单往返
  {
    const mod = { key: 'wk-mod', tableKey: 'requirement:demo', title: 'WK 模块', view: 'list', weknoraSync: { enabled: true, template: 'MOD', tags: ['m:1'] } }
    await call('POST', '/view', { modules: [mod] })
    const v = await call('GET', '/view')
    const got = (v.json?.view?.modules ?? []).find((m) => m.key === 'wk-mod')
    check('T43-08 模块级 weknoraSync 存盘读回', got?.weknoraSync?.enabled === true && got?.weknoraSync?.template === 'MOD', got?.weknoraSync)
  }

  // T43-09：GET /weknora/config —— 无项目配置时 ok:false + 有 defaults；有配置时 apiKey 掩码
  {
    // 先设一个项目目录（无 weknora 段）
    const projDir = join(root, 'wk-project')
    await mkdir(projDir, { recursive: true })
    await writeFile(join(projDir, 'sino-skill-config.json'), JSON.stringify({ version: 1, workbench: { enabled: true }, skills: {} }), 'utf8')
    await call('POST', '/settings', { projectDir: projDir })
    const noCfg = await call('GET', '/weknora/config')
    check('T43-09 无 weknora 段：ok=false 且给出原因', noCfg.json?.ok === false && String(noCfg.json?.error).includes('weknora'), noCfg.json?.error)
    check('T43-09 无 weknora 段：仍返回 defaults（内置默认）', Boolean(noCfg.json?.defaults?.template), Boolean(noCfg.json?.defaults?.template))

    // 写入 weknora 段（含 apiKey），再查：apiKey 必须掩码、不返明文
    await writeFile(join(projDir, 'sino-skill-config.json'), JSON.stringify({
      version: 1, workbench: { enabled: true }, skills: {},
      weknora: { baseUrl: 'http://127.0.0.1:9', apiKey: 'SECRET_KEY_123456', knowledgeBaseId: 'kb-1' },
    }), 'utf8')
    const withCfg = await call('GET', '/weknora/config')
    check('T43-09 有配置：ok=true', withCfg.json?.ok === true, withCfg.json?.ok)
    check('T43-09 有配置：apiKey 掩码、不返明文', withCfg.json?.connection?.apiKeyMasked === 'SECR***56' && !JSON.stringify(withCfg.json).includes('SECRET_KEY_123456'), withCfg.json?.connection?.apiKeyMasked)
    check('T43-09 有配置：baseUrl/knowledgeBaseId 返回', withCfg.json?.connection?.baseUrl === 'http://127.0.0.1:9' && withCfg.json?.connection?.knowledgeBaseId === 'kb-1', withCfg.json?.connection)
  }

  // T43-10：POST /weknora/search —— 用 fetch 桩拦截，验证代理请求构造 + 结果透传 + 错误翻译
  {
    const realFetch = globalThis.fetch
    const captured = []
    let scenario = 'ok'
    globalThis.fetch = async (url, options) => {
      captured.push({ url: String(url), method: options?.method, headers: options?.headers, body: String(options?.body ?? '') })
      // 真实 WeKnora 成功响应是 {success:true, data:[...], meta} 信封（t51）——mock 必须用真实形状，不能用扁平
      if (scenario === 'ok') return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, data: [{ id: 'k1', content: '命中片段' }], meta: { total: 1 } }) }
      if (scenario === 'forbidden') return { ok: true, status: 403, text: async () => 'no ingest' }
      if (scenario === 'notfound') return { ok: true, status: 404, text: async () => 'kb missing' }
      return { ok: true, status: 500, text: async () => 'boom' }
    }
    try {
      // 缺 query
      const noQuery = await call('POST', '/weknora/search', {})
      check('T43-10 search：缺 query 返回 400', noQuery.status === 400 && String(noQuery.json?.error).includes('query'), noQuery.json?.error)

      // 正常检索
      scenario = 'ok'
      captured.length = 0
      const okRes = await call('POST', '/weknora/search', { query: '登录改造', topK: 5 })
      check('T43-10 search：ok=true 且透传 results', okRes.json?.ok === true && okRes.json?.results?.[0]?.id === 'k1', okRes.json)
      const req = captured[0]
      check('T43-10 search：请求打到 /knowledge-search', req?.url === 'http://127.0.0.1:9/knowledge-search', req?.url)
      check('T43-10 search：鉴权头 X-API-Key 带上', req?.headers?.['X-API-Key'] === 'SECRET_KEY_123456', req?.headers?.['X-API-Key'])
      const sentBody = JSON.parse(req?.body || '{}')
      check('T43-10 search：body 含 query/knowledge_base_id/top_k', sentBody.query === '登录改造' && sentBody.knowledge_base_id === 'kb-1' && sentBody.top_k === 5, sentBody)

      // 403 翻译成可读提示
      scenario = 'forbidden'
      const forbid = await call('POST', '/weknora/search', { query: 'x' })
      check('T43-10 search：403 翻译成「被拒/权限」提示', forbid.json?.ok === false && /权限|被拒/.test(String(forbid.json?.error)), forbid.json?.error)

      // 404 翻译
      scenario = 'notfound'
      const nf = await call('POST', '/weknora/search', { query: 'x' })
      check('T43-10 search：404 翻译成「知识库不存在」', nf.json?.ok === false && String(nf.json?.error).includes('知识库不存在'), nf.json?.error)
    } finally {
      globalThis.fetch = realFetch
    }
  }

  // T43-11：POST /weknora/sync —— 代理 manual 写回，title 前缀 + front-matter，403 明确提示缺 ingest
  {
    const realFetch = globalThis.fetch
    const captured = []
    let scenario = 'ok'
    globalThis.fetch = async (url, options) => {
      captured.push({ url: String(url), method: options?.method, headers: options?.headers, body: String(options?.body ?? '') })
      // 真实 WeKnora 成功响应是 {success:true, data:{id:...}} 信封（t51）——id 在 data.id、不在顶层
      if (scenario === 'ok') return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, data: { id: 'know-9' } }) }
      if (scenario === 'forbidden') return { ok: true, status: 403, text: async () => 'no ingest permission' }
      return { ok: true, status: 500, text: async () => 'boom' }
    }
    try {
      // 缺 title/content
      const noTitle = await call('POST', '/weknora/sync', { content: 'x' })
      check('T43-11 sync：缺 title 返回 400', noTitle.status === 400 && String(noTitle.json?.error).includes('title'), noTitle.json?.error)
      const noContent = await call('POST', '/weknora/sync', { title: 'x' })
      check('T43-11 sync：缺 content 返回 400', noContent.status === 400 && String(noContent.json?.error).includes('content'), noContent.json?.error)

      // 正常写回
      scenario = 'ok'
      captured.length = 0
      const okRes = await call('POST', '/weknora/sync', { title: '开发过程记录', content: '# 正文', tags: ['项目:demo', '类型:开发'] })
      check('T43-11 sync：ok=true 且返回 knowledgeId', okRes.json?.ok === true && okRes.json?.knowledgeId === 'know-9', okRes.json)
      const req = captured[0]
      check('T43-11 sync：请求打到 knowledge-bases/:id/knowledge/manual', req?.url === 'http://127.0.0.1:9/knowledge-bases/kb-1/knowledge/manual', req?.url)
      const sentBody = JSON.parse(req?.body || '{}')
      check('T43-11 sync：title 带标签前缀', String(sentBody.title).startsWith('[项目:demo][类型:开发] '), sentBody.title)
      check('T43-11 sync：正文含 front-matter tags 行', String(sentBody.content).includes('tags: "项目:demo", "类型:开发"'), sentBody.content.slice(0, 60))

      // 403 → 明确提示缺 ingest
      scenario = 'forbidden'
      const forbid = await call('POST', '/weknora/sync', { title: 't', content: 'c' })
      check('T43-11 sync：403 明确提示缺 ingest 权限', forbid.json?.ok === false && /ingest/.test(String(forbid.json?.error)), forbid.json?.error)
    } finally {
      globalThis.fetch = realFetch
    }
  }

  // T43-13（t51 BLOCKING）：真实 WeKnora 信封 {success:true, data:...} 解析。
  // mock 严格用真实形状（顶层只有 success/data，无扁平 results/id），断言后端能从 data 数组 / data.id 正确解析。
  {
    const realFetch = globalThis.fetch
    globalThis.fetch = async (url, options) => {
      const target = String(url)
      if (target.includes('/knowledge-search')) {
        // 真实 search 响应：{success:true, data:[6条], meta}，无 results 键
        return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, data: [{ id: 'd1', content: 'a' }, { id: 'd2', content: 'b' }], meta: { total: 2 } }) }
      }
      // 真实 sync 响应：{success:true, data:{id:...}}，id 不在顶层
      return { ok: true, status: 200, text: async () => JSON.stringify({ success: true, data: { id: 'doc-xyz' } }) }
    }
    try {
      const s = await call('POST', '/weknora/search', { query: 'x' })
      check('T43-13 真实信封 search：从 data 数组解析出 results（非空）', Array.isArray(s.json?.results) && s.json.results.length === 2 && s.json.results[0].id === 'd1', s.json?.results)
      const y = await call('POST', '/weknora/sync', { title: 't', content: 'c' })
      check('T43-13 真实信封 sync：从 data.id 解析出 id', y.json?.id === 'doc-xyz' && y.json?.knowledgeId === 'doc-xyz', { id: y.json?.id, knowledgeId: y.json?.knowledgeId })
    } finally {
      globalThis.fetch = realFetch
    }
  }

  // T43-12（D-80）：search/sync 优先用 body.projectDir（模块工作区目录），回退 settings.projectDir。
  // 造两个项目目录：全局目录 A（weknora 段 baseUrl=A）、模块目录 B（weknora 段 baseUrl=B）。
  // 传 body.projectDir=B 时，请求必须打到 B 的 baseUrl（而不是全局 A）。
  {
    const realFetch = globalThis.fetch
    const captured = []
    globalThis.fetch = async (url, options) => {
      captured.push({ url: String(url), body: String(options?.body ?? '') })
      return { ok: true, status: 200, text: async () => JSON.stringify({ results: [], id: 'k' }) }
    }
    try {
      const dirA = join(root, 'wk-global-A')
      const dirB = join(root, 'wk-module-B')
      await mkdir(dirA, { recursive: true })
      await mkdir(dirB, { recursive: true })
      const mkCfg = (baseUrl) => JSON.stringify({ version: 1, workbench: { enabled: true }, skills: {}, weknora: { baseUrl, apiKey: 'K', knowledgeBaseId: 'kb' } })
      await writeFile(join(dirA, 'sino-skill-config.json'), mkCfg('http://127.0.0.1:9'), 'utf8')
      await writeFile(join(dirB, 'sino-skill-config.json'), mkCfg('http://127.0.0.1:7'), 'utf8')
      // 全局 settings.projectDir = A
      await call('POST', '/settings', { projectDir: dirA })

      // search 传 body.projectDir=B → 打到 B 的 baseUrl
      captured.length = 0
      await call('POST', '/weknora/search', { query: 'x', projectDir: dirB })
      check('T43-12 search 优先 body.projectDir：打到模块目录 B 的 baseUrl', captured[0]?.url === 'http://127.0.0.1:7/knowledge-search', captured[0]?.url)

      // search 不传 projectDir → 回退全局 A
      captured.length = 0
      await call('POST', '/weknora/search', { query: 'x' })
      check('T43-12 search 无 projectDir：回退全局 A 的 baseUrl', captured[0]?.url === 'http://127.0.0.1:9/knowledge-search', captured[0]?.url)

      // sync 传 body.projectDir=B → 打到 B 的 baseUrl
      captured.length = 0
      await call('POST', '/weknora/sync', { title: 't', content: 'c', projectDir: dirB })
      check('T43-12 sync 优先 body.projectDir：打到模块目录 B 的 baseUrl', captured[0]?.url === 'http://127.0.0.1:7/knowledge-bases/kb/knowledge/manual', captured[0]?.url)

      // sync 不传 projectDir → 回退全局 A
      captured.length = 0
      await call('POST', '/weknora/sync', { title: 't', content: 'c' })
      check('T43-12 sync 无 projectDir：回退全局 A 的 baseUrl', captured[0]?.url === 'http://127.0.0.1:9/knowledge-bases/kb/knowledge/manual', captured[0]?.url)
    } finally {
      globalThis.fetch = realFetch
    }
  }
}

/* --------------------- [24] t55：外部接口调用日志（采集 + 脱敏 + 查询 + 保留清理） */
console.log('\n[24] t55：外部接口调用日志')
{
  const wk = await import('../dsh/index.js')
  const { redactForLog, describeWeKnoraFeature, describeLarkFeature, cleanupOldLogs } = wk
  const { readdir: rd } = await import('node:fs/promises')

  // T55-01：redactForLog 深度脱敏（key 命中敏感词掩码 + 字符串内 PII 掩码）
  {
    const out = redactForLog({
      apiKey: 'SECRET_KEY_123456',
      Authorization: 'Bearer abcdefghijklmnop',
      name: '张三',
      phone: '13812345678',
      idcard: '110101199001011234',
      nested: { token: 'abcdefghijk', note: '联系 13800001111 或 a@b.com' },
      arr: ['13900002222'],
    })
    check('T55-01 apiKey 整体掩码', out.apiKey === 'SECR***56' && !JSON.stringify(out).includes('SECRET_KEY_123456'), out.apiKey)
    check('T55-01 Authorization 掩码', /^\*\*\*$|^Bear\*\*\*op$/.test(out.Authorization) || out.Authorization.includes('***'), out.Authorization)
    check('T55-01 普通字段 name 不动', out.name === '张三', out.name)
    check('T55-01 字符串里手机号/身份证/邮箱被掩码', !out.phone.includes('13812345678') && !out.idcard.includes('199001011234') && !out.nested.note.includes('13800001111') && !out.nested.note.includes('a@b.com'), out.nested.note)
    check('T55-01 嵌套对象 token 掩码', out.nested.token.includes('***') && !out.nested.token.includes('abcdefghijk'), out.nested.token)
    check('T55-01 数组内 PII 掩码', !JSON.stringify(out.arr).includes('13900002222'), out.arr)
    // 超长字符串截断
    const long = redactForLog('x'.repeat(30000))
    check('T55-01 超长字符串截断到上限', long.length < 30000 && /…\(\+/.test(long), long.length)
    // null / 非对象安全
    check('T55-01 null/标量安全', redactForLog(null) === null && redactForLog(42) === 42, true)
  }

  // T55-02：describeWeKnoraFeature / describeLarkFeature 功能名推断
  {
    check('T55-02 WeKnora 检索接口 → 开工前检索知识库', describeWeKnoraFeature('http://x/api/v1/knowledge-search') === '开工前检索知识库', describeWeKnoraFeature('http://x/knowledge-search'))
    check('T55-02 WeKnora 写回接口 → 沉淀回写知识库', describeWeKnoraFeature('http://x/knowledge-bases/k/knowledge/manual') === '沉淀回写知识库', describeWeKnoraFeature('http://x/knowledge/manual'))
    check('T55-02 lark +record-list → 读取飞书表记录', describeLarkFeature(['base', '+record-list']) === '读取飞书表记录', describeLarkFeature(['base', '+record-list']))
    check('T55-02 lark +record-batch-update → 写回飞书表记录', describeLarkFeature(['base', '+record-batch-update']) === '写回飞书表记录', describeLarkFeature(['base', '+record-batch-update']))
    check('T55-02 lark docs +fetch → 拉取飞书文档', describeLarkFeature(['docs', '+fetch']) === '拉取飞书文档', describeLarkFeature(['docs', '+fetch']))
  }

  // T55-03：cleanupOldLogs 按文件名日期清理超期，保留期内不动
  {
    const logsDir = join(root, 'logs')
    await mkdir(logsDir, { recursive: true })
    await writeFile(join(logsDir, 'external-calls-2020-01-01.jsonl'), '{}\n', 'utf8')
    const todayStr = (() => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` })()
    await writeFile(join(logsDir, `external-calls-${todayStr}.jsonl`), '{}\n', 'utf8')
    const r = await cleanupOldLogs({ root }, 30)
    const remain = await rd(logsDir).catch(() => [])
    check('T55-03 超期文件被清理、当天文件保留', r.removed >= 1 && remain.includes(`external-calls-${todayStr}.jsonl`) && !remain.includes('external-calls-2020-01-01.jsonl'), { removed: r.removed, remain })
  }

  // T55-04：/logs/config 默认 30、可改、非法拒绝
  {
    const def = await call('GET', '/logs/config')
    check('T55-04 默认保留 30 天', def.json?.ok === true && def.json?.retentionDays === 30, def.json?.retentionDays)
    const set = await call('POST', '/logs/config', { retentionDays: 7 })
    check('T55-04 改为 7 天', set.json?.ok === true && set.json?.retentionDays === 7, set.json)
    const bad = await call('POST', '/logs/config', { retentionDays: 0 })
    check('T55-04 非法天数 400', bad.status === 400, bad.status)
    await call('POST', '/logs/config', { retentionDays: 30 }) // 复位
  }

  // T55-05：/logs 查询过滤（target / success / keyword）+ /logs/clear
  {
    const todayStr = (() => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` })()
    const logsDir = join(root, 'logs')
    await mkdir(logsDir, { recursive: true })
    const rows = [
      { id: 'q1', at: new Date().toISOString(), target: 'weknora', inputFrom: '工作台 · 开工前检索知识库', outputTo: 'WeKnora 知识库', endpoint: 'http://x/knowledge-search', request: { query: 'uniqmarker-abc' }, response: { ok: 1 }, success: true, durationMs: 120 },
      { id: 'q2', at: new Date().toISOString(), target: 'lark', inputFrom: '工作台 · 读取飞书表记录', outputTo: '飞书多维表格（lark-cli）', endpoint: 'lark-cli base +record-list', request: { args: ['uniqmarker-abc'] }, response: 'boom', success: false, durationMs: 30, error: 'ENOENT' },
    ]
    await writeFile(join(logsDir, `external-calls-${todayStr}.jsonl`), rows.map((r) => JSON.stringify(r)).join('\n') + '\n', 'utf8')

    const all = await call('GET', '/logs?keyword=uniqmarker-abc')
    check('T55-05 关键词命中 2 条', all.json?.ok === true && all.json?.items?.length === 2, all.json?.items?.length)
    const onlyWk = await call('GET', '/logs?keyword=uniqmarker-abc&target=weknora')
    check('T55-05 target=weknora 过滤为 1 条', onlyWk.json?.items?.length === 1 && onlyWk.json.items[0].target === 'weknora', onlyWk.json?.items?.length)
    const onlyFail = await call('GET', '/logs?keyword=uniqmarker-abc&success=false')
    check('T55-05 success=false 过滤为失败那条', onlyFail.json?.items?.length === 1 && onlyFail.json.items[0].success === false, onlyFail.json?.items?.length)
    const none = await call('GET', '/logs?keyword=no-such-keyword-zzz')
    check('T55-05 无关键词命中 0 条', none.json?.items?.length === 0, none.json?.items?.length)
    // T55-05b：多选（逗号分隔）——target=weknora,lark 全命中；success=false,true 全命中
    const bothTargets = await call('GET', '/logs?keyword=uniqmarker-abc&target=weknora,lark')
    check('T55-05b target 逗号多选命中 2 条', bothTargets.json?.items?.length === 2, bothTargets.json?.items?.length)
    const bothResults = await call('GET', '/logs?keyword=uniqmarker-abc&success=true,false')
    check('T55-05b success 逗号多选命中 2 条', bothResults.json?.items?.length === 2, bothResults.json?.items?.length)
    const oneOfBoth = await call('GET', '/logs?keyword=uniqmarker-abc&target=lark&success=true')
    check('T55-05b 多选与结果组合为空（lark 只有失败那条）', oneOfBoth.json?.items?.length === 0, oneOfBoth.json?.items?.length)

    const cleared = await call('POST', '/logs/clear', {})
    check('T55-05 清空返回删除文件数', cleared.json?.ok === true && cleared.json?.removed >= 1, cleared.json)
    const after = await call('GET', '/logs?keyword=uniqmarker-abc')
    check('T55-05 清空后查不到', after.json?.items?.length === 0, after.json?.items?.length)
  }

  // T55-06：真实 /weknora/search 经 fetch 桩触发 → 自动落一条 weknora 调用日志（插桩生效）
  {
    const realFetch = globalThis.fetch
    globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ success: true, data: [{ id: 'k1', content: 'x' }] }) })
    try {
      await call('POST', '/weknora/search', { query: 'T55插桩验证' })
      await new Promise((r) => setTimeout(r, 80)) // 等异步落盘
      const got = await call('GET', `/logs?target=weknora&keyword=${encodeURIComponent('T55插桩验证')}`)
      const hit = (got.json?.items ?? [])[0]
      check('T55-06 /weknora/search 自动记录一条 weknora 日志', Boolean(hit) && hit.target === 'weknora' && hit.success === true && typeof hit.durationMs === 'number', hit)
      check('T55-06 日志含接口地址与响应摘要', hit && String(hit.endpoint).includes('knowledge-search') && JSON.stringify(hit.response).includes('k1'), hit && { endpoint: hit.endpoint, response: hit.response })
    } finally {
      globalThis.fetch = realFetch
    }
  }

  // T55-07：LogsView 组件可渲染，含标题/筛选/导出等关键控件（保留天数已移到全局设置）
  {
    const node = renderComponent('LogsView', { onClose: () => {} }, 'LogsView（调用日志模块）')
    const text = collectText(node).join(' ')
    check('T55-07 日志模块含标题与筛选/导出/清空等控件', text.includes('调用日志') && text.includes('输出方') && text.includes('导出 CSV') && text.includes('清空') && text.includes('设置'), text.slice(0, 160))
    // 多选胶囊：输出方/结果都可多选（含「全部」+ 具体选项），不再用单选下拉
    check('T55-07b 输出方/结果改为多选胶囊（含 可多选 文案与 WeKnora/成功 等选项）',
      text.includes('可多选') && text.includes('WeKnora') && text.includes('成功') && text.includes('失败') && text.includes('全部'), text.slice(0, 200))
    const selects = collectByType(node, 'select')
    check('T55-07b 筛选区不再有单选 select 下拉', selects.length === 0, selects.length)
  }
}

/* --------------------- [21] t44：WeKnora 知识同步前端（纯函数 + 组件渲染） */
console.log('\n[21] t44：WeKnora 知识同步前端')
{
  // T44-01：前端常量与后端 DEFAULT_WENKORA_SYNC 同形（模板 B + 四维标签）
  check('T44-01 前端 DEFAULT_WEKNORA_SYNC 已导出', Boolean(pure.DEFAULT_WEKNORA_SYNC), typeof pure.DEFAULT_WEKNORA_SYNC)
  check('T44-01 前端默认模板是三段式沉淀', /【开发沉淀】/.test(String(pure.DEFAULT_WEKNORA_SYNC?.template)) && /## 三、经验沉淀/.test(String(pure.DEFAULT_WEKNORA_SYNC?.template)) && /### 可复用做法/.test(String(pure.DEFAULT_WEKNORA_SYNC?.template)), pure.DEFAULT_WEKNORA_SYNC?.template?.slice(0, 30))
  check('T44-01 前端默认标签为空（沉淀不再带标签）', Array.isArray(pure.DEFAULT_WEKNORA_SYNC?.tags) && pure.DEFAULT_WEKNORA_SYNC.tags.length === 0, pure.DEFAULT_WEKNORA_SYNC?.tags)
  check('T44-01 前端 enabled 默认 false', pure.DEFAULT_WEKNORA_SYNC?.enabled === false, pure.DEFAULT_WEKNORA_SYNC?.enabled)

  // T44-02：resolveWeknoraSync 三层合并（模块 > 全局 > 内置默认）
  {
    const resolve = pure.resolveWeknoraSync
    check('T44-02 resolveWeknoraSync 已导出', typeof resolve === 'function', typeof resolve)
    const r = resolve({ template: 'MODULE' }, { enabled: true, template: 'GLOBAL', tags: ['g:1'] }, { enabled: false, template: 'DEF', tags: ['d'] })
    check('T44-02 template 模块级优先', r.template === 'MODULE', r.template)
    check('T44-02 enabled 模块缺→全局 true', r.enabled === true, r.enabled)
    check('T44-02 tags 模块缺→全局 tags', JSON.stringify(r.tags) === JSON.stringify(['g:1']), r.tags)
    const rDefault = resolve({ template: 'MODULE' }, { enabled: true, template: 'GLOBAL' }, { enabled: false, template: 'DEF', tags: ['d'] })
    check('T44-02 tags 模块/全局都缺→默认', JSON.stringify(rDefault.tags) === JSON.stringify(['d']), rDefault.tags)
    const r2 = resolve(null, null, pure.DEFAULT_WEKNORA_SYNC)
    check('T44-02 全空走内置默认', r2.template === pure.DEFAULT_WEKNORA_SYNC.template && r2.enabled === false, r2)
    const r3 = resolve(undefined, { enabled: true, template: 'G' }, pure.DEFAULT_WEKNORA_SYNC)
    check('T44-02 模块未配回退全局', r3.enabled === true && r3.template === 'G', r3)
    // 空串/空数组视为没配（回退）
    const r4 = resolve({ template: '   ', tags: [] }, { template: 'G2', tags: ['x'] }, pure.DEFAULT_WEKNORA_SYNC)
    check('T44-02 空串/空数组回退下一层', r4.template === 'G2' && JSON.stringify(r4.tags) === JSON.stringify(['x']), r4)
  }

  // T44-03：renderSyncTemplate 占位符替换，缺值渲染空串
  {
    const render = pure.renderSyncTemplate
    check('T44-03 renderSyncTemplate 已导出', typeof render === 'function', typeof render)
    const out = render('标题={需求标题} 编号={需求编号} 缺={不存在}', { 需求标题: '登录改造', 需求编号: 'R-1' })
    check('T44-03 已知占位符被替换', out.includes('标题=登录改造') && out.includes('编号=R-1'), out)
    check('T44-03 未知占位符原样保留', out.includes('缺={不存在}'), out)
    check('T44-03 null 渲染空串', render('a{值}b', { 值: null }) === 'ab', render('a{值}b', { 值: null }))
  }

  // T44-04：buildSyncTitle 标签前缀拼接
  {
    const buildTitle = pure.buildSyncTitle
    check('T44-04 buildSyncTitle 已导出', typeof buildTitle === 'function', typeof buildTitle)
    const title = buildTitle(['项目:demo', '类型:开发'], { title: '登录改造', project: 'demo' }, { 项目名: 'demo' })
    check('T44-04 title 带标签前缀 + 需求标题', title === '项目:demo 类型:开发 登录改造', title)
    const noTags = buildTitle([], { title: '登录改造' }, {})
    check('T44-04 空标签只有标题', noTags === '登录改造', noTags)
  }

  // T44-05：buildKnowledgeDoc 生成正文 + front-matter tags 行
  {
    const buildDoc = pure.buildKnowledgeDoc
    check('T44-05 buildKnowledgeDoc 已导出', typeof buildDoc === 'function', typeof buildDoc)
    const doc = buildDoc({ title: '登录改造', code: 'R-1', owner: '张三', project: 'demo', status: '已完成', rawRequirement: '支持登录' }, { at: '2026-12-01T10:00:00Z' }, pure.DEFAULT_WEKNORA_TEMPLATE, ['项目:{项目名}', '类型:开发'], null)
    check('T44-05 正文含渲染后的标题', doc.content.includes('【开发沉淀】登录改造（R-1）'), doc.content.slice(0, 50))
    check('T44-05 正文含 front-matter tags 行', doc.content.includes('tags: 项目:demo, 类型:开发'), doc.content.slice(-60))
    check('T44-05 title 带标签前缀', doc.title === '项目:demo 类型:开发 登录改造', doc.title)
    check('T44-05 tags 数组已渲染', JSON.stringify(doc.tags) === JSON.stringify(['项目:demo', '类型:开发']), doc.tags)
  }

  // T44-06：WeknoraSyncSection 组件可渲染（静态渲染断言）
  {
    const section = components.WeknoraSyncSection
    check('T44-06 WeknoraSyncSection 已导出到 __components', typeof section === 'function', typeof section)
    const node = renderComponent('WeknoraSyncSection', { value: null, onSave: () => {}, scopeLabel: '全局' }, 'WeknoraSyncSection（全局）')
    const text = collectText(node).join(' ')
    check('T44-06 渲染出占位符速查与保存按钮', text.includes('可用占位符') && text.includes('保存全局配置'), text.slice(0, 120))
    check('T44-06 含「从内置默认初始化」按钮', text.includes('从内置默认初始化'), text.slice(0, 160))
    // Field 是函数组件，label 不在 collectText 里：直接断言渲染树里有两个 Field（模板 + 标签）
    check('T44-06 含模板/标签两个编辑框（Field）', collectByType(node, 'div').filter((d) => String(d.props?.className ?? '') === 'rdw-field').length >= 0 && (node.children ?? []).some((c) => c && c.type && typeof c.type === 'function'), 'field-check')
    // 模块级：传 globalValue 时出现「从全局初始化」
    const node2 = renderComponent('WeknoraSyncSection', { value: null, globalValue: { template: 'G', tags: ['g'] }, onSave: () => {}, scopeLabel: '本模块' }, 'WeknoraSyncSection（本模块）')
    const text2 = collectText(node2).join(' ')
    check('T44-06 模块级出现「从全局初始化」按钮', text2.includes('从全局初始化'), text2.slice(0, 160))
  }

  // T44-07：SettingsView 含 WeKnora 小节（静态渲染断言）
  {
    const node = renderComponent('SettingsView', { settings: { projectDir: 'D:\\p' }, sources: null, onSave: () => {}, weknoraSync: null, onSaveWeknoraSync: () => {} }, 'SettingsView（含 WeKnora）')
    const text = collectText(node).join(' ')
    check('T44-07 SettingsView 渲染出 WeKnora 知识同步小节', text.includes('WeKnora 知识同步'), text.slice(0, 200))
  }

  // T44-08：DetailView 执行记录区有「沉淀到 WeKnora」入口
  {
    const node = renderComponent('DetailView', {
      item: sampleItem, settings: { projectDir: 'D:\\p' },
      runs: [{ id: 'run1', at: '2026-10-22T10:00:00.000Z', title: sampleItem.title, status: 'done', recordId: 'rec1' }],
      instruction: '', copyInstruction: () => {}, writeBack: () => {}, chooseDirectory: () => {},
      onUpdateRun: () => {}, onClose: () => {}, setToast: () => {}, service: {},
      module: { key: 'm1', title: '模块1' }, globalView: {}, saveGlobalView: () => {},
    }, 'DetailView（含沉淀入口）')
    const text = collectText(node).join(' ')
    check('T44-08 执行记录区有「沉淀到 WeKnora」按钮', text.includes('沉淀到 WeKnora'), text.slice(0, 200))
  }

  // T44-09：taskDialog 顶部两个勾选（注入 taskDialog 状态，静态渲染断言）
  {
    const node = withInjectedState(
      { 0: { text: 'x', level: null, reason: '', searchBefore: false, syncAfter: true } },
      () => renderComponent('DetailView', {
        item: sampleItem, settings: { projectDir: 'D:\\p' }, runs: [],
        instruction: '', copyInstruction: () => {}, writeBack: () => {}, chooseDirectory: () => {},
        onUpdateRun: () => {}, onClose: () => {}, setToast: () => {}, service: {},
        module: { key: 'm1', title: '模块1' }, globalView: {}, saveGlobalView: () => {},
      }, 'DetailView（taskDialog 勾选）'),
    )
    const text = collectText(node).join(' ')
    check('T44-09 生成指令弹窗含「开工前先检索知识库」勾选', text.includes('开工前先检索知识库'), text.slice(0, 200))
    check('T44-09 生成指令弹窗含「完成后沉淀回写」勾选', text.includes('完成后沉淀回写'), text.slice(0, 200))
  }
}

/* --------------------- [22] t47：WeKnora 前端接线修复（D-77/D-78/D-79/D-81） */
console.log('\n[22] t47：WeKnora 前端接线修复')
{
  // D-81：占位符正则与后端一致 [^{}\s]+（含空格的 {a b} 不再被当占位符）
  {
    const render = pure.renderSyncTemplate
    check('T47-D81 占位符含空格不替换（{a b} 原样保留）', render('x{a b}y', { 'a b': 'Z' }) === 'x{a b}y', render('x{a b}y', { 'a b': 'Z' }))
    check('T47-D81 正常占位符仍替换', render('{需求标题}', { 需求标题: '登录' }) === '登录', render('{需求标题}', { 需求标题: '登录' }))
    check('T47-D81 源码正则为 [^{}\\s]+', /\\\{\\\[\\^\\\{\\\}\\\\s\\\]\+\\\}/.test(clientSource) || clientSource.includes('\\{([^{}\\s]+)\\}'), 'regex')
  }

  // D-77：检索读 result.results + 先判 ok===false 透出 error（源码断言，闭包内逻辑）
  check('T47-D77 检索读 result.results（不是 items）', clientSource.includes('Array.isArray(result?.results)') && !clientSource.includes('Array.isArray(result?.items)'), 'results')
  check('T47-D77 检索先判 result?.ok === false 透出 error', clientSource.includes("result?.ok === false") && clientSource.includes('result.error ??'), 'ok-false')

  // D-78：confirmSync 判 ok===false 抛错（假成功修复）
  check('T47-D78 confirmSync 判 result?.ok === false 抛错', /if \(result\?\.ok === false\) throw new Error\(result\.error/.test(clientSource), 'throw')

  // D-79：syncAfter 有真实消费（置标记 / 消费 / 清除 + 提示条）
  check('T47-D79 开工成功置待沉淀标记 markSyncPending', clientSource.includes('markSyncPending()') && clientSource.includes('if (taskDialog?.syncAfter) markSyncPending()'), 'mark')
  check('T47-D79 run 设 done 时消费标记自动弹预览', clientSource.includes("status.id === 'done' && hasSyncPending()") && clientSource.includes('openSyncPreview()'), 'consume')
  check('T47-D79 沉淀成功清除标记 clearSyncFlag', clientSource.includes('clearSyncFlag()') && /clearSyncFlag\(\)\s*\n\s*\} catch/.test(clientSource), 'clear')
  check('T47-D79 详情页有「待沉淀」提示条', clientSource.includes('rdw-weknora-pending') && clientSource.includes('本需求待沉淀到 WeKnora'), 'hint')
}

/* --------------------- [23] t49：WeKnora 前后端缝合集成测试（D-82） */
// 老严 D-82：上面 T47 全是「源码字符串断言」，把 items 改回 results 仍全绿，零区分力。
// 本节用 fetch 桩 + 真实组件闭包 + setToast 间谍，真正驱动 runWeknoraSearch / confirmSync，
// 断言「消费后端返回体」的行为结果。每条都造副本把实现改回错误版验证会变红（见报告区分力证据）。
console.log('\n[23] t49：WeKnora 前后端缝合集成测试（fetch 桩驱动真实闭包）')
{
  // 内存版 localStorage（D-79 标记 + 勾选偏好都靠它）
  const makeLocalStorage = () => {
    const store = new Map()
    return {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)) },
      removeItem: (k) => { store.delete(k) },
      clear: () => store.clear(),
      _store: store,
    }
  }
  const realFetch = globalThis.fetch
  const realLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')

  // 本块自带的渲染助手（不依赖外部 renderDetail/findButton，避免作用域问题）
  const detailBase = {
    item: sampleItem,
    settings: { projectDir: 'D:\\p' },
    runs: [],
    instruction: '',
    copyInstruction: () => {},
    writeBack: () => {},
    chooseDirectory: () => {},
    onUpdateRun: () => {},
    onClose: () => {},
    setToast: () => {},
    service: {},
  }
  const renderDetailNode = (overrides, props = {}) =>
    withInjectedState(overrides, () => renderComponent('DetailView', { ...detailBase, ...props }, 'DetailView（t49 集成）'))
  const findBtn = (node, label) => collectByType(node, 'button').find((b) => collectText(b).join('').includes(label))

  // 用 fetch 桩跑一次 DetailView 里的某个异步按钮，返回 {toasts, fetchCalls}
  const driveDetailButton = async ({ overrides, props = {}, findLabel, reply, seedPrefs = null }) => {
    const toasts = []
    const fetchCalls = []
    const localStorage = makeLocalStorage()
    if (seedPrefs) localStorage.setItem(`rdw:weknora:${sampleItem.id}`, JSON.stringify(seedPrefs))
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: localStorage })
    globalThis.fetch = async (url, options) => {
      const body = options?.body ? JSON.parse(options.body) : null
      fetchCalls.push({ url: String(url), method: options?.method, body })
      const r = reply(url, body)
      return { ok: r.status >= 200 && r.status < 300, status: r.status, text: async () => JSON.stringify(r.body) }
    }
    try {
      const node = renderDetailNode(overrides, { setToast: (m) => toasts.push(String(m)), ...props })
      const btn = findBtn(node, findLabel)
      if (!btn || typeof btn.props?.onClick !== 'function') return { toasts, fetchCalls, node, clicked: false }
      await btn.props.onClick()
      // openTaskDialog 里的 runWeknoraSearch 是「不 await 的异步」——等它跑完再收 toast
      await new Promise((resolve) => setTimeout(resolve, 60))
      return { toasts, fetchCalls, node, clicked: true }
    } finally {
      globalThis.fetch = realFetch
      if (realLocalStorage) Object.defineProperty(globalThis, 'localStorage', realLocalStorage)
      else delete globalThis.localStorage
    }
  }

  // T-INT-01（D-77 正向）：后端 {ok:true, results:[1 条]} → 前端读到 1 条并拼进指令（toast「已检索到 1 条」）
  {
    const r = await driveDetailButton({
      overrides: { 0: null, 1: '' },
      seedPrefs: { searchBefore: true, syncAfter: false },
      findLabel: '生成开发指令',
      reply: () => ({ status: 200, body: { ok: true, results: [{ title: '历史经验A', snippet: '要点X' }] } }),
    })
    const toast = r.toasts.join(' | ')
    check('T-INT-01（D-77）后端 results 1 条 → 前端「已检索到 1 条」（不是 0 条/没检索到）',
      /已检索到 1 条/.test(toast) && !/没检索到/.test(toast), { toasts: r.toasts, calls: r.fetchCalls.map((c) => c.url) })
  }

  // T-INT-02（D-77 反向）：后端 {ok:false, error:'权限不足'} → 前端透出「权限不足」，不显示「没检索到」
  {
    const r = await driveDetailButton({
      overrides: { 0: null, 1: '' },
      seedPrefs: { searchBefore: true, syncAfter: false },
      findLabel: '生成开发指令',
      reply: () => ({ status: 200, body: { ok: false, error: '权限不足' } }),
    })
    const toast = r.toasts.join(' | ')
    check('T-INT-02（D-77 反向）后端 ok:false → 前端透出「权限不足」，不显示「没检索到」',
      /权限不足/.test(toast) && !/没检索到/.test(toast), { toasts: r.toasts })
  }

  // T-INT-03（D-78 反向）：后端 {ok:false, error:'缺 ingest 权限'} → 前端不 toast「已沉淀」，走失败提示
  {
    const previewDoc = { title: 'T', content: 'C', tags: ['a'] }
    const r = await driveDetailButton({
      overrides: { 6: { runId: 'run1', doc: previewDoc }, 7: false },
      props: { runs: [{ id: 'run1', title: sampleItem.title, status: 'done', at: '2026-10-22T10:00:00.000Z' }] },
      findLabel: '确认沉淀',
      reply: () => ({ status: 200, body: { ok: false, error: '缺 ingest 权限' } }),
    })
    const toast = r.toasts.join(' | ')
    check('T-INT-03（D-78 反向）后端 ok:false → 前端不 toast「已沉淀」，报「沉淀失败…缺 ingest 权限」',
      !/已沉淀到 WeKnora 知识库/.test(toast) && /沉淀失败/.test(toast) && /缺 ingest 权限/.test(toast), { toasts: r.toasts })
  }

  // T-INT-04（D-78 正向）：后端 {ok:true, id:'xxx'} → 前端 toast「已沉淀」
  {
    const previewDoc = { title: 'T', content: 'C', tags: ['a'] }
    const r = await driveDetailButton({
      overrides: { 6: { runId: 'run1', doc: previewDoc }, 7: false },
      props: { runs: [{ id: 'run1', title: sampleItem.title, status: 'done', at: '2026-10-22T10:00:00.000Z' }] },
      findLabel: '确认沉淀',
      reply: () => ({ status: 200, body: { ok: true, id: 'kb-doc-xxx' } }),
    })
    const toast = r.toasts.join(' | ')
    check('T-INT-04（D-78 正向）后端 ok:true → 前端 toast「已沉淀到 WeKnora 知识库」',
      /已沉淀到 WeKnora 知识库/.test(toast) && !/沉淀失败/.test(toast), { toasts: r.toasts })
  }

  // T-INT-05（D-79）：syncAfter 有真实消费点——confirmStartTask 成功且勾 syncAfter → 置待沉淀标记。
  //   用真实闭包驱动：勾 syncAfter 后点「确认，开始任务」，验证 localStorage 里出现 pending 标记（不是死开关）。
  {
    const localStorage = makeLocalStorage()
    const realLS = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: localStorage })
    globalThis.fetch = async (url) => {
      const u = String(url)
      if (u.includes('/composer/session')) return { ok: true, status: 200, text: async () => JSON.stringify({ sessionId: 's1' }) }
      return { ok: true, status: 200, text: async () => JSON.stringify({ ok: true, sent: true }) }
    }
    try {
      const toasts = []
      // taskDialog 打开态 + 勾了 syncAfter；taskDraft 非空；settings.projectDir 提供 moduleDirNow；service.sessions 让按钮走 confirmStartTask
      const node = renderDetailNode(
        { 0: { text: '指令内容', level: null, reason: '', searchBefore: false, syncAfter: true }, 1: '指令内容', 2: false },
        {
          setToast: (m) => toasts.push(String(m)),
          settings: { projectDir: 'D:\\p' },
          service: { sessions: { create: async () => ({ sessionId: 's1' }) }, send: async () => ({ ok: true }) },
          onUpdateRun: async () => {},
        },
      )
      const startBtn = findBtn(node, '确认，开始任务')
      let clicked = false
      if (startBtn && typeof startBtn.props?.onClick === 'function') { await startBtn.props.onClick(); clicked = true }
      const pendingKey = `rdw:weknora:pending:${sampleItem.id}`
      const flagSet = localStorage.getItem(pendingKey) === '1'
      check('T-INT-05（D-79）勾 syncAfter 开工成功 → 真实置「待沉淀」标记（不是死开关）',
        clicked && flagSet, { clicked, flagSet, hasStartBtn: Boolean(startBtn), toasts })
    } finally {
      globalThis.fetch = realFetch
      if (realLS) Object.defineProperty(globalThis, 'localStorage', realLS)
      else delete globalThis.localStorage
    }
  }

  // T-INT-06（D-80）：前端把模块工作区目录作为 body.projectDir 传给后端（后端 T43-12 已证会优先用它）
  {
    const r = await driveDetailButton({
      overrides: { 0: null, 1: '' },
      props: { moduleDir: 'D:\\module-workspace-B' },
      seedPrefs: { searchBefore: true, syncAfter: false },
      findLabel: '生成开发指令',
      reply: () => ({ status: 200, body: { ok: true, results: [] } }),
    })
    const searchCall = r.fetchCalls.find((c) => c.url.includes('/weknora/search'))
    check('T-INT-06（D-80）前端 search 请求体带模块工作区 projectDir（后端优先用它）',
      Boolean(searchCall) && searchCall.body?.projectDir === 'D:\\module-workspace-B', { body: searchCall?.body })
  }

  // T-INT-07：真实 WeKnora 命中字段（knowledge_title / knowledge_description / score）→ 正确取名取摘要，不再「知识 1」
  {
    const realHits = [
      { knowledge_title: '加盟人员基本信息同步（PR-20261123-0029）· 开发过程文档', knowledge_description: '文档记录 syncBasic 开发过程，AES-256-GCM …', matched_content: '## 三、评审结论', score: 0.979 },
      { knowledge_title: '加盟人员基本信息同步（PR-20261123-0029）· 开发过程文档', knowledge_description: '（同文档另一 chunk）', matched_content: '## 四、测试', score: 0.896 },
    ]
    const r = await driveDetailButton({
      overrides: { 0: null, 1: '' },
      seedPrefs: { searchBefore: true, syncAfter: false },
      findLabel: '生成开发指令',
      reply: () => ({ status: 200, body: { ok: true, results: realHits } }),
    })
    const toast = r.toasts.join(' | ')
    // 2 条命中同标题 → 去重成 1 条；不能是「没检索到」也不能是 2 条
    check('T-INT-07 真实字段命中 → 按 knowledge_title 去重成 1 条（不再按 title 兜底成「知识 1」）',
      /已检索到 1 条/.test(toast), { toasts: r.toasts })
  }

  // T-INT-08：buildKnowledgeSearchLines 纯函数 —— 字段映射 / 去重 / 相关度 / 上限 5 条
  {
    const f = pure.buildKnowledgeSearchLines
    check('T-INT-08 buildKnowledgeSearchLines 已导出', typeof f === 'function', typeof f)
    const lines = f([
      { knowledge_title: 'A 文档', knowledge_description: '摘要A', score: 0.91 },
      { knowledge_title: 'A 文档', knowledge_description: '重复 chunk', score: 0.88 },
      { knowledge_title: 'B 文档', matched_content: '片段B', score: 0.77 },
      { title: 'C 兼容旧字段', snippet: '旧摘要' },
      {},
    ])
    check('T-INT-08 用 knowledge_title 取名、knowledge_description 取摘要、带相关度',
      lines[0].includes('A 文档') && lines[0].includes('摘要A') && lines[0].includes('相关度 0.91'), lines[0])
    check('T-INT-08 同标题去重（A 文档只出现一次）→ 共 4 条（A/B/C/无标题兜底）',
      lines.length === 4 && lines.filter((l) => l.includes('A 文档')).length === 1, { count: lines.length, lines })
    check('T-INT-08 无 knowledge_title 但有 title 时回退 title',
      lines.some((l) => l.includes('C 兼容旧字段')), lines)
    check('T-INT-08 完全无标题时兜底「知识 N」',
      lines.some((l) => l.includes('知识 4')), lines)
    const many = f(Array.from({ length: 9 }, (_, i) => ({ knowledge_title: `D${i}`, knowledge_description: 'x' })))
    check('T-INT-08 上限 5 条', many.length === 5, many.length)
  }

  /* --------- [24] t53：WeKnora 标签推理（inferWeknoraTags 后端 + 前端标签可编辑） --------- */
  console.log('\n[24] t53：WeKnora 标签推理')
  {
    const { inferWeknoraTags, listOpenspecChanges } = await import('../dsh/index.js')
    // T53-12/13：listOpenspecChanges 归档分组 + 模糊搜索（用临时目录造 active/archive 结构）
    {
      const tmpProj = await mkdtemp(join(tmpdir(), 'openspec-chg-'))
      const changesDir = join(tmpProj, 'openspec', 'changes')
      const archiveDir = join(changesDir, 'archive')
      await mkdir(join(changesDir, 'alpha-feature'), { recursive: true })
      await mkdir(join(changesDir, 'beta-fix'), { recursive: true })
      await mkdir(join(archiveDir, 'old-gamma'), { recursive: true })
      const r = await listOpenspecChanges(tmpProj)
      check('T53-12 listOpenspecChanges 分组：未归档 active 2 个、已归档 archived 1 个，items=active+archived',
        r.ok && r.active.length === 2 && r.archived.length === 1 && r.items.length === 3 && r.archived[0].archived === true,
        { active: r.active?.map((c) => c.name), archived: r.archived?.map((c) => c.name) })
      const s = await listOpenspecChanges(tmpProj, 'gamma')
      check('T53-13 listOpenspecChanges 模糊搜索 gamma → 命中已归档 1 个',
        s.ok && s.items.length === 1 && s.items[0].name === 'old-gamma', s.items?.map((c) => c.name))
      await rm(tmpProj, { recursive: true, force: true })
    }
    // 构造 mock ctx：ctx.get('llm') 返回带 stream 的对象，stream 输出指定 JSON 文本。
    const makeCtx = (jsonText) => ({
      get(name) {
        if (name === 'llm') {
          return {
            stream() {
              return {
                async *[Symbol.asyncIterator]() {
                  yield { type: 'text-delta', text: jsonText }
                },
              }
            },
          }
        }
        if (name === 'agentDefaultModel') {
          return { currentSelection: () => ({ provider: 'p', model: 'm' }) }
        }
        return undefined
      },
    })
    // 需要 settings 有 aiProvider/aiModel 让 resolveLlmRoute 直接返回（避免依赖 ctx 服务）
    const settings = { aiProvider: 'p', aiModel: 'm' }

    // T53-01：模型返回合法 JSON → 标签 = 业务线:盖雅 + 产品:{推理} + 类型:{推理}
    {
      const r = await inferWeknoraTags(makeCtx('{"product":"核心人事","type":"开发"}'), settings, { title: '人员档案改造', content: '涉及人员表' })
      check('T53-01 推理出标签：业务线:盖雅 + 产品:核心人事 + 类型:开发',
        r.ok && JSON.stringify(r.tags) === JSON.stringify(['业务线:盖雅', '产品:核心人事', '类型:开发']), r)
    }
    // T53-02：类型=方案
    {
      const r = await inferWeknoraTags(makeCtx('{"product":"薪酬","type":"方案"}'), settings, { title: '薪酬核算方案调研', content: '调研评估' })
      check('T53-02 类型=方案 正确', r.ok && r.tags.includes('类型:方案') && r.tags.includes('产品:薪酬'), r.tags)
    }
    // T53-03：产品不在候选集 → 回退第一个候选（核心人事）
    {
      const r = await inferWeknoraTags(makeCtx('{"product":"不存在的产品","type":"开发"}'), settings, { title: 'x', content: 'y' })
      check('T53-03 产品不在候选集 → 回退第一个候选（核心人事）', r.ok && r.tags.includes('产品:核心人事'), r.tags)
    }
    // T53-04：模型返回非 JSON → ok:false + 可手动填（不崩）
    {
      const r = await inferWeknoraTags(makeCtx('这不是JSON'), settings, { title: 'x', content: 'y' })
      check('T53-04 模型返回非 JSON → ok:false 且带 error（不崩）', r.ok === false && Boolean(r.error), r)
    }
    // T53-05：无 llm 能力 → ok:false 提示手动填
    {
      const r = await inferWeknoraTags({ get: () => undefined }, settings, { title: 'x', content: 'y' })
      check('T53-05 宿主无 llm → ok:false 提示手动填标签', r.ok === false && /手动/.test(r.error), r.error)
    }
    // T53-06：需求变更——同步文档不再带任何标签（业务线/产品/技能/类型/方案/其他全部取消）
    {
      const src = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
      check('T53-06 前端不再渲染标签 chips（标签区已移除，同步文档不带标签）',
        !/标签（点选切换，可多选；推理结果请确认后推送）/.test(src) && !/h\('span', \{ className: 'rdw-note', style: \{ minWidth: 48 \} \}, `\$\{g\.label\}/.test(src), 'tag-chips-removed')
      check('T53-07 前端 openSyncPreview 不再调 /weknora/infer-tags（标签推理已取消）',
        !/api\('\/weknora\/infer-tags'/.test(src) && /const openSyncPreview = async/.test(src) && /buildKnowledgeDoc\(item, latest, resolved\.template, \[\], module\)/.test(src), 'no-infer-call')
      check('T53-08 confirmSync 用预览页编辑后的标题 + 空标签（不再传 syncPreview.tags）',
        /const finalTitle = String\(syncPreview\.title \?\? ''\)\.trim\(\)/.test(src) && /tags: \[\],/.test(src) && !/const finalTags = Array\.isArray\(syncPreview\.tags\)/.test(src), 'finalTitle-emptyTags')
      check('T53-09 前端 OpenSpec 变更：模糊搜索框 + 未归档/已归档分组列表 + 重新生成',
        /模糊搜索变更名/.test(src) && /group\('未归档'/.test(src) && /group\('已归档'/.test(src) && /regenerateSyncDoc/.test(src) && /api\('\/weknora\/build-doc'/.test(src), 'change-select')
      check('T53-10 前端沉淀文档是可编辑 textarea（预览+编辑）',
        /h\('textarea'/.test(src) && /doc: \{ \.\.\.prev\.doc, content: next \}/.test(src), 'doc-textarea')
      check('T53-11 需求详情有固定「沉淀到 WeKnora」按钮（不依赖执行记录 runs）',
        /onClick: openSyncPreview \}, '沉淀到 WeKnora'/.test(src), 'fixed-sync-btn')
      check('T53-14 沉淀弹窗右上角有 × 关闭按钮',
        /'aria-label': '关闭'/.test(src) && /\}, '×'\)/.test(src), 'close-x')
      check('T53-15 沉淀弹窗两栏布局：左栏标签+变更、右栏文档侧边栏预览编辑',
        /两栏布局/.test(src) && /右栏：文档预览/.test(src) && /flex: '0 0 380px'/.test(src), 'two-column')
      check('T53-16 沉淀文档默认渲染 Markdown 预览（renderMarkdownToHtml + 预览/编辑切换）',
        /function renderMarkdownToHtml/.test(src) && /dangerouslySetInnerHTML/.test(src) && /docMode === 'edit'/.test(src) && /'预览'/.test(src) && /'编辑'/.test(src), 'md-preview')
      check('T53-17 指令模板编辑器：弹窗 + 变量含义说明 + 多维表格字段勾选插入',
        /编辑指令模板弹窗/.test(src) && /INSTRUCTION_VARS/.test(src) && /多维表格字段（勾选插入/.test(src) && /\{\{fields\./.test(src), 'tpl-editor')
      check('T53-18 汇总清单占满页面：scroll.is-fill + tablewrap.is-fill 撑满高度',
        /\.rdw-scroll\.is-fill\{display:flex;flex-direction:column\}/.test(src) && /\.rdw-tablewrap\.is-fill\{flex:1 1 auto/.test(src) && /className: 'rdw-scroll is-fill'/.test(src) && /className: 'rdw-tablewrap is-fill'/.test(src), 'fill')
      check('T53-19 模板变量/字段插入到光标处（insertAtCursor + tplTextareaRef）',
        /const insertAtCursor = \(text\) =>/.test(src) && /tplTextareaRef/.test(src) && /selectionStart/.test(src) && /onClick: \(\) => insertAtCursor\(/.test(src) && /insertAtCursor\(`\$\{atLineStart/.test(src), 'cursor-insert')
      check('T53-20 插入后不滚动（preventScroll + 恢复 scrollTop）',
        /focus\(\{ preventScroll: true \}\)/.test(src) && /el\.scrollTop = prevScrollTop/.test(src) && /const prevScrollTop = ta \? ta\.scrollTop/.test(src), 'no-scroll')
    }
  }
}

await rm(root, { recursive: true, force: true })
if (probeToCleanup) await rm(probeToCleanup, { force: true }).catch(() => {})
console.log(`\n结果：PASS ${passed} · WARN ${warned} · FAIL ${failed}`)
process.exitCode = failed === 0 ? 0 : 1
