/**
 * prompt-optimizer — Host half.
 *
 * One independent LLM call rewrites the draft that is currently sitting in a
 * composer. It never submits, follows up, steers, exposes tools or appends a
 * conversation message. Conversation history is read from the session event
 * log; draft attachment text is supplied by the Client only after it resolves
 * the browser-owned Files behind the draft's attachment ids. The Host never
 * accepts an arbitrary path from the request, budgets every item again, and
 * reports skipped or truncated materials to the user. The Client half decides
 * whether the returned text may be written back, and falls back to a copyable
 * preview for structural drafts.
 */
import { readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { extractDocument } from './documents.js'

export const name = 'prompt-optimizer'

/** Services are only read inside route handlers, all of them Host-side. */
export const inject = [
  'webServer',
  'connection',
  'llm',
  'sessions',
  'agentDefaultModel',
  'attachments',
]

const BASE_PATH = '/prompt-optimizer'
const MAX_BODY_BYTES = 20 * 1024 * 1024
const MAX_DRAFT_CHARS = 50_000
const MAX_OUTPUT_CHARS = 20_000
const MAX_OUTPUT_TOKENS = 3_000
const TIMEOUT_MS = 45_000
const MAX_ATTACHMENTS = 20
const MAX_ATTACHMENT_NAME_CHARS = 200
const MAX_ATTACHMENT_CONTENT_CHARS = 60_000
const MAX_IMAGE_BYTES = 1024 * 1024
const MAX_DOCUMENT_BYTES = 8 * 1024 * 1024
const MAX_BINARY_TOTAL_BYTES = 12 * 1024 * 1024
const MAX_IMAGE_TOTAL_BYTES = 6 * 1024 * 1024
const MAX_IMAGE_EDGE = 2048
const MAX_INLINE_REFS = 50
const MAX_PROMPT_RESOURCE_CHARS = 60_000
const DEFAULT_CONVERSATION_BUDGET = 3_000
const DEFAULT_ATTACHMENTS_BUDGET = 6_000
const DEFAULT_PER_ATTACHMENT_BUDGET = 6_000
const DEFAULT_CONTEXT_WINDOW = 16_000
const HISTORY_EVENT_SCAN = 800
const MAX_HISTORY_ROUNDS = 2

const ALLOWED_TONES = ['direct', 'emphasis', 'emotion', 'pua']
const PREVIEW_IDENTITY_PLACEHOLDER = '{{identity_prompt}}'
const PREVIEW_IMAGE_BLOCKS_PLACEHOLDER = '{{image_blocks}}'
const PREVIEW_TONE_PLACEHOLDER = '{{tone_prompt}}'
const PROTECTED_STRUCTURE_CLAUSE = '本次原稿包含宿主保护的行内引用、引文或命令结构，只能生成供用户审阅的预览稿。'
  + '逐字保留所有引用、引文、命令和占位标识，保持原顺序，不替换、不删除、不新增可执行命令。'
const MAX_INDUSTRY_NAME_CHARS = 80
const MAX_INDUSTRY_GROUP_CHARS = 40
const MAX_INDUSTRY_HINT_CHARS = 200
const INDUSTRY_ID_PATTERN = /^[a-z][a-z0-9-]{0,39}$/
const INDUSTRY_KEYWORDS = {
  frontend: [
    '前端', '页面', '组件', '按钮', '样式', '交互', '悬浮框', '悬浮球', '布局',
    '响应式', '可访问性', '无障碍', 'react', 'vue', 'css', 'html', 'typescript',
    'javascript', 'tailwind', 'vite', 'webpack', 'dom', 'ui', '弹窗', '动画',
    '表单', '路由', '小程序', '浏览器', '面板', '正圆',
  ],
  backend: [
    '后端', '服务端', '接口', 'api', '数据库', '表结构', '事务', '缓存', '并发',
    '幂等', '鉴权', '权限', '队列', '微服务', 'redis', 'mysql', 'postgres',
    'java', 'golang', 'python', 'node', 'spring', 'django', 'fastapi', 'kafka',
    'grpc', 'restful', 'orm', '索引', '连接池', '限流', '熔断',
  ],
  architect: [
    '架构', '系统设计', '高可用', '可扩展', '扩展性', '技术选型', '领域驱动', 'ddd',
    '解耦', '分层', '容灾', '多租户', '演进', '迁移', '边界划分', '性能瓶颈',
    '部署拓扑', '服务拆分',
  ],
  qa: [
    '测试', '用例', '测试用例', 'bug', '缺陷', '回归', '冒烟', '单元测试', '集成测试',
    '端到端', '自动化测试', '压测', '覆盖率', 'qa', 'e2e', '断言', '边界条件',
    '复现步骤', '测试数据', '验收测试',
  ],
  ops: [
    '运维', '部署', '服务器', '监控', '告警', '日志', 'docker', 'k8s', 'kubernetes',
    'nginx', '容器', '发布', '回滚', '备份', '恢复', '故障', '巡检', '容量', '证书',
    '域名', 'linux', 'shell', 'ansible', 'ci/cd', '流水线', '负载均衡', '集群',
    '健康检查', '应急', '配置管理',
  ],
  product: [
    '产品', '需求', 'prd', '用户故事', '原型', '功能', '版本', '路线图', '优先级',
    '验收标准', '竞品', '产品经理', '产品方案', '用户旅程', '需求评审', '成功指标',
  ],
  ui: [
    'ui', '界面', '设计稿', '配色', '版式', '视觉', '交互设计', 'figma', 'sketch',
    '图标', '字体', '栅格', '组件库', '设计规范', '设计系统', '风格指南', '原型图',
    '视觉稿', '配色方案', '信息层级', '空态', '设计语言',
  ],
  data: [
    '数据分析', '指标', '报表', '统计', '用户画像', '漏斗', '留存', '转化率', 'sql',
    '看板', '可视化', '埋点', 'ab test', 'ab测试', '数据清洗', '数据质量', '口径',
    '同比', '环比', '归因', '数据源', '数据集', '数据报表', '数据看板', '趋势分析',
    '相关性', '显著性',
  ],
  media: [
    '自媒体', '公众号', '抖音', '视频号', '小红书', 'b站', '哔哩哔哩', '快手',
    '微博', '知乎', '头条', '选题', '涨粉', '流量', '账号', '运营', '短视频',
    '内容运营', '粉丝', '互动率', '发布节奏', '爆款选题', '口播', '视频脚本',
  ],
  writer: [
    '写作', '文章', '文案', '润色', '改写', '稿件', '散文', '小说', '故事', '剧本',
    '演讲稿', '书评', '影评', '观点文', '推文', '周报', '总结', '标题', '开头',
    '结尾', '文风', '记叙', '议论', '抒情', '段落', '措辞', '修辞',
  ],
}

/** Cached default resources, loaded from the package's assets directory. */
let resourcesPromise

/**
 * Load and validate the bundled prompt resources, including tone, intent and confirmation rules.
 * @returns {Promise<object>} Default resources.
 */
async function loadDefaults() {
  if (resourcesPromise === undefined) {
    resourcesPromise = readFile(new URL('./assets/prompts.json', import.meta.url), 'utf8')
      .then((raw) => validateResources(JSON.parse(raw)))
      .catch((error) => {
        resourcesPromise = undefined
        throw error
      })
  }
  return resourcesPromise
}

/**
 * Validate the on-disk prompt resource shape.
 * @param value - Parsed JSON.
 * @returns Normalized resources.
 */
function validateResources(value) {
  if (!isObject(value)) throw new Error('prompt resources must be an object')
  const template = requiredText(value.template, 'template')
  const imageRules = requiredText(value.imageRules, 'imageRules')
  const evidenceRules = requiredText(value.evidenceRules, 'evidenceRules')
  const structureRules = requiredText(value.structureRules, 'structureRules')
  const version = typeof value.version === 'string' && value.version.trim() !== ''
    ? value.version.trim()
    : 'unknown'
  if (!isObject(value.tones)) throw new Error('prompt resources missing tones')
  const tones = {}
  for (const tone of ALLOWED_TONES) {
    tones[tone] = requiredText(value.tones[tone], `tones.${tone}`)
  }
  if (!Array.isArray(value.industries) || value.industries.length === 0) {
    throw new Error('prompt resources missing industries')
  }
  const seen = new Set()
  const industries = []
  for (const item of value.industries) {
    if (!isObject(item)) continue
    const id = typeof item.id === 'string' ? item.id.trim() : ''
    if (!INDUSTRY_ID_PATTERN.test(id) || seen.has(id)) continue
    seen.add(id)
    industries.push({
      id,
      name: requiredText(item.name, `industries.${id}.name`),
      prompt: requiredText(item.prompt, `industries.${id}.prompt`),
      group: typeof item.group === 'string' && item.group.trim() !== ''
        ? item.group.trim().slice(0, MAX_INDUSTRY_GROUP_CHARS)
        : '',
      hint: typeof item.hint === 'string' && item.hint.trim() !== ''
        ? item.hint.trim().slice(0, MAX_INDUSTRY_HINT_CHARS)
        : '',
      ...(typeof item.tone === 'string' && ALLOWED_TONES.includes(item.tone)
        ? { tone: item.tone }
        : {}),
    })
  }
  if (!seen.has('general')) throw new Error('prompt resources missing general industry')
  return { version, template, imageRules, evidenceRules, structureRules, tones, industries }
}

/**
 * Read optional user overrides from a request. Unknown fields are ignored.
 * @param value - Untrusted overrides object.
 * @returns Normalized overrides.
 */
function readOverrides(value) {
  const out = {}
  if (!isObject(value)) return out
  for (const key of ['template', 'imageRules', 'evidenceRules', 'structureRules']) {
    if (typeof value[key] === 'string' && value[key].trim() !== '') {
      out[key] = value[key].slice(0, MAX_PROMPT_RESOURCE_CHARS)
    }
  }
  if (isObject(value.tones)) {
    const tones = {}
    for (const tone of ALLOWED_TONES) {
      if (typeof value.tones[tone] === 'string' && value.tones[tone].trim() !== '') {
        tones[tone] = value.tones[tone].slice(0, MAX_PROMPT_RESOURCE_CHARS)
      }
    }
    if (Object.keys(tones).length > 0) out.tones = tones
  }
  if (isObject(value.industries)) {
    const industries = {}
    for (const id of Object.keys(value.industries)) {
      if (id === 'auto' || !INDUSTRY_ID_PATTERN.test(id)) continue
      const item = value.industries[id]
      if (!isObject(item)) continue
      const next = {}
      if (typeof item.name === 'string' && item.name.trim() !== '') {
        next.name = item.name.trim().slice(0, MAX_INDUSTRY_NAME_CHARS)
      }
      if (typeof item.prompt === 'string' && item.prompt.trim() !== '') {
        next.prompt = item.prompt.slice(0, MAX_PROMPT_RESOURCE_CHARS)
      }
      if (typeof item.tone === 'string' && ALLOWED_TONES.includes(item.tone)) {
        next.tone = item.tone
      }
      if (Object.keys(next).length > 0) industries[id] = next
    }
    if (Object.keys(industries).length > 0) out.industries = industries
  }
  return out
}

/**
 * Merge defaults with user overrides.
 * @param defaults - Validated defaults.
 * @param overrides - Normalized overrides.
 * @returns A fresh merged resource object.
 */
function mergeResources(defaults, overrides) {
  const merged = {
    version: defaults.version,
    template: overrides.template ?? defaults.template,
    imageRules: overrides.imageRules ?? defaults.imageRules,
    evidenceRules: overrides.evidenceRules ?? defaults.evidenceRules,
    structureRules: overrides.structureRules ?? defaults.structureRules,
    tones: { ...defaults.tones, ...(overrides.tones ?? {}) },
    industries: defaults.industries.map((item) => {
      const patch = overrides.industries?.[item.id]
      return {
        id: item.id,
        name: patch?.name ?? item.name,
        prompt: patch?.prompt ?? item.prompt,
        group: item.group ?? '',
        hint: item.hint ?? '',
        ...(ALLOWED_TONES.includes(patch?.tone ?? item.tone)
          ? { tone: patch?.tone ?? item.tone }
          : {}),
      }
    }),
  }
  return merged
}

/**
 * Stable short version for the exact prompt resources used by one call.
 * @param resources - Merged resources.
 * @returns A 16-character digest.
 */
function resourceHash(resources) {
  return createHash('sha256').update(JSON.stringify(resources)).digest('hex').slice(0, 16)
}

/**
 * Pick one expert from the original draft only, without another model call.
 * Ambiguous or multi-domain drafts fall back to general.
 * @param draft - Original input.
 * @returns Industry id.
 */
function selectIndustry(draft) {
  const lower = draft.toLowerCase()
  let bestId = 'general'
  let bestScore = 0
  let secondScore = 0
  for (const id of Object.keys(INDUSTRY_KEYWORDS)) {
    let score = 0
    for (const keyword of INDUSTRY_KEYWORDS[id]) {
      if (keywordHit(lower, keyword)) score += keyword.length >= 3 ? 2 : 1
    }
    if (score > bestScore) {
      secondScore = bestScore
      bestScore = score
      bestId = id
    } else if (score > secondScore) {
      secondScore = score
    }
  }
  if (bestScore < 2 || bestScore === secondScore) return 'general'
  return bestId
}

/**
 * Match a keyword without letting short Latin tokens hit inside another word.
 * @param lower - Lower-cased draft.
 * @param keyword - Keyword from the routing table.
 * @returns True when the draft mentions the keyword.
 */
function keywordHit(lower, keyword) {
  if (/^[a-z0-9]+$/.test(keyword)) {
    const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(lower)
  }
  return lower.includes(keyword)
}

/**
 * Build the trusted system message. User text is never interpolated here.
 * @param resources - Merged prompt resources.
 * @param industry - Selected industry.
 * @param tone - Selected tone id.
 * @param protectedStructure - Whether the draft has protected structure.
 * @param hasImages - Whether at least one readable image is present.
 * @returns System message text.
 */
function buildSystemPrompt(resources, industry, tone, protectedStructure, hasImages = false, toneText = undefined) {
  const parts = [
    resources.template,
    industry.prompt,
  ]
  if (hasImages) parts.push(resources.imageRules)
  parts.push(
    resources.evidenceRules,
    resources.structureRules,
    toneText ?? resources.tones[tone],
  )
  if (protectedStructure) {
    parts.push(PROTECTED_STRUCTURE_CLAUSE)
  }
  return parts.join('\n\n')
}

/**
 * Build the read-only context preview shown in Settings. Runtime-only values
 * stay as literal placeholders and are never interpolated here.
 * @param resources - Merged prompt resources.
 * @param professionId - Selected identity id, or `auto`.
 * @param tone - Selected tone id.
 * @returns Preview data with complete system and user message templates.
 */
function buildContextPreview(resources, professionId, tone) {
  const auto = professionId === 'auto'
  const industry = auto
    ? { id: 'auto', name: '自动', prompt: PREVIEW_IDENTITY_PLACEHOLDER }
    : resources.industries.find((item) => item.id === professionId)
  if (industry === undefined) return undefined
  const toneAuto = auto && resources.industries.some((item) => ALLOWED_TONES.includes(item.tone))
  return {
    auto,
    profession: industry.id,
    professionName: industry.name,
    tone,
    toneAuto,
    promptVersion: resourceHash(resources),
    system: buildSystemPrompt(resources, industry, tone, false, false, toneAuto ? PREVIEW_TONE_PLACEHOLDER : undefined),
    imageRule: resources.imageRules,
    protectedClause: PROTECTED_STRUCTURE_CLAUSE,
    userTemplate: JSON.stringify({
      conversation: '{{conversation}}',
      conversation_meta: {
        truncated: '{{conversation_meta.truncated}}',
        dropped: '{{conversation_meta.dropped}}',
        turns: '{{conversation_meta.turns}}',
      },
      attachments: '{{attachments}}',
      attachments_meta: {
        total: '{{attachments_meta.total}}',
        read: '{{attachments_meta.read}}',
        skipped: '{{attachments_meta.skipped}}',
        per_item_budget: '{{attachments_meta.per_item_budget}}',
        per_attachment_budget: '{{attachments_meta.per_attachment_budget}}',
        total_budget: '{{attachments_meta.total_budget}}',
      },
      inlineRefs: '{{inlineRefs}}',
      protected_structure: '{{protected_structure}}',
      original_input: '{{original_input}}',
    }, null, 2),
    imageBlocksPlaceholder: PREVIEW_IMAGE_BLOCKS_PLACEHOLDER,
  }
}

/**
 * Build the JSON user message. This is data, not instructions.
 * @param input - Collected request facts.
 * @returns JSON text.
 */
function buildUserMessage(input) {
  return JSON.stringify({
    conversation: input.conversation.messages,
    conversation_meta: {
      truncated: input.conversation.truncated,
      dropped: input.conversation.dropped,
      turns: input.conversation.turns,
    },
    attachments: input.attachments,
    attachments_meta: {
      total: input.attachmentCount,
      read: input.attachments.filter((item) => item.status === 'read' || item.status === 'truncated').length,
      skipped: input.attachments.filter((item) => item.status === 'skipped').length,
      per_item_budget: input.attachmentCount > 0
        ? Math.min(
          input.perAttachmentBudget,
          Math.floor(input.attachmentsBudget / input.attachmentCount),
        )
        : 0,
      per_attachment_budget: input.perAttachmentBudget,
      total_budget: input.attachmentsBudget,
    },
    inlineRefs: input.inlineRefs,
    protected_structure: input.protectedStructure,
    original_input: input.draft,
  })
}

/**
 * Estimate token count without a host tokenizer. Conservative enough for
 * budget decisions and always labelled as an estimate in the response.
 * @param text - Text to measure.
 * @returns Estimated token count.
 */
function estimateTokens(text) {
  if (typeof text !== 'string' || text === '') return 0
  let cjk = 0
  let latin = 0
  let other = 0
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    if (
      (code >= 0x4e00 && code <= 0x9fff)
      || (code >= 0x3040 && code <= 0x30ff)
      || (code >= 0x3400 && code <= 0x4dbf)
    ) {
      cjk += 1
    } else if (/\s/.test(char)) {
      continue
    } else if (code <= 0x7f) {
      latin += 1
    } else {
      other += 1
    }
  }
  return Math.ceil(cjk + latin / 4 + other / 2)
}

/**
 * Read a bounded tail of one session's event log.
 * @param ctx - Host context.
 * @param sessionId - Session id.
 * @returns Events oldest-first, or undefined.
 */
function sessionTailEvents(ctx, sessionId) {
  if (typeof sessionId !== 'string' || sessionId === '') return undefined
  let session
  try {
    session = ctx.sessions.get(sessionId)
  } catch {
    return undefined
  }
  if (session === undefined || session === null) return undefined
  let end = 0
  try {
    end = Number(session.seq)
  } catch {
    return undefined
  }
  if (!Number.isFinite(end) || end <= 0) return undefined
  try {
    const events = session.snapshotEvents(Math.max(0, end - HISTORY_EVENT_SCAN), end)
    return Array.isArray(events) ? events : undefined
  } catch {
    return undefined
  }
}

/**
 * Concatenate text blocks of one message.
 * @param message - Message payload.
 * @returns Trimmed text.
 */
function textOfMessage(message) {
  const content = isObject(message) ? message.content : undefined
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const block of content) {
    if (!isObject(block)) continue
    if (block.type === 'text' && typeof block.text === 'string' && block.text.trim() !== '') {
      parts.push(block.text.trim())
    }
  }
  return parts.join('\n\n')
}

/**
 * Read the last two completed rounds of the requesting session.
 * @param ctx - Host context.
 * @param sessionId - Session id.
 * @param budget - Conversation token budget.
 * @returns Messages and truncation metadata.
 */
function readConversation(ctx, sessionId, budget) {
  const empty = { messages: [], turns: 0, truncated: false, dropped: 0 }
  if (budget <= 0) return empty
  const events = sessionTailEvents(ctx, sessionId)
  if (events === undefined) return empty

  const rounds = []
  let round
  for (const event of events) {
    if (!isObject(event)) continue
    if (event.type === 'turn/start') {
      round = { user: '', assistant: '' }
      rounds.push(round)
      continue
    }
    if (round === undefined) continue
    const data = event.data
    if (!isObject(data)) continue
    if (event.type === 'user/message') {
      const source = data.source
      if (!isObject(source) || source.kind !== 'user') continue
      const text = textOfMessage(data)
      if (text === '') continue
      round.user = round.user === '' ? text : `${round.user}\n\n${text}`
    } else if (event.type === 'assistant/message') {
      const text = textOfMessage(data.message)
      if (text !== '') round.assistant = text
    }
  }

  const completed = rounds.filter((item) => item.user !== '' && item.assistant !== '')
  if (completed.length === 0) return empty
  const selected = completed.slice(-MAX_HISTORY_ROUNDS)
  const messages = []
  for (const item of selected) {
    messages.push({ role: 'user', content: item.user })
    messages.push({ role: 'assistant', content: item.assistant })
  }

  let truncated = false
  let dropped = 0
  while (messages.length > 2 && estimateTokens(JSON.stringify(messages)) > budget) {
    messages.splice(0, 2)
    dropped += 2
    truncated = true
  }
  if (messages.length > 0 && estimateTokens(JSON.stringify(messages)) > budget) {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (estimateTokens(JSON.stringify(messages)) <= budget) break
      const last = messages[index]
      let low = 0
      let high = last.content.length
      while (low < high) {
        const mid = Math.ceil((low + high) / 2)
        const candidate = { ...last, content: last.content.slice(0, mid), truncated: true }
        const probe = messages.slice(0, index).concat(candidate, messages.slice(index + 1))
        if (estimateTokens(JSON.stringify(probe)) <= budget) low = mid
        else high = mid - 1
      }
      last.content = `${last.content.slice(0, low).trimEnd()}…[已截断]`
      last.truncated = true
      truncated = true
    }
  }
  const turns = messages.filter((item) => item.role === 'user').length
  return { messages, turns, truncated, dropped }
}

/**
 * Sanitize inline reference descriptors. No path or content is accepted.
 * @param value - Untrusted array.
 * @returns Clean descriptors.
 */
function readInlineRefs(value) {
  if (!Array.isArray(value)) return []
  const out = []
  for (const item of value) {
    if (!isObject(item)) continue
    const placeholder = typeof item.placeholder === 'string' ? item.placeholder.trim() : ''
    if (placeholder === '' || placeholder.length > 80) continue
    const order = Number.isInteger(item.order) ? item.order : out.length + 1
    const type = typeof item.type === 'string' && item.type.trim() !== ''
      ? item.type.trim().slice(0, 40)
      : 'protected'
    out.push({ order, type, placeholder })
    if (out.length >= MAX_INLINE_REFS) break
  }
  return out
}

/**
 * Build skipped attachment descriptors from a count. Used when an older Client
 * still sends only a count, or when no descriptor could be resolved.
 * @param count - Attachment count.
 * @returns Skipped descriptors.
 */
function buildSkippedAttachments(count) {
  const total = clampInt(count, 0, MAX_ATTACHMENTS, 0)
  const out = []
  for (let index = 0; index < total; index += 1) {
    out.push({
      index: index + 1,
      kind: 'unknown',
      name: `附件 ${index + 1}`,
      status: 'skipped',
      reason: '当前请求没有提供可读取的附件内容',
      content: '',
    })
  }
  return out
}

const IMAGE_MEDIA_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
const DOCUMENT_FORMATS = new Set(['pdf', 'docx', 'pptx', 'xlsx'])

/**
 * Decode canonical base64 without allowing an unbounded allocation.
 * @param value - Untrusted base64 string.
 * @param maxBytes - Maximum decoded bytes.
 * @returns Decoded bytes or a human-readable reason.
 */
function decodeBase64Bytes(value, maxBytes) {
  if (typeof value !== 'string' || value.trim() === '') return { ok: false, reason: '附件内容为空' }
  const text = value.trim()
  if (text.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(text)) {
    return { ok: false, reason: '附件内容编码无效' }
  }
  const padding = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0
  const byteLength = (text.length * 3) / 4 - padding
  if (byteLength > maxBytes) return { ok: false, reason: '附件超过大小上限' }
  try {
    const bytes = Buffer.from(text, 'base64')
    if (bytes.length === 0 || bytes.length > maxBytes || bytes.toString('base64') !== text) {
      return { ok: false, reason: '附件内容编码无效' }
    }
    return { ok: true, bytes }
  } catch {
    return { ok: false, reason: '附件内容编码无效' }
  }
}

function imageTokenEstimate(width, height) {
  return Math.ceil((width * height) / 750) + 85
}

/**
 * Validate the Client's attachment descriptors. The Client may send names,
 * decoded text, and bounded binary payloads, but never a disk path; the Host
 * still applies its own count, size and per-item budget. Binary content is
 * only accepted for images and supported document formats, then stripped from
 * the model-visible JSON and the public response.
 * @param value - Untrusted `attachments` request field.
 * @param fallbackCount - `attachmentCount`, used when no descriptors arrived.
 * @param budget - Total attachment budget in estimated tokens.
 * @param perAttachmentBudget - Per-attachment token ceiling.
 * @returns Sanitized attachment items and accounting.
 */
async function readRequestAttachments(value, fallbackCount, budget, perAttachmentBudget) {
  const MAX_TOTAL_ATTACHMENTS = 100
  const incoming = Array.isArray(value) ? value : []
  const list = incoming.slice(0, MAX_ATTACHMENTS)
  const total = incoming.length > 0
    ? Math.min(MAX_TOTAL_ATTACHMENTS, Math.max(incoming.length, clampInt(fallbackCount, 0, MAX_TOTAL_ATTACHMENTS, 0)))
    : clampInt(fallbackCount, 0, MAX_ATTACHMENTS, 0)
  if (list.length === 0) {
    return {
      items: buildSkippedAttachments(total),
      total,
      read: 0,
      skipped: total,
      budget,
      perAttachmentBudget,
      perItemBudget: total > 0 ? Math.min(perAttachmentBudget, Math.floor(budget / total)) : 0,
      imageTokens: 0,
    }
  }
  const perItemBudget = total > 0
    ? Math.min(perAttachmentBudget, Math.floor(budget / total))
    : 0
  const perItemChars = Math.min(MAX_ATTACHMENT_CONTENT_CHARS, Math.max(0, perItemBudget * 2))
  let totalBinaryBytes = 0
  let totalImageBytes = 0
  const items = []
  for (let index = 0; index < list.length; index += 1) {
    const raw = isObject(list[index]) ? list[index] : {}
    const kind = raw.kind === 'image' ? 'image' : 'file'
    const name = typeof raw.name === 'string' && raw.name.trim() !== ''
      ? raw.name.trim().slice(0, MAX_ATTACHMENT_NAME_CHARS)
      : `附件 ${index + 1}`
    const content = typeof raw.content === 'string' ? raw.content : ''
    const item = {
      index: index + 1,
      kind,
      name,
      status: 'skipped',
      reason: '附件内容不可读',
      content: '',
    }
    if (perItemBudget <= 0) {
      item.reason = '单附件预算为 0'
    } else if (kind === 'image') {
      const mimeType = typeof raw.mimeType === 'string' ? raw.mimeType.toLowerCase() : ''
      const width = Number.isInteger(raw.width) ? raw.width : 0
      const height = Number.isInteger(raw.height) ? raw.height : 0
      if (!IMAGE_MEDIA_TYPES.has(mimeType)) {
        item.reason = '图片格式不受支持'
      } else if (
        width <= 0 || height <= 0
        || width > MAX_IMAGE_EDGE || height > MAX_IMAGE_EDGE
      ) {
        item.reason = '图片尺寸无效或超过限制'
      } else {
        const estimated = imageTokenEstimate(width, height)
        if (estimated > perItemBudget) {
          item.reason = `图片超出单附件预算（估算 ${estimated} tokens）`
        } else {
          const decoded = decodeBase64Bytes(raw.data, MAX_IMAGE_BYTES)
          if (!decoded.ok) {
            item.reason = decoded.reason
          } else if (totalImageBytes + decoded.bytes.length > MAX_IMAGE_TOTAL_BYTES) {
            item.reason = '本次图片合计超过 6 MB 上限'
          } else if (totalBinaryBytes + decoded.bytes.length > MAX_BINARY_TOTAL_BYTES) {
            item.reason = '本次附件的二进制总量超过 12 MB 上限'
          } else {
            totalImageBytes += decoded.bytes.length
            totalBinaryBytes += decoded.bytes.length
            item.status = 'read'
            item.reason = ''
            item.mimeType = mimeType
            item.width = width
            item.height = height
            item.imageTokens = estimated
            item.imageBytes = decoded.bytes
          }
        }
      }
    } else if (raw.status === 'read' || raw.status === 'truncated') {
      const format = typeof raw.format === 'string' ? raw.format.toLowerCase() : ''
      if (DOCUMENT_FORMATS.has(format)) {
        const decoded = decodeBase64Bytes(raw.data, MAX_DOCUMENT_BYTES)
        if (!decoded.ok) {
          item.reason = decoded.reason
        } else if (totalBinaryBytes + decoded.bytes.length > MAX_BINARY_TOTAL_BYTES) {
          item.reason = '本次附件的二进制总量超过 12 MB 上限'
        } else {
          totalBinaryBytes += decoded.bytes.length
          try {
            const extracted = await extractDocument(format, decoded.bytes, perItemChars)
            const clean = extracted.content.replace(/\r\n?/g, '\n').trim()
            if (clean === '') {
              item.reason = '文档中没有可提取的文字'
            } else if (extracted.truncated || clean.length > perItemChars) {
              item.status = 'truncated'
              item.reason = `超出单附件预算，已截断到 ${perItemChars} 字符`
              item.content = clean.slice(0, perItemChars)
              item.format = format
            } else {
              item.status = 'read'
              item.reason = ''
              item.content = clean
              item.format = format
            }
          } catch (error) {
            item.reason = typeof error?.message === 'string' && error.message.trim() !== ''
              ? error.message.trim().slice(0, 200)
              : '文档读取失败'
          }
        }
      } else if (content.trim() !== '') {
        const clean = content.replace(/\r\n/g, '\n').trim()
        if (clean.length > perItemChars) {
          item.status = 'truncated'
          item.reason = `超出单附件预算，已截断到 ${perItemChars} 字符`
          item.content = clean.slice(0, perItemChars)
        } else if (raw.status === 'truncated') {
          item.status = 'truncated'
          item.reason = typeof raw.reason === 'string' && raw.reason.trim() !== ''
            ? raw.reason.trim().slice(0, 300)
            : `超出单附件预算，已截断到 ${perItemChars} 字符`
          item.content = clean
        } else {
          item.status = 'read'
          item.reason = ''
          item.content = clean
        }
      } else if (typeof raw.reason === 'string' && raw.reason.trim() !== '') {
        item.reason = raw.reason.trim().slice(0, 300)
      }
    } else if (typeof raw.reason === 'string' && raw.reason.trim() !== '') {
      item.reason = raw.reason.trim().slice(0, 300)
    }
    items.push(item)
  }
  for (let index = list.length; index < total; index += 1) {
    const extra = isObject(incoming[index]) ? incoming[index] : {}
    const extraName = typeof extra.name === 'string' && extra.name.trim() !== ''
      ? extra.name.trim().slice(0, MAX_ATTACHMENT_NAME_CHARS)
      : `附件 ${index + 1}`
    const extraReason = typeof extra.reason === 'string' && extra.reason.trim() !== ''
      ? extra.reason.trim().slice(0, 300)
      : `超过单次最多读取 ${MAX_ATTACHMENTS} 个附件的上限`
    items.push({
      index: index + 1,
      kind: extra.kind === 'image' ? 'image' : 'file',
      name: extraName,
      status: 'skipped',
      reason: extraReason,
      content: '',
    })
  }
  const read = items.filter((item) => item.status === 'read' || item.status === 'truncated').length
  return {
    items,
    total,
    read,
    skipped: total - read,
    budget,
    perAttachmentBudget,
    perItemBudget,
    imageTokens: items.reduce((sum, item) => sum + (item.kind === 'image' && item.status === 'read' ? item.imageTokens : 0), 0),
  }
}

/**
 * Remove model-facing attachment bodies before sending accounting to the
 * Client or persisting any history record.
 * @param items - Sanitized attachment items.
 * @returns Public attachment metadata.
 */
function publicAttachmentItems(items) {
  return items.map((item) => ({
    index: item.index,
    kind: item.kind,
    name: item.name,
    status: item.status,
    reason: item.reason,
    chars: typeof item.content === 'string' ? item.content.length : 0,
    ...(item.format === undefined ? {} : { format: item.format }),
    ...(item.mimeType === undefined ? {} : { mimeType: item.mimeType }),
    ...(item.width === undefined ? {} : { width: item.width }),
    ...(item.height === undefined ? {} : { height: item.height }),
  }))
}

/**
 * Validate protected placeholders in the model output.
 * @param output - Model output.
 * @param refs - Sanitized inline references.
 * @returns True when all placeholders appear once in order and no unknown one exists.
 */
function validateProtectedTokens(output, refs) {
  const expected = refs.map((item) => item.placeholder)
  const found = output.match(/⟦[A-Za-z0-9_:-]+⟧/g) ?? []
  if (expected.length === 0) return found.length === 0
  if (found.length !== expected.length) return false
  const positions = []
  for (const token of expected) {
    const first = output.indexOf(token)
    if (first === -1 || output.indexOf(token, first + token.length) !== -1) return false
    positions.push(first)
  }
  for (let i = 1; i < positions.length; i += 1) {
    if (positions[i] <= positions[i - 1]) return false
  }
  return found.every((token) => expected.includes(token))
}

/**
 * Reject outputs that are not a normal, plain instruction.
 * @param text - Trimmed model output.
 * @param original - Original draft.
 * @param refs - Protected inline references.
 * @returns Nothing; throws RequestError on invalid output.
 */
function validateOutput(text, original, refs) {
  if (text === '') throw new RequestError(502, 'INVALID_OUTPUT', '模型没有返回有效内容，未替换原稿')
  if (text.length > MAX_OUTPUT_CHARS) {
    throw new RequestError(502, 'INVALID_OUTPUT', '模型返回内容过长，未替换原稿')
  }
  if (/^```/.test(text) || /```/.test(text)) {
    throw new RequestError(502, 'INVALID_OUTPUT', '模型返回了代码围栏，未替换原稿')
  }
  if (/^[\[{]/.test(text)) {
    try {
      JSON.parse(text)
      throw new RequestError(502, 'INVALID_OUTPUT', '模型返回了 JSON 外壳，未替换原稿')
    } catch (error) {
      if (error instanceof RequestError) throw error
    }
  }
  if (/^(以下是|这是|优化后|改写后|Here is|Here's)/i.test(text)) {
    throw new RequestError(502, 'INVALID_OUTPUT', '模型返回了说明性前言，未替换原稿')
  }
  if (/(抱歉|对不起)[，,。.\s]*(我|作为)/.test(text) || /(无法|不能)协助/.test(text)) {
    throw new RequestError(502, 'INVALID_OUTPUT', '模型返回了拒答，未替换原稿')
  }
  if (!validateProtectedTokens(text, refs)) {
    throw new RequestError(502, 'INVALID_OUTPUT', '受保护引用发生变化，未替换原稿')
  }
  const slashPattern = /(^|\n)\s*\/[A-Za-z][\w-]*/
  if (!slashPattern.test(original) && slashPattern.test(text)) {
    throw new RequestError(502, 'INVALID_OUTPUT', '模型新增了可执行命令，未替换原稿')
  }
}

/**
 * Derive the presentation mode from the actual returned structure.
 * @param text - Optimized prompt.
 * @returns 'light' | 'structured' | 'unknown'.
 */
function deriveMode(text) {
  if (/^(What|Why|Who|When|Where|How-to-do|How-much|How-feel)[：:]/m.test(text)) {
    return 'structured'
  }
  const sentences = text.split(/[。！？!?]+|\n+/).filter((part) => part.trim() !== '')
  if (sentences.length <= 1) return 'light'
  return 'unknown'
}

/**
 * Normalize provider usage, keeping only numeric token counts.
 * @param usage - Provider usage object.
 * @returns Normalized usage or undefined.
 */
function normalizeUsage(usage) {
  if (!isObject(usage)) return undefined
  const pick = (...keys) => {
    for (const key of keys) {
      const value = usage[key]
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value
    }
    return undefined
  }
  const inputTokens = pick('inputTokens', 'promptTokens', 'input_tokens', 'prompt_tokens')
  const outputTokens = pick('outputTokens', 'completionTokens', 'output_tokens', 'completion_tokens')
  if (inputTokens === undefined && outputTokens === undefined) return undefined
  return {
    ...(inputTokens === undefined ? {} : { inputTokens }),
    ...(outputTokens === undefined ? {} : { outputTokens }),
    ...(inputTokens !== undefined && outputTokens !== undefined
      ? { totalTokens: inputTokens + outputTokens }
      : {}),
    estimated: false,
  }
}

/**
 * Read the model context window from whatever the prepared call exposes.
 * @param prepared - Prepared LLM call.
 * @returns Context window in tokens.
 */
function resolveContextWindow(prepared) {
  const candidates = [
    prepared?.context?.contextWindow,
    prepared?.config?.contextWindow,
    prepared?.contextWindow,
    prepared?.modelInfo?.contextWindow,
    prepared?.model?.contextWindow,
    prepared?.config?.model?.contextWindow,
  ]
  for (const value of candidates) {
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value
  }
  return DEFAULT_CONTEXT_WINDOW
}

/**
 * Resolve the current default route, mirroring the host's composer selection.
 * @param ctx - Host context.
 * @returns Selection or undefined.
 */
function selectionOf(ctx) {
  try {
    const selection = ctx.agentDefaultModel.currentSelection()
    if (
      isObject(selection)
      && typeof selection.provider === 'string'
      && typeof selection.model === 'string'
    ) {
      return selection
    }
  } catch {
    // Treated as no route.
  }
  return undefined
}

/**
 * Read configured model routes for the settings page.
 * @param ctx - Host context.
 * @returns Model list.
 */
async function listModelRoutes(ctx) {
  if (typeof ctx.llm.listModels !== 'function') return []
  const listed = await ctx.llm.listModels()
  const models = Array.isArray(listed)
    ? listed
    : isObject(listed) && Array.isArray(listed.models)
      ? listed.models
      : []
  if (models.length === 0) return []
  const out = []
  const seen = new Set()
  for (const item of models) {
    if (!isObject(item)) continue
    const provider = typeof item.provider === 'string' ? item.provider : ''
    const model = typeof item.id === 'string' ? item.id : typeof item.model === 'string' ? item.model : ''
    if (provider === '' || model === '') continue
    const key = `${provider}/${model}`
    if (seen.has(key)) continue
    seen.add(key)
    const contextWindow = typeof item.contextWindow === 'number'
      ? item.contextWindow
      : typeof item.context?.contextWindow === 'number'
        ? item.context.contextWindow
        : undefined
    out.push({
      provider,
      model,
      name: typeof item.name === 'string' && item.name !== '' ? item.name : model,
      ...(typeof item.description === 'string' && item.description !== ''
        ? { description: item.description.slice(0, 240) }
        : {}),
      ...(contextWindow === undefined ? {} : { contextWindow }),
    })
    if (out.length >= 500) break
  }
  return out
}

/**
 * Validate a model selection against the configured model directory.
 * @param ctx - Host context.
 * @param value - Requested route.
 * @returns Route or undefined.
 */
async function readModelOverride(ctx, value) {
  if (!isObject(value)) return undefined
  const provider = typeof value.provider === 'string' ? value.provider.trim() : ''
  const model = typeof value.model === 'string' ? value.model.trim() : ''
  if (provider === '' || model === '') return undefined
  const routes = await listModelRoutes(ctx)
  const found = routes.find((item) => item.provider === provider && item.model === model)
  if (found === undefined) {
    throw new RequestError(409, 'MODEL_NOT_AVAILABLE', '所选模型当前不可用，请重新选择或跟随会话')
  }
  return { provider, model }
}

/** Structured error with a safe public message. */
class RequestError extends Error {
  constructor(status, code, message) {
    super(message)
    this.status = status
    this.code = code
  }
}

/**
 * Register the Host routes.
 * @param ctx - Host context.
 */
export function apply(ctx) {
  const routes = [
    ['/optimize', 'POST', (req, res) => handleOptimize(ctx, req, res)],
    ['/defaults', 'GET', (req, res) => handleDefaults(ctx, req, res)],
    ['/models', 'GET', (req, res) => handleModels(ctx, req, res)],
    ['/context', 'POST', (req, res) => handleContext(ctx, req, res)],
  ]
  for (const [suffix, method, handler] of routes) {
    const path = `${BASE_PATH}${suffix}`
    ctx.effect(
      () => ctx.webServer.register({ kind: 'exact', path, handler }),
      `prompt-optimizer: ${method} ${path}`,
    )
  }
}

/**
 * Handle GET /defaults.
 * @param ctx - Host context.
 * @param req - Request.
 * @param res - Response.
 */
async function handleDefaults(ctx, req, res) {
  if (!guard(ctx, req, res, 'GET')) return
  try {
    const defaults = await loadDefaults()
    sendJson(res, 200, {
      ...defaults,
      promptVersion: resourceHash(defaults),
    })
  } catch {
    sendError(res, 503, 'PROMPT_RESOURCES_UNAVAILABLE', '提示词资源不可用，请检查插件安装')
  }
}

/**
 * Handle GET /models.
 * @param ctx - Host context.
 * @param req - Request.
 * @param res - Response.
 */
async function handleModels(ctx, req, res) {
  if (!guard(ctx, req, res, 'GET')) return
  try {
    const models = await listModelRoutes(ctx)
    sendJson(res, 200, {
      models,
      ...(models.length === 0 ? { note: '没有读取到已配置的模型路由' } : {}),
    })
  } catch {
    sendJson(res, 200, { models: [], note: '模型目录当前不可读' })
  }
}

/**
 * Handle POST /context. Reads only prompt settings and never calls a model.
 * @param ctx - Host context.
 * @param req - Request.
 * @param res - Response.
 */
async function handleContext(ctx, req, res) {
  if (!guard(ctx, req, res, 'POST')) return
  const contentType = String(req.headers['content-type'] ?? '').split(';', 1)[0].trim().toLowerCase()
  if (contentType !== 'application/json') {
    sendError(res, 415, 'UNSUPPORTED_MEDIA_TYPE', '请求格式不受支持')
    return
  }

  let payload
  try {
    payload = JSON.parse(await readBody(req))
  } catch (error) {
    if (error instanceof Error && error.message === 'body too large') {
      sendError(res, 413, 'BODY_TOO_LARGE', '请求内容过大')
    } else {
      sendError(res, 400, 'BAD_BODY', '请求内容无效')
    }
    return
  }
  if (!isObject(payload)) {
    sendError(res, 400, 'BAD_BODY', '请求内容无效')
    return
  }

  let defaults
  try {
    defaults = await loadDefaults()
  } catch {
    sendError(res, 503, 'PROMPT_RESOURCES_UNAVAILABLE', '提示词资源不可用，请检查插件安装')
    return
  }

  const settings = isObject(payload.settings) ? payload.settings : {}
  const overrides = readOverrides(settings.promptOverrides ?? payload.promptOverrides)
  const resources = mergeResources(defaults, overrides)
  const requestedTone = typeof payload.tone === 'string' && ALLOWED_TONES.includes(payload.tone)
    ? payload.tone
    : 'direct'
  const requestedProfession = typeof payload.profession === 'string' && payload.profession !== ''
    ? payload.profession
    : 'auto'
  const industry = requestedProfession === 'auto'
    ? undefined
    : resources.industries.find((item) => item.id === requestedProfession)
  if (requestedProfession !== 'auto' && industry === undefined) {
    sendError(res, 400, 'INVALID_PROFESSION', '所选身份无效')
    return
  }
  const tone = ALLOWED_TONES.includes(industry?.tone) ? industry.tone : requestedTone
  const preview = buildContextPreview(resources, requestedProfession, tone)
  if (preview === undefined) {
    sendError(res, 503, 'PROMPT_RESOURCES_UNAVAILABLE', '所选身份的提示词不可用')
    return
  }
  sendJson(res, 200, preview)
}

/**
 * Handle POST /optimize.
 * @param ctx - Host context.
 * @param req - Request.
 * @param res - Response.
 */
async function handleOptimize(ctx, req, res) {
  if (!guard(ctx, req, res, 'POST')) return
  const contentType = String(req.headers['content-type'] ?? '').split(';', 1)[0].trim().toLowerCase()
  if (contentType !== 'application/json') {
    sendError(res, 415, 'UNSUPPORTED_MEDIA_TYPE', '请求格式不受支持')
    return
  }

  let payload
  try {
    payload = JSON.parse(await readBody(req))
  } catch (error) {
    if (error instanceof Error && error.message === 'body too large') {
      sendError(res, 413, 'BODY_TOO_LARGE', '请求内容过大')
    } else {
      sendError(res, 400, 'BAD_BODY', '请求内容无效')
    }
    return
  }
  if (!isObject(payload)) {
    sendError(res, 400, 'BAD_BODY', '请求内容无效')
    return
  }

  const requestId = typeof payload.requestId === 'string' ? payload.requestId.trim() : ''
  const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId.trim() : ''
  const draft = typeof payload.draft === 'string' ? payload.draft : ''
  if (requestId === '' || requestId.length > 200) {
    sendError(res, 400, 'INVALID_REQUEST', '请求编号无效')
    return
  }
  const imageIntentRequested = payload.imageIntent === true || draft.trim() === ''
  if (draft.trim() === '' && payload.imageIntent !== true) {
    sendError(res, 400, 'EMPTY_DRAFT', '请先输入内容')
    return
  }
  if (draft.length > MAX_DRAFT_CHARS) {
    sendError(res, 413, 'DRAFT_TOO_LONG', `原稿超过 ${MAX_DRAFT_CHARS} 字符，已保留全文`)
    return
  }

  let defaults
  try {
    defaults = await loadDefaults()
  } catch {
    sendError(res, 503, 'PROMPT_RESOURCES_UNAVAILABLE', '提示词资源不可用，已保留原稿')
    return
  }

  const settings = isObject(payload.settings) ? payload.settings : {}
  const overrides = readOverrides(settings.promptOverrides ?? payload.promptOverrides)
  const resources = mergeResources(defaults, overrides)
  const requestedTone = typeof payload.tone === 'string' && ALLOWED_TONES.includes(payload.tone)
    ? payload.tone
    : 'direct'
  const requestedProfession = typeof payload.profession === 'string' && payload.profession !== ''
    ? payload.profession
    : 'auto'
  if (
    requestedProfession !== 'auto'
    && !resources.industries.some((item) => item.id === requestedProfession)
  ) {
    sendError(res, 400, 'INVALID_PROFESSION', '所选身份无效')
    return
  }
  const selectedId = requestedProfession === 'auto'
    ? selectIndustry(draft)
    : requestedProfession
  const industry = resources.industries.find((item) => item.id === selectedId)
  if (industry === undefined) {
    sendError(res, 503, 'PROMPT_RESOURCES_UNAVAILABLE', '所选身份的提示词不可用，已保留原稿')
    return
  }
  const tone = ALLOWED_TONES.includes(industry.tone) ? industry.tone : requestedTone

  const conversationBudget = clampInt(
    settings.conversationBudget,
    0,
    12_000,
    DEFAULT_CONVERSATION_BUDGET,
  )
  const attachmentsBudget = clampInt(
    settings.attachmentsBudget,
    0,
    30_000,
    DEFAULT_ATTACHMENTS_BUDGET,
  )
  const perAttachmentBudget = clampInt(
    settings.perAttachmentBudget,
    0,
    30_000,
    DEFAULT_PER_ATTACHMENT_BUDGET,
  )
  const attachmentCount = clampInt(payload.attachmentCount, 0, MAX_ATTACHMENTS, 0)
  const inlineRefs = readInlineRefs(payload.inlineRefs)
  const protectedStructure = payload.protectedStructure === true || inlineRefs.length > 0
  const conversation = readConversation(ctx, sessionId, conversationBudget)

  let modelRoute
  try {
    modelRoute = await readModelOverride(ctx, settings.model)
  } catch (error) {
    if (error instanceof RequestError) sendError(res, error.status, error.code, error.message)
    else sendError(res, 409, 'MODEL_NOT_AVAILABLE', '所选模型当前不可用')
    return
  }
  if (modelRoute === undefined) {
    const selection = selectionOf(ctx)
    if (selection === undefined) {
      sendError(res, 409, 'NO_MODEL', '当前会话没有可用模型，已保留原稿')
      return
    }
    modelRoute = {
      provider: selection.provider,
      model: selection.model,
      ...(selection.reasoningEffort === undefined ? {} : { reasoningEffort: selection.reasoningEffort }),
    }
  }

  const controller = new AbortController()
  let timedOut = false
  let abortedByClient = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, TIMEOUT_MS)
  const onAborted = () => {
    abortedByClient = true
    controller.abort()
  }
  const onClose = () => {
    if (!res.writableEnded) {
      abortedByClient = true
      controller.abort()
    }
  }
  req.on('aborted', onAborted)
  res.on('close', onClose)

  try {
    const attachmentInfo = await readRequestAttachments(
      payload.attachments,
      attachmentCount,
      attachmentsBudget,
      perAttachmentBudget,
    )
    const attachments = attachmentInfo.items
    if (imageIntentRequested) {
      const imageAttachments = attachments.filter((item) => item.kind === 'image')
      if (imageAttachments.length === 0) {
        throw new RequestError(400, 'IMAGE_REQUIRED', '请附上至少一张图片，或输入指令内容')
      }
      if (!imageAttachments.some((item) => item.status === 'read')) {
        throw new RequestError(400, 'IMAGE_NOT_READABLE', '图片未能读取，无法根据图片反推指令，请检查图片或附件预算')
      }
    }
    if (controller.signal.aborted) {
      throw new RequestError(499, 'CANCELLED', '已取消优化，原稿已保留')
    }
    const prepared = await ctx.llm.prepareCall(
      {
        provider: modelRoute.provider,
        model: modelRoute.model,
        ...(modelRoute.reasoningEffort === undefined
          ? {}
          : { reasoningEffort: modelRoute.reasoningEffort }),
        maxTokens: MAX_OUTPUT_TOKENS,
      },
      controller.signal,
    )
    const contextWindow = resolveContextWindow(prepared)
    const reserveOutput = MAX_OUTPUT_TOKENS + 512
    const supportsImages = Array.isArray(prepared.inputModalities)
      && prepared.inputModalities.includes('image')
    if (!supportsImages) {
      for (const item of attachments) {
        if (item.kind === 'image' && item.status === 'read') {
          item.status = 'skipped'
          item.reason = '当前模型未声明支持图片输入，未发送图片附件'
          item.imageTokens = 0
          delete item.imageBytes
        }
      }
    } else {
      for (const item of attachments) {
        if (!(item.kind === 'image' && item.status === 'read')) continue
        try {
          const ref = await ctx.attachments.saveImage({
            data: item.imageBytes,
            mediaType: item.mimeType,
            name: item.name,
          })
          const actualTokens = imageTokenEstimate(ref.width, ref.height)
          if (actualTokens > attachmentInfo.perItemBudget) {
            item.status = 'skipped'
            item.reason = `图片超出单附件预算（估算 ${actualTokens} tokens）`
            item.imageTokens = 0
            delete item.imageBytes
            continue
          }
          item.attachmentRef = ref
          item.mimeType = ref.mediaType
          item.width = ref.width
          item.height = ref.height
          item.imageTokens = actualTokens
          delete item.imageBytes
        } catch {
          item.status = 'skipped'
          item.reason = '图片无法解码或写入附件存储'
          item.imageTokens = 0
          delete item.imageBytes
        }
      }
    }
    const hasReadableImages = attachments.some(
      (item) => item.kind === 'image' && item.status === 'read',
    )
    if (imageIntentRequested && !hasReadableImages) {
      if (!supportsImages) {
        throw new RequestError(
          422,
          'MODEL_NO_VISION',
          '当前模型不支持图片输入，无法根据图片反推指令，请改用支持图片的模型',
        )
      }
      throw new RequestError(400, 'IMAGE_NOT_READABLE', '图片处理失败或超出预算，无法根据图片反推指令')
    }
    attachmentInfo.items = attachments
    attachmentInfo.read = attachments.filter((item) => item.status === 'read' || item.status === 'truncated').length
    attachmentInfo.skipped = attachmentInfo.total - attachmentInfo.read
    attachmentInfo.imageTokens = attachments.reduce(
      (sum, item) => sum + (item.kind === 'image' && item.status === 'read' ? item.imageTokens : 0),
      0,
    )
    const modelAttachments = attachments.map((item) => {
      const { imageBytes, attachmentRef, ...rest } = item
      void imageBytes
      void attachmentRef
      return rest
    })

    let input = {
      conversation,
      attachmentCount: attachmentInfo.total,
      attachmentsBudget,
      perAttachmentBudget,
      attachments: modelAttachments,
      inlineRefs,
      protectedStructure,
      draft,
    }
    let system = buildSystemPrompt(resources, industry, tone, protectedStructure, hasReadableImages)
    let userMessage = buildUserMessage(input)
    let inputTokens = estimateTokens(system) + estimateTokens(userMessage) + attachmentInfo.imageTokens
    if (inputTokens + reserveOutput > contextWindow) {
      input = {
        ...input,
        conversation: { messages: [], turns: 0, truncated: conversation.messages.length > 0, dropped: conversation.messages.length },
      }
      userMessage = buildUserMessage(input)
      inputTokens = estimateTokens(system) + estimateTokens(userMessage) + attachmentInfo.imageTokens
      if (inputTokens + reserveOutput > contextWindow) {
        throw new RequestError(
          413,
          'CONTEXT_OVERFLOW',
          '原稿超出当前模型容量，已保留全文，未发起优化',
        )
      }
    }

    const content = [{ type: 'text', text: userMessage }]
    for (const item of attachments) {
      if (item.kind === 'image' && item.status === 'read' && item.attachmentRef !== undefined) {
        content.push({
          type: 'text',
          text: `图片附件 ${item.index}：${item.name}（${item.width}×${item.height}）`,
        })
        content.push({ type: 'image', attachment: item.attachmentRef })
      }
    }
    const options = {
      ...prepared.config,
      messages: [
        {
          role: 'user',
          content,
        },
      ],
      system,
      purpose: 'prompt-optimizer',
      signal: controller.signal,
    }
    if (sessionId !== '') options.sessionId = sessionId

    let text = ''
    let finish
    let usage
    let sawTool = false
    for await (const chunk of prepared.stream(options)) {
      if (!isObject(chunk)) continue
      if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
        text += chunk.text
      } else if (chunk.type === 'finish') {
        finish = chunk.reason ?? chunk
      } else if (chunk.type === 'usage') {
        usage = chunk.usage ?? chunk
      } else if (typeof chunk.type === 'string' && chunk.type.toLowerCase().includes('tool')) {
        sawTool = true
      }
      if (text.length > MAX_OUTPUT_CHARS + 1_000) break
    }

    if (sawTool) {
      throw new RequestError(502, 'INVALID_OUTPUT', '模型尝试调用工具，未替换原稿')
    }
    const finishKind = isObject(finish) ? finish.kind : finish
    if (finishKind !== 'stop') {
      throw new RequestError(502, 'INVALID_OUTPUT', '模型未正常完成，未替换原稿')
    }

    const optimizedPrompt = text.trim()
    validateOutput(optimizedPrompt, draft, inlineRefs)
    const same = optimizedPrompt === draft.trim()
    const outputTokens = estimateTokens(optimizedPrompt)
    const normalizedUsage = normalizeUsage(usage) ?? {
      inputTokens,
      outputTokens,
      totalTokens: inputTokens + outputTokens,
      estimated: true,
    }

    sendJson(res, 200, {
      requestId,
      optimizedPrompt,
      profession: industry.id,
      professionName: industry.name,
      tone,
      model: `${modelRoute.provider}/${modelRoute.model}`,
      promptVersion: resourceHash(resources),
      mode: deriveMode(optimizedPrompt),
      same,
      materials: {
        conversation: {
          turns: conversation.turns,
          messages: conversation.messages.length,
          truncated: conversation.truncated,
          dropped: conversation.dropped,
          budget: conversationBudget,
          estimated: true,
        },
        attachments: {
          total: attachmentInfo.total,
          read: attachmentInfo.read,
          skipped: attachmentInfo.skipped,
          budget: attachmentsBudget,
          perAttachmentBudget,
          perItemBudget: attachmentInfo.perItemBudget,
          imageTokens: attachmentInfo.imageTokens,
          items: publicAttachmentItems(attachments),
        },
        originalInput: { chars: draft.length, truncated: false },
        protectedStructure,
      },
      usage: normalizedUsage,
    })
  } catch (error) {
    if (timedOut) {
      sendError(res, 504, 'TIMEOUT', '优化超时，未替换原稿')
    } else if (abortedByClient || controller.signal.aborted) {
      sendError(res, 499, 'CANCELLED', '已取消优化，原稿已保留')
    } else if (error instanceof RequestError) {
      sendError(res, error.status, error.code, error.message)
    } else {
      sendError(res, 502, 'MODEL_ERROR', '模型调用失败，未替换原稿')
    }
  } finally {
    clearTimeout(timer)
    req.off('aborted', onAborted)
    res.off('close', onClose)
  }
}

/**
 * Check peer authorization and HTTP method.
 * @param ctx - Host context.
 * @param req - Request.
 * @param res - Response.
 * @param method - Required method.
 * @returns True when the request may proceed.
 */
function guard(ctx, req, res, method) {
  const rejection = ctx.connection.requestRejection(req)
  if (rejection !== undefined) {
    res.statusCode = rejection
    res.end()
    return false
  }
  if (req.method !== method) {
    res.setHeader('allow', method)
    sendError(res, 405, 'METHOD_NOT_ALLOWED', '请求方法不受支持')
    return false
  }
  return true
}

/**
 * Read a bounded request body.
 * @param req - Request.
 * @returns UTF-8 body.
 */
async function readBody(req) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > MAX_BODY_BYTES) throw new Error('body too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/**
 * Write a JSON response.
 * @param res - Response.
 * @param status - HTTP status.
 * @param value - JSON value.
 */
function sendJson(res, status, value) {
  if (res.writableEnded) return
  const body = Buffer.from(JSON.stringify(value), 'utf8')
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('content-length', String(body.length))
  res.setHeader('cache-control', 'no-store')
  res.end(body)
}

/**
 * Write a safe error response.
 * @param res - Response.
 * @param status - HTTP status.
 * @param code - Stable error code.
 * @param message - Safe user-facing message.
 */
function sendError(res, status, code, message) {
  sendJson(res, status, { code, error: message })
}

/**
 * Check for a plain object.
 * @param value - Candidate.
 * @returns True when value is a non-array object.
 */
function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/**
 * Require a non-empty string resource.
 * @param value - Candidate.
 * @param label - Resource name.
 * @returns Trimmed text.
 */
function requiredText(value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`prompt resources missing ${label}`)
  }
  return value.trim()
}

/**
 * Clamp an integer setting.
 * @param value - Candidate.
 * @param min - Minimum.
 * @param max - Maximum.
 * @param fallback - Default.
 * @returns Clamped integer.
 */
function clampInt(value, min, max, fallback) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.round(value)))
}

/** Internal helpers exported for focused tests. */
export const __test = {
  buildSystemPrompt,
  buildUserMessage,
  buildContextPreview,
  deriveMode,
  estimateTokens,
  mergeResources,
  readOverrides,
  readRequestAttachments,
  resolveContextWindow,
  imageTokenEstimate,
  decodeBase64Bytes,
  selectIndustry,
  validateOutput,
  validateProtectedTokens,
  validateResources,
}
