/**
 * AI Native 工作台（包名沿用 dsh-requirement-dev-workbench）· 服务端入口
 *
 * 职责：
 *  - 把工作台设置（飞书多维表格地址、所选项目目录、技能根目录）持久化到 DSH 数据目录；
 *  - 通过 lark-cli 读取飞书多维表格里的开发需求；
 *  - 扫描并读取项目/全局 skill 与开发规范文档；
 *  - 在本工作台自己的路径前缀 /api/requirement-dev-workbench/ 下提供本机接口。
 *
 * 不持有任何凭证：一律调用用户本机已登录的 lark-cli。
 */
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { homedir, tmpdir } from 'node:os'
import { readFile, mkdir, readdir, rm, stat, writeFile, appendFile } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import Schema from '@deepseek-ai/schemastery'

export const name = 'requirement-dev-workbench'
export const inject = ['webServer']
export const Config = Schema.object({
  root: Schema.string().required(),
  larkCli: Schema.string().default(''),
  identity: Schema.string().default('bot'),
  skillsRoots: Schema.array(Schema.string()).default([]),
})

const API_PREFIX = '/api/requirement-dev-workbench'
const MAX_OUTPUT = 4 * 1024 * 1024
const LARK_TIMEOUT_MS = 45_000

/* ------------------------------------------------------------------ 进程 */

/**
 * 把 spawn 的原始错误翻译成用户能照着做的提示。
 *
 * 原始信息只有一句 `spawn lark-cli ENOENT`：既没说是什么、也没说去哪配。
 * 这里补上「是什么、怎么修、本机哪里有」。
 */
function describeSpawnError(error, command) {
  const raw = String(error?.message ?? error)
  if (error?.code !== 'ENOENT') return { ok: false, code: -1, stdout: '', stderr: raw }
  const isLark = String(command).includes('lark-cli')
  const parts = [`找不到可执行文件「${command}」。`]
  parts.push(isLark
    ? '请在工作台「设置」里填写 lark-cli 的完整路径，或先安装：npm i -g @larksuite/cli'
    : '请确认这个命令已安装，并在工作台设置里填写完整路径。')
  const found = findLarkCliInNvm()
  if (found) parts.push(`本机检测到可用：${found}`)
  return { ok: false, code: -1, stdout: '', stderr: parts.join(' '), enoent: true, missingCommand: command }
}

function runCommand(command, args, { timeoutMs = LARK_TIMEOUT_MS } = {}) {
  return new Promise((resolvePromise) => {
    let child
    try {
      child = spawn(command, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (error) {
      resolvePromise({ ok: false, code: -1, stdout: '', stderr: String(error?.message ?? error) })
      return
    }
    let stdout = ''
    let stderr = ''
    let settled = false
    const finish = (result) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolvePromise(result)
    }
    const timer = setTimeout(() => {
      try { child.kill() } catch { /* 已退出 */ }
      finish({ ok: false, code: -1, stdout, stderr: `${stderr}\n[工作台] 命令超时（${timeoutMs}ms）` })
    }, timeoutMs)
    child.stdout?.on('data', (chunk) => {
      if (stdout.length < MAX_OUTPUT) stdout += String(chunk)
    })
    child.stderr?.on('data', (chunk) => {
      if (stderr.length < MAX_OUTPUT) stderr += String(chunk)
    })
    child.on('error', (error) => finish(describeSpawnError(error, command)))
    child.on('close', (code) => finish({ ok: code === 0, code: code ?? -1, stdout, stderr }))
  })
}

/** .cmd/.bat 包装脚本里的真实入口（本机 lark-cli 是 node 脚本，见 %dp0%\node_modules\...\run.js）。 */
function cmdShimTarget(command) {
  try {
    const text = readFileSync(command, 'utf8')
    const match = /%dp0%\\([^"\s]+\.js)/i.exec(text) || /%dp0%\\?([^"\s]+\.js)/i.exec(text)
    if (!match) return ''
    const target = resolve(dirname(command), match[1])
    return existsSync(target) ? target : ''
  } catch {
    return ''
  }
}

/**
 * lark-cli 在本机是 .cmd/.ps1 包装。
 * 能解析到真实 node 入口就直接跑（参数不再被 cmd.exe 重新解释一遍——带引号的 --json 经过 cmd.exe 会卡住），
 * 解析不到才退回 cmd.exe/PowerShell 包装。
 */
function shellWrapper(command) {
  const lower = command.toLowerCase()
  if (lower.endsWith('.ps1')) {
    return { file: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', command] }
  }
  if (lower.endsWith('.cmd') || lower.endsWith('.bat')) {
    const direct = cmdShimTarget(command)
    if (direct) {
      const nodeExe = join(dirname(command), 'node.exe')
      return {
        file: existsSync(nodeExe) ? nodeExe : 'node',
        args: [direct],
        fallback: { file: 'cmd.exe', args: ['/d', '/s', '/c', command] },
      }
    }
    return { file: 'cmd.exe', args: ['/d', '/s', '/c', command] }
  }
  return { file: command, args: [] }
}

/** 跑 lark-cli：直接跑真身失败（例如找不到 node）时，自动退回包装脚本再试一次。 */
async function runLark(wrapper, args) {
  const startedAt = Date.now()
  const first = await runCommand(wrapper.file, [...wrapper.args, ...args])
  const result = (first.ok || !wrapper.fallback || first.code !== -1)
    ? first
    : await runCommand(wrapper.fallback.file, [...wrapper.fallback.args, ...args])
  try {
    const list = Array.isArray(args) ? args : []
    const feature = describeLarkFeature(list)
    let payload = null
    const jsonIndex = list.indexOf('--json')
    if (jsonIndex >= 0 && jsonIndex + 1 < list.length) payload = parseMaybeJson(list[jsonIndex + 1])
    logExternal({
      target: 'lark',
      inputFrom: `工作台 · ${feature}`,
      outputTo: '飞书多维表格（lark-cli）',
      feature,
      endpoint: `lark-cli ${list.join(' ')}`,
      method: list.includes('docs') ? 'docs' : 'cli',
      request: redactForLog(payload ?? { args: list }),
      responseStatus: Number.isInteger(result?.code) ? result.code : 0,
      response: redactForLog(parseMaybeJson(String(result?.stdout ?? ''))),
      success: Boolean(result?.ok),
      durationMs: Date.now() - startedAt,
      error: result?.ok ? undefined : String(result?.stderr ?? '调用失败'),
    })
  } catch {
    /* 记录日志失败不影响调用 */
  }
  return result
}

/**
 * 在 nvm 的各个 node 版本目录里找 lark-cli。
 *
 * 为什么需要：nvm 把全局包装在 <nvm>/vX.Y.Z/ 下，只有「当前激活的那个版本」才在 PATH 里。
 * 用户切过 node 版本（或宿主进程用的 node 和装 lark-cli 的版本不同）之后，
 * where.exe 就找不到它了，报出来只有一句 spawn lark-cli ENOENT，完全看不出该去哪配。
 */
function findLarkCliInNvm() {
  if (process.platform !== 'win32') return ''
  const roots = []
  const envNvm = String(process.env.NVM_HOME ?? '').trim()
  if (envNvm) roots.push(envNvm)
  const appData = String(process.env.APPDATA ?? '').trim()
  if (appData) roots.push(join(appData, 'nvm'))
  roots.push('C:\\\\nvm', 'D:\\\\soft\\\\nvm')
  const candidates = []
  for (const root of roots) {
    if (!root || !existsSync(root)) continue
    let versions = []
    try {
      versions = readdirSync(root, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && /^v\d+\.\d+\.\d+$/.test(entry.name))
        .map((entry) => entry.name)
    } catch { continue }
    // 版本号大的优先（v22 > v20 > v18）
    versions.sort((a, b) => {
      const pa = a.slice(1).split('.').map(Number)
      const pb = b.slice(1).split('.').map(Number)
      for (let i = 0; i < 3; i++) { if ((pa[i] || 0) !== (pb[i] || 0)) return (pb[i] || 0) - (pa[i] || 0) }
      return 0
    })
    for (const version of versions) {
      for (const ext of ['.cmd', '.exe', '.bat']) {
        const file = join(root, version, `lark-cli${ext}`)
        if (existsSync(file)) candidates.push(file)
      }
    }
  }
  return candidates[0] || ''
}

/** 解析 lark-cli 的位置：先配置、再 PATH（where.exe）、再 nvm 各版本目录，最后退回裸名。 */
async function resolveLarkCli(configured) {
  const explicit = String(configured ?? '').trim()
  if (explicit) return explicit
  if (process.platform === 'win32') {
    const probe = await runCommand('where.exe', ['lark-cli'], { timeoutMs: 10_000 })
    const lines = probe.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
    // where.exe 会同时列出一个没有扩展名的 shell 垫片（spawn 不了），优先可执行的扩展名。
    const ranked = [...lines].sort((a, b) => extensionRank(a) - extensionRank(b))
    for (const candidate of ranked) {
      if (extensionRank(candidate) < 9) return candidate
      for (const ext of ['.cmd', '.exe', '.bat', '.ps1']) {
        const withExt = `${candidate}${ext}`
        if (existsSync(withExt)) return withExt
      }
    }
    if (lines[0]) return lines[0]
    // PATH 里没有：多半是 nvm 装了但没激活那个版本，去各版本目录里捞一个。
    const fromNvm = findLarkCliInNvm()
    if (fromNvm) return fromNvm
  }
  return 'lark-cli'
}

/** 越小越优先：真正的可执行入口排在没有扩展名的垫片前面。 */
function extensionRank(file) {
  const lower = String(file).toLowerCase()
  if (lower.endsWith('.cmd') || lower.endsWith('.exe') || lower.endsWith('.bat')) return 0
  if (lower.endsWith('.ps1')) return 1
  return 9
}

/* ----------------------------------------------------------------- 设置 */

const DEFAULT_SETTINGS = {
  sourceName: '',
  baseToken: '',
  tableId: '',
  viewId: '',
  moduleProjectDir: '',
  manualProjectDir: '',
  titleField: '',
  statusField: '',
  projectField: '',
  ownerField: '',
  projectDir: '',
  skillsRoots: [],
  expert: '',
  // lark-cli 的完整路径。留空则自动探测（PATH → nvm 各版本目录）。
  larkCli: '',
  // 全局默认：新建流水线是否用 AgentTeams 团队执行（'true' / ''）。每条流水线仍可单独覆盖。
  flowTeamMode: '',
  // 外部接口调用日志保留天数（全局）。默认 30 天；按天分文件，超期自动清理。
  logRetentionDays: '30',
  updatedAt: '',
}

function settingsFile(config) {
  return join(config.root, 'settings.json')
}

async function readSettings(config) {
  try {
    const raw = await readFile(settingsFile(config), 'utf8')
    const parsed = JSON.parse(raw)
    return { ...DEFAULT_SETTINGS, ...(parsed && typeof parsed === 'object' ? parsed : {}) }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

async function writeSettings(config, patch) {
  const current = await readSettings(config)
  const next = { ...current }
  for (const [key, value] of Object.entries(patch ?? {})) {
    if (!(key in DEFAULT_SETTINGS)) continue
    if (value === undefined || value === null) continue
    next[key] = Array.isArray(value) ? value.map(String) : String(value)
  }
  next.updatedAt = new Date().toISOString()
  await mkdir(dirname(settingsFile(config)), { recursive: true })
  await writeFile(settingsFile(config), `${JSON.stringify(next, null, 2)}\n`, 'utf8')
  return next
}

/* --------------------------------------- 外部接口调用日志（WeKnora / 飞书 lark-cli） */

// 单个文本字段保留上限（「尽量完整存」但仍防日志膨胀）。
const EXT_LOG_MAX_TEXT = 20000
// 当前插件实例 config（apply 时注入），供 weknoraFetch / runLark 落日志用。
let ACTIVE_LOG_CONFIG = null

function localDateStr(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}
function logsDir(config) {
  return join(config.root, 'logs')
}
function logFileName(dateStr) {
  return `external-calls-${dateStr}.jsonl`
}
function logFileFor(config, dateStr) {
  return join(logsDir(config), logFileName(dateStr))
}

const SENSITIVE_KEY_RE = /(api[-_]?key|authorization|token|secret|password|passwd|credential|cookie|session[-_]?id)/i
const IDCARD_RE = /\b\d{17}[\dXx]\b/g
const PHONE_RE = /\b1[3-9]\d{9}\b/g
const BANKCARD_RE = /\b\d{16,19}\b/g
const EMAIL_RE = /([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*(@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/g

function maskSecretValue(v) {
  const s = String(v ?? '')
  if (!s) return s
  if (s.length <= 8) return '***'
  return `${s.slice(0, 4)}***${s.slice(-2)}`
}

/** 深度脱敏 + 截断：key 命中敏感词整体掩码；字符串里手机号/身份证/银行卡/邮箱掩码。 */
export function redactForLog(value, depth = 0) {
  if (value === null || value === undefined) return value
  if (depth > 6) return '…'
  if (typeof value === 'string') {
    const s = value
      .replace(IDCARD_RE, (m) => `${m.slice(0, 4)}**********${m.slice(-2)}`)
      .replace(PHONE_RE, (m) => `${m.slice(0, 3)}****${m.slice(-4)}`)
      .replace(BANKCARD_RE, (m) => `${m.slice(0, 4)}********${m.slice(-4)}`)
      .replace(EMAIL_RE, (_m, a, b) => `${a}***${b}`)
    return s.length > EXT_LOG_MAX_TEXT ? `${s.slice(0, EXT_LOG_MAX_TEXT)}…(+${s.length - EXT_LOG_MAX_TEXT})` : s
  }
  if (Array.isArray(value)) return value.slice(0, 200).map((v) => redactForLog(v, depth + 1))
  if (typeof value === 'object') {
    const out = {}
    let count = 0
    for (const [k, v] of Object.entries(value)) {
      if (count++ >= 200) { out['…'] = '（字段过多已截断）'; break }
      out[k] = SENSITIVE_KEY_RE.test(k) ? maskSecretValue(v) : redactForLog(v, depth + 1)
    }
    return out
  }
  return value
}

function parseMaybeJson(text) {
  if (typeof text !== 'string') return text
  const t = text.trim()
  if (!t) return ''
  if ((t.startsWith('{') && t.endsWith('}')) || (t.startsWith('[') && t.endsWith(']'))) {
    try { return JSON.parse(t) } catch { return text }
  }
  return text
}

async function appendExternalLog(entry) {
  const config = ACTIVE_LOG_CONFIG
  if (!config?.root) return
  try {
    await mkdir(logsDir(config), { recursive: true })
    await appendFile(logFileFor(config, localDateStr()), `${JSON.stringify(entry)}\n`, 'utf8')
  } catch {
    /* 日志失败绝不阻塞业务 */
  }
}

/** 记录一次外部调用（异步落盘、best-effort）。 */
export function logExternal(fields) {
  const entry = {
    id: `log-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    at: new Date().toISOString(),
    ...fields,
  }
  void appendExternalLog(entry)
  return entry
}

/** 输入方功能名：从 WeKnora URL 推断。 */
export function describeWeKnoraFeature(url) {
  const u = String(url || '')
  if (u.includes('/knowledge-search')) return '开工前检索知识库'
  if (u.includes('/knowledge/manual')) return '沉淀回写知识库'
  if (u.includes('/infer-tags')) return '标签推理'
  return 'WeKnora 调用'
}

/** 输入方功能名：从 lark-cli 参数推断。 */
export function describeLarkFeature(args) {
  const a = Array.isArray(args) ? args : []
  const joined = a.join(' ')
  if (joined.includes('+record-batch-update')) return '写回飞书表记录'
  if (joined.includes('+record-list')) return '读取飞书表记录'
  if (joined.includes('+field-list')) return '读取飞书表字段'
  if (joined.includes('+table-list')) return '读取飞书表清单'
  if (a.includes('docs') && joined.includes('+fetch')) return '拉取飞书文档'
  return '飞书 lark-cli 调用'
}

/** 清理超过 retentionDays 天的日志文件（按文件名日期判断）。 */
export async function cleanupOldLogs(config, retentionDays) {
  const days = Number(retentionDays)
  if (!config?.root || !Number.isFinite(days) || days <= 0) return { removed: 0 }
  const dir = logsDir(config)
  let names = []
  try { names = await readdir(dir) } catch { return { removed: 0 } }
  const cutoff = Date.now() - days * 86400000
  let removed = 0
  for (const name of names) {
    const m = /^external-calls-(\d{4}-\d{2}-\d{2})\.jsonl$/.exec(name)
    if (!m) continue
    const t = Date.parse(`${m[1]}T00:00:00`)
    if (Number.isFinite(t) && t < cutoff) {
      try { await rm(join(dir, name), { force: true }); removed += 1 } catch { /* ignore */ }
    }
  }
  return { removed }
}

/* --------------------------------------------------- 清单/看板的视图配置 */

const DEFAULT_VIEW = {
  // v3：多表 + 可扩展模块
  modules: [], // [{ key, tableKey, title, view: 'list' | 'board' | 'progress' }]
  activeModule: '',
  tables: {}, // tableKey -> 该表的页面配置切片
  // v2 单表时代的字段，保留为「任何表的兜底默认值」
  filters: [], // [{ field, values: [], text: '' }] 字段级筛选（选项多选 / 文本包含）
  groupField: '状态', // 卡片看板按哪个字段分模块
  cardSummaryField: '', // 卡片上展示的内容字段（空 = 原始需求）
  listFields: [], // 汇总清单显示的列（空 = 自动挑）
  cardFields: [], // 卡片上展示的字段（空 = 状态/负责人/优先级/期望完成时间）
  moduleOrder: [], // 模块手工排序
  hiddenModules: [], // 隐藏的模块
  collapsedModules: [], // 折叠的模块
  writeBackOnDrag: false, // 拖动卡片换模块时是否回写飞书
  railWidth: 168, // 左侧模块栏宽度（可拖动调整，120~380）
  // 需求3：是否显示「📄 飞书文档」工具模块。缺省 false → 老用户（无此字段）也隐藏。
  // 用独立布尔字段而不是 hiddenModules：hiddenModules 语义是「用户主动隐藏了什么」，
  // 用它表达默认隐藏需要往老文件写 'docs'（迁移写盘），且恢复时语义打架。
  showDocsModule: false,
  // t43：全局 WeKnora 同步配置。缺省 null（= 全走内置默认 DEFAULT_WENKORA_SYNC）。
  // 老 view.json 无此字段时 resolve 全走默认，零迁移、可回退（删字段即回到无同步）。
  weknoraSync: null,
}

/**
 * 新装工作台自带的种子模块：一个「开发需求-模板」。
 * 目的是「新用户第一次装插件」时左栏不是空的 —— 没有它时，用户既没有模块可点，
 * 「添加模块」里的模板也因为没有认到飞书表而全部禁用，等于什么都不能做。
 * 它本身不带表：「项目目录 / 需求表链接 / 字段映射」等都要用户自己填（模块设置里配）。
 * 用户配好 source 之后它就是一个正常的需求模块；也可以在「添加模块 → 按模板新增」里再开更多。
 */
const SEED_MODULE = {
  key: 'seed-requirement',
  tableKey: 'seed-requirement',
  title: '开发需求-模板',
  view: 'list',
  template: 'requirement',
  seed: true,
}

/** 首次读取（没有 view.json / 没有 modules 字段）时给的模块列表。 */
function seedModules() {
  return [sanitizeModule(SEED_MODULE) ?? { ...SEED_MODULE }]
}

/** 侧边栏宽度：只收 120~380 之间的整数，别的当默认值。 */function clampRailWidth(value) {
  const number = Number(value)
  if (!Number.isFinite(number) || number <= 0) return DEFAULT_VIEW.railWidth
  return Math.min(380, Math.max(120, Math.round(number)))
}

/** 单张表的配置切片：只接受已知键，防脏数据。 */
function sanitizeTableSlice(slice) {
  const out = {}
  if (!slice || typeof slice !== 'object') return out
  if (Array.isArray(slice.filters)) {
    out.filters = slice.filters
      .filter((item) => item && typeof item.field === 'string' && item.field)
      .map((item) => ({ field: item.field, values: asStringArray(item.values), text: String(item.text ?? '') }))
  }
  for (const key of ['groupField', 'cardSummaryField']) {
    if (typeof slice[key] === 'string') out[key] = slice[key]
  }
  for (const key of ['listFields', 'cardFields', 'moduleOrder', 'hiddenModules', 'collapsedModules']) {
    if (Array.isArray(slice[key])) out[key] = asStringArray(slice[key])
  }
  if (typeof slice.writeBackOnDrag === 'boolean') out.writeBackOnDrag = slice.writeBackOnDrag
  return out
}

/** 一个模块项：key 唯一，指向某张表 + 一种视图；template 记录它是按哪个标准模板建的（可缺省）。
 *
 * v4.5.7 起模块自带 projectDir / source：不填就跟当前项目走；填了就是这个模块自己的项目与表，
 * 改一个模块的链接不再牵动别的模块（以前所有模块都吃同一个项目的配置）。
 */
function sanitizeModule(item, index) {
  if (!item || typeof item !== 'object' || typeof item.tableKey !== 'string' || !item.tableKey) return null
  const out = {
    key: String(item.key || `${item.tableKey}#${index}`),
    tableKey: item.tableKey,
    title: String(item.title || item.tableKey),
    view: ['list', 'board', 'progress'].includes(item.view) ? item.view : 'list',
  }
  // 模板 id 只是标签，认不出就丢掉，不影响模块本身。
  const template = typeof item.template === 'string' ? item.template.trim() : ''
  if (/^[a-z][a-z0-9-]{0,31}$/.test(template)) out.template = template
  // 种子模块标记：新装工作台自带的那一个「开发需求-模板」（白名单——不加会被 writeView 静默丢掉）。
  if (item.seed === true) out.seed = true
  if (typeof item.projectDir === 'string' && item.projectDir.trim()) out.projectDir = item.projectDir.trim()
  // 模块级开发指令模板（需求1）：≤8000 字，空/缺省 = 用默认指令。
  // 注意：这是白名单过滤器，不加这一行 writeView 会把模板字段静默丢掉。
  if (typeof item.instructionTemplate === 'string' && item.instructionTemplate.trim()) {
    out.instructionTemplate = item.instructionTemplate.slice(0, 8000)
  }
  // 模块级 WeKnora 同步配置（t43）：{enabled, template, tags[]}，白名单——不加 writeView 会静默丢掉。
  const weknoraSync = sanitizeWeknoraSync(item.weknoraSync)
  if (weknoraSync) out.weknoraSync = weknoraSync
  const source = sanitizeModuleSource(item.source)
  if (source) out.source = source
  return out
}

/** 模块自带的数据源定义：一张飞书表 + 语义字段，存 view.json，不进 sinfo 配置。 */
export function sanitizeModuleSource(raw) {
  if (!raw || typeof raw !== 'object') return null
  const link = parseBaseInput(raw.baseUrl ?? (raw.baseToken ? `${raw.baseToken} ${raw.tableId ?? ''}` : ''))
  const baseToken = link.baseToken
  const tableId = link.tableId
  if (!baseToken || !tableId) return null
  const out = { baseUrl: String(raw.baseUrl ?? ''), baseToken, tableId }
  if (link.viewId) out.viewId = link.viewId
  for (const key of ['label', 'tableName']) {
    if (typeof raw[key] === 'string' && raw[key].trim()) out[key] = raw[key].trim()
  }
  for (const key of ['titleField', 'statusField']) {
    if (typeof raw[key] === 'string' && raw[key].trim()) out[key] = raw[key].trim()
  }
  if (typeof raw.identity === 'string' && /^(bot|user)$/.test(raw.identity)) out.identity = raw.identity
  else if (out.identity !== 'user') out.identity = 'bot'
  if (raw.fields && typeof raw.fields === 'object' && !Array.isArray(raw.fields)) out.fields = raw.fields
  if (raw.filter && typeof raw.filter === 'object' && !Array.isArray(raw.filter)) out.filter = raw.filter
  if (Number.isSafeInteger(raw.maxRecords) && raw.maxRecords > 0) out.maxRecords = raw.maxRecords
  if (raw.readOnly === true) out.readOnly = true
  return out
}

/** 模块来源 → 一张可读的表（与项目配置里的表同形，缺省走 bot 身份）。 */
function moduleTable(module, { identity = 'bot', configPath = '' } = {}) {
  const source = sanitizeModuleSource(module?.source)
  if (!source) return null
  const label = source.label || source.tableName || `模块：${String(module?.title ?? module?.key ?? '').trim()}` || '模块数据源'
  return tableSpecFrom({
    key: `module:${module.key}`,
    label,
    kind: source.readOnly ? 'task' : 'requirement',
    sourceName: module.key,
    entry: {
      ...source,
      fields: source.fields ?? (source.titleField || source.statusField
        ? { title: source.titleField || '', rawRequirement: source.statusField || '' }
        : null),
    },
    configPath: configPath || `${module?.projectDir ? join(module.projectDir, SINO_CONFIG) : '(工作台)'} · 模块来源`,
    sino: true,
    readOnly: Boolean(source.readOnly),
    maxRecords: Number.isSafeInteger(source.maxRecords) && source.maxRecords > 0 ? source.maxRecords : null,
    defaultIdentity: identity || 'bot',
  })
}

/**
 * 按 key 找模块。**模块的身份只认 module.key**，tableKey 只说明「读哪张表」。
 *
 * 以前好几处把 tableKey 当模块身份用（`item.tableKey === item.key` 之类），
 * 于是「多个模块指向同一张表」时会随机拿到其中一个：A 模块在界面上显示出 B 的数据。
 * 多个模块配同一个 tableKey、各自不同工作区目录，是完全合法的用法，必须各读各的。
 *
 * 兼容旧数据：早期模块的 tableKey 就是它自己的 key（`requirement:xxx#0`），
 * 这种仍然能按 key 找到自己；但**绝不再用 tableKey 去反查别的模块**。
 */
function findModule(view, key) {
  const wanted = String(key ?? '').trim()
  if (!wanted) return null
  const modules = view?.modules ?? []
  return modules.find((item) => item.key === wanted)
    // 界面有时传 `module:<key>`（表 key 带 module: 前缀的那种写法）
    ?? modules.find((item) => `module:${item.key}` === wanted)
    ?? null
}

/** 模块自己的项目目录（没填就用当前项目）。 */
function moduleProjectDir(settings, module) {
  const own = String(module?.projectDir ?? '').trim()
  return own || String(settings?.projectDir ?? '').trim()
}

/** /fields?table=…：按表 key 精确取字段（模块自己的表用模块 key）。 */
const moduleFieldSchema = async (config, settings, tableKey, select = null) => {
  const view = await readView(config)
  const module = findModule(view, tableKey)
  const fallback = select ? await moduleFieldOptions(config, { module, projectDir: module ? moduleProjectDir(settings, module) : '', select }) : null
  if (!module) {
    const { table } = await findTable(config, settings, tableKey, view)
    if (!table) return fallback ?? { configured: false, fields: [], error: '没有找到这张表' }
    return fetchFieldSchema(config, settings, table, view)
  }
  const table = moduleTable(module, { identity: config.identity, configPath: '' })
  if (!table) return fallback ?? { configured: false, fields: [], error: '没有找到这张表' }
  const schema = await fetchFieldSchema(config, settings, table, view)
  const names = (schema?.fields ?? []).map((field) => field.name)
  if (names.length) return schema
  // 读飞书失败或这张表暂时没缓存：按传进来的模块 key 把表 id 回给调用方，界面据此判断读的是哪张表。
  return { ...schema, configured: Boolean(schema?.configured), fields: [], moduleTableId: table.tableId, message: schema?.error || schema?.detail || '还没读到这张表的列名' }
}

/** /fields?t=模块key&s=字段名：给「这个模块该显示哪些字段」出可选清单。 */
async function moduleFieldOptions(config, { module = null, projectDir = '', select = null }) {
  const names = []
  const add = (name) => {
    const text = String(name ?? '').trim()
    if (text && !names.includes(text)) names.push(text)
  }
  if (module?.source?.baseUrl) {
    const link = parseBaseInput(module.source.baseUrl)
    const cached = await readFile(fieldSchemaFile(config, link.tableId), 'utf8')
      .then((text) => parseFieldSchema(text))
      .catch(() => [])
    for (const field of cached) add(field.name)
  }
  const detected = projectDir ? await loadRequirementSources(projectDir) : null
  for (const source of detected?.sources ?? []) {
    for (const name of Object.values(source.fields ?? {})) add(name)
  }
  return { ok: true, moduleKey: module?.key ?? '', names, selected: select ? String(select) : module?.source?.fields?.rawRequirement ?? '' }
}

/** 某个模块该看的源配置里有没有表（只查配置，不读飞书）。 */
async function sourceHasTable(projectDir, view = null) {
  if (!projectDir) return false
  const sino = await loadSinoConfig(projectDir)
  const requirement = await loadRequirementSources(projectDir, sino)
  if ((requirement?.sources ?? []).some((source) => /^[A-Za-z0-9]+$/.test(parseBaseInput(source.baseUrl).baseToken ?? '') && /^tbl[A-Za-z0-9]+$/.test(parseBaseInput(source.baseUrl).tableId ?? ''))) return true
  if (await loadProjectManualSource(projectDir)) return true
  if ((await listTables({ root: projectDir, identity: 'bot', skillsRoots: [], larkCli: '' }, { projectDir })).tables.length) return true
  return Boolean((view?.modules ?? []).some((module) => module.source && moduleProjectDir({ projectDir }, module) === projectDir && moduleTable(module)?.baseToken))
}

function viewFile(config) {
  return join(config.root, 'view.json')
}

function asStringArray(value) {
  return Array.isArray(value) ? value.map(String) : []
}

async function readView(config) {
  try {
    const raw = await readFile(viewFile(config), 'utf8')
    const parsed = JSON.parse(raw)
    const source = parsed && typeof parsed === 'object' ? parsed : {}
    const tables = {}
    for (const [key, slice] of Object.entries(source.tables && typeof source.tables === 'object' ? source.tables : {})) {
      tables[key] = sanitizeTableSlice(slice)
    }
    return {
      ...DEFAULT_VIEW,
      ...source,
      // 没有 modules 字段 = 从没配置过模块（新装 / 老版本）→ 给一个种子模块，别让左栏空着。
      // 注意：modules 是 [] 属于「用户主动删空」，不再回退成默认（删了就删了）。
      modules: Array.isArray(source.modules) ? source.modules.map(sanitizeModule).filter(Boolean) : seedModules(),
      tables,
      filters: Array.isArray(source.filters)
        ? source.filters
            .filter((item) => item && typeof item.field === 'string' && item.field)
            .map((item) => ({ field: item.field, values: asStringArray(item.values), text: String(item.text ?? '') }))
        : [],
      listFields: asStringArray(source.listFields),
      cardFields: asStringArray(source.cardFields),
      moduleOrder: asStringArray(source.moduleOrder),
      hiddenModules: asStringArray(source.hiddenModules),
      collapsedModules: asStringArray(source.collapsedModules),
      writeBackOnDrag: source.writeBackOnDrag === true,
      railWidth: clampRailWidth(source.railWidth),
      // 需求3：缺省 false（老用户 view.json 无此字段也隐藏飞书文档模块）。
      // 严格 === true：与前端 railModules 的 `view?.showDocsModule === true` 同一真值口径，
      // 避免脏数据（字符串 "false"）被 Boolean() 误判成 true、前后端得出相反结论。
      showDocsModule: source.showDocsModule === true,
      // t43：全局 WeKnora 同步配置（缺省 null = 全走内置默认）
      weknoraSync: sanitizeWeknoraSync(source.weknoraSync),
    }
  } catch {
    return { ...DEFAULT_VIEW, modules: seedModules(), tables: {}, filters: [], listFields: [], cardFields: [], moduleOrder: [], hiddenModules: [], collapsedModules: [] }
  }
}

async function writeView(config, patch) {
  const current = await readView(config)
  const next = { ...current }
  if (Array.isArray(patch?.modules)) {
    next.modules = patch.modules.map(sanitizeModule).filter(Boolean)
  }
  if (typeof patch?.activeModule === 'string') next.activeModule = patch.activeModule
  if (patch?.tables && typeof patch.tables === 'object') {
    next.tables = { ...(current.tables ?? {}) }
    for (const [key, slice] of Object.entries(patch.tables)) {
      next.tables[key] = { ...(next.tables[key] ?? {}), ...sanitizeTableSlice(slice) }
    }
  }
  if (Array.isArray(patch?.filters)) {
    next.filters = patch.filters
      .filter((item) => item && typeof item.field === 'string' && item.field)
      .map((item) => ({ field: item.field, values: asStringArray(item.values), text: String(item.text ?? '') }))
  }
  if (typeof patch?.groupField === 'string') next.groupField = patch.groupField
  if (typeof patch?.cardSummaryField === 'string') next.cardSummaryField = patch.cardSummaryField
  if (Array.isArray(patch?.listFields)) next.listFields = asStringArray(patch.listFields)
  if (Array.isArray(patch?.cardFields)) next.cardFields = asStringArray(patch.cardFields)
  if (Array.isArray(patch?.moduleOrder)) next.moduleOrder = asStringArray(patch.moduleOrder)
  if (Array.isArray(patch?.hiddenModules)) next.hiddenModules = asStringArray(patch.hiddenModules)
  if (Array.isArray(patch?.collapsedModules)) next.collapsedModules = asStringArray(patch.collapsedModules)
  if (typeof patch?.writeBackOnDrag === 'boolean') next.writeBackOnDrag = patch.writeBackOnDrag
  if (patch?.railWidth !== undefined) next.railWidth = clampRailWidth(patch.railWidth)
  // 需求3：显示/隐藏飞书文档模块开关
  if (typeof patch?.showDocsModule === 'boolean') next.showDocsModule = patch.showDocsModule
  // t43：全局 WeKnora 同步配置。显式 null = 清空回内置默认；对象 = 收敛后写入。
  if (patch?.weknoraSync === null) next.weknoraSync = null
  else if (patch?.weknoraSync !== undefined) {
    const clean = sanitizeWeknoraSync(patch.weknoraSync)
    if (clean) next.weknoraSync = clean
  }
  next.updatedAt = new Date().toISOString()
  await mkdir(dirname(viewFile(config)), { recursive: true })
  await writeFile(viewFile(config), `${JSON.stringify(next, null, 2)}\n`, 'utf8')
  return next
}

/* ----------------------------------- 多张飞书表（需求池 + 开发任务表…） */

function projectScope(projectDir) {
  if (!projectDir) return ''
  const path = resolve(projectDir)
  return process.platform === 'win32' ? path.toLowerCase() : path
}

function moduleSourcesFile(config, projectDir) {
  const id = createHash('sha256').update(projectScope(projectDir)).digest('hex')
  return join(config.root, 'module-sources', `${id}.json`)
}

function manualSourceInScope(settings) {
  return projectScope(settings.projectDir) === projectScope(settings.manualProjectDir)
}

const TASK_CONFIG_FILES = ['.dev-task-sources.json', join('doc', 'dev-task-sources.json')]

const SINO_CONFIG = 'sino-skill-config.json'

async function readProjectJson(file) {
  try {
    return JSON.parse((await readFile(file, 'utf8')).replace(/^\uFEFF/, ''))
  } catch {
    return null
  }
}

async function loadSinoConfig(projectDir) {
  if (!projectDir) return null
  const path = join(projectDir, SINO_CONFIG)
  const config = await readProjectJson(path)
  if (!config || config.workbench?.enabled === false) return null
  return { path, config }
}

/* ------------------------------------------------ WeKnora 知识同步（t43 后端） */

/**
 * 内置默认同步配置（最底层兜底）。三层 resolve：内置默认 > 全局(view.weknoraSync) > 模块级(modules[].weknoraSync)。
 * 模板用「详细版 B」：Markdown 标题 + 需求概述/详细设计/评审/测试/影响面/来源清单。
 * 标签默认四维 项目/类型/阶段/状态，是「key:value」字符串数组。
 */
export const DEFAULT_WENKORA_SYNC = {
  enabled: false,
  template: `# 【开发沉淀】{需求标题}（{需求编号}）

> 项目：{项目名} ｜ 模块：{模块名} ｜ 负责人：{负责人}
> 需求类型：{需求类型} ｜ 优先级：{优先级} ｜ 流程类型：{流程类型}
> 当前状态：{状态} ｜ 沉淀时间：{时间}

## 一、需求概述

### 背景与问题
{原始需求}

### 目标与验收标准
- 目标：{目标}
- 验收：{测试结论}

### 非目标（本期不做）
{非目标}

## 二、技术实现

### 方案与选型
{详细设计}

### 改动范围（接口 / 表 / 字段 / 文件）
- 需求编号：{需求编号}
- 设计文档：{设计文档}

### 影响面与回滚
{影响面}

### 评审结论
{评审结论}

## 三、经验沉淀

### 适用场景
（什么类型的需求可以直接复用本条经验）

### 可复用做法
（2~5 条可迁移到其他需求的具体做法，写结论不写过程）

### 踩坑与规避
（遇到的问题 → 原因 → 解决方式）

### 注意事项与边界
（什么情况下不适用、有什么前置条件）

### 检索关键词
{项目名}、{需求类型}、{需求标题}`,
  tags: [],
}

/** 把一段同步配置（可能是脏数据）收敛成 {enabled, template, tags} 的干净形态。 */
export function sanitizeWeknoraSync(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const out = {}
  if (typeof raw.enabled === 'boolean') out.enabled = raw.enabled
  if (typeof raw.template === 'string') out.template = raw.template.slice(0, 8000)
  if (Array.isArray(raw.tags)) out.tags = asStringArray(raw.tags).map((tag) => tag.trim()).filter(Boolean).slice(0, 64)
  return Object.keys(out).length ? out : null
}

/**
 * 三层 nullish 合并：模块级 > 全局 > 内置默认。逐字段取第一个「有值」的。
 * 纯函数，可直测。返回 { enabled, template, tags }。
 */
export function resolveWeknoraSync(moduleSync, globalSync, defaults = DEFAULT_WENKORA_SYNC) {
  const mod = moduleSync && typeof moduleSync === 'object' ? moduleSync : {}
  const glob = globalSync && typeof globalSync === 'object' ? globalSync : {}
  const base = defaults && typeof defaults === 'object' ? defaults : {}
  const pick = (key, fallback) => {
    if (mod[key] !== undefined && mod[key] !== null) return mod[key]
    if (glob[key] !== undefined && glob[key] !== null) return glob[key]
    if (base[key] !== undefined && base[key] !== null) return base[key]
    return fallback
  }
  return {
    enabled: pick('enabled', false) === true,
    template: String(pick('template', '') ?? ''),
    tags: Array.isArray(pick('tags', [])) ? asStringArray(pick('tags', [])) : [],
  }
}

/**
 * 渲染同步模板：把 {占位符} 替换成 ctx 里的值，缺值渲染为空串（不报错、不残留占位符）。
 * 纯函数，可直测。占位符形如 {需求标题}（中文/字母数字），不匹配 {{...}} 那种双花括号。
 */
export function renderSyncTemplate(template, ctx) {
  const tpl = String(template ?? '')
  const data = ctx && typeof ctx === 'object' ? ctx : {}
  return tpl.replace(/\{([^{}\s]+)\}/g, (match, key) => {
    const value = data[key]
    if (value === undefined || value === null) return ''
    return String(value)
  })
}

/** 把标签数组拼成可检索的 title 前缀 + 正文 front-matter tags 行。 */
export function weknoraTagsToFrontMatter(tags) {
  const list = Array.isArray(tags) ? tags.map((t) => String(t).trim()).filter(Boolean) : []
  const titlePrefix = list.length ? `[${list.join('][')}] ` : ''
  const frontMatter = list.length ? `tags: ${list.map((t) => `"${t.replace(/"/g, '\\"')}"`).join(', ')}\n` : ''
  return { titlePrefix, frontMatter }
}

/**
 * 统一 HTTP 请求封装：优先用全局 fetch（Node 18+ 内置），没有则回退 node:http/https。
 * 返回 { ok, status, json, text, error }。响应体统一用 text() 再 JSON.parse（兼容测试里的 fetch 桩）。
 * 超时用 AbortSignal.timeout（Node 16.20 已支持）。
 */
async function weknoraFetch(urlString, options = {}) {
  const startedAt = Date.now()
  const result = await weknoraFetchCore(urlString, options)
  try {
    const status = Number(result?.status ?? 0)
    const success = Boolean(result?.ok) && status >= 200 && status < 300
    logExternal({
      target: 'weknora',
      inputFrom: `工作台 · ${describeWeKnoraFeature(urlString)}`,
      outputTo: 'WeKnora 知识库',
      feature: describeWeKnoraFeature(urlString),
      endpoint: String(urlString ?? ''),
      method: String(options?.method ?? 'GET'),
      request: redactForLog(parseMaybeJson(options?.body ?? '')),
      responseStatus: status,
      response: redactForLog(parseMaybeJson(result?.text ?? '')),
      success,
      durationMs: Date.now() - startedAt,
      error: success ? undefined : String(result?.error ?? (status ? `HTTP ${status}` : '调用失败')),
    })
  } catch {
    /* 记录日志失败不影响调用 */
  }
  return result
}

async function weknoraFetchCore(urlString, { method = 'GET', headers = {}, body = null, timeoutMs = 15000 } = {}) {
  const payloadText = body === null || body === undefined ? '' : (typeof body === 'string' ? body : JSON.stringify(body))
  const finalHeaders = { accept: 'application/json', ...headers }
  if (payloadText) finalHeaders['content-type'] = finalHeaders['content-type'] ?? 'application/json'
  const globalFetch = typeof globalThis.fetch === 'function' ? globalThis.fetch : null
  if (globalFetch) {
    let signal
    try {
      signal = typeof AbortSignal?.timeout === 'function' ? AbortSignal.timeout(timeoutMs) : undefined
    } catch {
      signal = undefined
    }
    try {
      const res = await globalFetch(urlString, { method, headers: finalHeaders, body: payloadText || undefined, signal })
      const text = await res.text()
      let json = null
      try {
        json = text ? JSON.parse(text) : null
      } catch {
        json = null
      }
      return { ok: true, status: res.status ?? 0, json, text }
    } catch (error) {
      const name = String(error?.name ?? '')
      const hint = name === 'TimeoutError' || name === 'AbortError'
        ? `请求超时（${timeoutMs}ms）`
        : String(error?.message ?? error)
      return { ok: false, status: 0, json: null, text: '', error: hint }
    }
  }
  // 回退：node:http/https（Node 16 无全局 fetch 时）
  return new Promise((resolvePromise) => {
    let target
    try {
      target = new URL(urlString)
    } catch {
      resolvePromise({ ok: false, status: 0, json: null, text: '', error: `地址格式不对：${urlString}` })
      return
    }
    const requester = target.protocol === 'https:' ? httpsRequest : httpRequest
    const finalHeaders2 = { ...finalHeaders }
    if (payloadText) finalHeaders2['content-length'] = Buffer.byteLength(payloadText)
    let settled = false
    const done = (result) => {
      if (settled) return
      settled = true
      resolvePromise(result)
    }
    let req
    try {
      req = requester(target, { method, headers: finalHeaders2 }, (res) => {
        let text = ''
        res.setEncoding('utf8')
        res.on('data', (chunk) => {
          text += chunk
          if (text.length > 4 * 1024 * 1024) req.destroy()
        })
        res.on('end', () => {
          let json = null
          try {
            json = text ? JSON.parse(text) : null
          } catch {
            json = null
          }
          done({ ok: true, status: res.statusCode ?? 0, json, text })
        })
      })
    } catch (error) {
      done({ ok: false, status: 0, json: null, text: '', error: `请求发不出去：${String(error?.message ?? error)}` })
      return
    }
    req.setTimeout(timeoutMs, () => {
      req.destroy()
      done({ ok: false, status: 0, json: null, text: '', error: `请求超时（${timeoutMs}ms）` })
    })
    req.on('error', (error) => {
      const code = String(error?.code ?? '')
      const hint = code === 'ECONNREFUSED'
        ? '连不上服务（连接被拒绝），检查 baseUrl 和端口'
        : code === 'ENOTFOUND'
          ? '域名解析失败，检查 baseUrl'
          : String(error?.message ?? error)
      done({ ok: false, status: 0, json: null, text: '', error: hint })
    })
    if (payloadText) req.write(payloadText)
    req.end()
  })
}

/**
 * 读项目工作区 sino-skill-config.json 的 weknora 段（连接信息）。
 * 连接信息（baseUrl/apiKey/knowledgeBaseId）只从这里读，**不进 view.json**——避免 apiKey 落进 view.json 被前端看到。
 * apiKey 支持 WEKNORA_API_KEY 环境变量覆盖（优先级最高，便于本地/CI 不把密钥写进项目文件）。
 */
async function loadWeknoraConfig(projectDir) {
  if (!projectDir) {
    return { ok: false, error: '还没选项目目录，先在设置里选一个项目工作区', baseUrl: '', apiKey: '', knowledgeBaseId: '' }
  }
  const sino = await loadSinoConfig(projectDir)
  const section = sino?.config?.weknora
  if (!section || typeof section !== 'object' || Array.isArray(section)) {
    return { ok: false, error: `项目里没有 WeKnora 配置（${SINO_CONFIG} 的 weknora 段）`, baseUrl: '', apiKey: '', knowledgeBaseId: '', path: sino?.path ?? join(projectDir, SINO_CONFIG) }
  }
  const baseUrl = String(section.baseUrl ?? '').trim().replace(/\/+$/, '')
  const envKey = String(process.env.WEKNORA_API_KEY ?? '').trim()
  const apiKey = envKey || String(section.apiKey ?? '').trim()
  const knowledgeBaseId = String(section.knowledgeBaseId ?? '').trim()
  const spaces = Array.isArray(section.spaces) ? section.spaces.map(String) : []
  const authHeader = String(section.authHeader ?? '').trim() || 'X-API-Key'
  const timeoutMs = Number.isSafeInteger(section.timeoutMs) && section.timeoutMs > 0 ? section.timeoutMs : 15000
  if (!baseUrl) return { ok: false, error: 'WeKnora 配置缺 baseUrl', baseUrl, apiKey, knowledgeBaseId, spaces, authHeader, timeoutMs, path: sino.path }
  if (!knowledgeBaseId) return { ok: false, error: 'WeKnora 配置缺 knowledgeBaseId', baseUrl, apiKey, knowledgeBaseId, spaces, authHeader, timeoutMs, path: sino.path }
  return { ok: true, baseUrl, apiKey, knowledgeBaseId, spaces, authHeader, timeoutMs, path: sino.path }
}

/** 把 apiKey 掩码成「前 4 位***后 2 位」，只用于展示，绝不返回明文。 */
export function maskApiKey(key) {
  const text = String(key ?? '')
  if (!text) return ''
  if (text.length <= 6) return '***'
  return `${text.slice(0, 4)}***${text.slice(-2)}`
}

function namedSources(section, itemsKey, defaultKey) {
  const raw = section?.[itemsKey]
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const entries = Object.entries(raw)
    .filter(([, value]) => value && typeof value === 'object' && !Array.isArray(value))
    .map(([name, value]) => ({ ...value, name }))
  if (!entries.length) return null
  const selected = entries.find((entry) => entry.name === section[defaultKey]) ?? entries[0]
  return { [defaultKey]: selected.name, [itemsKey]: entries }
}

async function loadProjectSources(projectDir, sino, skill, legacyFiles, itemsKey, defaultKey) {
  if (!projectDir) return null
  const unified = namedSources(sino?.config?.skills?.[skill], itemsKey, defaultKey)
  if (unified) return { ...unified, path: sino.path, sino: true }
  for (const rel of legacyFiles) {
    const path = join(projectDir, rel)
    const entries = namedSources(await readProjectJson(path), itemsKey, defaultKey)
    if (entries) return { ...entries, path }
  }
  return null
}

/** 读项目里已有的开发任务表配置。 */
export async function loadTaskTables(projectDir, sino = undefined) {
  return loadProjectSources(projectDir, sino === undefined ? await loadSinoConfig(projectDir) : sino,
    'dev-task-sync', TASK_CONFIG_FILES, 'projects', 'defaultProject')
}

/** 项目里显式写的「手动覆盖」：同一项目既可生成配置链接，也可手填（手填优先）。 */
async function loadProjectManualSource(projectDir) {
  const parsed = projectDir ? await readProjectJson(join(projectDir, SINO_CONFIG)) : null
  const entry = parsed?.workbench?.source
  return entry && typeof entry === 'object' && typeof entry.baseUrl === 'string' ? entry : null
}

function tableSpecFrom({ key, label, kind, sourceName, entry, configPath, defaultIdentity, sino = false, readOnly = false }) {
  const url = parseBaseInput(entry?.baseUrl ?? '')
  return {
    key,
    label,
    kind,
    sourceName,
    tableName: String(entry?.tableName ?? ''),
    baseToken: url.baseToken,
    tableId: url.tableId || '',
    viewId: url.viewId || '',
    fieldMap: entry?.fields ?? null,
    filter: entry?.filter ?? null,
    sino,
    readOnly,
    maxRecords: Number.isSafeInteger(entry?.maxRecords) && entry.maxRecords > 0 ? entry.maxRecords : null,
    identity: entry?.identity || (sino ? 'bot' : '') || defaultIdentity || 'bot',
    configPath: configPath ?? '',
  }
}

/** 所有可用的表：项目里配了几张就有几张。 */
export async function listTables(config, settings, view = null) {
  const tables = []
  const sino = await loadSinoConfig(settings.projectDir)
  const requirement = await loadRequirementSources(settings.projectDir, sino)
  for (const source of requirement?.sources ?? []) {
    // 模块自己的链接放在前面：这个模块要那张表就用它的，不跟着项目默认走。
    const pinned = (view?.modules ?? []).find((module) => module.source && module.tableKey === module.key && parseBaseInput(module.source.baseUrl).tableId === parseBaseInput(source.baseUrl).tableId)
    tables.push(
      tableSpecFrom({
        key: `requirement:${source.name}`,
        label: `开发需求 · ${source.name}`,
        kind: 'requirement',
        sourceName: source.name,
        entry: pinned && pinned.key !== source.name ? { ...source, baseUrl: pinned.source.baseUrl, identity: moduleTable(pinned)?.identity ?? source.identity } : source,
        configPath: requirement.path,
        sino: requirement.sino,
        defaultIdentity: config.identity,
      }),
    )
  }
  const manual = await loadProjectManualSource(settings.projectDir)
  if (manual) {
    const link = parseBaseInput(manual.baseUrl)
    tables.push(tableSpecFrom({
      key: 'requirement:manual', label: '开发需求 · 手填链接', kind: 'requirement', sourceName: 'manual',
      entry: { ...manual, name: 'manual', tableName: link.tableId }, configPath: join(settings.projectDir, SINO_CONFIG),
      defaultIdentity: config.identity,
    }))
  }
  const tasks = await loadTaskTables(settings.projectDir, sino)
  for (const project of tasks?.projects ?? []) {
    tables.push(
      tableSpecFrom({
        key: `task:${project.name}`,
        label: `开发任务 · ${project.name}`,
        kind: 'task',
        sourceName: project.name,
        entry: project,
        configPath: tasks.path,
        sino: tasks.sino,
        defaultIdentity: config.identity,
      }),
    )
  }
  // 模块自己配了链接：这张表要能被模块自己的字段映射读到。
  //
  // 注意：**模块的表必须以它自己的 module:<key> 进列表**，不能因为「和项目源是同一张表」
  // 就被去重掉。前端 TableModule 用 table.key 去 tables 里找自己（tableKey = table?.key），
  // 找不到就变成空串，点刷新直接报错。同一张表给多个模块看是合法用法，各留一条。
  const moduleKeys = new Set()
  for (const module of view?.modules ?? []) {
    const own = moduleTable(module, { identity: config.identity })
    if (!own?.baseToken || !own.tableId) continue
    if (moduleKeys.has(own.key)) continue
    moduleKeys.add(own.key)
    tables.push(own)
  }
  const generic = namedSources(sino?.config?.skills?.['feishu-task-intake'], 'sources', 'defaultSource')
  for (const source of generic?.sources ?? []) {
    tables.push(tableSpecFrom({
      key: `intake:${source.name}`, label: `通用任务 · ${source.name}`, kind: 'task', sourceName: source.name,
      entry: source, configPath: sino.path, defaultIdentity: config.identity, sino: true, readOnly: true,
    }))
  }
  // 不静默丢表：认不出来的表要留下原因，界面上可见（诊断报告 P3）。
  const usable = []
  const dropped = []
  for (const table of tables) {
    if (!table.baseToken) {
      dropped.push({ key: table.key, label: table.label, configPath: table.configPath, reason: '缺 baseToken：配置里的链接认不出多维表格 base，请贴完整链接' })
      continue
    }
    if (!table.tableId) {
      dropped.push({ key: table.key, label: table.label, configPath: table.configPath, reason: '缺 tableId：配置里没有 table 参数' })
      continue
    }
    // 飞书表 id 恒为 tblxxxx。以前把「表名」当 id 传下去，lark-cli 只会报一句看不懂的错。
    if (!/^tbl[A-Za-z0-9]+$/.test(table.tableId)) {
      dropped.push({
        key: table.key,
        label: table.label,
        configPath: table.configPath,
        reason: `tableId 不像飞书表 id（${table.tableId}）：链接里应该是 ?table=tblxxxx，不能直接写表名`,
      })
      continue
    }
    usable.push(table)
  }
  if (!usable.length && manualSourceInScope(settings) && /^[A-Za-z0-9]+$/.test(settings.baseToken ?? '') && /^tbl[A-Za-z0-9]+$/.test(settings.tableId ?? '')) {
    usable.push({
      key: 'requirement:manual', label: '开发需求 · 手动链接', kind: 'requirement', sourceName: 'manual', tableName: '',
      baseToken: settings.baseToken, tableId: settings.tableId, viewId: settings.viewId || '',
      identity: config.identity || 'bot', configPath: '', fieldMap: null, filter: null, readOnly: false,
    })
  }
  const preferred = {
    'feishu-requirement-intake': requirement?.sino && `requirement:${requirement.defaultSource}`,
    'dev-task-sync': tasks?.sino && `task:${tasks.defaultProject}`,
    'feishu-task-intake': generic && `intake:${generic.defaultSource}`,
  }[sino?.config?.workbench?.defaultPull]
  const position = usable.findIndex((table) => table.key === preferred)
  if (position > 0) usable.unshift(...usable.splice(position, 1))
  return { tables: usable, dropped, requirementConfig: requirement?.path ?? '', taskConfig: tasks?.path ?? '' }
}

export async function findTable(config, settings, key, view = null) {
  const { tables, requirementConfig, taskConfig } = await listTables(config, settings, view)
  const wanted = String(key ?? '').trim()
  const module = findModule(view, wanted)
  // 模块自带数据源（用户给这个模块贴过链接）：**直接用它自己的表和项目**，不再在项目表池里按
  // tableKey 乱撞。多个模块配同一个 tableKey 是合法的（同一张需求池，不同小组各看一眼），
  // 先用 tableKey 去匹配会命中别的模块的表，A 模块就显示出 B 的数据。
  if (module?.source) {
    const own = moduleTable(module, { identity: config.identity, configPath: requirementConfig })
    if (own?.baseToken && own.tableId) {
      return { table: own, tables: [own, ...tables.filter((table) => table.key !== own.key)], module, requirementConfig, taskConfig }
    }
  }
  const found = wanted
    ? tables.find((table) => table.key === wanted) ??
      tables.find((table) => table.sourceName === wanted) ??
      tables.find((table) => table.tableId === wanted)
    : null
  // 模块自己没配链接、但它记着另一个项目目录：那个目录里配的表就是这个模块的表
  // （否则「每个模块一个工作区」只改了目录，表还停留在当前项目上）。
  if (!found && module && !module.source) {
    const ownDir = String(module.projectDir ?? '').trim()
    const currentDir = String(settings.projectDir ?? '').trim()
    // 没配链接、且（目录不同 或 传的是自己的模块 key）时才去模块自己的目录里找表。
    const byModuleKey = module.key === wanted
    if (ownDir && (byModuleKey || ownDir !== currentDir)) {
      const scoped = await listTables(config, { ...settings, projectDir: ownDir }, view)
      if (scoped.tables.length) {
        // 匹配顺序：模块 key / 源名 / 表 id 都对不上时，再看这个目录是不是正好一个需求源
        // （「每个项目一个需求表」是最常见的情况）。目录里有多张又对不上，就不猜 ——
        // 拿别人的表顶上会让模块静默显示别的项目的需求。
        const own = scoped.tables.find((table) => table.key === wanted) ??
          scoped.tables.find((table) => table.sourceName === wanted) ??
          scoped.tables.find((table) => table.tableId === wanted) ??
          (scoped.tables.filter((table) => table.kind === 'requirement').length === 1
            ? scoped.tables.find((table) => table.kind === 'requirement')
            : null) ??
          (scoped.tables.length === 1 ? scoped.tables[0] : null)
        if (own) return { table: own, tables: scoped.tables, module, requirementConfig: scoped.requirementConfig, taskConfig: scoped.taskConfig }
      }
    }
  }
  return { table: wanted ? found ?? null : tables[0] ?? null, tables, module, requirementConfig, taskConfig }
}

const recordCache = new Map()
// 最近一次上报的会话 id（来自对话输入框的专家入口），只存内存，不落盘、不含任何凭证。
let composerSession = { id: '', at: 0 }
/** 界面自检上报的最后一帧（内存里，用于排障；不落盘、无凭证）。 */
let uiMetrics = null
// 内存里存多久：切来切去、来回翻模块都吃这一份，基本不该再碰网络
const RECORD_CACHE_MS = 20 * 60_000
// 重启之后也别重拉：磁盘缓存留 7 天，只由「刷新」按钮或超过时限触发重读
const RECORD_DISK_CACHE_MS = 7 * 24 * 60 * 60_000
// 同一个 key 的读取正在跑：后来的直接等它，不再并发起第二遍 lark-cli
const inflightReads = new Map()
// 一个 base 的所有表（用来解析关联字段外键）与解析好的关联索引
const tableListCache = new Map()
const linkIndexCache = new Map()
const linkIndexInflight = new Map()
// 解析不出名字时的占位文案：这些不能当标题进索引
const PLACEHOLDER_TEXTS = new Set(['关联记录', '[关联记录]', '[附件]'])
const TABLE_LIST_CACHE_MS = 6 * 60 * 60_000
const LINK_INDEX_CACHE_MS = 30 * 60_000

/** 读一张表的原始记录（60 秒内存缓存，可 fresh 强制刷新）。 */
/** 缓存键：同一张表 + 同样的读取参数才算同一次。 */
function recordCacheId(config, table, limit) {
  return JSON.stringify([config.root, table.configPath, table.key, table.baseToken, table.tableId, table.viewId, table.identity, limit, table.maxRecords, table.sino && table.filter])
}

/** 磁盘缓存文件：一次读表的结果按缓存键落一个文件，重启后可复用。 */
function diskCacheFile(config, cacheId) {
  const stamp = createHash('sha1').update(cacheId).digest('hex').slice(0, 20)
  return join(config.root, 'cache', 'records', `${stamp}.json`)
}

async function readDiskCache(config, cacheId) {
  const text = await readFile(diskCacheFile(config, cacheId), 'utf8').catch(() => null)
  if (!text) return null
  try {
    const saved = JSON.parse(text)
    if (!saved?.payload || !Array.isArray(saved.payload.records)) return null
    if (Date.now() - Number(saved.at ?? 0) > RECORD_DISK_CACHE_MS) return null
    return { at: Number(saved.at ?? 0), payload: saved.payload }
  } catch {
    return null
  }
}

async function writeDiskCache(config, cacheId, entry) {
  const file = diskCacheFile(config, cacheId)
  await mkdir(dirname(file), { recursive: true }).catch(() => {})
  await writeFile(file, JSON.stringify({ at: entry.at, payload: entry.payload }), 'utf8').catch(() => {})
}
/**
 * lark-cli 的 `--output` 只认三个根：当前工作目录、账号临时目录、home 下的 files。
 * 写到 DSH 数据目录会被判为 "unsafe output path"（退出码 2），所以这里统一落临时目录，
 * 读完立刻删。文件名带随机后缀，避免同一张表并发读时互相覆盖。
 */
function larkOutputFile(tableId, label = 'records') {
  const safe = String(tableId).replace(/[^\w.-]/g, '_') || label
  const rand = Math.random().toString(36).slice(2, 8)
  return join(tmpdir(), `dsh-rdw-pull-${safe}-${Date.now().toString(36)}-${rand}.ndjson`)
}

/** 从 lark-cli 的 stderr/stdout 里摘一小段人话，用于报错。 */
function larkSnippet(result) {
  return String(result?.stderr || result?.stdout || '').trim().slice(0, 400)
}

/** 删掉一次 ndjson 拉取留下的全部文件：本体 + lark-cli 伴生的 .manifest.json。 */
async function cleanupLarkOutput(outFile) {
  const manifest = String(outFile).replace(/\.ndjson$/, '.manifest.json')
  await rm(outFile, { force: true }).catch(() => {})
  if (manifest !== outFile) await rm(manifest, { force: true }).catch(() => {})
}

/**
 * 读一张表的记录：ndjson 优先，只有 ndjson **真的坏了** 才退回值矩阵。
 *
 * 关键区分（v3.7.1 修正）：ndjson 正常退出、文件也写出来了，只是 0 条记录 —— 那多半是
 * 这张表本来就是空的，不该报「通道不可用」。所以此时再用值矩阵交叉确认一次：
 * 值矩阵也 0 条 → 安静地按空表显示；值矩阵有数据 → 用值矩阵并说明原因。
 * 返回 { records, fetchMode, warning, ndjsonError, failure }，failure 非空表示读失败要报错。
 */
async function readRecordsWithFallback({ wrapper, common, outFile, limit = 2000, matrixReader, command = '' }) {
  const ndjson = await runLark(wrapper, [...common, '--limit', String(limit), '--format', 'ndjson', '--output', outFile, '--overwrite'])
  // 退出码不可全信：.cmd 包装下 lark-cli 会以非 0 退出，但 ndjson 文件其实写好了。以文件里的记录为准。
  const ndjsonText = await readFile(outFile, 'utf8').catch(() => null)
  // lark-cli 除了 ndjson 还会写一个伴生的 .manifest.json，两个都要清掉，别在临时目录留垃圾。
  await cleanupLarkOutput(outFile)
  const records = ndjsonText === null ? [] : parseLarkRecords(ndjsonText)
  let ndjsonError = ''
  if (ndjsonText === null) ndjsonError = `lark-cli 没写出 ndjson 文件（退出码 ${ndjson.code ?? '?'}）：${larkSnippet(ndjson)}`
  else if (!ndjson.ok) ndjsonError = `lark-cli 退出码 ${ndjson.code ?? '?'}：${larkSnippet(ndjson)}`
  if (records.length) {
    return {
      records,
      fetchMode: 'ndjson',
      warning: ndjson.ok ? '' : `lark-cli 退出码 ${ndjson.code ?? '?'}，但 ndjson 里已有 ${records.length} 条记录，按记录显示。`,
      ndjsonError,
      failure: null,
    }
  }
  // ndjson 一条都没有：用值矩阵交叉确认「表是空的」还是「通道坏了」。
  const json = await runLark(wrapper, [...common, '--limit', String(Math.min(200, limit)), '--format', 'json'])
  if (!json.ok) {
    if (ndjsonError) {
      return { records: [], fetchMode: 'ndjson', warning: '', ndjsonError, failure: { error: '读取飞书多维表格失败', detail: (json.stderr || json.stdout || ndjsonError).trim().slice(0, 1500), command } }
    }
    return { records: [], fetchMode: 'ndjson', warning: `值矩阵通道这次没读到（${larkSnippet(json) || '无输出'}），本次按 0 条显示。`, ndjsonError, failure: null }
  }
  const matrix = await matrixReader(json.stdout)
  if (!matrix.aligned) {
    // 值矩阵没法对齐字段：宁可报错，也不能显示串了位的字段。
    if (ndjsonError) {
      return { records: [], fetchMode: 'ndjson', warning: '', ndjsonError, failure: { error: '这张表读到的列和字段名对不上，已停下不展示（避免显示错的字段）', detail: `${matrix.reason}；ndjson 通道失败原因：${ndjsonError}`, command } }
    }
    return { records: [], fetchMode: 'ndjson', warning: '', ndjsonError, failure: null }
  }
  if (!matrix.records.length) {
    // 两个通道都读到 0 条：这张表就是空的（不是通道坏），安静显示。
    return { records: [], fetchMode: 'ndjson', warning: '', ndjsonError: '', failure: null }
  }
  return {
    records: matrix.records,
    fetchMode: 'json',
    warning: `ndjson 通道没解析到记录，已用值矩阵读到 ${matrix.records.length} 条（${matrix.reason}）。${ndjsonError ? `ndjson 失败原因：${ndjsonError.slice(0, 200)}` : ''}`,
    ndjsonError,
    failure: null,
  }
}

/** 表清单（一个 base 里的所有表）缓存：索引构建和「有哪些表」都不用每次问飞书。 */
async function listBaseTables(config, table) {
  const key = `${table.baseToken}|${table.identity}`
  const hit = tableListCache.get(key)
  if (hit && Date.now() - hit.at < TABLE_LIST_CACHE_MS) return hit.tables
  const larkCli = await resolveLarkCli(config.larkCli)
  const wrapper = shellWrapper(larkCli)
  const list = await runLark(wrapper, ['base', '+table-list', '--base-token', table.baseToken, '--as', table.identity])
  const rawText = String(list.stdout || '').trim()
  let parsed = []
  try {
    parsed = rawText ? [JSON.parse(rawText)] : []
  } catch {
    parsed = parseLarkRecords(rawText)
  }
  const collect = (node, out = []) => {
    if (Array.isArray(node)) {
      for (const entry of node) collect(entry, out)
      return out
    }
    if (node && typeof node === 'object') {
      if (typeof node.id === 'string' && node.id.startsWith('tbl')) out.push(node)
      for (const value of Object.values(node)) collect(value, out)
    }
    return out
  }
  const tables = [...new Map(collect(parsed).map((entry) => [String(entry.id), entry])).keys()]
  if (tables.length) tableListCache.set(key, { at: Date.now(), tables })
  return tables
}

/** 关联索引的磁盘副本：进程重启后不用重建。 */
function linkIndexFile(config, table) {
  const stamp = createHash('sha1').update(`${table.baseToken}|${table.identity}`).digest('hex').slice(0, 20)
  return join(config.root, 'cache', 'link-index', `${stamp}.json`)
}

/** 先内存、再磁盘；都没有返回 null（调用方随后会后台预热）。 */
async function readLinkIndexCache(config, table) {
  const key = `${table.baseToken}|${table.identity}`
  const hit = linkIndexCache.get(key)
  if (hit && Date.now() - hit.at < LINK_INDEX_CACHE_MS) return hit.index
  const text = await readFile(linkIndexFile(config, table), 'utf8').catch(() => null)
  if (!text) return null
  try {
    const saved = JSON.parse(text)
    if (!Array.isArray(saved?.entries) || Date.now() - Number(saved.at ?? 0) > LINK_INDEX_CACHE_MS) return null
    const index = new Map(saved.entries)
    linkIndexCache.set(key, { at: Number(saved.at ?? 0), index })
    return index
  } catch {
    return null
  }
}

async function writeLinkIndexCache(config, table, index) {
  const key = `${table.baseToken}|${table.identity}`
  const at = Date.now()
  linkIndexCache.set(key, { at, index })
  const file = linkIndexFile(config, table)
  await mkdir(dirname(file), { recursive: true }).catch(() => {})
  await writeFile(file, JSON.stringify({ at, entries: [...index.entries()] }), 'utf8').catch(() => {})
}

/**
 * 后台把关联索引建好，不阻塞当前这次读取；建好后把「已缓存但还没换名字」
 * 的记录表重新解析一遍，下次打开就是名字。
 */
function warmLinkIndex(config, table) {
  const key = `${table.baseToken}|${table.identity}`
  if (linkIndexInflight.has(key)) return linkIndexInflight.get(key)
  const task = (async () => {
    const index = await buildRecordIndex(config, table).catch(() => null)
    if (index && index.size) {
      await writeLinkIndexCache(config, table, index)
      refreshCachedRecords(config, table, index)
    }
    return index
  })().finally(() => linkIndexInflight.delete(key))
  linkIndexInflight.set(key, task)
  return task
}

/** 索引建好后，把内存里那些还没换名字的缓存直接补成名字，避免下次又显示占位。 */
function refreshCachedRecords(config, table, index) {
  for (const [cacheId, entry] of recordCache) {
    if (!cacheId.includes(JSON.stringify(table.baseToken))) continue
    const payload = entry?.payload
    if (!payload?.ok || !Array.isArray(payload.records)) continue
    if (!payload.records.some((record) => hasLinkIdOnly(record))) continue
    const updated = { ...payload, records: resolveLinkFields(payload.records, index), at: Date.now() }
    // 只有真的换出了名字才回写；还是占位就等下一轮，别把「关联记录」写进缓存
    if (updated.records.some((record) => hasLinkIdOnly(record))) continue
    recordCache.set(cacheId, { at: Date.now(), payload: updated })
    writeDiskCache(config, cacheId, { at: Date.now(), payload: updated }).catch(() => {})
  }
}
/** 这条记录里是否还有「只有 id、没有名字」的关联字段值。 */
function hasLinkIdOnly(record) {
  const fields = record?.fields && typeof record.fields === 'object' ? record.fields : record ?? {}
  return Object.values(fields).some((value) => {
    const list = Array.isArray(value) ? value : [value]
    return list.some((item) => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) return false
      const id = String(item.id ?? item.record_id ?? '')
      if (!id.startsWith('rec')) return false
      return !String(item.display_name ?? item.text ?? item.title ?? '').trim()
    })
  })
}
async function fetchTableRecords(config, table, { fresh = false, limit = 2000 } = {}) {
  const cacheId = recordCacheId(config, table, limit)
  const hit = recordCache.get(cacheId)
  if (!fresh && hit && Date.now() - hit.at < RECORD_CACHE_MS) return hit.payload
  // 同一张表正在读：共用这一次，别再并发重复调 lark-cli
  const running = inflightReads.get(cacheId)
  if (running) return running
  const task = readTableRecords(config, table, { fresh, limit, cacheId }).finally(() => inflightReads.delete(cacheId))
  inflightReads.set(cacheId, task)
  return task
}

/** 只由 fetchTableRecords 调用（带缓存与并发合并）。 */
async function readTableRecords(config, table, { fresh, limit, cacheId }) {
  if (!fresh) {
    // 进程重启过也不用重拉：磁盘上那份还能用
    const onDisk = await readDiskCache(config, cacheId)
    if (onDisk) {
      recordCache.set(cacheId, onDisk)
      return onDisk.payload
    }
  }
  const larkCli = await resolveLarkCli(config.larkCli)
  const wrapper = shellWrapper(larkCli)
  const common = ['base', '+record-list', '--base-token', table.baseToken, '--table-id', table.tableId, '--as', table.identity]
  if (table.viewId) common.push('--view-id', table.viewId)
  // 临时文件在 finally 里再清一次：读的过程中如果进程被打断（重启/崩溃），
  // readRecordsWithFallback 内部的清理跑不到，临时目录就会留下 ndjson。
  const outFile = larkOutputFile(table.tableId, 'records')
  let read
  try {
    read = await readRecordsWithFallback({
      wrapper,
      common,
      outFile,
      limit: Math.min(limit, table.maxRecords ?? limit),
      command: `lark-cli base +record-list --base-token ${table.baseToken} --table-id ${table.tableId} --as ${table.identity} --format ndjson`,
      matrixReader: (stdout) => matrixToRecords(wrapper, table, stdout),
    })
  } finally {
    await cleanupLarkOutput(outFile)
  }
  if (read.failure) {
    return { ok: false, records: [], error: read.failure.error, detail: read.failure.detail, command: read.failure.command }
  }
  let records = filterSinoRecords(read.records, table)
  // 关联字段只有 id：先用已有的索引（内存/磁盘）立刻换名字，
  // 需要现建索引时**放到后台**，这次先把「关联记录」占位显示出来，不让页面干等。
  if (records.some((record) => hasLinkIdOnly(record))) {
    const known = await readLinkIndexCache(config, table)
    if (known?.size) records = resolveLinkFields(records, known)
    else warmLinkIndex(config, table)
  }
  const payload = { ok: true, records, fetchMode: read.fetchMode, warning: read.warning, ndjsonError: read.ndjsonError, at: Date.now() }
  // 关联 id 还没解析出名字时照样缓存（先保证打开快），后台建好索引后再补一份解析后的
  recordCache.set(cacheId, { at: Date.now(), payload })
  await writeDiskCache(config, cacheId, { at: Date.now(), payload })
  return payload
}

/**
 * 关联字段解析：飞书 record-list 的关联/查找字段只回 [{"id":"rec..."}]，**不带名字**。
 * 而这些 id 往往指向同一 base 里的另一张表（例如「功能名称2」→「1.模块和功能」）。
 * 这里把每张表各读一次（受同一份 60 秒缓存保护），建立 record_id -> 显示值 的映射，
 * 再把关联字段里的 id 换成那张表里那条记录的主标题。
 */
async function buildRecordIndex(config, table) {
  const candidates = (await listBaseTables(config, table)).filter(Boolean)
  const index = new Map()
  for (const tableId of candidates) {
    const scoped = { ...table, tableId, viewId: '', sino: false, filter: null }
    const payload = await fetchTableRecords(config, scoped).catch(() => null)
    if (!payload?.ok) continue
    for (const record of payload.records) {
      const fields = record?.fields && typeof record.fields === 'object' ? record.fields : record ?? {}
      const names = Object.keys(fields).filter((name) => name !== 'record_id')
      // 主标题取「第一个像名字的列」：优先含 名称/页面/标题/需求 的列，其次第一列非空短文本
      const named = names.find((name) => /名称|页面|标题|需求|任务|功能/.test(name) && toPlain(fields[name]))
      const title = toPlain(fields[named]) || names.map((name) => toPlain(fields[name])).find((text) => text && text.length <= 80) || ''
      // 「关联记录」是没解析出来的占位，不能当标题写进索引（否则会自我污染）
      if (title && !PLACEHOLDER_TEXTS.has(title)) index.set(String(record.record_id ?? record.recordId ?? ''), title)
    }
  }
  return index
}

/** 把一张表记录里的关联字段 id 换成可读名字（找不到就保留「关联记录」这类占位）。 */
export function resolveLinkFields(records, index) {
  if (!index || !index.size) return records
  const swap = (value) => {
    if (Array.isArray(value)) return value.map(swap)
    if (!value || typeof value !== 'object') return value
    const id = String(value.id ?? value.record_id ?? '')
    if (id.startsWith('rec') && index.has(id) && Object.keys(value).length <= 3) return { id, display_name: index.get(id) }
    return value
  }
  // 记录有两种形态：lark-cli 原始的扁平结构（字段直接在顶上），以及归一过的 { fields }。
  // 缓存里的记录是扁平的那种，所以两种都要能换，否则「补名字」永远不生效。
  return records.map((record) => {
    if (!record || typeof record !== 'object') return record
    if (record.fields && typeof record.fields === 'object') {
      const next = {}
      for (const [name, value] of Object.entries(record.fields)) next[name] = swap(value)
      return { ...record, fields: next }
    }
    const flat = {}
    for (const [name, value] of Object.entries(record)) flat[name] = swap(value)
    return flat
  })
}
function filterSinoRecords(records, source) {
  if (!source.sino || !source.filter || typeof source.filter !== 'object' || Array.isArray(source.filter)) return records
  const rules = Object.entries(source.filter).filter(([, values]) => Array.isArray(values) && values.length)
  return records.filter((record) => rules.every(([field, values]) => {
    const cell = (record.fields ?? record)[field]
    const cells = Array.isArray(cell) ? cell : [cell]
    return cells.some((value) => values.some((expected) => toPlain(expected) === toPlain(value)))
  }))
}

/** 任意一张表的记录 -> 统一结构（标题/状态/负责人等按该表的字段映射取）。 */
export function normalizeTableRecord(record, fieldMap) {
  const fields = record?.fields && typeof record.fields === 'object' ? record.fields : record ?? {}
  const names = Object.keys(fields)
  const mapped = (logical) => {
    const actual = fieldMap?.[logical]
    return actual && actual in fields ? toPlain(fields[actual]) : ''
  }
  const title = mapped('title') || toPlain(fields[pickField(fields, '', ['需求标题', '任务标题', '标题', '名称', 'title', 'name'])]) || toPlain(fields[names[0]]) || '（无标题记录）'
  return {
    id: String(record?.record_id ?? record?.recordId ?? ''),
    title,
    status: mapped('status') || toPlain(fields[pickField(fields, '', ['状态', 'status', '进度'])]),
    owner: mapped('owner') || toPlain(fields[pickField(fields, '', ['负责人', '指派', 'owner', 'assignee', '处理人'])]),
    reviewer: mapped('reviewer'),
    priority: mapped('priority'),
    type: mapped('type'),
    module: mapped('module'),
    code: mapped('id'),
    requirementId: mapped('requirementId'),
    branch: mapped('branch'),
    mrLink: mapped('mrLink'),
    evidence: mapped('evidence'),
    estimate: mapped('estimate'),
    fieldNames: names,
    fields: Object.fromEntries(names.map((key) => [key, toPlain(fields[key])])),
  }
}

const PROGRESS_DONE = ['已完成', '通过', '已验收', '已合并', 'done', 'closed']
const PROGRESS_ACTIVE = ['开发中', '联调中', '评审中', '进行中', '已领取', 'in progress']

/** 按某个字段统计一张表的进度分布。 */
export function summarizeProgress(items, field) {
  const buckets = new Map()
  for (const item of items) {
    const value = String(item.fields?.[field] ?? '').trim() || '（未填写）'
    buckets.set(value, (buckets.get(value) ?? 0) + 1)
  }
  const list = [...buckets.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count)
  const sumOf = (words) =>
    list.filter((entry) => words.some((word) => entry.value.toLowerCase().includes(word.toLowerCase()))).reduce((sum, entry) => sum + entry.count, 0)
  const done = sumOf(PROGRESS_DONE)
  const active = sumOf(PROGRESS_ACTIVE)
  const total = items.length
  return { field, total, buckets: list, done, active, todo: Math.max(0, total - done - active), percent: total ? Math.round((done / total) * 100) : 0 }
}

/** 跨表总览：每张表的总数、按状态字段的进度分布、几条样例。 */
async function buildOverview(config, settings, { fresh = false } = {}) {
  const view = await readView(config)
  const { tables, dropped } = await listTables(config, settings, view)
  // 模块自己配了链接而项目里认不到的，也进总览，否则「总览」和左栏对不上。
  for (const module of view.modules) {
    const table = moduleTable(module, { identity: config.identity })
    if (table?.baseToken && table.tableId && !tables.some((entry) => entry.tableId === table.tableId)) tables.push(table)
  }
  // 总览只统计「现在还在的模块」用到的那几张表。
  // 以前把项目里所有表源都算上：模块删掉了、表源还留在项目配置里，
  // 总览就一直红着那一条 —— 用户的直觉是「模块都删了，总览不该再有它」。
  // 没配过模块（view.modules 不是数组）时保持老行为：全列，免得首次打开一片空白。
  const inUse = Array.isArray(view?.modules)
    ? new Set(view.modules.flatMap((module) => {
        const table = moduleTable(module, { identity: config.identity })
        return [module.tableKey, table?.tableId, table?.key].filter(Boolean)
      }))
    : null
  const visible = inUse
    ? tables.filter((table) => inUse.has(table.key) || inUse.has(table.tableId) || inUse.has(table.baseToken))
    : tables
  const out = []
  for (const table of visible) {
    const payload = await fetchTableRecords(config, table, { fresh })
    if (!payload.ok) {
      out.push({ key: table.key, label: table.label, kind: table.kind, tableName: table.tableName, error: payload.error, detail: payload.detail })
      continue
    }
    const items = payload.records.map((record) => table.kind === 'requirement' && table.sino
      ? normalizeRecord(record, settings, table.fieldMap)
      : normalizeTableRecord(record, table.fieldMap))
    const field = table.fieldMap?.status || pickField(items[0]?.fields ?? {}, '', ['状态', 'status', '进度'])
    out.push({
      key: table.key,
      label: table.label,
      kind: table.kind,
      tableName: table.tableName,
      configPath: table.configPath,
      total: items.length,
      fetchMode: payload.fetchMode,
      warning: payload.warning,
      progress: field ? summarizeProgress(items, field) : null,
      sample: items.slice(0, 4).map((item) => ({ id: item.id, title: item.title, status: item.status, owner: item.owner })),
    })
  }
  return { tables: out, dropped, generatedAt: new Date().toISOString() }
}

/* ------------------------------------------- 工作台自己的执行记录（runs） */

function runsFile(config) {
  return join(config.root, 'runs.jsonl')
}

/**
 * 一条执行记录属于哪个任务：优先「表 + 记录 id」，没有 id 时退到标题。
 * 「同一个任务只留一条记录」全靠这个键 —— 重复生成开发指令时更新这一条，而不是再加一条。
 */
export function runTaskKey(run) {
  const recordId = String(run?.recordId ?? '').trim()
  if (recordId) return `${String(run?.tableKey ?? '').trim()}|${recordId}`
  const title = String(run?.title ?? '').trim()
  if (title) return `title|${title}`
  return `id|${String(run?.id ?? '').trim()}`
}

/** 事件流 -> 最新状态（每个任务一条，附历史与「生成过几次」）。 */
export function foldRuns(events) {
  const map = new Map()
  for (const event of events) {
    if (!event || typeof event !== 'object') continue
    if (event.type === 'create') {
      const status = event.status || 'handed-off'
      map.set(event.id, { ...event, status, generated: Number(event.generated ?? 1), history: [{ at: event.at, status, note: event.note ?? '' }] })
      continue
    }
    if (event.type === 'regenerate' && map.has(event.id)) {
      // 同一条任务又生成了一次：刷新时间/项目/备注，保留用户已经标好的状态，只把次数 +1。
      const run = map.get(event.id)
      run.at = event.at ?? run.at
      if (event.title) run.title = event.title
      if (event.projectDir !== undefined) run.projectDir = event.projectDir
      if (event.note) run.note = event.note
      run.generated = Number(run.generated ?? 1) + 1
      run.history = [...(run.history ?? []), { at: event.at, status: run.status, note: event.note || '再次生成开发指令' }]
      continue
    }
    if (event.type === 'update' && map.has(event.id)) {
      const run = map.get(event.id)
      run.status = event.status || run.status
      if (event.note !== undefined) run.note = event.note
      run.updatedAt = event.at
      run.history = [...(run.history ?? []), { at: event.at, status: run.status, note: event.note ?? '' }]
    }
  }
  // 老记录里同一条任务可能已经被点出好几条：这里按任务键合并，取最近的一条当代表，
  // 历史合并、次数累加，状态以「最近一次显式改动」为准 —— 于是总览里一个任务只有一条。
  const byTask = new Map()
  for (const run of [...map.values()].sort((a, b) => String(a.at).localeCompare(String(b.at)))) {
    const key = runTaskKey(run)
    const hit = byTask.get(key)
    if (!hit) {
      byTask.set(key, { ...run, generated: Number(run.generated ?? 1) })
      continue
    }
    const rank = (item) => String(item.updatedAt ?? item.at ?? '')
    const newer = String(run.at ?? '') >= String(hit.at ?? '') ? run : hit
    const older = newer === run ? hit : run
    const statusSource = rank(newer) >= rank(older) ? newer : older
    byTask.set(key, {
      ...newer,
      status: statusSource.status ?? newer.status,
      note: (rank(newer) >= rank(older) ? newer.note : older.note) ?? newer.note ?? '',
      generated: Number(older.generated ?? 1) + Number(newer.generated ?? 1),
      history: [...(older.history ?? []), ...(newer.history ?? [])].sort((a, b) => String(a.at).localeCompare(String(b.at))),
      mergedIds: [...new Set([...(older.mergedIds ?? [older.id]), ...(newer.mergedIds ?? [newer.id])])],
    })
  }
  return [...byTask.values()].sort((a, b) => String(b.at).localeCompare(String(a.at)))
}

async function readRuns(config) {
  const text = await readFile(runsFile(config), 'utf8').catch(() => '')
  const events = text
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line)
      } catch {
        return null
      }
    })
    .filter(Boolean)
  return foldRuns(events)
}

async function appendRun(config, event) {
  await mkdir(dirname(runsFile(config)), { recursive: true })
  await appendFile(runsFile(config), `${JSON.stringify(event)}\n`, 'utf8')
  return event
}

/* ------------------------------------------------------------- 飞书需求 */

/** 从粘贴的飞书链接里抽出 base_token（/base/<token>）、table_id 与 view_id。 */
export function parseBaseInput(input) {
  const text = String(input ?? '').trim()
  if (!text) return { baseToken: '', tableId: '', viewId: '' }
  if (/^https?:/i.test(text)) {
    const base = /\/base\/([A-Za-z0-9]+)/.exec(text)
    const table = /[?&]table=([^&#]+)/.exec(text)
    const view = /[?&]view=([^&#]+)/.exec(text)
    return {
      baseToken: base ? base[1] : '',
      tableId: table ? decodeURIComponent(table[1]) : '',
      viewId: view ? decodeURIComponent(view[1]) : '',
    }
  }
  const parts = text.split(/[\s,|]+/).filter(Boolean)
  return { baseToken: parts[0] ?? '', tableId: parts[1] ?? '', viewId: '' }
}

function pickField(fields, explicit, hints) {
  if (explicit && explicit in fields) return explicit
  const names = Object.keys(fields)
  for (const hint of hints) {
    const hit = names.find((fieldName) => fieldName.toLowerCase().includes(hint.toLowerCase()))
    if (hit) return hit
  }
  return ''
}

function toPlain(value) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) return value.map(toPlain).filter(Boolean).join('、')
  if (typeof value === 'object') {
    // 关联记录 / 查找引用：lark-cli 给的是 { id, display_name }（或 { record_id, text }），
    // 以前只认 text/name，认不到就 JSON.stringify，界面于是显示成 {"id":"rec..."}。
    for (const key of ['text', 'name', 'display_name', 'displayName', 'en_name', 'value', 'link', 'title', 'record_id']) {
      if (key in value) {
        const got = toPlain(value[key])
        if (got) return got
      }
    }
    if ('file_token' in value) return '[附件]'
    // 关联记录只回了 id、没有名字（飞书 record-list 就是这样）：显示可读字样，
    // 绝不把 {"id":"rec..."} 摊到界面上。
    const id = String(value.id ?? value.record_id ?? '')
    if (id.startsWith('rec')) return '关联记录'
    try {
      return JSON.stringify(value)
    } catch {
      return String(value)
    }
  }
  return String(value)
}

/** ndjson 里的一行可能就是一个裸记录对象（带 record_id），先认出来，别当成容器继续往下找。 */
function looksLikeRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) && ('record_id' in value || 'recordId' in value)
}

export function extractRecords(payload) {
  if (Array.isArray(payload)) return payload
  if (!payload || typeof payload !== 'object') return []
  if (looksLikeRecord(payload)) return [payload]
  for (const key of ['items', 'records', 'data']) {
    const value = payload[key]
    if (Array.isArray(value)) return value
    if (value && typeof value === 'object') {
      const nested = extractRecords(value)
      if (nested.length) return nested
    }
  }
  return []
}

export function parseLarkRecords(stdout) {
  const text = stdout.trim()
  if (!text) return []
  try {
    return extractRecords(JSON.parse(text))
  } catch {
    /* 不是整段 JSON，按 ndjson 逐行解析 */
  }
  const rows = []
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('{') && !trimmed.startsWith('[')) continue
    try {
      rows.push(...extractRecords(JSON.parse(trimmed)))
    } catch {
      /* 跳过无法解析的行 */
    }
  }
  return rows
}

export function normalizeRecord(record, settings, fieldMap) {
  const fields = record?.fields && typeof record.fields === 'object' ? record.fields : record ?? {}
  const names = Object.keys(fields)
  const mapped = (logical) => {
    const actual = fieldMap?.[logical]
    return actual && actual in fields ? toPlain(fields[actual]) : ''
  }
  const titleKey = pickField(fields, settings?.titleField, ['需求标题', '标题', '名称', 'title', 'name'])
  const statusKey = pickField(fields, settings?.statusField, ['状态', 'status', '进度'])
  const projectKey = pickField(fields, settings?.projectField, ['所属项目', '项目', '仓库', 'project', 'repo'])
  const ownerKey = pickField(fields, settings?.ownerField, ['负责人', '指派', 'owner', 'assignee', '处理人'])
  const title = mapped('title') || toPlain(fields[titleKey]) || toPlain(fields[names[0]]) || '（无标题记录）'
  return {
    id: String(record?.record_id ?? record?.recordId ?? record?.id ?? mapped('id') ?? ''),
    title,
    status: mapped('status') || toPlain(fields[statusKey]),
    project: mapped('project') || toPlain(fields[projectKey]),
    owner: mapped('owner') || toPlain(fields[ownerKey]),
    code: mapped('id'),
    rawRequirement: mapped('rawRequirement'),
    design: mapped('design'),
    designLink: mapped('designLink'),
    devSupplement: mapped('devSupplement'),
    acceptance: mapped('acceptance'),
    priority: mapped('priority'),
    type: mapped('type'),
    prompt: mapped('prompt'),
    fieldNames: names,
    fields: Object.fromEntries(names.map((key) => [key, toPlain(fields[key])])),
  }
}

/* ---------------------------------------------- 需求源（复用项目内配置） */

const SOURCE_CONFIG_FILES = ['.requirement-sources.json', join('doc', 'requirement-sources.json')]

/** 读项目里已有的需求源配置（就是 feishu-requirement-intake 用的那一份）。 */
export async function loadRequirementSources(projectDir, sino = undefined) {
  return loadProjectSources(projectDir, sino === undefined ? await loadSinoConfig(projectDir) : sino,
    'feishu-requirement-intake', SOURCE_CONFIG_FILES, 'sources', 'defaultSource')
}

/** 决定这次读哪张表：优先项目里已有的需求源配置，其次工作台设置里手填的。 */
export async function resolveRequirementsSource(config, settings, view = null) {
  const detected = await loadRequirementSources(settings.projectDir)
  const manual = await loadProjectManualSource(settings.projectDir)
  // 记着某个项目配置里没这一项时（比如已经在别的项目里选了源），别扑空，直接退回该项目默认源。
  const named = settings.sourceName || ''
  const chosen = detected?.sources?.find((source) => source.name === named) ??
    (detected?.sources ?? []).find((source) => source.name === detected?.defaultSource) ??
    null
  const manualBase = manual ? parseBaseInput(manual.baseUrl) : null
  const fromUrl = parseBaseInput(chosen?.baseUrl ?? '')
  // 设置页填的项目级链接 = 本项目的手动覆盖；手填的 base 里缺表时，才回退到项目配置里的表。
  // 以前这里不看「手填的是不是别的项目留下的坐标」，会把两个项目的 base/table 拼在一起。
  const manualHere = Boolean(manualBase?.baseToken)
  const scoped = !manualHere && !fromUrl.baseToken && !chosen && manualSourceInScope(settings)
  const baseToken = (manualHere ? manualBase.baseToken : '') || fromUrl.baseToken || (scoped ? settings.baseToken : '')
  const tableId = (manualHere ? manualBase.tableId || chosen?.tableName : fromUrl.tableId || chosen?.tableName) || (scoped ? settings.tableId : '')
  const source = {
    label: chosen ? chosen.name : '手动填写',
    sourceName: chosen ? chosen.name : '',
    configPath: manual ? join(settings.projectDir, SINO_CONFIG) : detected?.path ?? '',
    baseToken,
    tableId,
    viewId: manualHere ? manualBase.viewId : fromUrl.viewId || chosen?.viewId || '',
    fieldMap: chosen?.fields ?? null,
    filter: chosen?.filter ?? null,
    sino: Boolean(chosen && detected.sino),
    maxRecords: detected?.sino && Number.isSafeInteger(chosen?.maxRecords) && chosen.maxRecords > 0 ? chosen.maxRecords : null,
    identity: chosen?.identity || config.identity || 'bot',
    configured: Boolean(baseToken && tableId),
  }
  if (view && !source.configured) {
    // 只在「当前项目读不出表」时才借模块自己的源：项目配置好的时候，模块跟着项目走（用户换项目会换表）。
    const module = null
    const table = module ? moduleTable(module, { identity: config.identity }) : null
    if (table?.baseToken && table.tableId) {
      return {
        ...source,
        label: module.title,
        sourceName: module.key,
        moduleKey: module.key,
        configPath: table.configPath,
        baseToken: table.baseToken,
        tableId: table.tableId,
        viewId: table.viewId,
        fieldMap: table.fieldMap,
        filter: table.filter,
        sino: true,
        maxRecords: table.maxRecords,
        identity: table.identity,
        configured: true,
      }
    }
  }
  return source
}

function publicSource(source) {
  return {
    label: source.label,
    sourceName: source.sourceName,
    configPath: source.configPath,
    tableId: source.tableId,
    viewId: source.viewId,
    identity: source.identity,
    filter: source.filter,
    fieldMap: source.fieldMap,
  }
}

/** json matrix（值矩阵）兜底：列名取自 +field-list，列数不一致就不猜。 */
/**
 * 值矩阵的列顺序不一定等于 +field-list 的顺序（真机上就遇到过整体错位）。
 * 用字段类型/选项值做校验：能唯一对上就用纠正后的顺序，对不上就明确报错，绝不猜着显示。
 */
export function alignMatrixColumns(rows, schema) {
  const width = Array.isArray(rows?.[0]) ? rows[0].length : 0
  if (!schema?.length || !width) return { names: [], aligned: false, reason: '没有可用的字段清单' }
  if (schema.length !== width) return { names: [], aligned: false, reason: `列数不一致（字段 ${schema.length} / 数据 ${width}）` }
  const byName = new Map(schema.map((field) => [field.name, field]))
  const optionSet = (field) => new Set((field?.options ?? []).map(String))
  const partsOf = (value) => {
    if (value === null || value === undefined || value === '') return []
    const list = Array.isArray(value) ? value : [value]
    return list.flatMap((item) => String(item).split(/[,，]/)).map((item) => item.trim()).filter(Boolean)
  }
  /** 某字段放在第 index 列时的违规数：选项字段的值必须落在它的选项里。 */
  const violations = (field, index) => {
    const options = optionSet(field)
    if (!options.size) return 0
    let bad = 0
    for (const row of rows) {
      const parts = partsOf(row[index])
      if (parts.some((part) => !options.has(part))) bad += 1
    }
    return bad
  }
  const scoreOf = (names) => names.reduce((sum, name, index) => sum + violations(byName.get(name), index), 0)
  const natural = schema.map((field) => field.name)
  const naturalScore = scoreOf(natural)
  if (naturalScore === 0) return { names: natural, aligned: true, reason: '列顺序与字段清单一致' }

  // 用「有选项的字段」去认列：能唯一装下它的列就钉住，其余字段按原顺序补空位。
  const pinned = new Map()
  const pinnedFields = new Set()
  for (const field of schema.filter((item) => (item.options ?? []).length)) {
    const matches = []
    for (let index = 0; index < width; index += 1) {
      if (pinned.has(index) || violations(field, index) !== 0) continue
      const filled = rows.some((row) => partsOf(row[index]).length)
      if (filled) matches.push(index)
    }
    if (matches.length === 1) {
      pinned.set(matches[0], field.name)
      pinnedFields.add(field.name)
    }
  }
  const rest = natural.filter((name) => !pinnedFields.has(name))
  const candidate = []
  for (let index = 0; index < width; index += 1) candidate.push(pinned.get(index) ?? rest.shift() ?? '')
  const candidateScore = scoreOf(candidate)
  if (candidate.length === width && candidate.every(Boolean) && candidateScore === 0) {
    return { names: candidate, aligned: true, reason: `按选项值纠正了列顺序（原违规 ${naturalScore} 处，纠正后 0 处）` }
  }
  return { names: [], aligned: false, reason: `列顺序对不上字段清单（违规 ${naturalScore} 处，自动纠正后仍有 ${candidateScore} 处）` }
}

/** 值矩阵自带字段名与记录 id：`data.fields` / `data.record_id_list` 与列一一对应，是权威顺序。 */
export function matrixShape(parsed) {
  const rows = parsed?.data?.data
  if (!Array.isArray(rows) || !rows.length || rows.every((row) => !Array.isArray(row))) return null
  const names = Array.isArray(parsed?.data?.fields)
    ? parsed.data.fields.map((field) => (typeof field === 'string' ? field : String(field?.name ?? '')))
    : []
  const recordIds = Array.isArray(parsed?.data?.record_id_list) ? parsed.data.record_id_list.map(String) : []
  return { rows, names, recordIds }
}

/** 值矩阵 + 字段名 -> 记录；列数与字段名对不上就返回空（宁可不显示，也不能串字段）。 */
export function recordsFromMatrix(rows, names, recordIds = []) {
  const width = Array.isArray(rows?.[0]) ? rows[0].length : -1
  if (!rows?.length || !names?.length || names.length !== width || names.some((name) => !name)) return []
  return rows.map((row, index) => ({
    record_id: recordIds[index] ?? '',
    fields: Object.fromEntries(names.map((name, column) => [name, row[column] ?? ''])),
  }))
}

/** 值矩阵 + 字段清单 -> 记录；对不上就返回空并带上原因（宁可不显示，也不能串字段）。 */
async function matrixToRecords(wrapper, source, stdout) {
  let parsed
  try {
    parsed = JSON.parse(stdout)
  } catch {
    return { records: [], aligned: false, reason: '返回内容不是 JSON' }
  }
  const shape = matrixShape(parsed)
  if (!shape) return { records: extractRecords(parsed), aligned: true, reason: '按对象形式解析' }
  const { rows, names, recordIds } = shape
  // 首选返回体自带的字段名：它和列严格一一对应。
  const inline = recordsFromMatrix(rows, names, recordIds)
  if (inline.length) return { records: inline, aligned: true, reason: `按返回体自带的 ${names.length} 个字段名对齐` }

  // 没有自带字段名时，才退回 +field-list 并用选项值校正列顺序。
  const listed = await runLark(wrapper, [
    'base',
    '+field-list',
    '--base-token',
    source.baseToken,
    '--table-id',
    source.tableId,
    '--as',
    source.identity,
    '--format',
    'json',
  ])
  const schema = parseFieldSchema(listed.stdout)
  const alignment = alignMatrixColumns(rows, schema)
  if (!alignment.aligned) return { records: [], aligned: false, reason: alignment.reason }
  return { records: recordsFromMatrix(rows, alignment.names, recordIds), aligned: true, reason: alignment.reason }
}

function describeRead(source) {
  return `lark-cli base +record-list --base-token ${source.baseToken} --table-id ${source.tableId} --as ${source.identity}`
}

/** 给前端用的表信息（不含 token）。 */
function publicTable(table) {
  return {
    key: table.key,
    label: table.label,
    kind: table.kind,
    sourceName: table.sourceName,
    tableName: table.tableName,
    tableId: table.tableId,
    identity: table.identity,
    configPath: table.configPath,
    filter: table.filter,
    readOnly: table.readOnly,
    fieldMap: table.fieldMap,
  }
}

async function fetchRequirements(config, settings) {
  const source = await resolveRequirementsSource(config, settings)
  const described = publicSource(source)
  if (!source.configured) {
    return { configured: false, items: [], source: described, message: '还没有配置飞书多维表格（可以选项目里已有的需求源，或手动粘贴链接）' }
  }
  const larkCli = await resolveLarkCli(config.larkCli)
  const wrapper = shellWrapper(larkCli)
  const common = [
    'base',
    '+record-list',
    '--base-token',
    source.baseToken,
    '--table-id',
    source.tableId,
    '--as',
    source.identity,
  ]
  if (source.viewId) common.push('--view-id', source.viewId)

  const read = await readRecordsWithFallback({
    wrapper,
    common,
    outFile: larkOutputFile(source.tableId, 'source-records'),
    limit: Math.min(2000, source.maxRecords ?? 2000),
    command: `${describeRead(source)} --format ndjson`,
    matrixReader: (stdout) => matrixToRecords(wrapper, source, stdout),
  })
  if (read.failure) {
    return { configured: true, items: [], source: described, error: read.failure.error, detail: read.failure.detail, command: read.failure.command }
  }
  const { records, fetchMode, warning } = read

  const items = filterSinoRecords(records, source).map((record) => normalizeRecord(record, settings, source.fieldMap))
  return { configured: true, items, count: items.length, source: described, fetchMode, warning }
}

/** 单元格值的写法按字段类型来（单选/多选要数组，勾选是布尔，数字不加引号）。 */
export function cellValueFor(value, fieldType = '') {
  const type = String(fieldType ?? '').toLowerCase()
  if (value === null || value === undefined || value === '') return null
  if (type.includes('checkbox') || type.includes('check')) return value === true || value === 'true' || value === '是'
  if (type.includes('number') || type.includes('currency') || type.includes('percent') || type.includes('rating') || type === 'num') {
    const number = Number(value)
    return Number.isFinite(number) ? number : String(value)
  }
  if (type.includes('select')) return Array.isArray(value) ? value : [value]
  return Array.isArray(value) ? value : String(value)
}

/** 回写用 +record-batch-update：一次一条记录一个字段。 */
export function buildBatchUpdatePayload(recordId, field, value, fieldType) {
  return { update_records: { [String(recordId)]: { [String(field)]: cellValueFor(value, fieldType) } } }
}

async function updateRequirementStatus(config, settings, body, view = null) {
  const tableKey = String(body?.tableKey ?? '').trim()
  const source = tableKey
    ? (await findTable(config, settings, tableKey, view)).table
    : await resolveRequirementsSource(config, settings, view)
  if (!source || !(source.baseToken && source.tableId)) return { ok: false, error: '还未配置飞书多维表格或找不到当前表' }
  if (source.readOnly) return { ok: false, error: '通用任务来源只读，不支持回写飞书' }
  const recordId = String(body?.recordId ?? '').trim()
  const status = String(body?.status ?? '').trim()
  if (!recordId || !status) return { ok: false, error: '缺少记录 ID 或状态值' }
  const statusField = String(body?.field ?? '').trim() || settings.statusField || source.fieldMap?.status || '状态'
  const fieldType = String(body?.fieldType ?? '').trim() || (await cachedFieldType(config, source.tableId, statusField))
  const payload = buildBatchUpdatePayload(recordId, statusField, status, fieldType)
  const larkCli = await resolveLarkCli(config.larkCli)
  const wrapper = shellWrapper(larkCli)
  // 带引号的 JSON 经过 cmd.exe / PowerShell 包装会被再解释一遍，所以走 --json @文件；
  // lark-cli 只允许读当前目录、系统临时目录或 ~/files 下的文件。
  const payloadFile = join(tmpdir(), `dsh-rdw-write-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.json`)
  await writeFile(payloadFile, JSON.stringify(payload), 'utf8')
  const args = [
    'base',
    '+record-batch-update',
    '--base-token',
    source.baseToken,
    '--table-id',
    source.tableId,
    '--json',
    `@${payloadFile}`,
    '--as',
    source.identity,
  ]
  if (body?.dryRun) args.push('--dry-run')
  const result = await runLark(wrapper, args)
  await rm(payloadFile, { force: true }).catch(() => {})
  if (!result.ok) {
    return {
      ok: false,
      error: '回写飞书失败',
      detail: (result.stderr || result.stdout || '').trim().slice(0, 1500),
      command: `lark-cli base +record-batch-update --base-token ${source.baseToken} --table-id ${source.tableId} --json '${JSON.stringify(payload)}' --as ${source.identity}`,
      hint: '本机 lark-cli 写回用 +record-batch-update；字段名与选项值必须和表里完全一致。',
    }
  }
  return { ok: true, field: statusField, status, payload, dryRun: Boolean(body?.dryRun), result: (result.stdout || '').trim().slice(0, 400) }
}

/** 从缓存的字段清单里查某个字段的类型（拿不到就返回空，值按字符串写）。 */
async function cachedFieldType(config, tableId, fieldName) {
  try {
    const text = await readFile(fieldSchemaFile(config, tableId), 'utf8')
    const fields = parseFieldSchema(text)
    return fields.find((field) => field.name === fieldName)?.type ?? ''
  } catch {
    return ''
  }
}

/* --------------------------------------------------------- 表结构（字段） */

const FIELD_SCHEMA_TTL_MS = 10 * 60 * 1000

function fieldSchemaFile(config, tableId) {
  return join(config.root, `fields-${String(tableId).replace(/[^\w.-]/g, '_') || 'table'}.json`)
}

/** +field-list 的返回 -> 精简的字段清单（名称/类型/选项值）。 */
export function parseFieldSchema(stdout) {
  let parsed
  try {
    parsed = JSON.parse(stdout)
  } catch {
    return []
  }
  const list = parsed?.data?.fields
  if (!Array.isArray(list)) return []
  return list
    .map((field) => ({
      name: String(field?.name ?? ''),
      type: String(field?.type ?? ''),
      options: Array.isArray(field?.options) ? field.options.map((option) => String(option?.name ?? '')).filter(Boolean) : [],
    }))
    .filter((field) => field.name)
}

async function fetchFieldSchema(config, settings, explicitTable, view = null) {
  const source = explicitTable ?? (await resolveRequirementsSource(config, settings, view))
  const described = explicitTable ? publicTable(explicitTable) : publicSource(source)
  if (!source.configured && !explicitTable) {
    return { configured: false, fields: [], source: described, message: '还没有配置飞书多维表格' }
  }
  const cacheFile = fieldSchemaFile(config, source.tableId)
  const cached = await readFile(cacheFile, 'utf8')
    .then((text) => JSON.parse(text))
    .catch(() => null)
  if (cached && Array.isArray(cached.fields) && Date.now() - Number(cached.cachedAt ?? 0) < FIELD_SCHEMA_TTL_MS) {
    return { configured: true, fields: cached.fields, source: described, cachedAt: cached.cachedAt, fromCache: true }
  }
  const larkCli = await resolveLarkCli(config.larkCli)
  const wrapper = shellWrapper(larkCli)
  const result = await runLark(wrapper, [
    'base',
    '+field-list',
    '--base-token',
    source.baseToken,
    '--table-id',
    source.tableId,
    '--as',
    source.identity,
    '--format',
    'json',
  ])
  const fields = result.ok ? parseFieldSchema(result.stdout) : []
  if (!fields.length) {
    if (cached?.fields?.length) {
      return { configured: true, fields: cached.fields, source: described, cachedAt: cached.cachedAt, fromCache: true, warning: '读表结构失败，用的是上次缓存' }
    }
    return {
      configured: true,
      fields: [],
      source: described,
      error: '读取表结构失败',
      detail: (result.stderr || result.stdout || '').trim().slice(0, 1000),
      command: `lark-cli base +field-list --base-token ${source.baseToken} --table-id ${source.tableId} --as ${source.identity}`,
    }
  }
  const cachedAt = Date.now()
  await mkdir(dirname(cacheFile), { recursive: true })
  await writeFile(cacheFile, `${JSON.stringify({ tableId: source.tableId, cachedAt, fields }, null, 2)}\n`, 'utf8')
  return { configured: true, fields, source: described, cachedAt }
}

/* ------------------------------------------------------------ 技能/规范 */

function isInside(child, parent) {
  const rel = relative(resolve(parent), resolve(child))
  return rel === '' || (!rel.startsWith('..') && !rel.startsWith(`..${sep}`))
}

/* ------------------------------------------------------------ 目录浏览 */

/**
 * 「选择项目目录」的兜底实现。
 *
 * 社区版 DSH Desktop 有 uiWorkspace.pickDirectory()，官方 DeepSeek Harness 没有 ——
 * 那里点按钮只会得到一句「当前宿主没有提供目录选择器」。所以工作台自带一份只读目录浏览：
 * 客户端弹自己的选择器，服务端只回目录（不回文件内容），任何宿主都能用。
 */

/** 本机可浏览的根：Windows 枚举真实存在的盘符，其他系统就是 /。 */
function directoryRoots() {
  if (process.platform === 'win32') {
    const roots = []
    for (const letter of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ') {
      const path = `${letter}:\\`
      try {
        if (existsSync(path)) roots.push({ name: `${letter}:`, path })
      } catch {
        /* 空光驱 / 断开的网络盘，跳过 */
      }
    }
    return roots
  }
  return [{ name: '/', path: '/' }]
}

async function listDirectories(target) {
  const roots = directoryRoots()
  const home = homedir()
  const raw = String(target ?? '').trim()
  if (!raw) return { ok: true, path: '', parent: '', roots, home, entries: [] }
  const resolved = resolve(raw)
  let info
  try {
    info = await stat(resolved)
  } catch (error) {
    return { ok: false, path: raw, parent: '', roots, home, entries: [], error: `打不开这个目录：${error?.code ?? error?.message ?? error}` }
  }
  if (!info.isDirectory()) {
    return { ok: false, path: resolved, parent: '', roots, home, entries: [], error: '这是一个文件，不是目录' }
  }
  let listing
  try {
    listing = await readdir(resolved, { withFileTypes: true })
  } catch (error) {
    return { ok: false, path: resolved, parent: '', roots, home, entries: [], error: `读取目录失败：${error?.code ?? error?.message ?? error}` }
  }
  const entries = []
  for (const dirent of listing) {
    if (entries.length >= 800) break
    let isDirectory = dirent.isDirectory()
    if (!isDirectory && dirent.isSymbolicLink()) {
      try {
        isDirectory = (await stat(join(resolved, dirent.name))).isDirectory()
      } catch {
        isDirectory = false
      }
    }
    if (!isDirectory) continue
    entries.push({ name: dirent.name, path: join(resolved, dirent.name) })
  }
  entries.sort((left, right) => left.name.localeCompare(right.name, 'zh-Hans-CN', { numeric: true, sensitivity: 'base' }))
  const parent = dirname(resolved) === resolved ? '' : dirname(resolved)
  return { ok: true, path: resolved, parent, roots, home, entries }
}

function parseFrontmatter(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)
  if (!match) return {}
  const out = {}
  for (const line of match[1].split(/\r?\n/)) {
    const pair = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line)
    if (!pair) continue
    let value = pair[2].trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    if (value && value !== '>' && value !== '|') out[pair[1]] = value
  }
  return out
}

/** 角色/专家定义：<目录>/agents/<id>.md（WorkBuddy 的专家也是这一种文件）。 */
async function collectExpertsInRoot(root, items) {
  // 专家目录不再靠「skills 根的上一级」反推：只要某个技能根不以 `skills` 结尾
  // （自定义根、local 根的 skills 子目录等），dirname 就会指到完全错误的目录。
  // 由 skillRootsFor 显式给出 agentsPath；只有老数据缺这个字段时才回退到旧算法。
  const agentsDir = root.agentsPath || join(dirname(root.path), 'agents')
  const agentEntries = await readdir(agentsDir, { withFileTypes: true }).catch(() => [])
  for (const entry of agentEntries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.md')) continue
    const file = join(agentsDir, entry.name)
    const text = await readFile(file, 'utf8').catch(() => null)
    if (text === null) continue
    const front = parseFrontmatter(text)
    const id = entry.name.replace(/\.md$/i, '')
    items.push({
      kind: 'agent',
      scope: root.scope,
      convention: root.convention,
      rootPath: agentsDir,
      group: `${root.label} · 角色/规范`,
      // 同名冲突排序用：高优先级覆盖低优先级；同档再看 order（越小越优先）
      priority: Number(root.priority ?? 0),
      order: Number(root.order ?? 0),
      sourceLabel: root.label,
      id: `agent:${id}`,
      agentId: id,
      name: front.name || id,
      dirName: id,
      displayName: front.displayName || '',
      profession: front.profession || '',
      description: front.description || '',
      maxTurns: front.maxTurns ? Number(front.maxTurns) || 0 : 0,
      tags: front.tags ? String(front.tags).split(/[,，]/).map((tag) => tag.trim()).filter(Boolean) : [],
      path: file,
      chars: text.length,
    })
  }
  return agentsDir
}

/** 技能目录：技能本体 + 同名目录下的角色/专家文件（.claude/agents/*.md 这类）。 */
async function collectSkillsInRoot(root, items) {
  const entries = await readdir(root.path, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue
    const file = join(root.path, entry.name, 'SKILL.md')
    const text = await readFile(file, 'utf8').catch(() => null)
    if (text === null) continue
    const front = parseFrontmatter(text)
    items.push({
      kind: 'skill',
      scope: root.scope,
      convention: root.convention,
      rootPath: root.path,
      group: root.label,
      id: `${root.label}:${entry.name}`,
      name: front.name || entry.name,
      dirName: entry.name,
      description: front.description || '',
      path: file,
      chars: text.length,
    })
  }
  await collectExpertsInRoot(root, items)
}

/** DeepSeek Harness 通用技能根（跨项目可用）；没有就返回空。 */
function harnessSkillDir(settings = null) {
  const dshHome = dshHomeDir(settings)
  return dshHome ? join(dshHome, 'skills') : ''
}

/** 技能名统一成 kebab-case，顺带挡掉路径穿越。 */
export function slugifySkillName(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
}

/** 生成一份能直接被 DSH 识别的 SKILL.md（frontmatter + 正文）。 */
export function renderSkillMarkdown({ name, description, whenToUse = '', steps = [], notes = [] }) {
  const lines = ['---', `name: ${name}`, `description: ${String(description).replace(/\s+/g, ' ').trim()}`, '---', '', `# ${name}`, '']
  lines.push('## 什么时候用', '', whenToUse || String(description).trim() || '（补一句：什么场景下该用这个技能）', '')
  lines.push('## 怎么做', '')
  const stepLines = (steps ?? []).map((line) => String(line).trim()).filter(Boolean)
  if (stepLines.length) for (const [index, line] of stepLines.entries()) lines.push(`${index + 1}. ${line}`)
  else lines.push('1. （写下这个技能的固定步骤）')
  lines.push('', '## 注意', '')
  const noteLines = (notes ?? []).map((line) => String(line).trim()).filter(Boolean)
  if (noteLines.length) for (const line of noteLines) lines.push(`- ${line}`)
  else lines.push('- （写下易错点/红线）')
  return `${lines.join('\n')}\n`
}

/** 新建技能：默认写进 DeepSeek Harness 通用技能根，也可以写进项目或工作台本地。 */
async function createSkill(config, settings, body) {
  const name = slugifySkillName(body?.name)
  if (!name) return { ok: false, error: '技能名称请用小写字母、数字和连字符（例如 java-code-review）' }
  const description = String(body?.description ?? '').trim()
  if (!description) return { ok: false, error: '请写一句技能描述（AI 靠它判断什么时候用这个技能）' }
  const scope = ['project', 'local'].includes(body?.scope) ? body.scope : 'harness'
  let dir = ''
  if (scope === 'project') {
    const projectDir = String(settings.projectDir ?? '').trim()
    if (!projectDir) return { ok: false, error: '还没选项目目录，先选一个再创建项目内技能' }
    dir = join(projectDir, '.claude', 'skills', name)
  } else if (scope === 'local') {
    const localRoot = workbenchLocalRoot(config)
    if (!localRoot) return { ok: false, error: '取不到工作台配置根，定位不到本地技能目录' }
    dir = join(localRoot, 'skills', name)
  } else {
    const root = harnessSkillDir(settings)
    if (!root) return { ok: false, error: '取不到 DSH_HOME，定位不到 DeepSeek Harness 技能目录' }
    dir = join(root, name)
  }
  const file = join(dir, 'SKILL.md')
  if (existsSync(file) && !body?.overwrite) {
    return { ok: false, error: `技能「${name}」已存在，换个名字或先删掉它`, path: file, exists: true }
  }
  const text = renderSkillMarkdown({
    name,
    description,
    whenToUse: String(body?.whenToUse ?? '').trim(),
    steps: String(body?.steps ?? '').split('\n'),
    notes: String(body?.notes ?? '').split('\n'),
  })
  try {
    await mkdir(dir, { recursive: true })
    await writeFile(file, text, 'utf8')
  } catch (error) {
    return { ok: false, error: `写技能文件失败：${String(error?.message ?? error)}`, path: file }
  }
  return { ok: true, name, scope, path: file, dir, chars: text.length, overwrote: Boolean(body?.overwrite) }
}

async function collectDocs(projectDir, items) {
  if (!projectDir) return
  const standardsDir = join(projectDir, 'doc', 'standards')
  const entries = await readdir(standardsDir, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.md')) continue
    items.push({ id: `doc:${entry.name}`, name: entry.name.replace(/\.md$/i, ''), path: join(standardsDir, entry.name) })
  }
  for (const name of ['AGENTS.md', 'CLAUDE.md']) {
    const file = join(projectDir, name)
    const text = await readFile(file, 'utf8').catch(() => null)
    if (text !== null) items.push({ id: `doc:${name}`, name, path: file })
  }
}

/** 项目内的技能目录约定：与 DSH 技能管理器的项目来源一致，另加 .agent / .code 两个别名。 */
const SKILL_CONVENTIONS = [
  { dir: '.dsh', label: '.dsh（本项目专用）' },
  { dir: '.agents', label: '.agents' },
  { dir: '.agent', label: '.agent' },
  { dir: '.claude', label: '.claude' },
  { dir: '.codex', label: '.codex' },
  { dir: '.code', label: '.code' },
  { dir: '.cursor', label: '.cursor' },
  { dir: '.gemini', label: '.gemini' },
  { dir: '.github', label: '.github' },
  { dir: '.opencode', label: '.opencode' },
  { dir: '', label: 'skills' },
]

/** 用户级（全局）技能目录：环境变量可以改根，和 DSH 技能管理器保持一致。 */
/** 当前这次列表调用所属的设置（只用于环境隔离，如测试把家目录指向临时目录）。 */
let settingsHomeDir = ''

function globalSkillDirs() {
  // 测试或多套 Harness 并存时，用工作台设置把「用户家目录」换掉，避免写到真机目录
  const home = process.env.USERPROFILE || process.env.HOME || settingsHomeDir || ''
  if (!home) return []
  const pick = (envName, fallback) => process.env[envName] || join(home, fallback)
  return [
    { convention: '.agents', label: '全局 skill · .agents（公共 Agent）', path: join(pick('DSH_AGENTS_HOME', '.agents'), 'skills') },
    { convention: '.claude', label: '全局 skill · .claude（Claude）', path: join(pick('DSH_CLAUDE_HOME', '.claude'), 'skills') },
    { convention: '.codex', label: '全局 skill · .codex（Codex）', path: join(pick('DSH_CODEX_HOME', '.codex'), 'skills') },
    { convention: '.gemini', label: '全局 skill · .gemini（Gemini）', path: join(pick('DSH_GEMINI_HOME', '.gemini'), 'skills') },
    { convention: '.cursor', label: '全局 skill · .cursor', path: join(home, '.cursor', 'skills') },
    { convention: '.cc-switch', label: '全局 skill · .cc-switch', path: join(home, '.cc-switch', 'skills') },
    { convention: '.opencode', label: '全局 skill · .opencode', path: join(home, '.opencode', 'skills') },
    { convention: 'skills', label: '全局 skill · 用户 skills 目录', path: join(home, 'skills') },
  ]
}

/**
 * 作用域优先级：同名角色/技能时，**数值大的胜出**。
 * 把原先隐式的 `EXPERT_SCOPE_ORDER` 显式成数值，并插入 local 档（最高）。
 * local = 工作台配置根下的 agents/skills，属于「这台机器上我个人私藏」的那一层。
 */
const SCOPE_PRIORITY = { local: 30, project: 20, custom: 20, global: 10, harness: 10 }

/**
 * 同档内的先后（`order`）用独立编号段，**不要靠 push 顺序碰巧决定**：
 *   -100 段 = local（自成一段，保证它在任何情况下都排在所有其它档之前）
 *      0 段 = 其余各档（按 skillRootsFor 的 push 顺序递增）
 *
 * ⚠️ 两条边界必须分清：
 *   - **「local 最高」由 `priority = 30` 保证**，不是由 order 保证；
 *   - `order` 只用于**同一个 priority 内**定先后（例如 project 与 custom 同为 20）。
 *   若哪天 local 的 priority 被调低到与其它档相同，才会轮到 order 起作用——那时 -100 段
 *   仍能让 local 稳定在前，但**语义已变**，必须重新审视这一处，不要默默依赖。
 */
const ORDER_BASE_LOCAL = -100

/** 来源标签（列表里给用户看「这条从哪来的」）。 */
const SOURCE_LABEL = {
  local: '工作台本地',
  project: '当前项目',
  custom: '自定义目录',
  global: '全局（用户级）',
  harness: 'DeepSeek Harness',
}

/**
 * 每个档位的 `convention`（目录约定名）都必须**有值**，不能传空串：
 * 空串会让「按 convention 判同档先后」在这一档上没有可比值——是测点覆盖不到的空洞，
 * 且 shadowed 里对应条目也会是空串，界面上分不清「来自哪个约定目录」。
 *   local   → 'workbench'（工作台自有目录，与 .claude / .codex 这些约定同构）
 *   harness → 'dsh'      （DSH 自身的 skills 根）
 *   custom  → 'custom'   （主机/设置里额外加的目录）
 * 有真实目录名的档（project / global）继续用目录名本身。
 */
const FALLBACK_CONVENTION = { local: 'workbench', harness: 'dsh', custom: 'custom' }

/**
 * D-67：`harness` / `custom` 的 convention 由 `''` 变成显式值（`'dsh'` / `'custom'`），
 * 是**有意行为**，不是修 D-62 时的副产品：
 *   - 旧值 `''` 会让前端筛选器把它们过滤掉（`if (root.convention)` 对空串为假），
 *     这两档在「按目录约定筛选」里**永远选不到**——有人已在 client.js 里写过绕过它的防御代码，
 *     说明空串一直是麻烦，不是设计。
 *   - `push` 的第二个形参就叫 `convention`，传 `''` 不是「声明这一档没有约定」，而是「懒得填」。
 * 判断「该回退还是该保留」的标准是**旧值有没有语义**，不是「调用点改没改」。
 * 改动后的完整对照见 CHANGELOG 的 D-67 条目。
 */
export function conventionFilterValues(roots) {
  // 前后端 + 测试共用一处真源：哪些 convention 值该出现在「按目录约定筛选」里。
  // 放到这里而不是各写一份——否则测试复制前端实现去「验」前端，前端一改断言就漂移。
  const seen = []
  for (const root of roots ?? []) {
    if (root.convention && !seen.includes(root.convention)) seen.push(root.convention)
  }
  return seen
}

/**
 * convention → 人话（筛选器里显示这个，不显示目录名）。
 * 注意与 SOURCE_LABEL 的区别：SOURCE_LABEL 按 **scope** 分，这里按 **convention** 分。
 */
export const CONVENTION_LABEL = {
  workbench: '工作台本地',
  dsh: 'DeepSeek Harness 通用',
  custom: '自定义目录',
  skills: '用户 skills 目录',
  '.agents': '.agents（公共 Agent）',
  '.agent': '.agent',
  '.claude': '.claude（Claude）',
  '.codex': '.codex（Codex）',
  '.code': '.code',
  '.cursor': '.cursor',
  '.dsh': '.dsh（本项目专用）',
  '.gemini': '.gemini（Gemini）',
  '.github': '.github',
  '.opencode': '.opencode',
  '.cc-switch': '.cc-switch',
}

/**
 * 工作台本地角色根：`WORKBENCH_AGENTS_HOME` 优先（测试用，不要复用 DSH_HOME——
 * 那是 harness 根，混用会把本地角色和通用技能撞在一起），否则取工作台配置根。
 *
 * 约定目录结构（agents 与 skills 平级，不是 skills/agents/）：
 *   <root>/agents/<id>.md
 *   <root>/skills/
 */
function workbenchLocalRoot(config) {
  const explicit = String(process.env.WORKBENCH_AGENTS_HOME ?? '').trim()
  if (explicit) return explicit
  return String(config?.root ?? '').trim()
}

function skillRootsFor(config, settings) {
  settingsHomeDir = String(settings?.homeDir ?? '')
  const roots = []
  let order = 0
  const push = (scope, convention, label, path, note = '', agentsPath = '') => {
    if (!path) return
    const key = resolve(path).toLowerCase()
    if (roots.some((root) => resolve(root.path).toLowerCase() === key)) return
    roots.push({
      scope,
      // 兜住空串：见 FALLBACK_CONVENTION 的注释（每一档都要有可比的约定名）
      convention: convention || FALLBACK_CONVENTION[scope] || scope,
      label,
      path,
      note,
      // 坑1：专家目录必须显式给出。不能靠 dirname(path) 反推——技能根不以 `skills`
      // 结尾时（自定义根、local 根的 skills 子目录）反推会指到完全错误的目录。
      agentsPath: agentsPath || join(dirname(path), 'agents'),
      priority: SCOPE_PRIORITY[scope] ?? 0,
      // local 用独立编号段；其它档按 push 顺序。见 ORDER_BASE_LOCAL 的注释。
      order: scope === 'local' ? ORDER_BASE_LOCAL : order++,
      exists: existsSync(path),
    })
  }
  // 0) 工作台本地（最高优先级）：用户自己在这台机器上放的角色
  // convention 由 FALLBACK_CONVENTION 兜成 'workbench'（不传空串）：
  // 这样「按 convention 判档位」在每一档都有可比值，shadowed 里的 local 条目也不会是空串。
  const localRoot = workbenchLocalRoot(config)
  if (localRoot) {
    push('local', 'workbench', SOURCE_LABEL.local, join(localRoot, 'skills'), '工作台本地角色与技能（优先级最高，覆盖同名角色）', join(localRoot, 'agents'))
  }
  // 1) DeepSeek Harness 自己的技能根：跨项目通用，也是「新建技能」默认写入的位置
  const harness = harnessSkillDir(settings)
  if (harness) push('harness', '', 'DeepSeek Harness · 通用技能', harness, 'DSH 全局技能根，任何项目都能用')
  // 2) 全局（用户级）约定目录
  for (const entry of globalSkillDirs()) push('global', entry.convention, entry.label, entry.path)
  // 3) 项目内约定目录
  const projectDir = settings.projectDir
  if (projectDir) {
    for (const convention of SKILL_CONVENTIONS) {
      const path = convention.dir ? join(projectDir, convention.dir, 'skills') : join(projectDir, 'skills')
      push('project', convention.dir || 'skills', `项目 skill · ${convention.label}`, path)
    }
  }
  // 4) 自定义目录（主机配置或工作台设置里加的）
  for (const extra of config.skillsRoots ?? []) push('custom', '', '自定义 skill', extra)
  for (const extra of settings.skillsRoots ?? []) push('custom', '', '自定义 skill', extra)
  return roots
}

async function listSkills(config, settings) {
  const roots = skillRootsFor(config, settings)
  const items = []
  for (const root of roots) {
    if (!root.exists) continue
    await collectSkillsInRoot(root, items)
  }
  const docs = []
  await collectDocs(settings.projectDir, docs)
  const summary = {}
  // 注意：这里的 summary 是**数组**（Object.values），listExperts 那边是**对象**。
  // client.js 里技能面板用 `data?.summary ?? []` 取这个数组，改动时两边不能混。
  for (const scope of ['local', 'harness', 'global', 'project', 'custom']) summary[scope] = { scope, roots: 0, exists: 0, skills: 0, agents: 0 }
  for (const root of roots) {
    const bucket = summary[root.scope]
    if (!bucket) continue
    bucket.roots += 1
    if (root.exists) bucket.exists += 1
  }
  for (const item of items) {
    const bucket = summary[item.scope]
    if (!bucket) continue
    if (item.kind === 'agent') bucket.agents += 1
    else bucket.skills += 1
  }
  return {
    roots,
    items,
    docs,
    projectDir: settings.projectDir,
    harnessSkillDir: harnessSkillDir(settings),
    summary: Object.values(summary),
    // 筛选项由服务端算好一并下发：前端与测试都读这一个值，不再各自复算一遍
    // （复算 = 把前端实现抄进测试里，前端一改断言就漂移）。
    conventions: conventionFilterValues(roots),
    conventionLabels: CONVENTION_LABEL,
  }
}

async function readSkillFile(config, settings, target) {
  const wanted = String(target ?? '').trim()
  if (!wanted) return { ok: false, error: '缺少文件路径' }
  const listing = await listSkills(config, settings)
  const allowed = [
    ...listing.items.map((item) => item.path),
    ...listing.docs.map((item) => item.path),
  ]
  let hit = allowed.find((path) => resolve(path) === resolve(wanted))
  if (!hit) {
    // 专家也在这个面板里点开预览，但专家是 .md 角色定义文件，不在技能/规范清单里。
    // 以前漏了这一步，点专家就报「不在可读范围内」。补上：只放行「专家库扫出来过的那几条路径」，
    // 不按目录放行，免得变成任意文件读取。
    const expertListing = await listExperts(config, settings).catch(() => null)
    // 被同名高优先级角色覆盖掉的那几份也要能点开——否则界面上看得见「同名还在」却点了没反应。
    // shadowed[].path 是同一次扫盘扫出来的路径，同样不构成任意文件读取。
    const expertPaths = [
      ...(expertListing?.experts ?? []).flatMap((expert) => [
        expert.path,
        ...(expert.shadowed ?? []).map((entry) => entry.path),
      ]),
      ...(expertListing?.teams ?? []).map((team) => team.path),
    ].filter(Boolean)
    hit = expertPaths.find((path) => resolve(String(path)) === resolve(wanted))
    if (!hit) return { ok: false, error: '该路径不在本工作台可读的技能/规范/专家范围内' }
  }
  const text = await readFile(hit, 'utf8').catch(() => null)
  if (text === null) return { ok: false, error: '文件读不到' }
  return { ok: true, path: hit, text }
}

/* -------------------------------------------- 专家 / 专家团（参考 WorkBuddy） */

/**
 * DSH_HOME 落在哪：宿主进程通常不注入这个环境变量，但一定会注入 DSH_PROFILE_DIR
 * （用户级 profile 目录，通常就是 <DSH_HOME>/profiles/<name>）。
 * 这里按这个关系反推，避免「AI 直接创建」完稿了却写不进盘。
 */
function dshHomeDir(settings = null) {
  const explicit = String(process.env.DSH_HOME ?? '').trim()
  if (explicit) return explicit
  const profileDir = String(process.env.DSH_PROFILE_DIR ?? '').trim()
  if (profileDir) {
    const parent = dirname(profileDir)
    if (basename(parent) === 'profiles') return dirname(parent)
  }
  // 工作台设置里的 dshHome 优先（测试、或多套 Harness 并存时靠它指路）
  const configured = String(settings?.dshHome ?? '').trim()
  if (configured) return configured
  const home = String(process.env.USERPROFILE || process.env.HOME || settingsHomeDir || '').trim()
  return home ? join(home, '.dsh') : ''
}

/**
 * 角色文件写哪：
 *   local    = 工作台本地（WORKBENCH_AGENTS_HOME 或 config.root，优先级最高）
 *   project  = <项目>/<约定>/agents（默认 .claude）
 *   其它     = DSH_HOME/agents（通用）
 */
function expertDirFor(scope, convention, settings, config = null) {
  if (scope === 'local') {
    const localRoot = workbenchLocalRoot(config)
    return localRoot ? join(localRoot, 'agents') : ''
  }
  if (scope === 'project') {
    const projectDir = String(settings.projectDir ?? '').trim()
    if (!projectDir) return ''
    const safe = SKILL_CONVENTIONS.some((entry) => entry.dir && entry.dir === convention) ? convention : '.claude'
    return join(projectDir, safe, 'agents')
  }
  const home = dshHomeDir(settings)
  return home ? join(home, 'agents') : ''
}

function expertTargets(config, settings) {
  return {
    local: { dir: expertDirFor('local', '', settings, config), label: '工作台本地角色（优先级最高，覆盖同名）' },
    harness: { dir: expertDirFor('harness', '', settings), label: 'DeepSeek Harness 通用专家（所有项目可用）' },
    project: { dir: expertDirFor('project', '.claude', settings), label: '当前项目专家（写进 <.claude>/agents）' },
  }
}

/** 专家团清单文件：通用放 DSH_HOME/experts，项目放 <项目>/.dsh/experts。 */
function teamFiles(config, settings) {
  const projectDir = String(settings.projectDir ?? '').trim()
  const list = []
  const dshHome = dshHomeDir(settings)
  if (dshHome) list.push({ scope: 'harness', path: join(dshHome, 'experts', 'teams.json'), label: 'DeepSeek Harness 通用专家团' })
  if (projectDir) list.push({ scope: 'project', path: join(projectDir, '.dsh', 'experts', 'teams.json'), label: '当前项目专家团' })
  return list
}

async function readTeamFile(file) {
  const raw = await readFile(file.path, 'utf8').catch(() => null)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    const teams = Array.isArray(parsed?.teams) ? parsed.teams : []
    return teams
      .filter((team) => team && typeof team.id === 'string' && team.id)
      .map((team) => ({
        kind: 'team',
        scope: file.scope,
        path: file.path,
        id: String(team.id),
        name: String(team.name || team.id),
        profession: String(team.profession || ''),
        description: String(team.description || ''),
        lead: String(team.lead || ''),
        members: Array.isArray(team.members) ? team.members.map(String) : [],
        flow: Array.isArray(team.flow) ? team.flow.map(String) : [],
        createdAt: String(team.createdAt || ''),
      }))
  } catch {
    return []
  }
}

/**
 * 角色冲突裁决：**priority 降序 → order 升序 → agentId**，同名只留第一条。
 * 原先是 `EXPERT_SCOPE_ORDER` 常量单独一套序表，和 skillRootsFor 的 push 顺序各说各话；
 * 现在统一由 root.priority / root.order 表达，避免两套表漂移。
 */
async function listExperts(config, settings) {
  const roots = skillRootsFor(config, settings)
  const found = []
  const agentDirs = []
  for (const root of roots) {
    // 技能目录可能还没建，但 agents 目录里可能已经有角色：所以这里不看 root.exists
    const dir = await collectExpertsInRoot(root, found)
    if (dir) agentDirs.push({ scope: root.scope, convention: root.convention, label: root.label, path: dir, exists: existsSync(dir), priority: root.priority })
  }
  const ranked = [...found].sort((a, b) => {
    const byPriority = (b.priority ?? 0) - (a.priority ?? 0)
    if (byPriority !== 0) return byPriority
    const byOrder = (a.order ?? 0) - (b.order ?? 0)
    if (byOrder !== 0) return byOrder
    // 稳定：同档再同名时按 agentId 排，保证输出可复现
    return String(a.agentId).localeCompare(String(b.agentId))
  })
  const byId = new Map()
  const experts = []
  for (const expert of ranked) {
    const hit = byId.get(expert.agentId)
    if (hit) {
      // 被覆盖的那份：只留路径（alsoIn，向后兼容）+ 带来源信息的 shadowed（面板要能点开、能显示来源）
      hit.alsoIn = [...(hit.alsoIn ?? []), expert.path]
      hit.shadowed = [
        ...(hit.shadowed ?? []),
        {
          scope: expert.scope,
          path: expert.path,
          priority: expert.priority,
          order: expert.order,
          label: expert.sourceLabel ?? expert.scope,
          convention: expert.convention,
        },
      ]
      continue
    }
    const copy = { ...expert, shadowed: [] }
    byId.set(expert.agentId, copy)
    experts.push(copy)
  }
  const teams = []
  for (const file of teamFiles(config, settings)) teams.push(...(await readTeamFile(file)))
  const summary = { local: 0, harness: 0, global: 0, project: 0, custom: 0 }
  for (const expert of experts) if (expert.scope in summary) summary[expert.scope] += 1
  return {
    experts,
    teams,
    agentDirs,
    summary,
    duplicates: found.length - experts.length,
    selected: String(settings.expert ?? ''),
    targets: expertTargets(config, settings),
    // 「交给 AI 完善并创建」要把落盘位置原样告诉 agent，所以把专家团清单文件的绝对路径也带出去。
    teamFiles: teamFiles(config, settings),
    projectDir: settings.projectDir,
  }
}

/** 生成一份专家角色定义（frontmatter 用扁平键，正文参考 WorkBuddy 的四段式）。 */
export function renderExpertMarkdown({ id, name, displayName = '', profession = '', description, maxTurns = 0, abilities = [], flow = [], outputs = [], cautions = [] }) {
  const lines = ['---', `name: ${id}`, `description: ${String(description).replace(/\s+/g, ' ').trim()}`, `displayName: ${displayName || name || id}`, `profession: ${profession || name || id}`]
  if (Number(maxTurns) > 0) lines.push(`maxTurns: ${Number(maxTurns)}`)
  lines.push('---', '', `# ${displayName || name || id} · ${profession || name || id}`, '')
  lines.push(String(description).trim(), '')
  const section = (title, items, fallback) => {
    lines.push(`## ${title}`, '')
    const list = (items ?? []).map((line) => String(line).trim()).filter(Boolean)
    if (list.length) for (const [index, line] of list.entries()) lines.push(`${index + 1}. ${line}`)
    else lines.push(fallback)
    lines.push('')
  }
  section('核心能力', abilities, '1. （写下这个专家最擅长的几件事）')
  section('工作流程', flow, '1. （写下他接到需求后的固定步骤）')
  section('输出规范', outputs, '1. （写下他交付时要给什么：结构、字段、示例）')
  section('注意事项', cautions, '1. （写下他的红线与不越界的地方）')
  return `${lines.join('\n')}`
}

async function createExpert(config, settings, body) {
  const id = slugifySkillName(body?.id || body?.name)
  if (!id) return { ok: false, error: '专家标识请用小写字母、数字和连字符（例如 java-backend-expert）' }
  const description = String(body?.description ?? '').trim()
  if (!description) return { ok: false, error: '请写一句这个专家是干什么的（AI 靠它判断什么时候请他）' }
  const scope = ['project', 'local'].includes(body?.scope) ? body.scope : 'harness'
  const dir = expertDirFor(scope, String(body?.convention || '.claude'), settings, config)
  if (!dir) {
    return {
      ok: false,
      error: {
        project: '还没选项目目录，选一个再创建项目专家',
        local: '取不到工作台配置根，定位不到本地角色目录',
        harness: '取不到 DSH_HOME，定位不到通用专家目录',
      }[scope],
    }
  }
  // 兜底：角色写在 <root>/agents，工作台是按「同级的 skills 目录」一起扫的。
  // 没有 skills 时扫得到角色、但面板分组会缺一条；这里顺手建一个空目录。
  // 注意：**只在写入路径上建**，扫描（打开面板）绝不造目录。
  if (scope === 'harness' || scope === 'local') {
    const skillsDir = join(dirname(dir), 'skills')
    if (!existsSync(skillsDir)) await mkdir(skillsDir, { recursive: true }).catch(() => {})
  }
  const convention = scope === 'project' ? String(body?.convention || '.claude') : ''
  const file = join(dir, `${id}.md`)
  if (existsSync(file) && !body?.overwrite) return { ok: false, error: `专家「${id}」已存在，换个标识或先删掉它`, path: file, exists: true }
  const text = renderExpertMarkdown({
    id,
    name: String(body?.name ?? '').trim(),
    displayName: String(body?.displayName ?? '').trim(),
    profession: String(body?.profession ?? '').trim(),
    description,
    maxTurns: Number(body?.maxTurns ?? 0) || 0,
    abilities: String(body?.abilities ?? '').split('\n'),
    flow: String(body?.flow ?? '').split('\n'),
    outputs: String(body?.outputs ?? '').split('\n'),
    cautions: String(body?.cautions ?? '').split('\n'),
  })
  try {
    await mkdir(dir, { recursive: true })
    await writeFile(file, text, 'utf8')
  } catch (error) {
    return { ok: false, error: `写专家文件失败：${String(error?.message ?? error)}`, path: file }
  }
  return { ok: true, kind: 'expert', id, scope, convention, path: file, chars: text.length, overwrote: Boolean(body?.overwrite) }
}

async function createTeam(config, settings, body) {
  const id = slugifySkillName(body?.id || body?.name)
  if (!id) return { ok: false, error: '专家团标识请用小写字母、数字和连字符（例如 hr-delivery-team）' }
  const name = String(body?.name ?? '').trim() || id
  const scope = body?.scope === 'project' ? 'project' : 'harness'
  const file = teamFiles(config, settings).find((entry) => entry.scope === scope)
  if (!file) return { ok: false, error: scope === 'project' ? '还没选项目目录，选一个再建项目专家团' : '取不到 DSH_HOME，定位不到通用专家团目录' }
  const listing = await listExperts(config, settings)
  const known = new Map(listing.experts.map((expert) => [expert.agentId, expert]))
  const members = [...new Set((Array.isArray(body?.members) ? body.members : []).map((value) => slugifySkillName(value)).filter(Boolean))]
  const missing = members.filter((member) => !known.has(member))
  if (missing.length) return { ok: false, error: `这些专家还没找到：${missing.join('、')}（先创建专家，或从列表里选）` }
  if (!members.length) return { ok: false, error: '专家团至少要有 1 名专家' }
  const lead = slugifySkillName(body?.lead) || members[0]
  if (!members.includes(lead)) members.unshift(lead)
  const existing = await readTeamFile(file)
  const team = {
    id,
    name,
    profession: String(body?.profession ?? '').trim(),
    description: String(body?.description ?? '').trim(),
    lead,
    members,
    flow: String(body?.flow ?? '').split('\n').map((line) => line.trim()).filter(Boolean),
    createdAt: new Date().toISOString(),
  }
  const kept = existing.filter((entry) => entry.id !== id)
  if (existing.some((entry) => entry.id === id) && !body?.overwrite) return { ok: false, error: `专家团「${id}」已存在，勾上覆盖再建`, path: file.path, exists: true }
  const payload = { version: 1, updatedAt: new Date().toISOString(), teams: [...kept.map(({ kind, scope: _s, path: _p, ...rest }) => rest), team] }
  try {
    await mkdir(dirname(file.path), { recursive: true })
    await writeFile(file.path, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
  } catch (error) {
    return { ok: false, error: `写专家团失败：${String(error?.message ?? error)}`, path: file.path }
  }
  return { ok: true, kind: 'team', id, scope, path: file.path, members, lead, overwrote: Boolean(body?.overwrite) }
}

/* ------------------------------------------------- 飞书文档（文档信息） */

/** 从粘贴的飞书链接/token 里认出文档坐标（/docx/、/docs/、/wiki/、/file/ 都收）。 */
export function parseDocInput(input) {
  const text = String(input ?? '').trim()
  if (!text) return { doc: '', kind: '', url: '' }
  if (/^https?:/i.test(text)) {
    const hit = /\/(docx|docs|wiki|file)\/([A-Za-z0-9]+)/.exec(text)
    return { doc: hit ? hit[2] : '', kind: hit ? hit[1] : '', url: text }
  }
  const token = text.split(/[\s,|]+/).filter(Boolean)[0] ?? ''
  return { doc: /^[A-Za-z0-9_-]{6,}$/.test(token) ? token : '', kind: '', url: '' }
}

/**
 * `lark-cli docs +fetch` 的返回 -> { title, text }。
 * 成功：{ ok:true, data:{ document:{ document_id, revision_id, content, tips } } }
 * 失败：{ ok:false, error:{ type, subtype, code, message, hint } }（授权类的 JSON 走 stderr）
 */
export function parseDocPayload(stdout) {
  const raw = String(stdout ?? '').trim()
  let parsed = null
  try {
    parsed = JSON.parse(raw)
  } catch {
    parsed = null
  }
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'lark-cli 没返回可解析的 JSON', detail: raw.slice(0, 600) }
  }
  if (parsed.ok === false) {
    const error = parsed.error ?? {}
    return {
      ok: false,
      error: String(error.message || error.subtype || '读取飞书文档失败'),
      detail: `type=${error.type ?? '?'} code=${error.code ?? '?'}`,
      hint: String(error.hint ?? ''),
      source: 'lark-cli',
    }
  }
  const document = parsed?.data?.document ?? {}
  const content = String(document.content ?? '')
  const titleTag = /<title>([\s\S]*?)<\/title>/i.exec(content)
  const heading = /^#{1,3}\s+(.+)$/m.exec(content)
  const title = String(titleTag ? titleTag[1] : heading ? heading[1] : '').trim()
  const text = content.replace(/<title>[\s\S]*?<\/title>/i, '').trim()
  return {
    ok: true,
    documentId: String(document.document_id ?? ''),
    revision: Number(document.revision_id ?? 0) || 0,
    title,
    text,
    chars: text.length,
    tips: String(document.tips ?? ''),
  }
}

const DOC_SCOPES = ['full', 'outline', 'keyword']

function safeFilePart(value, fallback = 'doc') {
  return String(value ?? '').replace(/[^\w.-]/g, '_') || fallback
}

function docsIndexFile(config) {
  return join(config.root, 'docs.json')
}

function docsContentDir(config) {
  return join(config.root, 'docs')
}

/** 已拉取过的文档清单（只记来源与标题，不记凭证）。 */
async function readDocs(config) {
  try {
    const parsed = JSON.parse(await readFile(docsIndexFile(config), 'utf8'))
    const items = Array.isArray(parsed?.items) ? parsed.items : []
    return items
      .filter((item) => item && typeof item.id === 'string' && item.id)
      .map((item) => ({
        id: String(item.id),
        title: String(item.title ?? ''),
        url: String(item.url ?? ''),
        kind: String(item.kind ?? ''),
        revision: Number(item.revision ?? 0) || 0,
        chars: Number(item.chars ?? 0) || 0,
        addedAt: String(item.addedAt ?? ''),
      }))
  } catch {
    return []
  }
}

async function writeDocs(config, items) {
  await mkdir(dirname(docsIndexFile(config)), { recursive: true })
  await writeFile(docsIndexFile(config), `${JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), items }, null, 2)}\n`, 'utf8')
  return items
}

/** 拉一篇飞书文档：lark-cli docs +fetch -> 正文落盘 + 记进清单。 */
async function fetchFeishuDoc(config, body) {
  const input = String(body?.input ?? '').trim()
  const parsed = parseDocInput(input)
  if (!parsed.doc) return { ok: false, error: '请粘贴飞书文档链接（/docx/ 或 /wiki/），或直接给文档 token' }
  const scope = DOC_SCOPES.includes(body?.scope) ? body.scope : 'full'
  const identity = String(body?.identity ?? '').trim() || config.identity || 'user'
  const larkCli = await resolveLarkCli(config.larkCli)
  const wrapper = shellWrapper(larkCli)
  const args = ['docs', '+fetch', '--doc', parsed.doc, '--doc-format', 'markdown', '--scope', scope, '--as', identity]
  if (scope === 'keyword' && body?.keyword) args.push('--keyword', String(body.keyword))
  const command = `lark-cli docs +fetch --doc ${parsed.doc} --doc-format markdown --scope ${scope} --as ${identity}`
  const result = await runLark(wrapper, args)
  // 授权/权限类的 JSON 走 stderr，业务成功走 stdout：两边都试一遍再决定报错。
  const payload = parseDocPayload(result.stdout).ok ? parseDocPayload(result.stdout) : parseDocPayload(result.stderr)
  if (!payload.ok) {
    if (!result.ok && /not JSON|没返回可解析/.test(String(payload.error))) {
      return { ok: false, error: '读取飞书文档失败', detail: (result.stderr || result.stdout || '').trim().slice(0, 1200), command }
    }
    return { ok: false, error: payload.error, detail: payload.detail, hint: payload.hint, command }
  }
  if (!payload.text) {
    return { ok: false, error: '这篇文档没读到正文（可能是空文档或没有权限）', command, revision: payload.revision }
  }
  const id = payload.documentId || parsed.doc
  const dir = docsContentDir(config)
  try {
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, `${safeFilePart(id)}.md`), `${payload.text}\n`, 'utf8')
  } catch (error) {
    return { ok: false, error: `文档正文落盘失败：${String(error?.message ?? error)}` }
  }
  const item = {
    id,
    title: payload.title || input.slice(0, 60),
    url: parsed.url || input,
    kind: parsed.kind,
    revision: payload.revision,
    chars: payload.chars,
    addedAt: new Date().toISOString(),
  }
  const items = await readDocs(config)
  const next = [item, ...items.filter((entry) => entry.id !== id)]
  await writeDocs(config, next)
  return { ok: true, item, items: next, text: payload.text, chars: payload.chars, revision: payload.revision, scope, command }
}

async function readDocContent(config, id) {
  const wanted = String(id ?? '').trim()
  if (!wanted) return { ok: false, error: '缺少文档 id' }
  const items = await readDocs(config)
  const item = items.find((entry) => entry.id === wanted)
  if (!item) return { ok: false, error: '这篇文档不在已拉取清单里' }
  const text = await readFile(join(docsContentDir(config), `${safeFilePart(item.id)}.md`), 'utf8').catch(() => null)
  if (text === null) return { ok: false, error: '正文文件读不到，重新拉取一次即可' }
  return { ok: true, item, text }
}

async function removeDoc(config, id) {
  const wanted = String(id ?? '').trim()
  const items = await readDocs(config)
  const next = items.filter((entry) => entry.id !== wanted)
  await rm(join(docsContentDir(config), `${safeFilePart(wanted)}.md`), { force: true }).catch(() => {})
  await writeDocs(config, next)
  return { ok: true, items: next }
}

/* ----------------------------------------- 专家团全流程（需求→开发→评审→QA） */

/**
 * 四段固定流程；role 是本机已有的专家角色标识（DSH_HOME/agents/<role>.md）。
 * needsEvidence：这一段必须能落成凭据，界面上会提示；没凭据也能完成，但会记成 done_unverified。
 * required：v4.2 恒为 true，等 v4.3 做「阶段可裁剪」时才会真正参与完成度分母。
 */
export const FLOW_STAGES = [
  { id: 'analyze', name: '需求分析', role: 'product-requirement-expert', needsEvidence: true, required: true },
  { id: 'develop', name: '代码开发', role: 'fullstack-architect', needsEvidence: true, required: true },
  { id: 'review', name: '代码评审', role: 'code-review-expert', needsEvidence: true, required: true },
  { id: 'qa', name: 'QA 测试', role: 'qa-test-expert', needsEvidence: true, required: true },
]

export const FLOW_STATUS = [
  { id: 'pending', label: '待开始' },
  { id: 'running', label: '进行中' },
  { id: 'done', label: '已完成' },
  { id: 'done_unverified', label: '已完成 · 无凭据' },
  { id: 'blocked', label: '受阻' },
]

/**
 * 凭据的种类。刻意把「备注」排除在外：一句「已完成」不是凭据，一段人写的说明也不是。
 * 只有命令输出 / 文件清单 / 测试结果 / 链接 / spec 文档路径算。
 */
export const FLOW_EVIDENCE_KINDS = [
  { id: 'command', label: '命令', hint: '跑过的命令 + 输出摘要' },
  { id: 'files', label: '文件', hint: '改动的文件清单（如 git diff --stat）' },
  { id: 'test', label: '测试', hint: '用例数 / 通过失败条数' },
  { id: 'url', label: '链接', hint: 'PR / CI / 构建结果链接' },
  { id: 'spec', label: '规格', hint: '项目里 skill 产出的 spec 文档路径' },
]

const FLOW_STATUS_IDS = FLOW_STATUS.map((entry) => entry.id)
const FLOW_EVIDENCE_KIND_IDS = FLOW_EVIDENCE_KINDS.map((entry) => entry.id)
const EVIDENCE_MAX_CHARS = 200

export function flowStageName(stageId) {
  return FLOW_STAGES.find((entry) => entry.id === stageId)?.name ?? String(stageId ?? '')
}

/** 「已完成 · 无凭据」也推进进度，但它不是有证据的完成 —— 台账里要分开数。 */
export function isStageDone(stage) {
  return stage?.status === 'done' || stage?.status === 'done_unverified'
}

/** 一条流水线的阶段完成度（已完成 / 全部）。 */
export function flowPercent(flow) {
  const stages = flow?.stages ?? []
  if (!stages.length) return 0
  const done = stages.filter(isStageDone).length
  return Math.round((done / stages.length) * 100)
}

/** 台账口径：这条流水线有几条凭据、几个阶段是「无凭据完成」的。 */
export function flowEvidenceStats(flow) {
  const stages = flow?.stages ?? []
  const evidence = stages.reduce((sum, stage) => sum + (Array.isArray(stage.evidence) ? stage.evidence.length : 0), 0)
  const unverified = stages.filter((stage) => stage.status === 'done_unverified').length
  const done = stages.filter(isStageDone).length
  return { evidence, unverified, done, stages: stages.length }
}

/** 事件流 -> 最新流水线（每个 id 一条，附各阶段状态）。 */
export function foldFlows(events) {
  const map = new Map()
  for (const event of events) {
    if (!event || typeof event !== 'object' || !event.id) continue
    if (event.type === 'create') {
      const ids = (Array.isArray(event.stages) && event.stages.length ? event.stages : FLOW_STAGES.map((stage) => stage.id)).map(String)
      map.set(String(event.id), {
        id: String(event.id),
        at: String(event.at ?? ''),
        title: String(event.title ?? ''),
        recordId: String(event.recordId ?? ''),
        tableKey: String(event.tableKey ?? ''),
        team: String(event.team ?? ''),
        teamName: String(event.teamName ?? ''),
        // v4.4：老流水线没有这个字段，一律按「单会话执行」；只有显式 true 才走 AgentTeams。
        teamMode: event.teamMode === true || event.teamMode === 'true',
        stages: ids.map((id) => ({ id, status: 'pending', note: '', at: '', evidence: [] })),
      })
      continue
    }
    const flow = map.get(String(event.id))
    if (!flow) continue
    if (event.type === 'stage') {
      const stage = flow.stages.find((entry) => entry.id === event.stage)
      if (!stage) continue
      if (FLOW_STATUS_IDS.includes(event.status)) stage.status = event.status
      if (event.note !== undefined) stage.note = String(event.note)
      stage.at = String(event.at ?? '')
      flow.updatedAt = String(event.at ?? '')
    }
    if (event.type === 'evidence') {
      // 凭据是追加式的：先贴凭据再标完成、或反过来都行。老事件没有 evidence 字段就当没贴。
      const stage = flow.stages.find((entry) => entry.id === event.stage)
      if (!stage) continue
      const kind = FLOW_EVIDENCE_KIND_IDS.includes(event.kind) ? event.kind : 'command'
      const summary = String(event.summary ?? '').trim().slice(0, EVIDENCE_MAX_CHARS)
      if (!summary) continue
      stage.evidence = [
        ...(stage.evidence ?? []),
        { kind, summary, ref: String(event.ref ?? '').slice(0, 300), at: String(event.at ?? '') },
      ]
      flow.updatedAt = String(event.at ?? '')
    }
    if (event.type === 'evidence-remove') {
      const stage = flow.stages.find((entry) => entry.id === event.stage)
      if (!stage) continue
      const targetAt = String(event.targetAt ?? '')
      stage.evidence = (stage.evidence ?? []).filter((entry) => entry.at !== targetAt)
      flow.updatedAt = String(event.at ?? '')
    }
    if (event.type === 'remove') flow.removed = true
  }
  return [...map.values()]
    .filter((flow) => !flow.removed)
    .sort((a, b) => String(b.updatedAt ?? b.at).localeCompare(String(a.updatedAt ?? a.at)))
}

function flowsFile(config) {
  return join(config.root, 'flows.jsonl')
}

async function readFlows(config) {
  const text = await readFile(flowsFile(config), 'utf8').catch(() => '')
  const events = text
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line)
      } catch {
        return null
      }
    })
    .filter(Boolean)
  return foldFlows(events)
}

async function appendFlow(config, event) {
  await mkdir(dirname(flowsFile(config)), { recursive: true })
  await appendFile(flowsFile(config), `${JSON.stringify(event)}\n`, 'utf8')
  return event
}

/* --------------------------------- 项目里的 spec 文档（开发 skill 产出，工作台只认不造） */

/**
 * spec 不由本工作台生成 —— 它来自项目里的开发 skill 流程（dev-task-sync 的 .dev-tasks/、
 * OpenSpec 的 openspec/changes/、Spec Kit 的 specs/ 等）。工作台做三件事：
 * 认出来、允许作为「规格」类凭据引用、对验收标准做一次「能不能失败」的机械检查。
 */
const SPEC_DIRS = [
  { dir: 'specs', label: 'specs/' },
  { dir: 'openspec/specs', label: 'openspec/specs/' },
  { dir: 'openspec/changes', label: 'openspec/changes/' },
  { dir: '.dev-tasks', label: '.dev-tasks/（dev-task-sync 产出）' },
  { dir: 'doc/specs', label: 'doc/specs/' },
  { dir: 'docs/specs', label: 'docs/specs/' },
]

const SPEC_ROOT_PATTERNS = [/\.spec\.md$/i, /^requirements\.md$/i, /^spec\.md$/i]
const SPEC_MAX_DEPTH = 4
const SPEC_MAX_FILES = 120
const SPEC_MAX_BYTES = 200 * 1024
const SPEC_SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'coverage', 'target', 'vendor'])

async function collectSpecFiles(rootDir, items, depth = 0) {
  if (depth > SPEC_MAX_DEPTH || items.length >= SPEC_MAX_FILES) return
  const entries = await readdir(rootDir, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    if (items.length >= SPEC_MAX_FILES) return
    const name = String(entry.name ?? '')
    if (!name) continue
    if (entry.isDirectory()) {
      if (name.startsWith('.') || SPEC_SKIP_DIRS.has(name)) continue
      await collectSpecFiles(join(rootDir, name), items, depth + 1)
      continue
    }
    if (!entry.isFile() || !/\.md$/i.test(name)) continue
    const path = join(rootDir, name)
    const info = await stat(path).catch(() => null)
    if (!info || info.size > SPEC_MAX_BYTES) continue
    if (items.some((item) => resolve(item.path) === resolve(path))) continue
    items.push({ path, name, bytes: info.size, mtime: info.mtime.toISOString() })
  }
}

export async function listSpecFiles(config, settings) {
  const projectDir = String(settings?.projectDir ?? '').trim()
  if (!projectDir) {
    return { ok: false, error: '先在设置里选项目目录，才能扫项目里 skill 产出的 spec 文档', items: [], roots: [] }
  }
  const items = []
  const roots = []
  for (const entry of SPEC_DIRS) {
    const dir = join(projectDir, entry.dir)
    const before = items.length
    if (existsSync(dir)) {
      await collectSpecFiles(dir, items)
      roots.push({ dir: entry.dir, label: entry.label, exists: true, files: items.length - before })
    } else {
      roots.push({ dir: entry.dir, label: entry.label, exists: false, files: 0 })
    }
  }
  // 项目根下的 *.spec.md / requirements.md / spec.md（skill 常把 spec 放在根上）
  const rootEntries = await readdir(projectDir, { withFileTypes: true }).catch(() => [])
  for (const entry of rootEntries) {
    if (!entry.isFile()) continue
    const name = String(entry.name ?? '')
    if (!SPEC_ROOT_PATTERNS.some((pattern) => pattern.test(name))) continue
    const path = join(projectDir, name)
    const info = await stat(path).catch(() => null)
    if (!info || info.size > SPEC_MAX_BYTES) continue
    if (items.some((item) => resolve(item.path) === resolve(path))) continue
    items.push({ path, name, bytes: info.size, mtime: info.mtime.toISOString() })
  }
  items.sort((a, b) => String(b.mtime).localeCompare(String(a.mtime)))
  return { ok: true, projectDir, items, roots }
}

/* --------------------------- OpenSpec 变更（change）级读取：供沉淀文档生成 */

const OPENSPEC_CHANGES_DIR = 'openspec/changes'
// change 目录下按优先级读取的文档（顺序即拼接顺序）。
const OPENSPEC_DOC_ORDER = ['proposal.md', 'design.md', 'tasks.md', 'impact-analysis.md', 'delivery-report.md']
const OPENSPEC_MAX_DOC_BYTES = 60 * 1024

/** 列出项目 openspec/changes 下的变更目录（排除 archive），按修改时间倒序。 */
export async function listOpenspecChanges(projectDir, query = '') {
  const base = String(projectDir ?? '').trim()
  if (!base) return { ok: false, error: '缺少项目目录', items: [], active: [], archived: [] }
  const changesDir = join(base, OPENSPEC_CHANGES_DIR)
  if (!existsSync(changesDir)) return { ok: true, projectDir: base, dir: changesDir, exists: false, items: [], active: [], archived: [] }
  const q = String(query ?? '').trim().toLowerCase()
  const match = (name) => !q || name.toLowerCase().includes(q)
  // 扫描一个目录下的 change 子目录（排除 archive 自身与隐藏目录）。
  const scan = async (rootDir, archived) => {
    const entries = await readdir(rootDir, { withFileTypes: true }).catch(() => [])
    const out = []
    for (const entry of entries) {
      if (!entry.isDirectory()) continue
      const name = String(entry.name ?? '')
      if (!name || name === 'archive' || name.startsWith('.')) continue
      if (!match(name)) continue
      const dir = join(rootDir, name)
      const info = await stat(dir).catch(() => null)
      out.push({ name, dir, archived, mtime: info ? info.mtime.toISOString() : '' })
    }
    // 各自按更新日期降序。
    out.sort((a, b) => String(b.mtime).localeCompare(String(a.mtime)))
    return out
  }
  // 未归档：openspec/changes/<change>；已归档：openspec/changes/archive/<change>。
  const active = await scan(changesDir, false)
  const archiveDir = join(changesDir, 'archive')
  const archived = existsSync(archiveDir) ? await scan(archiveDir, true) : []
  // 合并顺序：未归档在前、已归档在后（各自已按日期降序）。
  const items = [...active, ...archived]
  return { ok: true, projectDir: base, dir: changesDir, exists: true, items, active, archived }
}

/** 读一个 change 目录下的关键文档（proposal/design/tasks/…），返回拼接后的文本与各文件清单。 */
export async function readOpenspecChange(projectDir, changeName) {
  const base = String(projectDir ?? '').trim()
  const name = String(changeName ?? '').trim()
  if (!base || !name) return { ok: false, error: '缺少项目目录或变更名' }
  // 防路径穿越：change 名只允许字母数字与 - _ .
  if (!/^[A-Za-z0-9._-]+$/.test(name)) return { ok: false, error: '变更名不合法' }
  // 白名单：必须真实存在于 changes 目录下（未归档或已归档），用其真实 dir（归档的在 archive/ 下）。
  const listing = await listOpenspecChanges(base)
  if (!listing.ok) return { ok: false, error: listing.error }
  const hit = listing.items.find((item) => item.name === name)
  if (!hit) return { ok: false, error: '该变更不在 openspec/changes 下（先刷新）' }
  const dir = hit.dir
  const files = []
  const parts = []
  for (const doc of OPENSPEC_DOC_ORDER) {
    const path = join(dir, doc)
    if (!existsSync(path)) continue
    const info = await stat(path).catch(() => null)
    if (!info || info.size > OPENSPEC_MAX_DOC_BYTES) continue
    const text = await readFile(path, 'utf8').catch(() => '')
    if (!text.trim()) continue
    files.push({ name: doc, bytes: info.size })
    parts.push(`### ${doc}\n\n${text.trim()}`)
  }
  // specs/*/spec.md 也读进来（能力规格）。
  const specsDir = join(dir, 'specs')
  if (existsSync(specsDir)) {
    const specEntries = await readdir(specsDir, { withFileTypes: true }).catch(() => [])
    for (const entry of specEntries) {
      if (!entry.isDirectory()) continue
      const specPath = join(specsDir, entry.name, 'spec.md')
      if (!existsSync(specPath)) continue
      const info = await stat(specPath).catch(() => null)
      if (!info || info.size > OPENSPEC_MAX_DOC_BYTES) continue
      const text = await readFile(specPath, 'utf8').catch(() => '')
      if (!text.trim()) continue
      files.push({ name: `specs/${entry.name}/spec.md`, bytes: info.size })
      parts.push(`### specs/${entry.name}/spec.md\n\n${text.trim()}`)
    }
  }
  if (!parts.length) return { ok: false, error: '该变更目录里没有可读的文档（proposal/design/tasks/spec）' }
  return { ok: true, changeName: name, files, text: parts.join('\n\n') }
}

const ACCEPTANCE_HEADING = /(验收标准|验收条件|验收准则|acceptance\s*criteria|acceptance)/i
const CONDITION_RULES = [
  /当[^。；]{1,40}?(时|后)/,
  /如果/,
  /假如/,
  /若[^。；]{1,30}?(则|就)/,
  /一旦/,
  /在[^。；]{1,40}?时/,
  /\bwhen\b/i,
  /\bgiven\b/i,
  /\bif\b/i,
]
const DECIDABLE_RULES = [
  /返回/,
  /拒绝/,
  /提示/,
  /显示/,
  /保存/,
  /写入/,
  /跳转/,
  /抛出/,
  /不允许/,
  /禁止/,
  /失败/,
  /成功/,
  /变更为|改为/,
  /等于|大于|小于/,
  /不得|必须|应当/,
  /校验|拦截/,
  /记录|生成|删除|创建|更新|提交/,
  /\breturn\b|\breject\b|\bshow\b|\bsave\b|\bwrite\b|\bthrow\b|\bfail\b|\bmust\b|\bshould\b/i,
]
const MAX_CRITERION_CHARS = 60

/**
 * 验收标准的「能不能失败」机械检查（纯规则，不调模型）。
 * 「注册功能正常工作」无法失败；「当邮箱已注册时，接口返回 409」可以失败 —— 后者在成为代码
 * 之前就已经是一条测试。只标黄、不阻断：误报的代价是没人再看黄条。
 */
export function checkAcceptanceCriteria(text) {
  const lines = String(text ?? '').split(/\r?\n/)
  const criteria = []
  let inSection = false
  let headingLevel = 0
  for (const raw of lines) {
    const line = raw.trim()
    const heading = /^(#{1,6})\s+(.*)$/.exec(line)
    if (heading) {
      const level = heading[1].length
      if (ACCEPTANCE_HEADING.test(heading[2])) {
        inSection = true
        headingLevel = level
        continue
      }
      if (inSection && level <= headingLevel) inSection = false
      continue
    }
    if (!inSection) continue
    const bullet = /^(?:[-*+]|\d+[.)])\s+(.*)$/.exec(line)
    if (!bullet) continue
    const item = bullet[1].trim()
    if (item) criteria.push(item)
  }
  if (!criteria.length) return { found: false, total: 0, weak: [] }
  const weak = []
  for (const [index, item] of criteria.entries()) {
    const reasons = []
    if (!CONDITION_RULES.some((rule) => rule.test(item))) reasons.push('没有触发条件（当…时 / 如果…）')
    if (!DECIDABLE_RULES.some((rule) => rule.test(item))) reasons.push('没有可判定的结果（返回 / 拒绝 / 显示…）')
    const length = [...item].length
    if (length > MAX_CRITERION_CHARS) reasons.push(`太长（${length} 字 > ${MAX_CRITERION_CHARS} 字，拆成几条）`)
    if (reasons.length) weak.push({ index: index + 1, text: item.slice(0, 160), reasons })
  }
  return { found: true, total: criteria.length, weak }
}

/* --------------------------------------- 更新日志（包内 CHANGELOG.md） */

/**
 * 读包自带的 CHANGELOG.md，交给界面「版本号 → 更新日志」弹窗渲染。
 * 只读包内文件，不接受任何外部路径；文件缺失就返回空，不当成错误。
 */
async function readChangelog() {
  const here = dirname(fileURLToPath(import.meta.url))
  const candidates = [join(here, '..', 'CHANGELOG.md'), join(here, 'CHANGELOG.md')]
  for (const file of candidates) {
    const text = await readFile(file, 'utf8').catch(() => null)
    if (text === null) continue
    return { found: true, path: file, text, sections: parseChangelog(text) }
  }
  return { found: false, path: '', text: '', sections: [] }
}

/**
 * 把 CHANGELOG 拆成 `[{ version, date, items: string[] }]`。
 * 只认 `## vX.Y.Z — 日期` 形式的标题（兼容 `–`/`-` 破折号），
 * 正文里以 `- ` 开头的是条目；其它说明性文字丢掉，界面只展示条目。
 */
export function parseChangelog(text) {
  const sections = []
  let current = null
  for (const rawLine of String(text ?? '').split(/\r?\n/)) {
    const line = rawLine.trim()
    const heading = /^##\s+v?(\d+\.\d+\.\d+)\s*(?:[—–-]+\s*(\d{4}-\d{2}-\d{2}))?/u.exec(line)
    if (heading) {
      current = { version: heading[1], date: heading[2] ?? '', items: [] }
      sections.push(current)
      continue
    }
    if (!current) continue
    if (/^#{2,}\s/u.test(line)) {
      current = null
      continue
    }
    const item = /^[-*]\s+(.*)$/u.exec(line)
    if (item && item[1]) current.items.push(item[1])
  }
  return sections.filter((section) => section.items.length > 0)
}

async function readSpecFile(config, settings, target) {
  const wanted = String(target ?? '').trim()
  if (!wanted) return { ok: false, error: '缺少 spec 文件路径' }
  const listing = await listSpecFiles(config, settings)
  if (!listing.ok) return { ok: false, error: listing.error }
  // 白名单：只读扫描结果里的文件，别的一律拒绝（路径由客户端传，不能全信）。
  const hit = listing.items.find((item) => resolve(item.path) === resolve(wanted))
  if (!hit) return { ok: false, error: '该路径不在本工作台可读的 spec 范围内（先刷新 spec 扫描）' }
  const text = await readFile(hit.path, 'utf8').catch((error) => {
    return `__READ_ERROR__${String(error?.message ?? error)}`
  })
  if (text.startsWith('__READ_ERROR__')) return { ok: false, error: text.slice('__READ_ERROR__'.length) }
  const checks = checkAcceptanceCriteria(text)
  return {
    ok: true,
    path: hit.path,
    name: hit.name,
    bytes: hit.bytes,
    truncated: text.length > 40_000,
    text: text.length > 40_000 ? `${text.slice(0, 40_000)}\n\n…（已截断，共 ${text.length} 字）` : text,
    checks,
  }
}

/* ------------------------------------------------ 页面内 AI 直接创建（不走对话） */

/** 模型可能把 JSON 包在代码围栏或解释文字里：剥掉围栏、截取最外层大括号再试。 */
export function parseJsonLoose(text) {
  const raw = String(text ?? '').trim()
  if (!raw) return null
  const fenced = raw
    .replace(/^```[a-zA-Z]*\s*/, '')
    .replace(/```\s*$/, '')
    .trim()
  const candidates = [fenced]
  const start = fenced.indexOf('{')
  const end = fenced.lastIndexOf('}')
  if (start >= 0 && end > start) candidates.push(fenced.slice(start, end + 1))
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed
    } catch {
      /* 试下一种截法 */
    }
  }
  return null
}

/** 取当前默认模型路由：优先会话默认，其次插件配置里的显式指定。 */
export function resolveLlmRoute(ctx, settings) {
  const explicitProvider = String(settings?.aiProvider ?? '').trim()
  const explicitModel = String(settings?.aiModel ?? '').trim()
  if (explicitProvider && explicitModel) return { provider: explicitProvider, model: explicitModel }
  const service = typeof ctx?.get === 'function' ? ctx.get('agentDefaultModel') : undefined
  let selection = null
  try {
    selection = typeof service?.currentSelection === 'function' ? service.currentSelection() : null
  } catch {
    selection = null
  }
  const provider = String(selection?.provider ?? selection?.providerId ?? selection?.route?.provider ?? '').trim()
  const model = String(selection?.model ?? selection?.modelId ?? selection?.route?.model ?? '').trim()
  if (!provider || !model) return null
  return { provider, model, reasoningEffort: selection?.reasoningEffort }
}

const AI_DRAFT_SYSTEM =
  '你是 DeepSeek Harness 的「专家架构师」，负责把用户一句粗略描述完善成能立刻上岗的专家角色定义。' +
  '你只输出一个 JSON 对象：不要解释、不要代码围栏、不要多余文字。描述里没写到的细节按专业判断补齐，不要反问用户、不要要求确认。'

const AI_FLOW_STEPS = [
  '定位与边界：属于哪条链路（前端 / 后端 / 数据 / 测试 / 评审 / 交付…）、和相邻角色怎么分工',
  '能力清单：从擅长的技术栈与场景倒推 4-6 项可独立交付的能力',
  '工作流程：按「读规范 → 理解需求 → 出方案 → 实现 → 自测 → 交付」写成固定动作',
  '输出规范：交付物形态（代码 / 文档 / 单测 / 评审意见）与必须给出的证据',
  '红线与自检：最容易出错的 3-5 个点，以及什么情况必须停下报告',
  '触发场景：写清「什么时候该请他」，让调度的人一眼能判断',
]

/** 单个专家的 JSON 作业单。 */
export function aiExpertPrompt({ description, id = '', displayName = '' }) {
  const lines = [
    '请按下面的专业流程，把用户这句粗略描述完善成一位能立刻上岗的专家，并以 JSON 返回。',
    '',
    '## 用户的原话（唯一输入）',
    '"""',
    String(description ?? '').trim(),
    '"""',
    '',
    '## 内部专业流程（照这个想，不要把过程写进 JSON）',
    ...AI_FLOW_STEPS.map((step, index) => `${index + 1}. ${step}`),
    '',
    '## 只输出这个 JSON 对象（字段全部必填，数组元素是字符串）',
    '{',
    `  "id": "${id || 'kebab-case 小写英文标识，例如 payment-reconcile-expert'}",`,
    `  "displayName": "${displayName || '中文短名，2-4 字，如「老付」'}",`,
    '  "profession": "职业定位，如「支付对账专家」",',
    '  "description": "一句话：他负责什么、什么时候该请他",',
    '  "abilities": ["4-6 条能独立交付的具体能力（不要空话）"],',
    '  "flow": ["5-8 步他接到需求后的固定动作"],',
    '  "outputs": ["3-5 条交付时给什么、必须附什么证据"],',
    '  "cautions": ["3-5 条红线与必须停下报告的情况"],',
    '  "assumptions": ["最多 5 条你替他做的假设"]',
    '}',
  ]
  if (id || displayName) lines.push('', `用户已指定：${id ? `标识 \`${id}\`` : ''}${id && displayName ? '、' : ''}${displayName ? `显示名 \`${displayName}\`` : ''}，请直接采用。`)
  return lines.join('\n')
}

/** 专家团的 JSON 作业单：一次把团长、成员分工和缺的成员定义都给全。 */
export function aiTeamPrompt({ description, id = '', known = [] }) {
  const lines = [
    '请按下面的专业流程，把用户这句粗略描述完善成一个能立刻开工的专家团（团长 + 成员分工），并以 JSON 返回。',
    '',
    '## 用户的原话（唯一输入）',
    '"""',
    String(description ?? '').trim(),
    '"""',
    '',
    '## 内部专业流程（照这个想，不要把过程写进 JSON）',
    ...AI_FLOW_STEPS.map((step, index) => `${index + 1}. ${step}`),
    '7. 团队编排：谁先动、谁拍板、谁验收，交接点交付什么',
    '',
    '## 只输出这个 JSON 对象（字段全部必填）',
    '{',
    `  "id": "${id || 'kebab-case 小写英文标识，例如 fullstack-delivery-team'}",`,
    '  "name": "中文团名，如「全栈交付一条龙专家团」",',
    '  "profession": "这个团整体干什么，如「需求 → 架构 → 开发 → 评审 → 测试 一条龙交付」",',
    '  "description": "一句话：什么时候该请这个团",',
    '  "lead": "members 里最该拍板那位的 id",',
    '  "flow": ["3-6 条协作步骤（谁做什么、交接什么）"],',
    '  "members": [',
    '    {',
    '      "id": "成员的 kebab-case 标识",',
    '      "displayName": "中文短名 2-4 字",',
    '      "profession": "职业定位",',
    '      "description": "一句话：他负责什么、什么时候该请他",',
    '      "abilities": ["4-6 条能独立交付的具体能力"],',
    '      "flow": ["5-8 步固定动作"],',
    '      "outputs": ["3-5 条交付物与证据"],',
    '      "cautions": ["3-5 条红线"]',
    '    }',
    '  ],',
    '  "assumptions": ["最多 5 条你替用户做的假设"]',
    '}',
    '',
    'members 给 2-6 位（按描述里的角色拆，一个人能兼两件事就写一个更贴切的成员）。',
    known.length ? `已经有这些专家，能复用就把他的 id 直接放进 members，不要重复造：${known.join('、')}` : '目前还没有已存在的专家。',
  ]
  return lines.join('\n')
}

/** 把模型返回的数组字段转成 createExpert 认的「一行一条」文本。 */
function linesOf(value) {
  if (Array.isArray(value)) return value.map((line) => String(line ?? '').trim()).filter(Boolean).join('\n')
  return String(value ?? '')
}

/** 把模型这次回答的文本收集起来（只要 text-delta，遇到 error 收尾就记下来）。 */
async function llmCollectText(llm, route, system, userText, signal) {
  let text = ''
  let failure = null
  const stream = llm.stream({
    provider: route.provider,
    model: route.model,
    reasoningEffort: route.reasoningEffort,
    system,
    messages: [{ role: 'user', content: [{ type: 'text', text: userText }] }],
    maxTokens: 4000,
    signal,
  })
  for await (const chunk of stream) {
    if (chunk?.type === 'text-delta') text += String(chunk.text ?? '')
    else if (chunk?.type === 'finish' && chunk.reason?.kind === 'error') failure = chunk.reason.failure
    else if (chunk?.type === 'finish' && chunk.reason?.kind === 'aborted') failure = chunk.reason.failure ?? { message: '模型调用被中断' }
  }
  return { text, failure }
}

/**
 * 根据「需求字段 + 关联的 OpenSpec 变更文档」生成沉淀文档正文（LLM 汇总）。
 * 输入：{ requirement:{title,code,owner,project,type,priority,rawRequirement,fields}, changeText }
 * 输出：{ ok, content } —— content 是整理好的 Markdown（用户可在预览里再编辑）。
 * 失败返回 ok:false，前端回退到「模板渲染」的文档。
 */
export async function buildWeknoraDocFromChange(ctx, settings, body) {
  const llm = typeof ctx?.get === 'function' ? ctx.get('llm') : undefined
  if (!llm || typeof llm.stream !== 'function') return { ok: false, error: '这个宿主没提供「直接调模型」的能力' }
  const route = resolveLlmRoute(ctx, settings)
  if (!route) return { ok: false, error: '取不到当前默认模型' }
  const req = body?.requirement && typeof body.requirement === 'object' ? body.requirement : {}
  const changeText = String(body?.changeText ?? '').trim()
  const title = String(req.title ?? '').trim()
  if (!title && !changeText) return { ok: false, error: '缺少需求标题与变更文档，无法生成沉淀内容' }
  const system =
    '你是资深研发知识管理助手。根据「需求信息」与「OpenSpec 开发过程文档（proposal/design/tasks/spec）」' +
    '整理成一份可归档到知识库、便于后续类似需求检索复用的开发沉淀文档。要求：' +
    '1) 只输出 Markdown 正文，不要代码围栏、不要解释；' +
    '2) 结构固定为三段：## 一、需求概述 / ## 二、技术实现 / ## 三、经验沉淀；' +
    '3) 「一、需求概述」写：### 背景与问题 / ### 目标与验收标准 / ### 非目标（本期不做）；' +
    '4) 「二、技术实现」写：### 方案与选型 / ### 改动范围（接口 / 表 / 字段 / 文件）/ ### 影响面与回滚 / ### 评审结论；' +
    '5) 「三、经验沉淀」**必须写全以下五小节且内容要具体可复用**：' +
    '### 适用场景（什么类型的需求可直接复用本条经验）/ ' +
    '### 可复用做法（2~5 条可迁移到其他需求的具体做法，结论导向，写明涉及的表名/接口名/字段名/技术点）/ ' +
    '### 踩坑与规避（问题 → 原因 → 解决方式）/ ' +
    '### 注意事项与边界（什么情况下不适用、前置条件）/ ' +
    '### 检索关键词（3~8 个便于后续检索的技术关键词，用顿号分隔）' +
    '；' +
    '6) 内容必须来自给定的需求信息与过程文档，不要编造；过程文档未记录的信息写「（过程文档未记录）」，' +
    '但「经验沉淀」段应基于已有信息做提炼归纳（例如从 design 的取舍、tasks 的执行、影响面推断可复用做法与踩坑），不要整段留空；' +
    '7) 语言精炼、面向后续检索复用；每条做法/坑点用 1~3 句话，直击结论，不复述讨论过程。'
  const reqLines = [
    `需求标题：${title || '（未提供）'}`,
    `需求编号：${String(req.code ?? '') || '（未提供）'}`,
    `负责人：${String(req.owner ?? '') || '（未提供）'}`,
    `项目：${String(req.project ?? '') || '（未提供）'}`,
    `类型：${String(req.type ?? '') || '（未提供）'}`,
    `优先级：${String(req.priority ?? '') || '（未提供）'}`,
    `原始需求：${String(req.rawRequirement ?? '') || '（未提供）'}`,
  ].join('\n')
  const userText =
    `# 需求信息\n${reqLines}\n\n` +
    `# OpenSpec 开发过程文档\n${changeText ? changeText.slice(0, 24000) : '（未关联变更文档）'}`
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS)
  let text = ''
  let failure = null
  try {
    const result = await llmCollectText(llm, route, system, userText, controller.signal)
    text = result.text
    failure = result.failure
  } catch (error) {
    return { ok: false, error: `调模型失败：${String(error?.message ?? error)}` }
  } finally {
    clearTimeout(timer)
  }
  if (failure) return { ok: false, error: `模型报错：${String(failure.message ?? '未知错误')}` }
  const content = String(text ?? '').replace(/^```[a-zA-Z]*\s*/, '').replace(/```\s*$/, '').trim()
  if (!content) return { ok: false, error: '模型没有返回内容' }
  return { ok: true, content }
}

const AI_TIMEOUT_MS = 120000

/**
 * WeKnora 标签推理：根据需求内容，让模型判断「产品」维度（核心人事 / 技能 / 薪酬），
 * 产出固定结构的标签数组：业务线:盖雅（固定）+ 产品:{推理} + 类型:{开发|方案}。
 * 失败一律返回 ok:false + 原因，前端回退到模块级默认标签，不阻塞推送。
 * @param {object} ctx      Cordis 上下文（拿 llm）
 * @param {object} settings 工作台设置（拿默认模型路由）
 * @param {object} body     { title, content, products?:string[] }
 * @returns {Promise<{ok:boolean, tags?:string[], product?:string, type?:string, error?:string}>}
 */
export async function inferWeknoraTags(ctx, settings, body) {
  const llm = typeof ctx?.get === 'function' ? ctx.get('llm') : undefined
  if (!llm || typeof llm.stream !== 'function') {
    return { ok: false, error: '这个宿主没提供「直接调模型」的能力，请手动填写标签' }
  }
  const route = resolveLlmRoute(ctx, settings)
  if (!route) return { ok: false, error: '取不到当前默认模型，先在对话框里选一个模型再试' }
  const title = String(body?.title ?? '').trim()
  const content = String(body?.content ?? '').trim()
  if (!title && !content) return { ok: false, error: '缺少需求标题或内容，无法推理标签' }
  // 候选产品集：默认核心人事/技能/薪酬，允许前端覆盖。
  const products = Array.isArray(body?.products) && body.products.length
    ? body.products.map(String).filter(Boolean)
    : ['核心人事', '技能', '薪酬']
  const system =
    '你是 WeKnora 知识库的标签分类助手。根据需求标题与内容，判断它属于哪个「产品」维度，' +
    '并判断「类型」是「开发」还是「方案」。' +
    '只输出一个 JSON 对象，不要解释、不要代码围栏：' +
    '{"product":"<从候选产品里选一个，必须完全等于候选之一>","type":"开发"或"方案"}。' +
    '判断依据：涉及接口/代码/字段/表结构/同步/改造 → 类型=开发；涉及方案设计/调研/评估/规划/选型 → 类型=方案。' +
    '产品判断看业务域关键词（如人员/组织/入职/档案→核心人事；技能/证书/资质→技能；工资/薪资/核算/发放→薪酬）。'
  const userText =
    `候选产品（必须从中选一个）：${products.join('、')}\n\n` +
    `需求标题：${title}\n\n需求内容：\n${content.slice(0, 4000)}`
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS)
  let text = ''
  let failure = null
  try {
    const result = await llmCollectText(llm, route, system, userText, controller.signal)
    text = result.text
    failure = result.failure
  } catch (error) {
    return { ok: false, error: `调模型失败：${String(error?.message ?? error)}` }
  } finally {
    clearTimeout(timer)
  }
  if (failure) return { ok: false, error: `模型报错：${String(failure.message ?? '未知错误')}` }
  const parsed = parseJsonLoose(text)
  if (!parsed) return { ok: false, error: '模型这次没给出可用的 JSON，请手动填写标签', raw: String(text).slice(0, 300) }
  // 产品必须落在候选集内，否则回退第一个候选（避免模型乱造）。
  let product = String(parsed.product ?? '').trim()
  if (!products.includes(product)) product = products[0]
  const type = String(parsed.type ?? '').trim() === '方案' ? '方案' : '开发'
  const tags = ['业务线:盖雅', `产品:${product}`, `类型:${type}`]
  return { ok: true, tags, product, type }
}

/**
 * 页面里「AI 直接创建」：调宿主 llm 服务拿结构化草稿，再由工作台按标准格式落盘。
 * 全程不经过对话、不需要复制任何提示词；失败一律返回 ok:false + 原因，由页面提示退路。
 */
async function aiCreateDraft(ctx, config, settings, body) {
  const llm = typeof ctx?.get === 'function' ? ctx.get('llm') : undefined
  if (!llm || typeof llm.stream !== 'function') {
    return { ok: false, error: '这个宿主没提供「直接调模型」的能力，点「发到对话里做」即可' }
  }
  const route = resolveLlmRoute(ctx, settings)
  if (!route) return { ok: false, error: '取不到当前默认模型，先在对话框里选一个模型再试' }
  const kind = body?.kind === 'team' ? 'team' : 'expert'
  const description = String(body?.description ?? '').trim()
  if (!description) return { ok: false, error: '先用一句话说清你要谁（AI 靠它完善细节）' }
  const scope = body?.scope === 'project' ? 'project' : 'harness'
  const listing = await listExperts(config, settings)
  const known = listing.experts.map((expert) => expert.agentId)
  const userText = kind === 'team'
    ? aiTeamPrompt({ description, id: String(body?.id ?? ''), known })
    : aiExpertPrompt({ description, id: String(body?.id ?? ''), displayName: String(body?.displayName ?? '') })
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), AI_TIMEOUT_MS)
  let text = ''
  let failure = null
  try {
    const result = await llmCollectText(llm, route, AI_DRAFT_SYSTEM, userText, controller.signal)
    text = result.text
    failure = result.failure
  } catch (error) {
    return { ok: false, error: `调模型失败：${String(error?.message ?? error)}` }
  } finally {
    clearTimeout(timer)
  }
  if (failure) return { ok: false, error: `模型报错：${String(failure.message ?? '未知错误')}` }
  const draft = parseJsonLoose(text)
  if (!draft) return { ok: false, error: '模型这次没给出可用的 JSON，可以点「发到对话里做」让它用文件工具落盘', raw: String(text).slice(0, 400) }

  const created = []
  if (kind === 'expert') {
    const result = await createExpert(config, settings, {
      id: String(body?.id ?? '') || draft.id,
      name: draft.name,
      displayName: String(body?.displayName ?? '') || draft.displayName,
      profession: draft.profession,
      description: draft.description || description,
      abilities: linesOf(draft.abilities),
      flow: linesOf(draft.flow),
      outputs: linesOf(draft.outputs),
      cautions: linesOf(draft.cautions),
      scope,
      overwrite: false,
    })
    if (!result.ok) return { ok: false, error: result.error, draft }
    created.push(result)
  } else {
    const members = Array.isArray(draft.members) ? draft.members.slice(0, 8) : []
    if (!members.length) return { ok: false, error: '模型没给出团队成员，重试或改用「发到对话里做」', draft }
    const memberIds = []
    for (const member of members) {
      const memberId = slugifySkillName(member?.id || member?.agentId || member?.name)
      if (!memberId) continue
      memberIds.push(memberId)
      if (known.includes(memberId)) continue
      const result = await createExpert(config, settings, {
        id: memberId,
        displayName: member?.displayName,
        profession: member?.profession,
        description: member?.description || `${memberId}（由 AI 按专家团分工补齐）`,
        abilities: linesOf(member?.abilities),
        flow: linesOf(member?.flow),
        outputs: linesOf(member?.outputs),
        cautions: linesOf(member?.cautions),
        scope,
        overwrite: false,
      })
      if (result.ok) created.push(result)
      else if (!result.exists) return { ok: false, error: `成员「${memberId}」没建成：${result.error}`, draft, created }
    }
    if (!memberIds.length) return { ok: false, error: '模型给出的成员标识都不可用，重试一次', draft }
    const teamResult = await createTeam(config, settings, {
      id: String(body?.id ?? '') || draft.id,
      name: draft.name,
      profession: draft.profession,
      description: draft.description || description,
      lead: draft.lead,
      members: memberIds,
      flow: linesOf(draft.flow),
      scope,
    })
    if (!teamResult.ok) return { ok: false, error: teamResult.error, draft, created }
    created.push(teamResult)
  }
  const last = created[created.length - 1]
  return {
    ok: true,
    kind,
    model: `${route.provider}/${route.model}`,
    created,
    id: String(last?.id ?? ''),
    path: String(last?.path ?? ''),
    name: kind === 'team' ? String(draft.name ?? last?.id ?? '') : String(draft.displayName ?? draft.name ?? last?.id ?? ''),
    members: kind === 'team' ? (last?.members ?? []) : undefined,
    assumptions: Array.isArray(draft.assumptions) ? draft.assumptions.map(String).slice(0, 5) : [],
  }
}

/* -------------------------------------------------------------- HTTP 层 */

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(body)
}

function readBody(req) {
  return new Promise((resolvePromise) => {
    let data = ''
    let settled = false
    const done = (payload) => {
      if (settled) return
      settled = true
      resolvePromise(payload)
    }
    const parse = () => {
      if (!data) return {}
      try {
        return JSON.parse(data)
      } catch {
        return {}
      }
    }
    req.on('data', (chunk) => {
      data += chunk
      if (data.length > 1024 * 1024) req.destroy()
    })
    req.on('end', () => done(parse()))
    // 客户端半路断开时也别把请求挂死
    req.on('close', () => done(parse()))
    req.on('error', () => done({}))
  })
}

export function apply(ctx, config) {
  // 外部调用日志的写入目标（weknoraFetch / runLark 插桩读取）。best-effort，失败不影响业务。
  ACTIVE_LOG_CONFIG = config
  void (async () => {
    try {
      const settings = await readSettings(config)
      const retention = Number(settings.logRetentionDays) > 0 ? Number(settings.logRetentionDays) : 30
      await cleanupOldLogs(config, retention)
    } catch {
      /* 清理失败忽略 */
    }
  })()

  const handler = async (req, res) => {
    let url
    try {
      url = new URL(req.url ?? '/', 'http://127.0.0.1')
    } catch {
      return sendJson(res, 400, { error: 'bad url' })
    }
    const route = url.pathname.slice(API_PREFIX.length) || '/'
    try {
      if (route === '/state' && req.method === 'GET') {
        const settings = await readSettings(config)
        const larkCli = await resolveLarkCli(config.larkCli)
        const view = await readView(config)
        const own = settings.projectDir && view.modules.some((module) => module.source && module.projectDir && moduleProjectDir(settings, module) === settings.projectDir)
        const resolved = own
          ? await resolveRequirementsSource(config, settings, view)
          : await resolveRequirementsSource(config, settings)
        return sendJson(res, 200, {
          settings,
          larkCli,
          identity: config.identity || 'bot',
          configured: resolved.configured || (await listTables(config, settings)).tables.length > 0 || view.modules.some((module) => Boolean(moduleTable(module))),
          source: publicSource(resolved),
          projectDir: settings.projectDir,
          modules: view.modules.filter((module) => Boolean(moduleTable(module))).map((module) => ({ key: module.key, title: module.title, projectDir: moduleProjectDir(settings, module) })),
        })
      }

      // 界面自检上报：客户端把「详情分栏的实际布局」报上来，排障时直接读 GET /ui/metrics
      // 只存在内存里（不落盘、不含任何凭证），进程重启即清空。
      if (route === '/ui/metrics' && req.method === 'POST') {
        const body = await readBody(req)
        uiMetrics = { ...body, at: new Date().toISOString() }
        return sendJson(res, 200, { ok: true })
      }

      if (route === '/ui/metrics' && req.method === 'GET') {
        return sendJson(res, 200, { ok: true, metrics: uiMetrics })
      }

      if (route === '/settings' && req.method === 'POST') {
        const body = await readBody(req)
        const next = { ...body }
        if (typeof next.baseInput === 'string') {
          const current = await readSettings(config)
          next.manualProjectDir = typeof next.projectDir === 'string' ? next.projectDir : current.projectDir
          const input = next.baseInput.trim()
          if (!input) {
            next.baseToken = ''
            next.tableId = ''
            next.viewId = ''
          } else {
            let parsed
            try {
              parsed = parseBaseInput(input)
            } catch {
              return sendJson(res, 400, { error: '链接格式无效，请重新复制飞书多维表格链接' })
            }
            if (/^https?:/i.test(input) && (!parsed.baseToken || !/^tbl[A-Za-z0-9]+$/.test(parsed.tableId))) {
              return sendJson(res, 400, { error: '请粘贴包含 table=tbl… 的具体数据表链接，而不是多维表格首页链接' })
            }
            if (parsed.baseToken) next.baseToken = parsed.baseToken
            if (parsed.tableId) next.tableId = parsed.tableId
            if (/^https?:/i.test(input)) next.viewId = parsed.viewId || ''
            else {
              const current = await readSettings(config)
              if (next.baseToken !== current.baseToken || (next.tableId ?? current.tableId) !== current.tableId) next.viewId = ''
            }
          }
        }
        delete next.baseInput
        const currentSettings = await readSettings(config)
        const nextDir = typeof next.projectDir === 'string' ? next.projectDir : currentSettings.projectDir
        const dirChanged = projectScope(nextDir) !== projectScope(currentSettings.projectDir)
        const settings = await writeSettings(config, next)
        // 老项目里没有源配置时，别把工作台的模块丢掉：让每个模块记一份自己的项目目录。
        if (dirChanged && nextDir) {
          const view = await readView(config)
          const pin = view.modules.map((module) => (module.projectDir ? module : { ...module, projectDir: nextDir }))
          if (pin.some((module, index) => module.projectDir !== view.modules[index].projectDir)) await writeView(config, { modules: pin })
        }
        return sendJson(res, 200, { settings })
      }

      if (route === '/project-source' && req.method === 'GET') {
        const settings = await readSettings(config)
        const table = await loadProjectManualSource(settings.projectDir)
        return sendJson(res, 200, { projectDir: settings.projectDir, configPath: settings.projectDir ? join(settings.projectDir, SINO_CONFIG) : '', baseUrl: table?.baseUrl ?? '' })
      }

      if (route === '/project-source' && req.method === 'POST') {
        const body = await readBody(req)
        const settings = await readSettings(config)
        if (!settings.projectDir || projectScope(body?.projectDir) !== projectScope(settings.projectDir)) {
          return sendJson(res, 409, { error: '请先在设置页选项目目录；如果刚切换项目，请重新打开设置' })
        }
        const baseUrl = String(body?.baseUrl ?? '').trim()
        if (baseUrl) {
          let parsed
          try {
            const link = new URL(baseUrl)
            if (['http:', 'https:'].includes(link.protocol)) parsed = parseBaseInput(link.href)
          } catch { /* Invalid URL or malformed encoded query. */ }
          if (!parsed?.baseToken || !/^tbl[A-Za-z0-9]+$/.test(parsed.tableId)) {
            return sendJson(res, 400, { error: '请粘贴包含 table=tbl… 的完整飞书多维表格链接' })
          }
        }
        const path = join(settings.projectDir, SINO_CONFIG)
        const previous = await readProjectJson(path)
        if (!previous) return sendJson(res, 409, { error: '项目里还没有 sino-skill-config.json，请先配置项目需求源' })
        const next = { ...previous }
        let changed = false
        if (baseUrl) {
          next.workbench = { ...(previous.workbench ?? {}), source: { baseUrl } }
          changed = true
        } else if (previous.workbench && 'source' in previous.workbench) {
          const { source: removed, ...workbench } = previous.workbench
          next.workbench = workbench
          changed = true
        }
        if (changed) await writeFile(path, `${JSON.stringify(next, null, 2)}\n`, 'utf8')
        return sendJson(res, 200, { ok: true, baseUrl })
      }

      if (route === '/sources' && req.method === 'GET') {
        const settings = await readSettings(config)
        const detected = await loadRequirementSources(settings.projectDir)
        const names = (detected?.sources ?? []).map((item) => item.name)
        return sendJson(res, 200, {
          found: Boolean(detected),
          path: detected?.path ?? '',
          defaultSource: detected?.defaultSource ?? '',
          selected: names.includes(settings.sourceName) ? settings.sourceName : detected?.defaultSource ?? '',
          sources: (detected?.sources ?? []).map((item) => ({
            name: item.name,
            tableName: item.tableName ?? '',
            baseUrl: item.baseUrl ?? '',
            identity: item.identity ?? '',
            fields: item.fields ?? null,
            filter: item.filter ?? null,
          })),
        })
      }

      const parseRequestUrl = () => {
        try {
          return new URL(req.url, 'http://127.0.0.1')
        } catch {
          return null
        }
      }
      if (route === '/fields' && req.method === 'GET') {
        const settings = await readSettings(config)
        const requestUrl = parseRequestUrl()
        const tableKey = requestUrl?.searchParams.get('table') ?? ''
        const wanted = String(requestUrl?.searchParams.get('t') ?? '').trim()
        const select = requestUrl?.searchParams.get('s') ?? null
        if (wanted) {
          const view = await readView(config)
          const module = view.modules.find((item) => item.key === wanted) ?? null
          const projectDir = module ? moduleProjectDir(settings, module) : String(settings.projectDir ?? '')
          const table = moduleTable(module, { identity: config.identity, configPath: '' })
          let cached = []
          if (table?.tableId) {
            cached = await readFile(fieldSchemaFile(config, table.tableId), 'utf8')
              .then((text) => parseFieldSchema(text))
              .catch(() => [])
          }
          const names = []
          const add = (name) => {
            const text = String(name ?? '').trim()
            if (text && !names.includes(text)) names.push(text)
          }
          if (!cached.length) {
            const schema = table ? await fetchFieldSchema(config, settings, table, view) : null
            for (const field of schema?.fields ?? []) add(field.name)
          }
          for (const field of cached) add(field.name)
          const detected = projectDir ? await loadRequirementSources(projectDir) : null
          for (const source of detected?.sources ?? []) {
            for (const name of Object.values(source.fields ?? {})) add(name)
          }
          return sendJson(res, 200, { ok: true, moduleKey: module?.key ?? '', names, selected: String(select ?? '') })
        }
        if (!tableKey) {
          const { table } = await findTable(config, settings, '', view)
          if (!table) return sendJson(res, 200, { configured: false, fields: [], source: publicSource(await resolveRequirementsSource(config, settings, view)), message: '还没有配置飞书多维表格' })
          return sendJson(res, 200, await fetchFieldSchema(config, settings, table, view))
        }
        return sendJson(res, 200, await moduleFieldSchema(config, settings, tableKey, select))
      }

      if (route === '/tables' && req.method === 'GET') {
        const settings = await readSettings(config)
        const { tables, dropped } = await listTables(config, settings, await readView(config))
        return sendJson(res, 200, {
          projectDir: settings.projectDir,
          dropped,
          tables: tables.map((table) => ({
            key: table.key,
            label: table.label,
            kind: table.kind,
            sourceName: table.sourceName,
            tableName: table.tableName,
            tableId: table.tableId,
            identity: table.identity,
            configPath: table.configPath,
            moduleKey: table.moduleKey,
            baseUrl: table.baseUrl,
            readOnly: table.readOnly,
            fields: table.fieldMap,
            filter: table.filter,
          })),
        })
      }

      if (route === '/records' && req.method === 'GET') {
        const settings = await readSettings(config)
        const fresh = url.searchParams.get('fresh') === '1'
        const { table, tables } = await findTable(config, settings, url.searchParams.get('table'), await readView(config))
        if (!table) return sendJson(res, 200, { configured: false, items: [], message: '项目里还没有配到飞书表' })
        const payload = await fetchTableRecords(config, table, { fresh })
        if (!payload.ok) {
          return sendJson(res, 200, { configured: true, items: [], table: publicTable(table), error: payload.error, detail: payload.detail, command: payload.command })
        }
        const items = payload.records.map((record) => table.kind === 'requirement' && table.sino
          ? normalizeRecord(record, settings, table.fieldMap)
          : normalizeTableRecord(record, table.fieldMap))
        return sendJson(res, 200, {
          configured: true,
          table: publicTable(table),
          availableTables: tables.map((entry) => ({ key: entry.key, label: entry.label, kind: entry.kind })),
          items,
          count: items.length,
          fetchMode: payload.fetchMode,
          warning: payload.warning,
        })
      }

      if (route === '/overview' && req.method === 'GET') {
        const settings = await readSettings(config)
        const fresh = url.searchParams.get('fresh') === '1'
        const overview = await buildOverview(config, settings, { fresh })
        const runs = await readRuns(config)
        return sendJson(res, 200, { ...overview, runs })
      }

      if (route === '/runs' && req.method === 'GET') {
        return sendJson(res, 200, { items: await readRuns(config) })
      }

      if (route === '/runs' && req.method === 'POST') {
        const body = await readBody(req)
        const title = String(body?.title ?? '').trim()
        if (!title) return sendJson(res, 400, { error: '缺少需求/任务标题' })
        const tableKey = String(body?.tableKey ?? '')
        const recordId = String(body?.recordId ?? '')
        const status = ['handed-off', 'in-progress', 'done', 'blocked'].includes(body?.status) ? body.status : 'handed-off'
        // 同一个任务只留一条：已经记过就更新那一条（刷新时间/项目/备注、次数 +1），不再追加新的。
        const existing = (await readRuns(config)).find((run) => runTaskKey(run) === runTaskKey({ tableKey, recordId, title, id: '' }))
        const event = existing
          ? { type: 'regenerate', id: existing.id, at: new Date().toISOString(), title, projectDir: String(body?.projectDir ?? ''), note: String(body?.note ?? '') }
          : {
              type: 'create',
              id: `run-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
              at: new Date().toISOString(),
              tableKey,
              recordId,
              title,
              projectDir: String(body?.projectDir ?? ''),
              status,
              note: String(body?.note ?? ''),
            }
        await appendRun(config, event)
        const items = await readRuns(config)
        return sendJson(res, 200, {
          ok: true,
          regenerated: Boolean(existing),
          run: items.find((run) => run.id === (existing ? existing.id : event.id)) ?? event,
          items,
        })
      }

      if (route === '/runs/status' && req.method === 'POST') {
        const body = await readBody(req)
        const id = String(body?.id ?? '').trim()
        const status = String(body?.status ?? '').trim()
        if (!id || !['handed-off', 'in-progress', 'done', 'blocked'].includes(status)) {
          return sendJson(res, 400, { error: '缺少执行记录 id 或状态不合法' })
        }
        await appendRun(config, { type: 'update', id, at: new Date().toISOString(), status, note: String(body?.note ?? '') })
        return sendJson(res, 200, { ok: true, items: await readRuns(config) })
      }

      // 外部接口调用日志（WeKnora / 飞书 lark-cli）：按天分文件读取 + 过滤。
      // query: from,to(YYYY-MM-DD 含), target(weknora|lark，可逗号多选), success(true|false，可逗号多选), keyword, limit(<=2000)
      if (route === '/logs' && req.method === 'GET') {
        const settings = await readSettings(config)
        const retention = Number(settings.logRetentionDays) > 0 ? Number(settings.logRetentionDays) : 30
        const targetParam = String(url.searchParams.get('target') ?? '').trim()
        const targets = targetParam ? targetParam.split(',').map((s) => s.trim()).filter(Boolean) : []
        const successParam = String(url.searchParams.get('success') ?? '').trim()
        const successTokens = successParam ? successParam.split(',').map((s) => s.trim()).filter(Boolean) : []
        const keyword = String(url.searchParams.get('keyword') ?? '').trim().toLowerCase()
        const fromParam = String(url.searchParams.get('from') ?? '').trim()
        const toParam = String(url.searchParams.get('to') ?? '').trim()
        const limit = Math.min(2000, Math.max(1, Number(url.searchParams.get('limit')) || 500))
        const today = localDateStr()
        let names = []
        try { names = await readdir(logsDir(config)) } catch { names = [] }
        const dates = []
        for (const name of names) {
          const m = /^external-calls-(\d{4}-\d{2}-\d{2})\.jsonl$/.exec(name)
          if (!m) continue
          const d = m[1]
          if (fromParam && d < fromParam) continue
          if (toParam && d > toParam) continue
          dates.push(d)
        }
        dates.sort() // 升序，尾部最新
        const rows = []
        // 从最新日期倒着读，够 limit 就停（性能友好）
        for (let i = dates.length - 1; i >= 0 && rows.length < limit; i--) {
          const file = logFileFor(config, dates[i])
          let text = ''
          try { text = await readFile(file, 'utf8') } catch { continue }
          const dayRows = []
          for (const line of text.split('\n')) {
            const s = line.trim()
            if (!s) continue
            let obj
            try { obj = JSON.parse(s) } catch { continue }
            if (targets.length && !targets.includes(String(obj.target))) continue
            if (successTokens.length && !successTokens.includes(String(obj.success))) continue
            if (keyword) {
              const hay = `${obj.inputFrom ?? ''} ${obj.outputTo ?? ''} ${obj.endpoint ?? ''} ${obj.feature ?? ''} ${typeof obj.request === 'string' ? obj.request : JSON.stringify(obj.request ?? '')} ${typeof obj.response === 'string' ? obj.response : JSON.stringify(obj.response ?? '')}`.toLowerCase()
              if (!hay.includes(keyword)) continue
            }
            dayRows.push(obj)
          }
          dayRows.reverse() // 当天内新的在前
          for (const r of dayRows) {
            if (rows.length >= limit) break
            rows.push(r)
          }
        }
        return sendJson(res, 200, {
          ok: true,
          items: rows,
          count: rows.length,
          retentionDays: retention,
          files: dates.map((d) => logFileName(d)),
          today,
        })
      }

      if (route === '/logs/clear' && req.method === 'POST') {
        const body = await readBody(req)
        const days = Array.isArray(body?.dates) ? body.dates.map(String) : null
        let names = []
        try { names = await readdir(logsDir(config)) } catch { names = [] }
        let removed = 0
        for (const name of names) {
          const m = /^external-calls-(\d{4}-\d{2}-\d{2})\.jsonl$/.exec(name)
          if (!m) continue
          if (days && days.length && !days.includes(m[1])) continue
          try { await rm(join(logsDir(config), name), { force: true }); removed += 1 } catch { /* ignore */ }
        }
        return sendJson(res, 200, { ok: true, removed })
      }

      if (route === '/logs/config' && req.method === 'GET') {
        const settings = await readSettings(config)
        const retention = Number(settings.logRetentionDays) > 0 ? Number(settings.logRetentionDays) : 30
        return sendJson(res, 200, { ok: true, retentionDays: retention })
      }

      if (route === '/logs/config' && req.method === 'POST') {
        const body = await readBody(req)
        const days = Number(body?.retentionDays)
        if (!Number.isFinite(days) || days < 1 || days > 3650) {
          return sendJson(res, 400, { error: '保留天数必须是 1~3650 的整数' })
        }
        await writeSettings(config, { logRetentionDays: String(Math.round(days)) })
        await cleanupOldLogs(config, days)
        return sendJson(res, 200, { ok: true, retentionDays: Math.round(days) })
      }

      if (route === '/view' && req.method === 'GET') {
        const view = await readView(config)
        // 模块级数据源的探测结果直接带回去：左栏按它标出「自己的项目/项目里没配好」，前端不必再猜。
        const settings = await readSettings(config)
        for (const module of view.modules) {
          if (!module.source) continue
          const table = moduleTable(module, { identity: config.identity })
          module.projectDir = moduleProjectDir(settings, module)
          module.sourceResolved = table
            ? { label: table.label, tableId: table.tableId, baseToken: table.baseToken, identity: table.identity, readOnly: table.readOnly, missing: !(table.baseToken && table.tableId) }
            : { label: '', tableId: '', baseToken: '', identity: '', readOnly: false, missing: true }
        }
        return sendJson(res, 200, { view })
      }

      if (route === '/view' && req.method === 'POST') {
        const body = await readBody(req)
        return sendJson(res, 200, { view: await writeView(config, body) })
      }

      /* ------------------------------------------------ WeKnora 知识同步（t43） */

      // GET /weknora/config：返回连接状态（apiKey 掩码）+ 全局同步配置 + 内置默认。
      // apiKey 明文只在服务端内部用，这里绝不返回。
      if (route === '/weknora/config' && req.method === 'GET') {
        const settings = await readSettings(config)
        const view = await readView(config)
        const conn = await loadWeknoraConfig(settings.projectDir)
        return sendJson(res, 200, {
          ok: conn.ok,
          error: conn.ok ? '' : conn.error,
          connection: {
            baseUrl: conn.baseUrl ?? '',
            knowledgeBaseId: conn.knowledgeBaseId ?? '',
            apiKeyMasked: maskApiKey(conn.apiKey),
            hasApiKey: Boolean(conn.apiKey),
            authHeader: conn.authHeader ?? 'X-API-Key',
            timeoutMs: conn.timeoutMs ?? 15000,
          },
          globalSync: view.weknoraSync ?? null,
          defaults: DEFAULT_WENKORA_SYNC,
        })
      }

      // POST /weknora/search：代理 WeKnora 的 knowledge-search（读）。供开工前检索。
      // body: { query, topK?, knowledgeBaseId? }；连接信息一律从项目配置读，不接受前端传 baseUrl/apiKey。
      if (route === '/weknora/search' && req.method === 'POST') {
        const body = await readBody(req)
        const settings = await readSettings(config)
        // D-80：前端 search 传 body.projectDir=模块工作区目录，优先用它（非空时），回退全局 settings.projectDir。
        // 否则模块配了自己的工作区（sino-skill-config.json 的 weknora 段在模块目录）时会读错配置。
        const dir = String(body?.projectDir ?? '').trim() || settings.projectDir
        const conn = await loadWeknoraConfig(dir)
        if (!conn.ok) return sendJson(res, 400, { ok: false, error: conn.error })
        const query = String(body?.query ?? '').trim()
        if (!query) return sendJson(res, 400, { ok: false, error: '缺少检索关键词 query' })
        const kbId = String(body?.knowledgeBaseId ?? '').trim() || conn.knowledgeBaseId
        const topK = Number.isSafeInteger(body?.topK) && body.topK > 0 ? Math.min(50, body.topK) : 10
        const headers = {}
        if (conn.apiKey) headers[conn.authHeader] = conn.apiKey
        const result = await weknoraFetch(`${conn.baseUrl}/knowledge-search`, {
          method: 'POST',
          headers,
          body: { query, knowledge_base_id: kbId, top_k: topK },
          timeoutMs: conn.timeoutMs,
        })
        if (!result.ok) return sendJson(res, 200, { ok: false, error: `检索失败：${result.error}` })
        if (result.status === 401 || result.status === 403) {
          return sendJson(res, 200, { ok: false, status: result.status, error: `检索被拒（HTTP ${result.status}），检查 apiKey 权限`, detail: result.text.slice(0, 400) })
        }
        if (result.status === 404) {
          return sendJson(res, 200, { ok: false, status: 404, error: '知识库不存在（HTTP 404），检查 knowledgeBaseId', detail: result.text.slice(0, 400) })
        }
        if (result.status < 200 || result.status >= 300) {
          return sendJson(res, 200, { ok: false, status: result.status, error: `检索失败（HTTP ${result.status}）`, detail: result.text.slice(0, 400) })
        }
        // 真实 WeKnora 成功响应是 {success:true, data:[...], meta} 信封，data 是数组、无 results 键（t51 BLOCKING-1）。
        // 优先读 data 数组，兼容扁平 results / 直接数组。
        const payload = result.json
        const items = Array.isArray(payload?.data) ? payload.data
          : Array.isArray(payload?.results) ? payload.results
          : Array.isArray(payload) ? payload : []
        return sendJson(res, 200, { ok: true, results: items, raw: payload })
      }

      // POST /weknora/sync：写回 WeKnora 的 knowledge-bases/:id/knowledge/manual（写）。
      // body: { title, content, tags?, knowledgeBaseId?, force? }；连接信息从项目配置读。
      // manual 接口无原生 tag 字段：用「title 前缀 + 正文 front-matter tags 行」实现可检索归档。
      if (route === '/weknora/sync' && req.method === 'POST') {
        const body = await readBody(req)
        const settings = await readSettings(config)
        // D-80：前端 sync 传 body.projectDir=模块工作区目录，优先用它（非空时），回退全局 settings.projectDir。
        const dir = String(body?.projectDir ?? '').trim() || settings.projectDir
        const conn = await loadWeknoraConfig(dir)
        if (!conn.ok) return sendJson(res, 400, { ok: false, error: conn.error })
        const rawTitle = String(body?.title ?? '').trim()
        const content = String(body?.content ?? '')
        if (!rawTitle) return sendJson(res, 400, { ok: false, error: '缺少文档标题 title' })
        if (!content) return sendJson(res, 400, { ok: false, error: '缺少文档正文 content' })
        const kbId = String(body?.knowledgeBaseId ?? '').trim() || conn.knowledgeBaseId
        const tags = Array.isArray(body?.tags) ? body.tags.map(String) : []
        const { titlePrefix, frontMatter } = weknoraTagsToFrontMatter(tags)
        const finalTitle = `${titlePrefix}${rawTitle}`
        const finalContent = frontMatter ? `---\n${frontMatter}---\n\n${content}` : content
        const headers = {}
        if (conn.apiKey) headers[conn.authHeader] = conn.apiKey
        const result = await weknoraFetch(`${conn.baseUrl}/knowledge-bases/${encodeURIComponent(kbId)}/knowledge/manual`, {
          method: 'POST',
          headers,
          body: { title: finalTitle, content: finalContent },
          timeoutMs: conn.timeoutMs,
        })
        if (!result.ok) return sendJson(res, 200, { ok: false, error: `写回失败：${result.error}` })
        if (result.status === 401 || result.status === 403) {
          return sendJson(res, 200, { ok: false, status: result.status, error: `写回被拒（HTTP ${result.status}）——apiKey 可能缺少 ingest（写入）权限`, detail: result.text.slice(0, 400) })
        }
        if (result.status === 404) {
          return sendJson(res, 200, { ok: false, status: 404, error: '知识库不存在（HTTP 404），检查 knowledgeBaseId', detail: result.text.slice(0, 400) })
        }
        if (result.status < 200 || result.status >= 300) {
          return sendJson(res, 200, { ok: false, status: result.status, error: `写回失败（HTTP ${result.status}）`, detail: result.text.slice(0, 400) })
        }
        // 真实 WeKnora 成功响应是 {success:true, data:{id:...}} 信封，id 在 data.id、不在顶层（t51 BLOCKING-2）。
        // 优先读 data.id，兼容扁平 id / knowledge_id。同时回 id 与 knowledgeId 两个键（前端/旧测试兼容）。
        const payload = result.json
        const id = payload?.data?.id ?? payload?.id ?? payload?.knowledge_id ?? ''
        return sendJson(res, 200, { ok: true, id, knowledgeId: id, raw: payload })
      }

      if (route === '/weknora/infer-tags' && req.method === 'POST') {
        const body = await readBody(req)
        const settings = await readSettings(config)
        const result = await inferWeknoraTags(ctx, settings, body)
        return sendJson(res, result.ok ? 200 : 400, result)
      }

      if (route === '/weknora/changes' && req.method === 'POST') {
        const body = await readBody(req)
        const settings = await readSettings(config)
        const dir = String(body?.projectDir ?? '').trim() || settings.projectDir
        const query = String(body?.query ?? '').trim()
        const listing = await listOpenspecChanges(dir, query)
        return sendJson(res, listing.ok ? 200 : 400, listing)
      }

      if (route === '/weknora/build-doc' && req.method === 'POST') {
        const body = await readBody(req)
        const settings = await readSettings(config)
        const dir = String(body?.projectDir ?? '').trim() || settings.projectDir
        // 若指定了 changeName，读该变更文档一起喂给模型。
        let changeText = ''
        const changeName = String(body?.changeName ?? '').trim()
        if (changeName) {
          const read = await readOpenspecChange(dir, changeName)
          if (read.ok) changeText = read.text
        }
        const result = await buildWeknoraDocFromChange(ctx, settings, {
          requirement: body?.requirement ?? {},
          changeText,
        })
        return sendJson(res, result.ok ? 200 : 400, result)
      }

      if (route === '/requirements' && req.method === 'GET') {
        const settings = await readSettings(config)
        const tableKey = url.searchParams.get('table')
        if (!tableKey) return sendJson(res, 200, await fetchRequirements(config, settings))
        const fresh = url.searchParams.get('fresh') === '1'
        const { table, tables } = await findTable(config, settings, tableKey, await readView(config))
        if (!table) {
          // 这个模块记着自己的项目目录，但那个目录里还没配需求源：别报「全局没配置」把人挡在门外，
          // 说清楚是哪个目录缺东西，并给出去处（点 🔗 直接配链接）。
          const view = await readView(config)
          const module = view.modules.find((item) => item.key === tableKey) ?? null
          const ownDir = String(module?.projectDir ?? '').trim()
          if (ownDir && !module?.source) {
            return sendJson(res, 200, {
              configured: false,
              items: [],
              message: `这个模块的工作区是「${ownDir}」，但那个目录里没有配需求源（sino-skill-config.json）。可以点模块名旁的 🔗 直接给这个模块贴一条多维表格链接（只影响本模块）。`,
              workspaceDir: ownDir,
            })
          }
          return sendJson(res, 200, { configured: false, items: [], message: '没有找到这张表（项目里还没配到）' })
        }
        const payload = await fetchTableRecords(config, table, { fresh })
        if (!payload.ok) {
          return sendJson(res, 200, { configured: true, items: [], source: publicTable(table), error: payload.error, detail: payload.detail, command: payload.command })
        }
        const items = payload.records.map((record) => table.kind === 'requirement' && table.sino
          ? normalizeRecord(record, settings, table.fieldMap)
          : normalizeTableRecord(record, table.fieldMap))
        return sendJson(res, 200, {
          configured: true,
          source: publicTable(table),
          availableTables: tables.map((entry) => ({ key: entry.key, label: entry.label, kind: entry.kind })),
          items,
          count: items.length,
          fetchMode: payload.fetchMode,
          warning: payload.warning,
        })
      }

      if (route === '/requirement/status' && req.method === 'POST') {
        const settings = await readSettings(config)
        const body = await readBody(req)
        const view = await readView(config)
        const result = await updateRequirementStatus(config, settings, body, view)
        return sendJson(res, result.ok ? 200 : 502, result)
      }

      // 模块级工作区：每个模块自己记项目目录（存 view.json 的模块上），改一个模块不会牵动其他模块。
      if (route === '/workspace' && req.method === 'GET') {
        const settings = await readSettings(config)
        const view = await readView(config)
        const moduleKey = String(url.searchParams.get('module') ?? '').trim()
        const module = moduleKey ? view.modules.find((item) => item.key === moduleKey) ?? null : null
        const projectDir = module ? moduleProjectDir(settings, module) : String(settings.projectDir ?? '')
        if (moduleKey && !module) return sendJson(res, 404, { ok: false, found: false, error: '没找到这个模块' })
        const tables = projectDir ? (await listTables(config, { ...settings, projectDir }, view)).tables : []
        const table = module ? moduleTable(module, { identity: config.identity }) : null
        return sendJson(res, 200, {
          ok: true,
          moduleKey,
          found: Boolean(module),
          projectDir,
          ownProjectDir: String(module?.projectDir ?? ''),
          inherited: !String(module?.projectDir ?? '').trim(),
          hasSource: Boolean(await sourceHasTable(projectDir, view)),
          tableCount: tables.length,
          moduleSource: table
            ? { tableId: table.tableId, baseToken: table.baseToken, label: table.label, identity: table.identity, readOnly: table.readOnly }
            : null,
        })
      }

      if (route === '/workspace' && req.method === 'POST') {
        const settings = await readSettings(config)
        const body = await readBody(req)
        const view = await readView(config)
        const moduleKey = String(body?.moduleKey ?? '').trim()
        const index = view.modules.findIndex((item) => item.key === moduleKey)
        if (index < 0) return sendJson(res, 404, { ok: false, error: '没找到这个模块（模块可能已被删除，刷新一下再来）' })
        const raw = String(body?.projectDir ?? '').trim()
        if (raw && !/^[A-Za-z]:[\\/]|^\\\\|^\//.test(raw)) {
          return sendJson(res, 400, { ok: false, error: '请填绝对路径，例如 D:\\workspace\\your-project' })
        }
        if (raw && !(await stat(raw).then((info) => info.isDirectory()).catch(() => false))) {
          return sendJson(res, 400, { ok: false, error: `这个目录不存在：${raw}` })
        }
        // 只改这一个模块自己的项目目录；全局项目设置一格都不动。
        const patch = view.modules.map((item, position) => (position === index ? { ...item, projectDir: raw } : { ...item }))
        const saved = await writeView(config, { modules: patch })
        // v4.5.12 修：以前写成功也返回 { ok, moduleKey, projectDir, view }，**没有 ownProjectDir**，
        // 和 GET /workspace 的结构不一致。前端拿到后就当成「这个模块没有自己的目录」，
        // 于是一路退回全局 settings.projectDir —— 表现成「改一个模块，另一个也跟着变」。
        // 现在 POST 也回同一份扁平结构（own/inherited/...），前端两边能用同一套字段。
        const savedModule = saved.modules[index] ?? { ...view.modules[index], projectDir: raw }
        const effective = moduleProjectDir(settings, savedModule)
        return sendJson(res, 200, {
          ok: true,
          moduleKey,
          found: true,
          projectDir: effective,
          ownProjectDir: String(savedModule?.projectDir ?? ''),
          inherited: !String(savedModule?.projectDir ?? '').trim(),
          hasSource: Boolean(await sourceHasTable(effective, { ...view, modules: patch })),
          tableCount: (await listTables(config, { ...settings, projectDir: effective }, { ...view, modules: patch })).tables.length,
          moduleSource: (() => { const tb = moduleTable(savedModule, { identity: config.identity }); return tb ? { tableId: tb.tableId, baseToken: tb.baseToken, label: tb.label, identity: tb.identity, readOnly: tb.readOnly } : null })(),
          view: saved,
        })
      }

      // 模块级数据源：每个模块自己记一个链接（存 view.json 的模块上），改了只影响这一个模块。
      if (route === '/module-source' && req.method === 'GET') {
        const settings = await readSettings(config)
        const view = await readView(config)
        const moduleKey = String(url.searchParams.get('module') ?? '').trim()
        const module = view.modules.find((item) => item.key === moduleKey) ?? null
        const table = module ? moduleTable(module, { identity: config.identity }) : null
        return sendJson(res, 200, {
          ok: true,
          moduleKey,
          found: Boolean(module),
          projectDir: module ? moduleProjectDir(settings, module) : settings.projectDir,
          ownProjectDir: String(module?.projectDir ?? ''),
          fields: module?.source?.fields ?? null,
          baseUrl: module?.source?.baseUrl ?? (table ? `${table.baseToken} ${table.tableId}` : ''),
          tableId: table?.tableId ?? '',
          identity: table?.identity ?? config.identity ?? 'bot',
          readOnly: Boolean(table?.readOnly),
          resolved: table
            ? { label: table.label, baseToken: table.baseToken, tableId: table.tableId, tableName: table.tableName, configPath: table.configPath }
            : null,
        })
      }

      if (route === '/module-source' && req.method === 'POST') {
        const settings = await readSettings(config)
        const body = await readBody(req)
        const view = await readView(config)
        const moduleKey = String(body?.moduleKey ?? '').trim()
        const index = view.modules.findIndex((item) => item.key === moduleKey)
        if (index < 0) return sendJson(res, 404, { ok: false, error: '没找到这个模块（模块可能已被删除，刷新一下再来）' })
        const raw = String(body?.baseUrl ?? '').trim()
        const patch = view.modules.map((item) => ({ ...item }))
        const target = patch[index]
        if (!raw) {
          delete target.source
          delete target.projectDir
        } else {
          if (/^https?:/i.test(raw)) {
            const parsed = parseBaseInput(raw)
            if (!parsed.baseToken || !/^tbl[A-Za-z0-9]+$/.test(parsed.tableId)) {
              return sendJson(res, 400, { ok: false, error: '请粘贴包含 table=tbl… 的具体数据表链接，而不是多维表格首页链接' })
            }
          }
          const previous = sanitizeModuleSource(target.source)
          // 保留这个模块上一张表的读取身份/字段映射/筛选，只把链接换成新的。
          // 注意：手填的链接默认按项目习惯用 bot 身份读（不再沿用配置里可能残留的 user）。
          const projectDir = String(body?.projectDir ?? '').trim() || String(target.projectDir ?? '').trim() || String(settings.projectDir ?? '').trim()
          const fields = body?.fields && typeof body.fields === 'object' && !Array.isArray(body.fields) ? body.fields : previous?.fields ?? null
          const source = sanitizeModuleSource({
            ...(previous ?? {}),
            fields,
            identity: previous?.identity || 'bot',
            baseUrl: raw,
            tableName: previous?.baseUrl && previous.baseUrl !== raw ? '' : previous?.tableName ?? '',
          })
          if (!source) return sendJson(res, 400, { ok: false, error: '认不出这个链接里的多维表格，请贴完整的多维表格链接（含 ?table=tbl…）' })
          source.baseUrl = raw
          target.source = source
          target.tableKey = moduleKey
          // setProjectDir：明确要改（对话框保存）。否则只有原本就没有目录时才补默认，免得把用户的合并回来的旧值覆盖掉。
          if (body?.setProjectDir === true) target.projectDir = String(body?.projectDir ?? '').trim()
          else if (!String(target.projectDir ?? '').trim()) target.projectDir = projectDir
        }
        const saved = await writeView(config, { modules: patch })
        return sendJson(res, 200, { ok: true, view: saved })
      }

      if (route === '/skills' && req.method === 'GET') {
        const settings = await readSettings(config)
        return sendJson(res, 200, await listSkills(config, settings))
      }

      if (route === '/skills/create' && req.method === 'POST') {
        const settings = await readSettings(config)
        const body = await readBody(req)
        const result = await createSkill(config, settings, body)
        return sendJson(res, result.ok ? 200 : 400, result)
      }

      if (route === '/experts' && req.method === 'GET') {
        const settings = await readSettings(config)
        return sendJson(res, 200, await listExperts(config, settings))
      }

      // 对话输入框那个「＋ 专家」入口知道自己是哪个会话（宿主 slot 会给 sessionId），
      // 工作台要「把养专家的指令发进当前对话」就得先知道会话是谁：入口上报、面板取用。
      if (route === '/composer/session' && req.method === 'POST') {
        const body = await readBody(req)
        const sessionId = String(body?.sessionId ?? '').trim().slice(0, 200)
        if (sessionId) composerSession = { id: sessionId, at: Date.now() }
        return sendJson(res, 200, { ok: true, sessionId: composerSession.id })
      }

      if (route === '/composer/session' && req.method === 'GET') {
        return sendJson(res, 200, { ok: true, sessionId: composerSession.id, at: composerSession.at })
      }

      if (route === '/expert/create' && req.method === 'POST') {
        const settings = await readSettings(config)
        const body = await readBody(req)
        const result = await createExpert(config, settings, body)
        return sendJson(res, result.ok ? 200 : 400, result)
      }

      if (route === '/team/create' && req.method === 'POST') {
        const settings = await readSettings(config)
        const body = await readBody(req)
        const result = await createTeam(config, settings, body)
        return sendJson(res, result.ok ? 200 : 400, result)
      }

      // 页面里「AI 直接创建」：调宿主 llm 服务拿结构化草稿，再由工作台落盘，不经过对话。
      if (route === '/ai/create' && req.method === 'POST') {
        const settings = await readSettings(config)
        const body = await readBody(req)
        const result = await aiCreateDraft(ctx, config, settings, body)
        return sendJson(res, result.ok ? 200 : 400, result)
      }

      if (route === '/skill' && req.method === 'GET') {
        const settings = await readSettings(config)
        const result = await readSkillFile(config, settings, url.searchParams.get('path'))
        return sendJson(res, result.ok ? 200 : 404, result)
      }

      /* ------------------------------------------- 飞书文档（文档信息） */

      if (route === '/docs' && req.method === 'GET') {
        return sendJson(res, 200, { items: await readDocs(config) })
      }

      if (route === '/doc' && req.method === 'GET') {
        const result = await readDocContent(config, url.searchParams.get('id'))
        return sendJson(res, result.ok ? 200 : 404, result)
      }

      if (route === '/doc/fetch' && req.method === 'POST') {
        const body = await readBody(req)
        const result = await fetchFeishuDoc(config, body)
        return sendJson(res, result.ok ? 200 : 502, result)
      }

      if (route === '/doc/remove' && req.method === 'POST') {
        const body = await readBody(req)
        return sendJson(res, 200, await removeDoc(config, body?.id))
      }

      /* --------------------------------------- 专家团全流程（流水线） */

      if (route === '/flows' && req.method === 'GET') {
        return sendJson(res, 200, {
          items: await readFlows(config),
          stages: FLOW_STAGES,
          statuses: FLOW_STATUS,
          evidenceKinds: FLOW_EVIDENCE_KINDS,
        })
      }

      if (route === '/flows' && req.method === 'POST') {
        const body = await readBody(req)
        const title = String(body?.title ?? '').trim()
        if (!title) return sendJson(res, 400, { error: '缺一条任务/需求，先选一条再开始全流程' })
        const team = String(body?.team ?? '').trim()
        const stages = (Array.isArray(body?.stages) && body.stages.length ? body.stages : FLOW_STAGES.map((stage) => stage.id)).map(String)
        const event = {
          type: 'create',
          id: `flow-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
          at: new Date().toISOString(),
          recordId: String(body?.recordId ?? ''),
          tableKey: String(body?.tableKey ?? ''),
          title,
          team,
          teamName: String(body?.teamName ?? ''),
          teamMode: body?.teamMode === true || body?.teamMode === 'true',
          stages,
        }
        await appendFlow(config, event)
        return sendJson(res, 200, { ok: true, flow: event, items: await readFlows(config) })
      }

      if (route === '/flows/stage' && req.method === 'POST') {
        const body = await readBody(req)
        const id = String(body?.id ?? '').trim()
        const stage = String(body?.stage ?? '').trim()
        const status = String(body?.status ?? '').trim()
        if (!id || !stage) return sendJson(res, 400, { error: '缺少流水线 id 或阶段 id' })
        if (status && !FLOW_STATUS_IDS.includes(status)) return sendJson(res, 400, { error: `阶段状态不合法：${status}` })
        // 不变式：done 必然有凭据。前端漏判时这里兜底降级，免得台账里出现「没凭据的已完成」。
        let nextStatus = status
        if (status === 'done') {
          const current = (await readFlows(config)).find((flow) => flow.id === id)
          const target = current?.stages.find((entry) => entry.id === stage)
          if (!(target?.evidence?.length)) nextStatus = 'done_unverified'
        }
        await appendFlow(config, {
          type: 'stage',
          id,
          at: new Date().toISOString(),
          stage,
          status: nextStatus || undefined,
          note: body?.note === undefined ? undefined : String(body.note),
        })
        return sendJson(res, 200, { ok: true, downgraded: nextStatus !== status, items: await readFlows(config) })
      }

      if (route === '/flows/evidence' && req.method === 'POST') {
        const body = await readBody(req)
        const id = String(body?.id ?? '').trim()
        const stage = String(body?.stage ?? '').trim()
        const kind = String(body?.kind ?? '').trim() || 'command'
        const summary = String(body?.summary ?? '').trim()
        if (!id || !stage) return sendJson(res, 400, { error: '缺少流水线 id 或阶段 id' })
        if (!FLOW_EVIDENCE_KIND_IDS.includes(kind)) return sendJson(res, 400, { error: `凭据类型不合法：${kind}` })
        if (!summary) {
          return sendJson(res, 400, {
            error: '凭据不能为空：一句「已完成」不算凭据，写清楚改了什么 / 跑了什么命令 / 结果如何',
          })
        }
        await appendFlow(config, {
          type: 'evidence',
          id,
          at: new Date().toISOString(),
          stage,
          kind,
          summary: summary.slice(0, EVIDENCE_MAX_CHARS),
          ref: String(body?.ref ?? '').slice(0, 300),
        })
        return sendJson(res, 200, { ok: true, items: await readFlows(config) })
      }

      if (route === '/flows/evidence/remove' && req.method === 'POST') {
        const body = await readBody(req)
        const id = String(body?.id ?? '').trim()
        const stage = String(body?.stage ?? '').trim()
        const targetAt = String(body?.at ?? '').trim()
        if (!id || !stage || !targetAt) return sendJson(res, 400, { error: '缺少流水线 id、阶段 id 或凭据时间' })
        await appendFlow(config, { type: 'evidence-remove', id, at: new Date().toISOString(), stage, targetAt })
        return sendJson(res, 200, { ok: true, items: await readFlows(config) })
      }

      if (route === '/flows/remove' && req.method === 'POST') {
        const body = await readBody(req)
        const id = String(body?.id ?? '').trim()
        if (!id) return sendJson(res, 400, { error: '缺少流水线 id' })
        await appendFlow(config, { type: 'remove', id, at: new Date().toISOString() })
        return sendJson(res, 200, { ok: true, items: await readFlows(config) })
      }

      /* --------------------------------------- 本机目录浏览（选项目目录） */

      if (route === '/fs/list' && req.method === 'GET') {
        const target = String(url.searchParams.get('path') ?? '').trim()
        return sendJson(res, 200, await listDirectories(target))
      }

      /* --------------------------------------- 项目里 skill 产出的 spec 文档 */

      if (route === '/spec-scan' && req.method === 'GET') {
        const settings = await readSettings(config)
        const listing = await listSpecFiles(config, settings)
        return sendJson(res, 200, listing)
      }

      if (route === '/spec-read' && req.method === 'POST') {
        const body = await readBody(req)
        const settings = await readSettings(config)
        const target = String(body?.path ?? '').trim()
        if (!target) return sendJson(res, 400, { error: '缺少 spec 文件路径' })
        const result = await readSpecFile(config, settings, target)
        return sendJson(res, result.ok ? 200 : 400, result)
      }

      /* --------------------------------------- 更新日志（包内 CHANGELOG.md） */

      if (route === '/changelog' && req.method === 'GET') {
        return sendJson(res, 200, await readChangelog())
      }

      return sendJson(res, 404, { error: `未知接口 ${route}` })
    } catch (error) {
      return sendJson(res, 500, { error: String(error?.message ?? error) })
    }
  }

  ctx.effect(() => ctx.webServer.register({ kind: 'prefix', path: API_PREFIX, handler }))
}
