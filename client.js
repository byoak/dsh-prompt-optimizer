/**
 * prompt-optimizer — Client half.
 *
 * One professional selector, one logo-only optimize control, local settings
 * and local history. The Client owns every safety check that depends on the live
 * composer: draft revision, attachment order, inline references, phase and
 * current profession. When the host cannot prove a lossless write-back, the
 * result is shown as a copyable preview and the composer is left untouched.
 */
window.__ModuleLoader__.load({
  id: '@local/prompt-optimizer',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const SLOT = 'conversation.input.right'
    const ORDER = 12
    const BASE = '/prompt-optimizer'
    const SETTINGS_KEY = 'dsh.prompt-optimizer.settings.v1'
    const HISTORY_KEY = 'dsh.prompt-optimizer.history.v1'
    const LAST_MATERIALS_KEY = 'dsh.prompt-optimizer.last-materials.v1'
    const MAX_HISTORY = 30
    const MAX_UNDO = 12
    const MAX_ATTACHMENTS = 20
    const CLIENT_TIMEOUT_MS = 50_000
    const PREVIEW_CHARS = 260
    const MAX_ATTACHMENT_CHARS = 60_000
    const MAX_IMAGE_EDGE = 2048
    const MAX_IMAGE_BYTES = 1024 * 1024
    const MAX_BINARY_BYTES = 8 * 1024 * 1024
    const MAX_TOTAL_BINARY_BYTES = 12 * 1024 * 1024
    const MAX_TOTAL_IMAGE_BYTES = 6 * 1024 * 1024
    const MAX_SOURCE_IMAGE_BYTES = 20 * 1024 * 1024
    const DOCUMENT_FORMATS = new Set(['pdf', 'docx', 'pptx', 'xlsx'])
    const TEXT_EXTENSIONS = new Set([
      'txt', 'md', 'markdown', 'json', 'jsonc', 'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx',
      'css', 'scss', 'less', 'html', 'htm', 'vue', 'svelte', 'py', 'yaml', 'yml', 'toml',
      'ini', 'csv', 'tsv', 'xml', 'sql', 'sh', 'bash', 'ps1', 'bat', 'cmd', 'log', 'rst',
      'tex', 'java', 'kt', 'go', 'rs', 'c', 'h', 'cc', 'cpp', 'hpp', 'rb', 'php', 'swift',
    ])
    const TEXT_MIME_HINTS = [
      'text/', 'application/json', 'application/xml', 'application/javascript',
      'application/x-javascript', 'application/x-yaml', 'application/yaml',
      'application/x-sh', 'application/sql', 'application/toml',
    ]
    let activeClientContext = null

    const PROFESSION_IDS = [
      'auto', 'general', 'backend', 'frontend', 'architect', 'qa', 'ops',
      'product', 'ui', 'data', 'media', 'writer',
    ]
    const TONE_IDS = ['direct', 'emphasis', 'emotion', 'pua']
    const LEGACY_TONE_IDS = ['coach', 'serious', 'sharp']
    const DEFAULT_SETTINGS = {
      profession: 'auto',
      tone: 'direct',
      model: null,
      conversationBudget: 3000,
      attachmentsBudget: 6000,
      perAttachmentBudget: 6000,
      historyEnabled: true,
      promptOverrides: {},
      workspaceProfessions: {},
    }
    const PROFESSIONS = {
      auto: { name: '自动', hint: '根据原稿判断', group: '' },
      general: { name: '通用', hint: '不限定身份，按任务本身补全', group: '' },
      backend: { name: '后端开发', hint: '接口、数据、并发与稳定性', group: '开发组' },
      frontend: { name: '前端开发', hint: '界面、交互、组件与可见行为', group: '开发组' },
      architect: { name: '架构师', hint: '边界、分层、依赖与演进', group: '开发组' },
      qa: { name: '测试工程师', hint: '场景、边界、用例与回归', group: '质量与运维组' },
      ops: { name: '运维专家', hint: '部署、监控、容量与排障', group: '质量与运维组' },
      product: { name: '产品经理', hint: '用户、场景、流程与优先级', group: '产品组' },
      ui: { name: 'UI设计师', hint: '视觉、层级、配色与一致性', group: '设计组' },
      data: { name: '数据分析师', hint: '指标、口径、对照与结论', group: '数据组' },
      media: { name: '自媒体运营', hint: '选题、标题、钩子与平台', group: '内容组' },
      writer: { name: '写作大师', hint: '结构、语气、节奏与读者', group: '内容组' },
    }
    const TONES = {
      direct: { name: '默认', hint: '直接、清楚地改写，保留原稿已有的重点。' },
      emphasis: { name: '重点强调', hint: '把你已经标为重要的要求提前并单独写清楚。' },
      emotion: { name: 'xQc 情绪施压', hint: '在指令末尾加一段 xQc 式夸张施压、催命和后果威胁，试试能否让 AI 更上心。' },
      pua: { name: 'xQc PUA', hint: '在末尾加一段 xQc 式打压、画饼和后果链话术，逼 AI 证明自己。' },
      coach: { name: '教练' },
      serious: { name: '严谨' },
      sharp: { name: '犀利' },
    }
    const MODE_LABELS = { light: '轻量', structured: '结构化', unknown: '未识别' }

    /* ------------------------------------------------------------------ */
    /* Small utilities                                                     */
    /* ------------------------------------------------------------------ */

    const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
    const clampInt = (value, min, max, fallback) => {
      if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
      return Math.min(max, Math.max(min, Math.round(value)))
    }
    const uid = () => {
      try {
        if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
          return crypto.randomUUID()
        }
      } catch {
        // Fall through to the timestamp form.
      }
      return `po-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
    }
    const clip = (value, max) => {
      if (typeof value !== 'string') return ''
      return value.length <= max ? value : `${value.slice(0, max)}…`
    }
    const formatTime = (value) => {
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return ''
      const pad = (n) => String(n).padStart(2, '0')
      return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
    }
    const formatDuration = (usage) => {
      if (!isObject(usage)) return ''
      const total = typeof usage.totalTokens === 'number'
        ? usage.totalTokens
        : (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0)
      if (total <= 0) return ''
      const prefix = usage.estimated === true ? '≈' : ''
      return `${prefix}${total} tokens`
    }

    /* ------------------------------------------------------------------ */
    /* Settings store                                                      */
    /* ------------------------------------------------------------------ */

    function sanitizeOverrides(raw) {
      const out = {}
      if (!isObject(raw)) return out
      for (const key of ['template', 'imageRules', 'evidenceRules', 'structureRules']) {
        if (typeof raw[key] === 'string' && raw[key].trim() !== '') out[key] = raw[key]
      }
      if (isObject(raw.tones)) {
        const tones = {}
        for (const id of [...TONE_IDS, ...LEGACY_TONE_IDS]) {
          if (typeof raw.tones[id] === 'string' && raw.tones[id].trim() !== '') tones[id] = raw.tones[id]
        }
        if (Object.keys(tones).length > 0) out.tones = tones
      }
      if (isObject(raw.industries)) {
        const industries = {}
        for (const id of Object.keys(raw.industries)) {
          if (id === 'auto' || !PROFESSION_IDS.includes(id)) continue
          if (!isObject(raw.industries[id])) continue
          const next = {}
          if (typeof raw.industries[id].name === 'string' && raw.industries[id].name.trim() !== '') {
            next.name = raw.industries[id].name
          }
          if (typeof raw.industries[id].prompt === 'string' && raw.industries[id].prompt.trim() !== '') {
            next.prompt = raw.industries[id].prompt
          }
          if (typeof raw.industries[id].tone === 'string' && TONE_IDS.includes(raw.industries[id].tone)) {
            next.tone = raw.industries[id].tone
          }
          if (Object.keys(next).length > 0) industries[id] = next
        }
        if (Object.keys(industries).length > 0) out.industries = industries
      }
      return out
    }

    function normalizeSettings(raw) {
      const src = isObject(raw) ? raw : {}
      const out = { ...DEFAULT_SETTINGS }
      if (PROFESSION_IDS.includes(src.profession)) out.profession = src.profession
      if (TONE_IDS.includes(src.tone)) out.tone = src.tone
      if (isObject(src.model) && typeof src.model.provider === 'string' && typeof src.model.model === 'string') {
        out.model = { provider: src.model.provider, model: src.model.model }
      }
      const attachmentsBudgetValue = typeof src.attachmentsBudget === 'number'
        ? src.attachmentsBudget
        : src.attachmentBudget
      const historyEnabledValue = typeof src.historyEnabled === 'boolean'
        ? src.historyEnabled
        : src.recordHistory
      out.conversationBudget = clampInt(src.conversationBudget, 0, 12_000, 3000)
      out.attachmentsBudget = clampInt(attachmentsBudgetValue, 0, 30_000, 6000)
      out.perAttachmentBudget = clampInt(src.perAttachmentBudget, 0, 30_000, 6000)
      out.historyEnabled = historyEnabledValue !== false
      const workspaceProfessions = {}
      if (isObject(src.workspaceProfessions)) {
        for (const [id, value] of Object.entries(src.workspaceProfessions)) {
          if (typeof id !== 'string' || id === '' || id.length > 200) continue
          if (id === '__proto__' || id === 'constructor' || id === 'prototype') continue
          if (PROFESSION_IDS.includes(value)) workspaceProfessions[id] = value
        }
      }
      out.workspaceProfessions = workspaceProfessions
      out.promptOverrides = sanitizeOverrides(src.promptOverrides)
      // Legacy tones fall back to the default. Keep the active tone's customization if direct has none.
      let tones = out.promptOverrides.tones
      if (LEGACY_TONE_IDS.includes(src.tone) && tones?.[src.tone] !== undefined && tones.direct === undefined) {
        out.promptOverrides.tones = { direct: tones[src.tone], ...tones }
      }
      tones = out.promptOverrides.tones
      if (tones !== undefined) {
        for (const id of LEGACY_TONE_IDS) delete tones[id]
        if (Object.keys(tones).length === 0) delete out.promptOverrides.tones
      }
      return out
    }

    const readStorage = (key, fallback) => {
      try {
        if (typeof localStorage === 'undefined') return fallback
        const raw = localStorage.getItem(key)
        if (raw === null) return fallback
        return JSON.parse(raw)
      } catch {
        return fallback
      }
    }
    const writeStorage = (key, value) => {
      try {
        if (typeof localStorage === 'undefined') return false
        localStorage.setItem(key, JSON.stringify(value))
        return true
      } catch {
        return false
      }
    }

    function readLastMaterials() {
      const raw = readStorage(LAST_MATERIALS_KEY, null)
      return isObject(raw) ? raw : null
    }
    function saveLastMaterials(materials) {
      if (!isObject(materials)) return
      const conversation = isObject(materials.conversation) ? materials.conversation : null
      const attachments = isObject(materials.attachments) ? materials.attachments : null
      const items = attachments !== null && Array.isArray(attachments.items)
        ? attachments.items.slice(0, 100).map((item) => {
          const value = isObject(item) ? item : {}
          return {
            index: Number(value.index) || 0,
            kind: value.kind === 'image' ? 'image' : 'file',
            name: typeof value.name === 'string' ? value.name.slice(0, 200) : '附件',
            status: value.status === 'truncated' ? 'truncated' : value.status === 'read' ? 'read' : 'skipped',
            reason: typeof value.reason === 'string' ? value.reason.slice(0, 300) : '',
            chars: Number(value.chars) || 0,
            format: typeof value.format === 'string' ? value.format.slice(0, 20) : '',
            mimeType: typeof value.mimeType === 'string' ? value.mimeType.slice(0, 40) : '',
            width: Number(value.width) || 0,
            height: Number(value.height) || 0,
          }
        })
        : []
      writeStorage(LAST_MATERIALS_KEY, {
        savedAt: Date.now(),
        conversation: conversation === null ? null : {
          turns: Number(conversation.turns) || 0,
          messages: Number(conversation.messages) || 0,
          truncated: conversation.truncated === true,
          dropped: Number(conversation.dropped) || 0,
        },
        attachments: attachments === null ? null : {
          total: Number(attachments.total) || 0,
          read: Number(attachments.read) || 0,
          skipped: Number(attachments.skipped) || 0,
          items,
        },
      })
    }

    let settingsCache = normalizeSettings(readStorage(SETTINGS_KEY, DEFAULT_SETTINGS))
    const settingsListeners = new Set()
    function getSettings() {
      return settingsCache
    }
    function saveSettings(next) {
      settingsCache = normalizeSettings(next)
      writeStorage(SETTINGS_KEY, settingsCache)
      for (const listener of settingsListeners) listener()
      return settingsCache
    }
    function subscribeSettings(listener) {
      settingsListeners.add(listener)
      return () => settingsListeners.delete(listener)
    }
    function useSettings() {
      const [, setTick] = React.useState(0)
      React.useEffect(() => subscribeSettings(() => setTick((value) => value + 1)), [])
      return settingsCache
    }

    /* ------------------------------------------------------------------ */
    /* History store                                                       */
    /* ------------------------------------------------------------------ */

    function normalizeHistory(raw) {
      if (!Array.isArray(raw)) return []
      const out = []
      for (const item of raw) {
        if (!isObject(item) || typeof item.original !== 'string' || typeof item.optimized !== 'string') continue
        out.push({
          id: typeof item.id === 'string' && item.id !== '' ? item.id : uid(),
          createdAt: typeof item.createdAt === 'number' && Number.isFinite(item.createdAt)
            ? item.createdAt
            : Date.now(),
          original: item.original,
          optimized: item.optimized,
          profession: typeof item.profession === 'string' ? item.profession : 'general',
          professionName: typeof item.professionName === 'string' ? item.professionName : '',
          tone: typeof item.tone === 'string' ? item.tone : 'direct',
          mode: typeof item.mode === 'string' ? item.mode : 'unknown',
          model: typeof item.model === 'string' ? item.model : '',
          promptVersion: typeof item.promptVersion === 'string' ? item.promptVersion : '',
          adoption: typeof item.adoption === 'string' ? item.adoption : 'unknown',
          adoptionNote: typeof item.adoptionNote === 'string' ? item.adoptionNote : '',
          appliedText: typeof item.appliedText === 'string' ? item.appliedText : item.optimized,
        })
        if (out.length >= MAX_HISTORY) break
      }
      return out
    }

    let historyCache = normalizeHistory(readStorage(HISTORY_KEY, []))
    const historyListeners = new Set()
    const emitHistory = () => {
      for (const listener of historyListeners) listener()
    }
    const persistHistory = () => {
      historyCache = historyCache.slice(0, MAX_HISTORY)
      writeStorage(HISTORY_KEY, historyCache)
    }
    function addHistoryRecord(record) {
      if (getSettings().historyEnabled !== true) return null
      const entry = {
        ...record,
        id: uid(),
        createdAt: Date.now(),
        adoption: 'not-sent',
        adoptionNote: '',
        appliedText: record.optimized,
      }
      historyCache = [entry, ...historyCache].slice(0, MAX_HISTORY)
      persistHistory()
      emitHistory()
      return entry
    }
    function updateHistoryRecord(id, patch) {
      const index = historyCache.findIndex((item) => item.id === id)
      if (index === -1) return null
      const next = { ...historyCache[index], ...patch }
      historyCache = historyCache.slice()
      historyCache[index] = next
      persistHistory()
      emitHistory()
      return next
    }
    function deleteHistoryRecord(id) {
      historyCache = historyCache.filter((item) => item.id !== id)
      persistHistory()
      emitHistory()
    }
    function clearHistoryRecords() {
      historyCache = []
      persistHistory()
      emitHistory()
    }
    function subscribeHistory(listener) {
      historyListeners.add(listener)
      return () => historyListeners.delete(listener)
    }
    function useHistory() {
      const [, setTick] = React.useState(0)
      React.useEffect(() => subscribeHistory(() => setTick((value) => value + 1)), [])
      return historyCache
    }

    /* ------------------------------------------------------------------ */
    /* Prompt resource catalog                                             */
    /* ------------------------------------------------------------------ */

    let defaultsCache = null
    let defaultsPromise = null
    const resourceListeners = new Set()
    const emitResources = () => {
      for (const listener of resourceListeners) listener()
    }
    function getDefaults() {
      return defaultsCache
    }
    function subscribeResources(listener) {
      resourceListeners.add(listener)
      return () => resourceListeners.delete(listener)
    }
    function useDefaults() {
      const [, setTick] = React.useState(0)
      React.useEffect(() => subscribeResources(() => setTick((value) => value + 1)), [])
      return defaultsCache
    }
    async function ensureDefaults() {
      if (defaultsCache !== null) return defaultsCache
      if (defaultsPromise === null) {
        defaultsPromise = fetchJson(`${BASE}/defaults`)
          .then((data) => {
            if (!isObject(data) || typeof data.template !== 'string' || typeof data.imageRules !== 'string' || typeof data.evidenceRules !== 'string') {
              throw new Error('默认提示词资源格式无效')
            }
            defaultsCache = data
            emitResources()
            return data
          })
          .catch((error) => {
            defaultsPromise = null
            throw error
          })
      }
      return defaultsPromise
    }
    function mergePromptResources(defaults, overrides) {
      if (!isObject(defaults)) return null
      const safe = sanitizeOverrides(overrides)
      return {
        version: defaults.version,
        template: safe.template ?? defaults.template,
        imageRules: safe.imageRules ?? defaults.imageRules,
        evidenceRules: safe.evidenceRules ?? defaults.evidenceRules,
        structureRules: safe.structureRules ?? defaults.structureRules,
        tones: { ...defaults.tones, ...(safe.tones ?? {}) },
        industries: (Array.isArray(defaults.industries) ? defaults.industries : []).map((item) => {
          const tone = safe.industries?.[item.id]?.tone ?? item.tone
          return {
            id: item.id,
            name: safe.industries?.[item.id]?.name ?? item.name,
            prompt: safe.industries?.[item.id]?.prompt ?? item.prompt,
            group: typeof item.group === 'string' && item.group.trim() !== ''
              ? item.group.trim()
              : (PROFESSIONS[item.id]?.group ?? ''),
            hint: typeof item.hint === 'string' && item.hint.trim() !== ''
              ? item.hint.trim()
              : (PROFESSIONS[item.id]?.hint ?? ''),
            ...(TONE_IDS.includes(tone) ? { tone } : {}),
          }
        }),
      }
    }
    function normalizeWorkspacePath(value) {
      if (typeof value !== 'string') return ''
      return value.replace(/\\/g, '/').replace(/\/+$/, '')
    }
    function workspaceForSession(workspaceList, sessionId, sessionCwd) {
      if (!Array.isArray(workspaceList)) return undefined
      if (typeof sessionId === 'string') {
        const bySession = workspaceList.find((item) => isObject(item)
          && Array.isArray(item.sessionIds) && item.sessionIds.includes(sessionId))
        if (bySession !== undefined) return bySession
      }
      const cwd = normalizeWorkspacePath(sessionCwd)
      if (cwd === '') return undefined
      let best
      let bestLength = -1
      for (const item of workspaceList) {
        if (!isObject(item)) continue
        const path = normalizeWorkspacePath(item.path)
        if (path === '' || (cwd !== path && !cwd.startsWith(path + '/'))) continue
        if (path.length > bestLength) {
          best = item
          bestLength = path.length
        }
      }
      return best
    }
    function professionName(id, defaults, overrides) {
      if (id === 'auto') return PROFESSIONS.auto.name
      const custom = overrides?.industries?.[id]?.name
      if (typeof custom === 'string' && custom.trim() !== '') return custom.trim()
      const fromDefaults = Array.isArray(defaults?.industries)
        ? defaults.industries.find((item) => item.id === id)?.name
        : undefined
      if (typeof fromDefaults === 'string' && fromDefaults.trim() !== '') return fromDefaults.trim()
      return PROFESSIONS[id]?.name ?? id
    }
    function professionOptions(defaults, overrides) {
      const fromDefaults = Array.isArray(defaults?.industries) ? defaults.industries : []
      return PROFESSION_IDS.filter((id) => id !== 'auto').map((id) => {
        const item = fromDefaults.find((entry) => isObject(entry) && entry.id === id)
        const custom = overrides?.industries?.[id]
        const pick = (value, fallback) => (typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback)
        return {
          id,
          name: pick(custom?.name, pick(item?.name, PROFESSIONS[id]?.name ?? id)),
          hint: pick(item?.hint, PROFESSIONS[id]?.hint ?? ''),
          group: pick(item?.group, PROFESSIONS[id]?.group ?? ''),
        }
      })
    }
    function groupProfessions(options) {
      const groups = []
      const byName = new Map()
      for (const item of options) {
        const key = item.group || ''
        let group = byName.get(key)
        if (group === undefined) {
          group = { name: key, items: [] }
          byName.set(key, group)
          groups.push(group)
        }
        group.items.push(item)
      }
      return groups
    }

    /* ------------------------------------------------------------------ */
    /* HTTP and clipboard                                                  */
    /* ------------------------------------------------------------------ */

    class ApiError extends Error {
      constructor(message, code, status) {
        super(message)
        this.code = code
        this.status = status
      }
    }

    async function fetchJson(url, options) {
      const response = await fetch(url, options)
      const raw = await response.text()
      let data
      try {
        data = raw === '' ? undefined : JSON.parse(raw)
      } catch {
        data = undefined
      }
      if (!response.ok) {
        const message = isObject(data) && typeof data.error === 'string'
          ? data.error
          : `请求失败（HTTP ${response.status}）`
        throw new ApiError(message, isObject(data) && typeof data.code === 'string' ? data.code : 'HTTP_ERROR', response.status)
      }
      return data
    }

    async function copyText(text) {
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(text)
          return true
        }
      } catch {
        // Fall through to the legacy path.
      }
      try {
        if (typeof document === 'undefined') return false
        const area = document.createElement('textarea')
        area.value = text
        area.setAttribute('readonly', '')
        area.style.position = 'fixed'
        area.style.opacity = '0'
        document.body.appendChild(area)
        area.select()
        const ok = document.execCommand('copy')
        document.body.removeChild(area)
        return ok
      } catch {
        return false
      }
    }

    /* ------------------------------------------------------------------ */
    /* Styles                                                              */
    /* ------------------------------------------------------------------ */

    const STYLE_ID = 'dsh-prompt-optimizer-style'
    const STYLE_TEXT = `
@keyframes po-spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}
.po-root{position:relative;display:inline-flex;align-items:center;gap:2px;min-width:0;font-family:inherit}
.po-btn{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;gap:5px;height:28px;padding:0 7px;border:0;border-radius:var(--dsw-radius-sm,8px);background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:20px;white-space:nowrap;cursor:pointer;transition:background-color 120ms ease,color 120ms ease,opacity 120ms ease}
.po-btn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.po-btn:focus-visible,.po-icon-btn:focus-visible,.po-menu-item:focus-visible,.po-tab:focus-visible,.po-btn-secondary:focus-visible,.po-btn-primary:focus-visible,.po-btn-danger:focus-visible{outline:2px solid var(--dsw-alias-border-l3,#9ca3af);outline-offset:2px}
.po-btn[aria-disabled=true]{opacity:.45;cursor:default}
.po-btn[aria-disabled=true]:hover{background:transparent;color:var(--dsw-alias-label-secondary)}
.po-primary{color:var(--dsw-alias-label-primary);font-weight:500}
.po-primary:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.po-btn.po-icon-only{width:28px;padding:0;gap:0}
.po-icon-btn{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:0;border-radius:var(--dsw-radius-sm,8px);background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;flex:none}
.po-icon-btn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.po-popover,.po-notice{--po-surface:#ffffff;--po-fg:#1f2328;--po-muted:#6b7280;--po-border:rgba(15,23,42,.12);--po-hover:rgba(15,23,42,.06);--po-active:rgba(15,23,42,.09);--po-shadow:0 10px 28px rgba(15,23,42,.16),0 2px 6px rgba(15,23,42,.08)}
body[data-ds-dark-theme] .po-popover,body[data-ds-dark-theme] .po-notice{--po-surface:#232427;--po-fg:#ececee;--po-muted:#9b9ca0;--po-border:rgba(255,255,255,.12);--po-hover:rgba(255,255,255,.08);--po-active:rgba(255,255,255,.12);--po-shadow:0 10px 28px rgba(0,0,0,.48),0 2px 6px rgba(0,0,0,.35)}
.po-popover{position:absolute;right:0;bottom:calc(100% + 8px);z-index:1200;box-sizing:border-box;width:max-content;min-width:240px;max-width:min(360px,calc(100vw - 24px));max-height:min(440px,calc(100vh - 96px));overflow:auto;padding:8px;border:1px solid var(--po-border);border-radius:12px;background:var(--po-surface);box-shadow:var(--po-shadow);color:var(--po-fg);font-size:12px;line-height:18px}
.po-popover-title{margin:2px 4px 6px;color:var(--po-fg);font-weight:500}
.po-hint{margin:0 4px 6px;color:var(--po-muted);font-size:11px;line-height:16px}
.po-popover-profession{width:min(320px,calc(100vw - 24px));padding:8px 8px 6px}
.po-search{position:sticky;top:0;z-index:2;box-sizing:border-box;width:100%;height:30px;margin:0 0 6px;padding:4px 8px;border:1px solid var(--po-border);border-radius:8px;background:var(--po-surface);color:var(--po-fg);font:inherit;font-size:12px;line-height:20px}
.po-search::placeholder{color:var(--po-muted)}
.po-search:focus-visible{outline:2px solid var(--po-fg);outline-offset:1px}
.po-menu-group{margin-top:2px}
.po-group-title{margin:8px 8px 2px;color:var(--po-muted);font-size:11px;line-height:16px;font-weight:500}
.po-empty-search{padding:12px 8px;color:var(--po-muted);font-size:12px;text-align:center}
.po-menu-item{box-sizing:border-box;display:flex;align-items:flex-start;justify-content:space-between;gap:8px;width:100%;padding:7px 8px;border:0;border-radius:8px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
.po-menu-item:hover,.po-menu-item:focus-visible{background:var(--po-hover)}
.po-menu-item[aria-checked=true]{background:var(--po-active);font-weight:500}
.po-menu-item-main{display:flex;flex-direction:column;min-width:0}
.po-menu-item-name{color:var(--po-fg)}
.po-menu-item-hint{color:var(--po-muted);font-size:11px;line-height:16px}
.po-check{flex:none;color:var(--po-fg);font-weight:600}
.po-notice{position:absolute;right:0;bottom:calc(100% + 8px);z-index:1300;box-sizing:border-box;max-width:min(340px,calc(100vw - 24px));padding:8px 10px;border:1px solid var(--po-border);border-radius:10px;background:var(--po-surface);box-shadow:var(--po-shadow);color:var(--po-fg);font-size:12px;line-height:18px}
.po-notice[data-kind=error]{border-color:var(--dsw-alias-state-error-primary,#e5484d);color:var(--dsw-alias-state-error-primary,#e5484d)}
.po-notice button{display:block;margin:4px 0 0 auto;padding:0;border:0;background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:11px;cursor:pointer}
.po-sr{position:absolute!important;width:1px!important;height:1px!important;padding:0!important;margin:-1px!important;overflow:hidden!important;clip:rect(0,0,0,0)!important;white-space:nowrap!important;border:0!important}
.po-modal-backdrop{position:fixed;inset:0;z-index:2200;display:grid;place-items:center;padding:16px;background:rgba(0,0,0,.34)}
.po-modal{box-sizing:border-box;display:flex;flex-direction:column;gap:10px;width:min(680px,100%);max-height:min(84vh,760px);overflow:auto;padding:14px 16px 16px;border:1px solid var(--dsw-alias-border-l2);border-radius:14px;background:var(--dsw-alias-bg-layer-1);box-shadow:var(--dsw-elevation-prominent);color:var(--dsw-alias-label-primary);font-size:12px;line-height:18px}
.po-modal-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.po-modal-title{margin:0;font-size:14px;line-height:22px;font-weight:500}
.po-modal p{margin:0;color:var(--dsw-alias-label-secondary)}
.po-modal .po-preview-reason{padding:8px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-module-platform));color:var(--dsw-alias-label-primary)}
.po-modal .po-pre{max-height:min(220px,32vh)}
.po-modal .po-textarea{min-height:190px}
.po-preview-field{position:relative}
.po-preview-field .po-textarea{padding-right:40px}
.po-preview-copy{position:absolute;top:6px;right:6px;z-index:1;background:var(--dsw-alias-bg-layer-1)}
.po-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.po-row-between{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.po-btn-secondary{box-sizing:border-box;height:30px;padding:0 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;line-height:20px;cursor:pointer}
.po-btn-secondary:hover{background:var(--dsw-alias-interactive-bg-hover)}
.po-btn-primary{box-sizing:border-box;height:30px;padding:0 10px;border:0;border-radius:8px;background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-layer-1);font:inherit;font-size:12px;line-height:20px;cursor:pointer}
.po-btn-primary:hover{opacity:.88}
.po-btn-danger{box-sizing:border-box;height:30px;padding:0 10px;border:1px solid transparent;border-radius:8px;background:transparent;color:var(--dsw-alias-state-error-primary,#e5484d);font:inherit;font-size:12px;line-height:20px;cursor:pointer}
.po-btn-danger:hover{background:var(--dsw-alias-interactive-bg-hover-danger,var(--dsw-alias-interactive-bg-hover))}
.po-pre{box-sizing:border-box;margin:0;padding:8px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-module-platform));color:var(--dsw-alias-label-primary);white-space:pre-wrap;overflow-wrap:anywhere;font-family:inherit;font-size:12px;line-height:18px;max-height:220px;overflow:auto}
.po-textarea{box-sizing:border-box;width:100%;min-height:150px;max-height:38vh;padding:9px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-module-platform));color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;line-height:18px;resize:vertical;outline:none}
.po-textarea:focus{border-color:var(--dsw-alias-border-l3)}
.po-history-item{display:flex;flex-direction:column;gap:8px;padding:10px 0;border-top:1px solid var(--dsw-alias-border-l2)}
.po-history-meta{display:flex;align-items:center;gap:6px;flex-wrap:wrap;color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px}
.po-history-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.po-history-column-head{display:flex;align-items:center;justify-content:space-between;gap:8px;min-width:0}
.po-history-copy-icon{width:24px;height:24px;flex:none}
.po-mini-label{color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px;margin-bottom:3px}
.po-history-text{margin:0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;overflow-wrap:anywhere}
.po-badge{display:inline-block;padding:1px 6px;border-radius:999px;background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-module-platform));color:var(--dsw-alias-label-tertiary);font-size:10.5px;line-height:16px}
.po-settings{display:flex;flex-direction:column;gap:12px;max-width:860px;color:var(--dsw-alias-label-primary);container-type:inline-size}
.po-settings h2{margin:0;font-size:16px;line-height:24px;font-weight:500}
.po-settings h3{margin:0;font-size:14px;line-height:22px;font-weight:500}
.po-settings p{margin:0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}
.po-card{display:flex;flex-direction:column;gap:12px;padding:14px 16px;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-alias-bg-layer-1)}
.po-field{display:flex;flex-direction:column;gap:4px;min-width:0}
.po-field>label,.po-field-label{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}
.po-input,.po-select{box-sizing:border-box;width:100%;height:32px;padding:0 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-module-platform));color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;outline:none}
.po-input:focus,.po-select:focus{border-color:var(--dsw-alias-border-l3)}
.po-help{color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px}
.po-tabs{display:flex;gap:2px;border-bottom:1px solid var(--dsw-alias-border-l2);overflow-x:auto}
.po-tab{flex:none;padding:7px 9px;border:0;border-bottom:2px solid transparent;background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:12px;line-height:20px;cursor:pointer}
.po-tab:hover{color:var(--dsw-alias-label-primary)}
.po-tab[aria-selected=true]{border-bottom-color:var(--dsw-alias-label-primary);color:var(--dsw-alias-label-primary);font-weight:500}
.po-check-row{display:flex;align-items:flex-start;gap:8px}
.po-check-row input{margin-top:2px;accent-color:var(--dsw-alias-label-primary)}
.po-inline-actions{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
.po-empty{padding:14px 0;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}
.po-settings .po-pre{max-height:min(220px,32vh)}
.po-close-actions{display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap}
/* Use host surfaces; accent only the current operation and selection. */
.po-root,.po-settings{--po-accent:var(--dsw-alias-label-primary);--po-tint:color-mix(in srgb,var(--po-accent) 10%,transparent);--dsw-alias-label-tertiary:var(--dsw-alias-label-secondary);--dsw-alias-interactive-bg-hover:color-mix(in srgb,var(--dsw-alias-label-primary) 7%,transparent);--dsw-alias-border-l3:var(--po-accent)}
.po-root .po-icon-only{flex:none;color:var(--po-accent);width:30px;height:30px;border-radius:9px}
.po-root .po-primary:not([aria-disabled]):hover,.po-root .po-primary[aria-busy=true]{background:var(--po-tint)}
.po-root .po-primary:not([aria-disabled]):active{transform:scale(.94)}
.po-profession{min-width:0;max-width:160px}
.po-btn-label{overflow:hidden;text-overflow:ellipsis}
.po-profession svg{flex:none;transition:transform 160ms ease}
.po-profession[aria-expanded=true] svg{transform:rotate(180deg)}
.po-progress{width:18px;height:18px}
.po-progress circle:last-child{transform-origin:center;animation:po-spin 900ms linear infinite}
.po-glint{transform-box:fill-box;transform-origin:center;transition:transform 180ms ease-out}
.po-primary:not([aria-disabled]):hover .po-glint{transform:rotate(45deg)}
@keyframes po-reveal{from{opacity:0;transform:translateY(4px)}to{opacity:1;transform:none}}
.po-popover,.po-notice{box-shadow:var(--po-shadow);animation:po-reveal 150ms ease-out}
.po-notice{width:max-content;overflow-wrap:anywhere}
.po-popover{width:264px;padding:6px;overscroll-behavior:contain}
.po-popover-title{margin:5px 9px;color:var(--po-fg)}
.po-menu-item{align-items:center;padding:6px 9px;min-height:44px;overflow-wrap:anywhere}
.po-menu-item[aria-checked=true]{background:var(--po-active)}
.po-menu-item-name{font-size:13px;font-weight:500}
.po-check{color:var(--po-fg)}
.po-settings h2 svg{color:var(--po-accent)}
.po-settings h2{display:flex;align-items:center;gap:8px;font-size:18px;font-weight:600}
.po-settings .po-card{gap:14px;border-color:var(--dsw-alias-border-l1)}
.po-settings .po-tab[aria-selected=true]{border-color:var(--po-accent)}
.po-settings .po-card .po-tabs{align-self:flex-start;max-width:100%;padding:3px;border:0;border-radius:9px;background:var(--dsw-alias-bg-layer-2)}
.po-settings .po-card .po-tab{border:0;border-radius:6px;padding:5px 12px}
.po-settings .po-card .po-tab[aria-selected=true]{background:var(--dsw-alias-bg-layer-1);box-shadow:0 0 0 1px var(--dsw-alias-border-l1)}
.po-settings :is(.po-input,.po-select,.po-textarea,.po-tab,.po-field-label){font-size:13px}
.po-settings .po-textarea{line-height:1.7;padding:12px;min-height:180px}
.po-settings .po-field+.po-field:not(.po-row>*){margin-top:6px}
.po-settings .po-help{font-size:12px;line-height:18px;overflow-wrap:anywhere}
.po-settings :is(.po-input,.po-select){height:36px}
.po-settings :is(input,textarea,select,button):focus-visible,.po-root button:focus-visible{outline:2px solid var(--po-accent);outline-offset:1px}
.po-settings .po-row:has(>.po-btn-primary){border-top:1px solid var(--dsw-alias-border-l1);padding-top:12px}
.po-details{margin-top:4px;font-size:12px}
.po-details>summary{cursor:pointer;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:20px}
.po-details[open]>summary{margin-bottom:6px}
.po-details .po-help p{margin:0 0 4px}
.po-record-item{overflow-wrap:anywhere;padding:1px 0}
.po-context-section{display:flex;flex-direction:column;gap:6px;min-width:0}
.po-context-pre{margin:0;padding:10px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-module-platform));color:var(--dsw-alias-label-primary);font:12px/1.7 ui-monospace,SFMono-Regular,Consolas,"Liberation Mono",monospace;white-space:pre-wrap;overflow-wrap:anywhere;word-break:break-word;max-height:none;overflow:visible}
@container (max-width:520px){.po-history-grid{grid-template-columns:minmax(0,1fr)}.po-settings .po-tab{padding-inline:6px;font-size:12px}}
@media(pointer:coarse){.po-root .po-btn,.po-settings :is(button,select,input:not([type=checkbox])){min-height:44px;min-width:44px}}
@media(prefers-reduced-motion:reduce){.po-root *,.po-settings *{animation:none!important;transition:none!important}.po-primary:hover .po-glint,.po-root .po-primary:active{transform:none!important}}
@media (max-width:640px){
  .po-root .po-profession{max-width:96px;padding-inline:4px;gap:2px}
  .po-root{gap:0}
  .po-popover{min-width:0;width:min(280px,calc(100vw - 16px));max-height:min(62dvh,440px)}
  .po-notice{right:50%;translate:50% 0;max-width:min(60vw,260px)}
  .po-history-grid{grid-template-columns:1fr}
  .po-modal{max-height:86vh;padding:12px}
  .po-settings .po-card{padding:12px}
}
`
    function ensureStyles() {
      try {
        if (typeof document === 'undefined' || document.head === null) return
        const existing = document.getElementById(STYLE_ID)
        if (existing) {
          if (existing.textContent !== STYLE_TEXT) existing.textContent = STYLE_TEXT
          return
        }
        const style = document.createElement('style')
        style.id = STYLE_ID
        style.textContent = STYLE_TEXT
        document.head.appendChild(style)
      } catch {
        // Missing document or blocked head: the UI still works with inline fallbacks.
      }
    }

    /* ------------------------------------------------------------------ */
    /* Icons                                                               */
    /* ------------------------------------------------------------------ */

    const svg = (size, children, extra) => h(
      'svg',
      {
        width: size,
        height: size,
        viewBox: '0 0 24 24',
        fill: 'none',
        'aria-hidden': 'true',
        focusable: 'false',
        ...(extra ?? {}),
      },
      children,
    )
    // Text strokes resolve into a four-point glint. Keep both inside the SVG.
    const SparkleIcon = ({ size = 18 }) => svg(size,
      h('g', { fill: 'currentColor' },
        h('path', { d: 'M3 5h6a1 1 0 0 1 0 2H3a1 1 0 0 1 0-2Zm0 6h8a1 1 0 0 1 0 2H3a1 1 0 0 1 0-2Zm0 6h15a1 1 0 0 1 0 2H3a1 1 0 0 1 0-2Z' }),
        h('path', { className: 'po-glint', d: 'M17 1.5Q18 7 23 8Q18 9 17 14.5Q16 9 11 8Q16 7 17 1.5Z' })))
    function OptimizeDraftIcon() {
      const gradientId = `po-draft-glint-${React.useId()}`
      return svg(18, [
        h('defs', { key: 'defs' }, h('linearGradient', { id: gradientId, x2: '100%', y2: '25%' },
          h('stop', { offset: '0%', stopColor: '#3066e7' }),
          h('stop', { offset: '100%', stopColor: '#7c37cd' }))),
        h('path', {
          key: 'draft',
          d: 'M8.1 4.85H4.35A2.15 2.15 0 0 0 2.2 7v6.55a2.15 2.15 0 0 0 2.15 2.15h8.85a2.15 2.15 0 0 0 2.15-2.15V10.3M5.35 8.95h5.5M5.35 12.15h4.1',
          stroke: 'currentColor',
          strokeWidth: 1.5,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
        h('path', {
          key: 'glint',
          className: 'po-glint',
          d: 'M13.25 .65Q14.45 3.5 17.3 4Q14.8 5.2 14.3 8.05Q13.07 5.78 10.1 5.05Q12.97 3.9 13.25 .65Z',
          fill: `url(#${gradientId})`,
        }),
      ], { viewBox: '0 0 18 18' })
    }
    const ChevronIcon = ({ size = 12 }) => svg(size, h('path', {
      d: 'm6 9 6 6 6-6',
      stroke: 'currentColor',
      strokeWidth: 1.7,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    }))
    const HistoryIcon = ({ size = 15 }) => svg(size, h('path', {
      d: 'M3.5 12a8.5 8.5 0 1 0 2.6-6.1M3.5 4.5v5h5M12 7.5V12l3 2',
      stroke: 'currentColor',
      strokeWidth: 1.6,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    }))
    const UndoIcon = ({ size = 15 }) => svg(size, h('path', {
      d: 'M9 7 4 12l5 5M4.5 12H14a5 5 0 0 1 5 5',
      stroke: 'currentColor',
      strokeWidth: 1.6,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    }))
    const XIcon = ({ size = 16 }) => svg(size, h('path', {
      d: 'M6 6l12 12M18 6 6 18',
      stroke: 'currentColor',
      strokeWidth: 1.7,
      strokeLinecap: 'round',
    }))
    const CopyIcon = ({ size = 14 }) => svg(size, h('path', {
      d: 'M9 9h9v9H9zM6 15H4V4h11v2',
      stroke: 'currentColor',
      strokeWidth: 1.5,
      strokeLinejoin: 'round',
    }))
    const CheckIcon = ({ size = 14 }) => svg(size, h('path', {
      d: 'm5 12.5 4.2 4L19 6.5',
      stroke: 'currentColor',
      strokeWidth: 1.8,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
    }))
    const Spinner = () => h('svg', {
      width: 14,
      height: 14,
      viewBox: '0 0 24 24',
      'aria-hidden': 'true',
      focusable: 'false',
      className: 'po-progress',
    },
    h('rect', { x: 9, y: 9, width: 6, height: 6, rx: 1, fill: 'currentColor' }),
    h('circle', { cx: 12, cy: 12, r: 9, fill: 'none', stroke: 'currentColor', strokeOpacity: 0.2, strokeWidth: 2.6 }),
    h('circle', {
      cx: 12, cy: 12, r: 9, fill: 'none', stroke: 'currentColor', strokeWidth: 2.6,
      strokeLinecap: 'round', strokeDasharray: '16 41',
    }))

    /* ------------------------------------------------------------------ */
    /* Shared UI                                                           */
    /* ------------------------------------------------------------------ */

    function Modal({ title, onClose, children }) {
      const closeRef = React.useRef(onClose)
      closeRef.current = onClose
      const dialogRef = React.useRef(null)
      React.useEffect(() => {
        const previous = typeof document !== 'undefined' ? document.activeElement : null
        const timer = setTimeout(() => dialogRef.current?.focus(), 0)
        const onKey = (event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            closeRef.current()
          }
        }
        document.addEventListener('keydown', onKey)
        return () => {
          clearTimeout(timer)
          document.removeEventListener('keydown', onKey)
          if (previous !== null && typeof previous.focus === 'function') previous.focus()
        }
      }, [])
      return h('div', {
        className: 'po-modal-backdrop',
        onMouseDown: (event) => {
          if (event.target === event.currentTarget) onClose()
        },
      }, h('div', {
        className: 'po-modal',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': title,
        tabIndex: -1,
        ref: dialogRef,
      }, h('div', { className: 'po-modal-head' },
        h('h2', { className: 'po-modal-title' }, title),
        h('button', { className: 'po-icon-btn', type: 'button', 'aria-label': '关闭', onClick: onClose }, h(XIcon, { size: 16 })),
      ), children))
    }

    function PreviewModal({ preview, onClose, onApply, applying }) {
      const [copied, setCopied] = React.useState(false)
      React.useEffect(() => { setCopied(false) }, [preview])
      const copy = async () => {
        const ok = await copyText(preview.optimized)
        setCopied(ok)
      }
      const meta = isObject(preview.meta) ? preview.meta : null
      const metaText = meta === null
        ? ''
        : [
          meta.professionName || meta.profession || '',
          meta.model ? `模型：${meta.model}` : '',
        ].filter(Boolean).join(' · ')
      return h(Modal, { title: '优化结果预览', onClose }, h('p', { className: 'po-preview-reason' }, preview.reason), metaText === '' ? null : h('p', { className: 'po-help' }, `本次视角：${metaText}`), h('div', { className: 'po-preview-field' },
        h('textarea', {
          className: 'po-textarea',
          readOnly: true,
          value: preview.optimized,
          'aria-label': '优化结果预览',
          onFocus: (event) => event.currentTarget.select(),
        }),
        h('button', {
          className: 'po-icon-btn po-preview-copy',
          type: 'button',
          'aria-label': copied ? '已复制优化稿' : '复制优化稿',
          title: copied ? '已复制' : '复制优化稿',
          onClick: copy,
        }, copied ? h(CheckIcon, { size: 15 }) : h(CopyIcon, { size: 15 })),
      ), h('div', { className: 'po-close-actions' },
        h('span', { className: 'po-help', role: 'status' }, copied ? '已复制到剪贴板' : '确认后应用到输入框'),
        h('button', { className: 'po-btn-secondary', type: 'button', onClick: onClose }, '关闭'),
        h('button', {
          className: 'po-btn-primary', type: 'button', onClick: onApply,
          'aria-disabled': applying ? 'true' : undefined,
        }, '应用'),
      ))
    }

    function ConfirmModal({ confirm, onClose }) {
      return h(Modal, { title: confirm.title, onClose }, h('p', null, confirm.description),
        h('div', null, h('div', { className: 'po-mini-label' }, '将要替换的当前文字'),
          h('pre', { className: 'po-pre' }, confirm.current === '' ? '（空）' : confirm.current)),
        h('div', null, h('div', { className: 'po-mini-label' }, '将写入的文字'),
          h('pre', { className: 'po-pre' }, confirm.target)),
        h('div', { className: 'po-close-actions' },
          h('button', { className: 'po-btn-secondary', type: 'button', onClick: onClose }, '取消'),
          h('button', {
            className: 'po-btn-primary',
            type: 'button',
            onClick: () => {
              const run = confirm.onConfirm
              onClose()
              run()
            },
          }, '替换'),
        ))
    }

    function HistoryItem({ record, onBackfill, onDelete, onCopy }) {
      return h('div', { className: 'po-history-item' },
        h('div', { className: 'po-history-meta' },
          h('span', null, formatTime(record.createdAt)),
          h('span', { className: 'po-badge' }, record.professionName || PROFESSIONS[record.profession]?.name || record.profession),
          h('span', { className: 'po-badge' }, TONES[record.tone]?.name ?? record.tone),
        ),
        h('div', { className: 'po-history-grid' },
          h('div', null,
            h('div', { className: 'po-history-column-head' },
              h('div', { className: 'po-mini-label' }, '原稿'),
              onCopy ? h('button', {
                className: 'po-icon-btn po-history-copy-icon', type: 'button',
                'aria-label': '复制原稿', title: '复制原稿',
                onClick: () => onCopy(record, 'original'),
              }, h(CopyIcon, { size: 15 })) : null),
            h('p', { className: 'po-history-text' }, record.original === '' ? '（仅图片）' : clip(record.original, PREVIEW_CHARS))),
          h('div', null,
            h('div', { className: 'po-history-column-head' },
              h('div', { className: 'po-mini-label' }, '优化稿'),
              onCopy ? h('button', {
                className: 'po-icon-btn po-history-copy-icon', type: 'button',
                'aria-label': '复制优化稿', title: '复制优化稿',
                onClick: () => onCopy(record, 'optimized'),
              }, h(CopyIcon, { size: 15 })) : null),
            h('p', { className: 'po-history-text' }, clip(record.optimized, PREVIEW_CHARS))),
        ),
        h('div', { className: 'po-row' },
          onBackfill ? h('button', {
            className: 'po-btn-secondary', type: 'button', onClick: () => onBackfill(record, 'original'),
          }, '回填原稿') : null,
          onBackfill ? h('button', {
            className: 'po-btn-secondary', type: 'button', onClick: () => onBackfill(record, 'optimized'),
          }, '回填优化稿') : null,
          onDelete ? h('button', {
            className: 'po-btn-danger', type: 'button', onClick: () => onDelete(record),
          }, '删除') : null,
        ))
    }

    function HistoryPanel({ history, onBackfill, onDelete, onCopy, onClear, emptyText }) {
      const [armed, setArmed] = React.useState(false)
      if (!Array.isArray(history) || history.length === 0) {
        return h('div', { className: 'po-empty' }, emptyText ?? '暂无历史')
      }
      return h('div', null,
        ...history.map((record) => h(HistoryItem, {
          key: record.id,
          record,
          onBackfill,
          onDelete: onDelete ? () => onDelete(record) : undefined,
          onCopy,
        })),
        onClear ? h('div', { className: 'po-inline-actions', style: { marginTop: 8 } },
          armed
            ? h(React.Fragment, null,
              h('span', { className: 'po-help' }, `将删除全部 ${history.length} 条记录，无法恢复`),
              h('div', { className: 'po-row' },
                h('button', { className: 'po-btn-secondary', type: 'button', onClick: () => setArmed(false) }, '取消'),
                h('button', {
                  className: 'po-btn-danger',
                  type: 'button',
                  onClick: () => {
                    setArmed(false)
                    onClear()
                  },
                }, '确认清空'),
              ))
            : h('button', { className: 'po-btn-danger', type: 'button', onClick: () => setArmed(true) }, '清空历史'),
        ) : null,
      )
    }

    /* ------------------------------------------------------------------ */
    /* Composer control                                                    */
    /* ------------------------------------------------------------------ */

    function inputBlockedReason(state) {
      if (!isObject(state)) return '当前会话尚未就绪'
      const draft = typeof state.draft === 'string' ? state.draft : ''
      if (draft.trim() === '' && attachmentIdsOf(state).length === 0) return '请先输入内容'
      if (state.isPlain === false || state.plain === false) return '当前输入包含富文本结构，暂不自动优化'
      if (typeof state.mode === 'string' && state.mode !== 'plain' && state.mode !== 'text') {
        return '当前输入不是纯文本，暂不自动优化'
      }
      if (state.readOnly === true || state.disabled === true || state.editable === false) return '当前输入框不可写'
      const phase = typeof state.phase === 'string' ? state.phase.toLowerCase() : ''
      if (state.submitting === true || ['submitting', 'submitted', 'sending', 'committed', 'busy'].includes(phase)) {
        return '正在提交，暂不可优化'
      }
      if (state.composing === true || state.isComposing === true || ['composing', 'composition', 'ime'].includes(phase)) {
        return '输入法正在组合文字，请完成后再优化'
      }
      if (state.claimed === true || state.claimedCommand === true || state.commandClaimed === true) {
        return '当前命令已被认领，暂不可优化'
      }
      if (isCommandDraft(draft)) return '命令草稿不参与优化'
      if (state.uploading === true || state.hasUploadingAttachments === true
        || (typeof state.uploadingCount === 'number' && state.uploadingCount > 0)) {
        return '附件仍在上传，请稍候'
      }
      return ''
    }
    function isCommandDraft(draft) {
      return /^\/[A-Za-z][\w-]*(\s|$)/.test(draft)
    }
    function isShortImageDraft(draft) {
      const text = typeof draft === 'string' ? draft.trim() : ''
      return text !== '' && text.length <= 20 && !/[。！？!?；;\n]/.test(text)
    }
    function attachmentIdsOf(state) {
      return isObject(state) && Array.isArray(state.attachmentIds)
        ? state.attachmentIds.filter((id) => typeof id === 'string' && id !== '')
        : []
    }
    function occurrencesOf(state) {
      return isObject(state) && Array.isArray(state.occurrences) ? state.occurrences : []
    }
    function isTextAttachment(file) {
      if (!isObject(file)) return false
      const name = typeof file.name === 'string' ? file.name : ''
      const dot = name.lastIndexOf('.')
      const extension = dot === -1 ? '' : name.slice(dot + 1).toLowerCase()
      if (TEXT_EXTENSIONS.has(extension)) return true
      const mime = typeof file.type === 'string' ? file.type.toLowerCase() : ''
      return TEXT_MIME_HINTS.some((hint) => mime.startsWith(hint))
    }
    function resolveDraftAttachments(props, ids) {
      if (!Array.isArray(ids) || ids.length === 0) return []
      const resolvers = []
      if (isObject(props) && typeof props.resolveDraftAttachments === 'function') {
        resolvers.push((list) => props.resolveDraftAttachments(list))
      }
      try {
        const ctx = activeClientContext
        if (ctx !== null && ctx !== undefined) {
          const candidates = []
          if (typeof ctx.get === 'function') {
            try { candidates.push(ctx.get('conversation')) } catch { /* optional lookup */ }
          }
          try { candidates.push(ctx.conversation) } catch { /* optional lookup */ }
          if (ctx.root !== undefined && ctx.root !== null && typeof ctx.root.get === 'function') {
            try { candidates.push(ctx.root.get('conversation')) } catch { /* optional lookup */ }
          }
          for (const conversation of candidates) {
            if (isObject(conversation) && typeof conversation.resolveDraftAttachments === 'function') {
              resolvers.push((list) => conversation.resolveDraftAttachments(list))
              break
            }
          }
        }
      } catch {
        // The controller may not expose the resolver in this build.
      }
      for (const resolve of resolvers) {
        try {
          const list = resolve(ids)
          if (Array.isArray(list) && list.length > 0) return list
        } catch {
          // Try the next resolver.
        }
      }
      return []
    }
    function attachmentExtension(name) {
      if (typeof name !== 'string') return ''
      const dot = name.lastIndexOf('.')
      return dot === -1 ? '' : name.slice(dot + 1).toLowerCase()
    }
    function bytesToBase64(bytes) {
      const chunk = 0x8000
      const parts = []
      for (let offset = 0; offset < bytes.length; offset += chunk) {
        parts.push(String.fromCharCode.apply(null, bytes.subarray(offset, offset + chunk)))
      }
      return btoa(parts.join(''))
    }
    async function blobToBase64(blob) {
      return bytesToBase64(new Uint8Array(await blob.arrayBuffer()))
    }
    function imageTokenEstimate(width, height) {
      return Math.ceil((width * height) / 750) + 85
    }
    async function decodeImage(file) {
      if (typeof createImageBitmap === 'function') {
        try {
          const bitmap = await createImageBitmap(file)
          return {
            source: bitmap,
            width: bitmap.width,
            height: bitmap.height,
            close: () => { if (typeof bitmap.close === 'function') bitmap.close() },
          }
        } catch {
          // Fall through to the <img> decoder.
        }
      }
      if (typeof Image === 'function' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        const url = URL.createObjectURL(file)
        try {
          const image = await new Promise((resolve, reject) => {
            const element = new Image()
            element.onload = () => resolve(element)
            element.onerror = () => reject(new Error('image decode failed'))
            element.src = url
          })
          return {
            source: image,
            width: image.naturalWidth,
            height: image.naturalHeight,
            close: () => URL.revokeObjectURL(url),
          }
        } catch (error) {
          URL.revokeObjectURL(url)
          throw error
        }
      }
      throw new Error('当前环境无法解码图片')
    }
    function canvasToBlob(canvas, type, quality) {
      return new Promise((resolve) => {
        try {
          canvas.toBlob((blob) => resolve(blob), type, quality)
        } catch {
          resolve(null)
        }
      })
    }
    async function prepareImageAttachment(file, tokenBudget, base) {
      if (typeof file.size === 'number' && file.size > MAX_SOURCE_IMAGE_BYTES) {
        return { ...base, status: 'skipped', reason: '图片超过 20 MB，未读取' }
      }
      if (tokenBudget <= 85) {
        return { ...base, status: 'skipped', reason: '单附件预算不足以读取图片' }
      }
      let decoded
      try {
        decoded = await decodeImage(file)
      } catch {
        return { ...base, status: 'skipped', reason: '无法解码该图片格式' }
      }
      try {
        const { width, height, source } = decoded
        if (width <= 0 || height <= 0) {
          return { ...base, status: 'skipped', reason: '图片尺寸无效' }
        }
        const mime = typeof file.type === 'string' ? file.type.toLowerCase() : ''
        const allowedOriginalMime = ['image/png', 'image/jpeg', 'image/webp', 'image/gif']
        if (
          width <= MAX_IMAGE_EDGE
          && height <= MAX_IMAGE_EDGE
          && imageTokenEstimate(width, height) <= tokenBudget
          && typeof file.size === 'number'
          && file.size <= MAX_IMAGE_BYTES
          && allowedOriginalMime.includes(mime)
        ) {
          return {
            ...base,
            status: 'read',
            reason: '',
            mimeType: mime,
            width,
            height,
            data: await blobToBase64(file),
          }
        }
        if (typeof document === 'undefined' || typeof document.createElement !== 'function') {
          return { ...base, status: 'skipped', reason: '当前环境无法压缩图片' }
        }
        const allowedPixels = Math.max(1, Math.floor((tokenBudget - 85) * 750))
        let scale = Math.min(
          1,
          MAX_IMAGE_EDGE / width,
          MAX_IMAGE_EDGE / height,
          Math.sqrt(allowedPixels / (width * height)),
        )
        const canvas = document.createElement('canvas')
        const context = canvas.getContext('2d')
        if (context === null) {
          return { ...base, status: 'skipped', reason: '当前环境无法压缩图片' }
        }
        for (let attempt = 0; attempt < 4; attempt += 1) {
          const outWidth = Math.max(1, Math.floor(width * scale))
          const outHeight = Math.max(1, Math.floor(height * scale))
          canvas.width = outWidth
          canvas.height = outHeight
          context.fillStyle = '#ffffff'
          context.fillRect(0, 0, outWidth, outHeight)
          context.drawImage(source, 0, 0, outWidth, outHeight)
          const candidates = []
          if (attempt === 0) candidates.push(['image/png', undefined])
          candidates.push(['image/jpeg', 0.86], ['image/jpeg', 0.72], ['image/jpeg', 0.58])
          let chosen = null
          for (const [type, quality] of candidates) {
            const blob = await canvasToBlob(canvas, type, quality)
            if (blob !== null && blob.size > 0 && blob.size <= MAX_IMAGE_BYTES) {
              chosen = blob
              break
            }
          }
          if (chosen !== null) {
            const actualMime = typeof chosen.type === 'string' && chosen.type !== '' ? chosen.type : 'image/jpeg'
            return {
              ...base,
              status: 'read',
              reason: '',
              mimeType: actualMime,
              width: outWidth,
              height: outHeight,
              data: await blobToBase64(chosen),
            }
          }
          scale *= 0.8
        }
        return { ...base, status: 'skipped', reason: '图片压缩后仍超过单附件大小上限' }
      } finally {
        decoded.close()
      }
    }
    async function describeAttachments(props, ids, budget, perAttachmentBudget) {
      if (ids.length === 0) return []
      const count = Math.min(ids.length, MAX_ATTACHMENTS)
      const reported = Math.min(ids.length, 100)
      const resolved = resolveDraftAttachments(props, ids.slice(0, count))
      const itemTokenBudget = Math.min(perAttachmentBudget, Math.floor(budget / reported))
      const perItemChars = Math.min(MAX_ATTACHMENT_CHARS, Math.max(0, itemTokenBudget * 2))
      let totalBinaryBytes = 0
      let totalImageBytes = 0
      const out = []
      for (let index = 0; index < count; index += 1) {
        const item = resolved.find((candidate) => isObject(candidate) && candidate.id === ids[index])
        const file = isObject(item) && isObject(item.file) && typeof item.file.text === 'function'
          ? item.file
          : null
        const kind = isObject(item) && item.kind === 'image' ? 'image' : 'file'
        const name = file !== null && typeof file.name === 'string' && file.name.trim() !== ''
          ? file.name.trim().slice(0, 200)
          : `附件 ${index + 1}`
        const base = { index: index + 1, kind, name }
        if (file === null) {
          out.push({ ...base, status: 'skipped', reason: '无法定位当前草稿的附件文件' })
          continue
        }
        if (itemTokenBudget <= 0) {
          out.push({ ...base, status: 'skipped', reason: '单附件预算为 0' })
          continue
        }
        if (kind === 'image') {
          const prepared = await prepareImageAttachment(file, itemTokenBudget, base)
          if (prepared.status === 'read') {
            const bytes = Math.ceil(prepared.data.length * 0.75)
            if (totalImageBytes + bytes > MAX_TOTAL_IMAGE_BYTES) {
              out.push({ ...base, status: 'skipped', reason: '本次图片合计超过 6 MB 上限' })
            } else if (totalBinaryBytes + bytes > MAX_TOTAL_BINARY_BYTES) {
              out.push({ ...base, status: 'skipped', reason: '本次附件的二进制总量超过 12 MB 上限' })
            } else {
              totalImageBytes += bytes
              totalBinaryBytes += bytes
              out.push(prepared)
            }
          } else {
            out.push(prepared)
          }
          continue
        }
        const extension = attachmentExtension(name)
        if (DOCUMENT_FORMATS.has(extension)) {
          if (typeof file.size === 'number' && file.size > MAX_BINARY_BYTES) {
            out.push({ ...base, status: 'skipped', reason: '文档超过 8 MB，未读取' })
            continue
          }
          const bytes = typeof file.size === 'number' ? file.size : 0
          if (totalBinaryBytes + bytes > MAX_TOTAL_BINARY_BYTES) {
            out.push({ ...base, status: 'skipped', reason: '本次附件的二进制总量超过 12 MB 上限' })
            continue
          }
          try {
            const data = await blobToBase64(file)
            totalBinaryBytes += bytes
            out.push({ ...base, format: extension, status: 'read', reason: '', data })
          } catch {
            out.push({ ...base, status: 'skipped', reason: '读取文档失败' })
          }
          continue
        }
        if (!isTextAttachment(file)) {
          out.push({ ...base, status: 'skipped', reason: '该文档类型暂不支持提取，仅支持文本和常见文档格式' })
          continue
        }
        if (typeof file.size === 'number' && file.size > 5 * 1024 * 1024) {
          out.push({ ...base, status: 'skipped', reason: '文本文件超过 5 MB，未读取' })
          continue
        }
        try {
          const raw = await file.text()
          const clean = raw.replace(/\r\n/g, '\n').trim()
          if (clean === '') {
            out.push({ ...base, status: 'skipped', reason: '文件为空或没有可读文本' })
          } else if (clean.length > perItemChars) {
            out.push({
              ...base,
              status: 'truncated',
              reason: `超出单附件预算，已截断到 ${perItemChars} 字符`,
              content: clean.slice(0, perItemChars),
            })
          } else {
            out.push({ ...base, status: 'read', reason: '', content: clean })
          }
        } catch {
          out.push({ ...base, status: 'skipped', reason: '读取文件文本失败' })
        }
      }
      for (let index = count; index < reported; index += 1) {
        out.push({
          index: index + 1,
          kind: 'file',
          name: `附件 ${index + 1}`,
          status: 'skipped',
          reason: `超过单次最多读取 ${MAX_ATTACHMENTS} 个附件的上限`,
        })
      }
      return out
    }
    function draftDependsOnAttachment(draft) {
      return /(附件|文件|文档|图片|截图|这个|那个|它|上面|上述|这张|那张|内容)/.test(draft)
    }
    function occurrenceSignature(occurrences) {
      if (!Array.isArray(occurrences)) return ''
      return JSON.stringify(occurrences.map((item) => ({
        label: isObject(item) ? (item.label ?? item.clipboardText ?? '') : '',
        source: isObject(item) ? (item.source ?? '') : '',
        ref: isObject(item) && typeof item.ref === 'string' ? item.ref : '',
      })))
    }
    function phaseKeyOf(state) {
      if (!isObject(state)) return ''
      return [
        state.phase ?? '',
        state.submitting === true ? '1' : '0',
        state.readOnly === true ? '1' : '0',
        state.claimed === true ? '1' : '0',
        state.uploading === true ? '1' : '0',
      ].join('|')
    }

    function OptimizeControl(props) {
      const inputActions = props === undefined ? undefined : props.inputActions
      const useInput = props === undefined ? undefined : props.useInput
      const sessionId = props === undefined ? undefined : props.sessionId
      const latest = React.useRef(undefined)
      const inputState = typeof useInput === 'function'
        ? useInput((state) => {
          latest.current = state
          return state
        })
        : undefined
      const draft = isObject(inputState) && typeof inputState.draft === 'string' ? inputState.draft : ''
      const attachments = attachmentIdsOf(inputState)
      const occurrences = occurrencesOf(inputState)
      const attachmentKey = attachments.join('|')
      const occurrenceKey = occurrenceSignature(occurrences)
      const phaseKey = phaseKeyOf(inputState)
      const settings = useSettings()
      const defaults = useDefaults()
      const history = useHistory()
      const useWorkspaces = props === undefined ? undefined : props.useWorkspaces
      const useSessions = props === undefined ? undefined : props.useSessions
      const workspaceList = typeof useWorkspaces === 'function'
        ? useWorkspaces((state) => (Array.isArray(state?.items) ? state.items : []))
        : []
      const sessionCwd = typeof useSessions === 'function'
        ? useSessions((state) => (typeof sessionId === 'string' && isObject(state?.byId)
          ? state.byId[sessionId]?.cwd
          : undefined))
        : undefined
      const ownWorkspace = workspaceForSession(workspaceList, sessionId, sessionCwd)
      const workspaceProfessionId = ownWorkspace === undefined
        ? undefined
        : settings.workspaceProfessions?.[ownWorkspace.workspaceId]
      const effectiveDefaultProfession = PROFESSION_IDS.includes(workspaceProfessionId)
        ? workspaceProfessionId
        : settings.profession
      const [manualProfession, setManualProfession] = React.useState(null)
      const sessionKey = typeof sessionId === 'string' ? sessionId : ''
      const profession = manualProfession !== null && manualProfession.sessionKey === sessionKey
        ? manualProfession.value
        : effectiveDefaultProfession
      const professionRef = React.useRef(profession)
      professionRef.current = profession
      const [status, setStatus] = React.useState('idle')
      const [menu, setMenu] = React.useState('none')
      const [professionQuery, setProfessionQuery] = React.useState('')
      const [notice, setNotice] = React.useState(null)
      const [preview, setPreview] = React.useState(null)
      const [applying, setApplying] = React.useState(false)
      const applyingRef = React.useRef(false)
      const [confirm, setConfirm] = React.useState(null)
      const [lastMeta, setLastMeta] = React.useState(null)
      const [undoDepth, setUndoDepth] = React.useState(0)
      const requestRef = React.useRef(null)
      const undoStackRef = React.useRef([])
      const appliedRef = React.useRef(null)
      const rootRef = React.useRef(null)
      const triggerRef = React.useRef(null)
      const sessionRef = React.useRef(sessionId)
      sessionRef.current = sessionId
      const settingsKey = JSON.stringify(settings)
      const blockedReason = inputBlockedReason(inputState)
      const running = status === 'running'
      const displayProfession = profession === 'auto' ? 'auto' : profession

      React.useEffect(() => { ensureStyles() }, [])
      React.useEffect(() => {
        if (typeof ensureDefaults === 'function') ensureDefaults().catch(() => {})
      }, [])

      React.useEffect(() => {
        if (appliedRef.current === null) return
        const active = appliedRef.current
        if (draft === active.text) return
        appliedRef.current = null
        if (active.recordId) {
          updateHistoryRecord(active.recordId, {
            adoption: 'unknown',
            adoptionNote: '发送回执不可观测，或文本已被改动，无法确认是否按原样发送',
          })
        }
      }, [draft])

      React.useEffect(() => {
        const request = requestRef.current
        if (request === null) return
        if (
          request.draft !== draft
          || request.attachmentKey !== attachmentKey
          || request.occurrenceKey !== occurrenceKey
          || request.phaseKey !== phaseKey
          || request.profession !== profession
          || request.settingsKey !== settingsKey
          || request.sessionId !== sessionId
        ) {
          requestRef.current = null
          request.controller.abort()
          setStatus('idle')
          setApplying(false)
          setNotice({ kind: 'info', text: '草稿、附件或设置已变化，本次优化已取消，原稿已保留' })
        }
      }, [draft, attachmentKey, occurrenceKey, phaseKey, profession, settingsKey, sessionId])

      React.useEffect(() => () => {
        const request = requestRef.current
        if (request !== null) {
          requestRef.current = null
          request.controller.abort()
        }
      }, [])

      React.useEffect(() => {
        if (menu === 'none') return undefined
        const popup = rootRef.current?.querySelector('.po-popover')
        if (menu === 'profession') {
          popup?.querySelector('.po-search')?.focus({ preventScroll: true })
        } else {
          popup?.querySelector('[aria-checked=true]')?.focus({ preventScroll: true })
        }
        const bounds = popup?.getBoundingClientRect()
        if (bounds && bounds.left < 8) popup.style.translate = (8 - bounds.left) + 'px 0'
        if (bounds && bounds.right > window.innerWidth - 8) popup.style.translate = (window.innerWidth - 8 - bounds.right) + 'px 0'
        const onPointer = (event) => {
          if (rootRef.current !== null && !rootRef.current.contains(event.target)) setMenu('none')
        }
        const onKey = (event) => {
          if (event.key === 'Escape') {
            setMenu('none')
            if (triggerRef.current !== null && typeof triggerRef.current.focus === 'function') triggerRef.current.focus()
          }
        }
        document.addEventListener('pointerdown', onPointer)
        document.addEventListener('keydown', onKey)
        return () => {
          document.removeEventListener('pointerdown', onPointer)
          document.removeEventListener('keydown', onKey)
        }
      }, [menu])

      const closeTransient = () => {
        setMenu('none')
        setNotice(null)
      }
      const openMenu = (name, event) => {
        triggerRef.current = event?.currentTarget ?? null
        setNotice(null)
        if (name === 'profession') setProfessionQuery('')
        setMenu((current) => (current === name ? 'none' : name))
      }

      const abortRequest = () => {
        const request = requestRef.current
        if (request === null) return false
        requestRef.current = null
        request.controller.abort()
        return true
      }
      const cancel = () => {
        if (abortRequest()) {
          setStatus('idle')
          setNotice({ kind: 'info', text: '已取消优化，原稿已保留' })
        }
      }

      const waitForDraft = async (expected, previous, attempts = 4) => {
        for (let index = 0; index < attempts; index += 1) {
          await new Promise((resolve) => setTimeout(resolve, index === 0 ? 0 : 18))
          const current = latest.current
          if (isObject(current) && current.draft === expected) return true
          if (isObject(current) && current.draft !== previous && current.draft !== expected) return false
        }
        return isObject(latest.current) && latest.current.draft === expected
      }

      const writeText = async (target, options) => {
        if (!isObject(inputActions) || typeof inputActions.insertText !== 'function') {
          setPreview({
            optimized: target,
            reason: '当前宿主未提供安全的纯文本替换接口，已改为可复制预览，输入框保持不动。',
            baseDraft: previous,
          })
          return false
        }
        const current = latest.current
        if (!isObject(current)) return false
        const previous = typeof current.draft === 'string' ? current.draft : ''
        if (target === previous) return true
        const range = { start: 0, end: previous.length }
        if (current.draftRev !== undefined && current.draftRev !== null) range.draftRev = current.draftRev
        try {
          const result = inputActions.insertText(target, range)
          if (
            result === false
            || (isObject(result) && (
              result.ok === false
              || result.applied === false
              || result.accepted === false
              || result.rejected === true
            ))
          ) {
            setPreview({
              optimized: target,
              reason: '宿主拒绝写回，已改为可复制预览，输入框保持不动。',
              baseDraft: previous,
            })
            return false
          }
          const matched = await waitForDraft(target, previous)
          if (!matched) {
            setPreview({
              optimized: target,
              reason: '无法确认写回后的文本与结果一致，已改为可复制预览，请检查输入框。',
              baseDraft: previous,
            })
            return false
          }
          return true
        } catch {
          setPreview({
            optimized: target,
            reason: '写回时发生冲突，已改为可复制预览，输入框保持不动。',
            baseDraft: previous,
          })
          return false
        }
      }

      const pushUndo = (before, after, recordId) => {
        undoStackRef.current = [
          ...undoStackRef.current.slice(-(MAX_UNDO - 1)),
          { before, after, recordId: recordId ?? null },
        ]
        setUndoDepth(undoStackRef.current.length)
      }

      const markPreviousAdoption = (recordId) => {
        if (!recordId) return
        updateHistoryRecord(recordId, {
          adoption: 'unknown',
          adoptionNote: '已撤销或回填，未发送',
        })
      }

      const run = async () => {
        const state = latest.current
        const reason = inputBlockedReason(state)
        if (reason !== '') {
          setNotice({ kind: 'error', text: reason })
          return
        }
        if (requestRef.current !== null) return
        const draftText = state.draft
        const attachmentList = attachmentIdsOf(state)
        const occurrenceList = occurrencesOf(state)
        const protectedStructure = occurrenceList.length > 0
        let previewOnly = protectedStructure
        const currentSettings = getSettings()
        const currentProfession = professionRef.current
        const requestId = uid()
        const request = {
          requestId,
          controller: new AbortController(),
          draft: draftText,
          draftRev: state.draftRev,
          attachmentKey: attachmentList.join('|'),
          occurrenceKey: occurrenceSignature(occurrenceList),
          phaseKey: phaseKeyOf(state),
          profession: currentProfession,
          settingsKey: JSON.stringify(currentSettings),
          sessionId,
        }
        requestRef.current = request
        setStatus('running')
        setNotice(null)
        setLastMeta(null)
        setPreview(null)
        const timer = setTimeout(() => request.controller.abort(), CLIENT_TIMEOUT_MS)
        try {
          const attachmentPayload = await describeAttachments(
            props,
            attachmentList,
            currentSettings.attachmentsBudget,
            currentSettings.perAttachmentBudget,
          )
          if (requestRef.current !== request) return
          const hasImageAttachment = attachmentPayload.some((item) => isObject(item) && item.kind === 'image')
          if (draftText.trim() === '' && !hasImageAttachment) {
            requestRef.current = null
            setStatus('idle')
            setNotice({ kind: 'error', text: '请先输入内容，或附上至少一张图片' })
            return
          }
          const imageIntent = hasImageAttachment
            && (draftText.trim() === '' || isShortImageDraft(draftText))
          const afterRead = latest.current
          if (
            !isObject(afterRead)
            || afterRead.draft !== draftText
            || (request.draftRev !== undefined && afterRead.draftRev !== request.draftRev)
            || attachmentIdsOf(afterRead).join('|') !== request.attachmentKey
            || occurrenceSignature(occurrencesOf(afterRead)) !== request.occurrenceKey
            || phaseKeyOf(afterRead) !== request.phaseKey
            || sessionRef.current !== sessionId
            || professionRef.current !== request.profession
            || JSON.stringify(getSettings()) !== request.settingsKey
          ) {
            requestRef.current = null
            request.controller.abort()
            setStatus('idle')
            setNotice({ kind: 'info', text: '读取附件时草稿或设置已变化，本次优化已取消，原稿已保留' })
            return
          }
          const payload = await fetchJson(`${BASE}/optimize`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              requestId,
              sessionId,
              draft: draftText,
              attachmentCount: attachmentPayload.length,
              attachments: attachmentPayload,
              profession: currentProfession,
              tone: currentSettings.tone,
              previewOnly,
              protectedStructure,
              imageIntent,
              settings: {
                model: currentSettings.model,
                conversationBudget: currentSettings.conversationBudget,
                attachmentsBudget: currentSettings.attachmentsBudget,
                perAttachmentBudget: currentSettings.perAttachmentBudget,
                historyEnabled: currentSettings.historyEnabled,
                promptOverrides: currentSettings.promptOverrides,
              },
            }),
            signal: request.controller.signal,
          })
          if (requestRef.current !== request) return
          if (!isObject(payload) || payload.requestId !== requestId || typeof payload.optimizedPrompt !== 'string') {
            throw new ApiError('模型返回的内容无效，未替换原稿', 'INVALID_OUTPUT', 502)
          }
          saveLastMaterials(payload.materials)
          const after = latest.current
          const latestSettings = getSettings()
          const stillValid = isObject(after)
            && after.draft === request.draft
            && after.draft === draftText
            && (request.draftRev === undefined || after.draftRev === request.draftRev)
            && attachmentIdsOf(after).join('|') === request.attachmentKey
            && occurrenceSignature(occurrencesOf(after)) === request.occurrenceKey
            && phaseKeyOf(after) === request.phaseKey
            && sessionRef.current === sessionId
            && professionRef.current === request.profession
            && JSON.stringify(latestSettings) === request.settingsKey
            && inputBlockedReason(after) === ''
          setLastMeta({
            model: payload.model,
            usage: payload.usage,
            mode: payload.mode,
            promptVersion: payload.promptVersion,
          })
          if (!stillValid) {
            requestRef.current = null
            setStatus('idle')
            setNotice({ kind: 'info', text: '草稿、附件、身份或设置已变化，结果未写回，原稿已保留' })
            return
          }
          const optimized = payload.optimizedPrompt.trim()
          if (optimized === '') {
            throw new ApiError('模型没有返回有效内容，未替换原稿', 'INVALID_OUTPUT', 502)
          }
          const returnedAttachments = Array.isArray(payload.materials?.attachments?.items)
            ? payload.materials.attachments.items
            : attachmentPayload
          const unreadableItems = returnedAttachments.filter((item) => isObject(item) && item.status === 'skipped')
          const truncatedItems = returnedAttachments.filter((item) => isObject(item) && item.status === 'truncated')
          const unreadableDependency = unreadableItems.length > 0
            && (draftDependsOnAttachment(draftText) || imageIntent)
          const needsPreview = previewOnly || protectedStructure || unreadableDependency
          if (payload.same === true || optimized === draftText.trim()) {
            requestRef.current = null
            setStatus('idle')
            setNotice({ kind: 'info', text: '原稿已清晰，未做替换' })
            return
          }
          if (needsPreview) {
            requestRef.current = null
            setStatus('idle')
            const issueText = unreadableItems
              .slice(0, 3)
              .map((item) => `${item.name}：${item.reason || '未读取'}`)
              .join('；')
            const moreText = unreadableItems.length > 3 ? `；另有 ${unreadableItems.length - 3} 个附件未读取` : ''
            setPreview({
              optimized,
              baseDraft: draftText,
              meta: {
                profession: payload.profession,
                professionName: payload.professionName,
                tone: payload.tone,
                mode: payload.mode,
                model: payload.model,
                promptVersion: payload.promptVersion,
              },
              reason: protectedStructure
                ? '原稿包含行内引用、引文或命令结构。为保护这些原子节点，本次先显示预览；确认后点击「应用」会替换输入框并移除行内引用。'
                : unreadableItems.length > 0
                  ? `原稿可能依赖未读取的附件：${issueText}${moreText}。本次先显示预览；可在设置中调大附件读取上限，或换用支持图片的模型后重试。确认后仍可点击「应用」。`
                  : '原稿依赖的附件有内容未被读取，无法确认优化没有遗漏其中的约束。本次先显示预览；可检查附件后重试，确认后仍可点击「应用」。',
            })
            return
          }
          requestRef.current = null
          const applied = await writeText(optimized, { kind: 'apply' })
          if (!applied) {
            setStatus('idle')
            return
          }
          const record = addHistoryRecord({
            original: draftText,
            optimized,
            profession: payload.profession,
            professionName: payload.professionName,
            tone: payload.tone,
            mode: payload.mode,
            model: payload.model,
            promptVersion: payload.promptVersion,
            adoption: 'not-sent',
          })
          pushUndo(draftText, optimized, record?.id ?? null)
          appliedRef.current = { text: optimized, recordId: record?.id ?? null }
          setStatus('idle')
          const attachmentNote = unreadableItems.length > 0
            ? `；${unreadableItems.length} 个附件未读取`
            : truncatedItems.length > 0 ? `；${truncatedItems.length} 个附件已截断` : ''
          setNotice({
            kind: attachmentNote === '' ? 'done' : 'info',
            text: `已填入，可继续编辑${attachmentNote}`,
          })
        } catch (error) {
          if (requestRef.current !== request) return
          requestRef.current = null
          setStatus('idle')
          if (request.controller.signal.aborted) {
            const timedOut = error instanceof ApiError
              ? error.code === 'TIMEOUT'
              : true
            setNotice({
              kind: 'error',
              text: timedOut ? '优化超时，未替换，原稿已保留' : '优化已取消，原稿已保留',
            })
          } else if (error instanceof ApiError) {
            setNotice({ kind: 'error', text: error.message })
          } else {
            setNotice({ kind: 'error', text: '优化失败，未替换，原稿已保留' })
          }
        } finally {
          clearTimeout(timer)
        }
      }

      const applyPreview = () => {
        if (preview === null || applyingRef.current || requestRef.current !== null) return
        const target = preview.optimized
        const current = latest.current
        if (!isObject(current)) return
        const blockedNow = inputBlockedReason(current)
        if (blockedNow !== '') {
          setNotice({ kind: 'error', text: blockedNow })
          return
        }
        const previous = typeof current.draft === 'string' ? current.draft : ''
        if (previous === target) {
          setPreview(null)
          setNotice({ kind: 'info', text: '当前文字已经是该版本' })
          return
        }
        const warnings = []
        if (typeof preview.baseDraft === 'string' && previous !== preview.baseDraft) {
          warnings.push('当前输入框文字已变化')
        }
        if (occurrencesOf(current).length > 0) {
          warnings.push('当前草稿包含行内引用，应用会移除这些引用（附件保留）')
        }
        const finish = async () => {
          if (applyingRef.current) return
          const now = latest.current
          if (!isObject(now)) return
          const blocked = inputBlockedReason(now)
          if (blocked !== '') {
            setPreview(null)
            setNotice({ kind: 'error', text: blocked })
            return
          }
          if (typeof now.draft === 'string' && now.draft !== previous) {
            setPreview(null)
            setNotice({ kind: 'info', text: '输入框文字在确认期间已变化，未应用，请重新点击应用' })
            return
          }
          applyingRef.current = true
          setApplying(true)
          setPreview(null)
          try {
            const applied = await writeText(target, { kind: 'apply' })
            if (!applied) return
            const meta = isObject(preview.meta) ? preview.meta : {}
            const record = addHistoryRecord({
              original: previous,
              optimized: target,
              profession: typeof meta.profession === 'string' ? meta.profession : professionRef.current,
              professionName: typeof meta.professionName === 'string' ? meta.professionName : '',
              tone: typeof meta.tone === 'string' ? meta.tone : getSettings().tone,
              mode: typeof meta.mode === 'string' ? meta.mode : 'apply',
              model: typeof meta.model === 'string' ? meta.model : '',
              promptVersion: typeof meta.promptVersion === 'string' ? meta.promptVersion : '',
              adoption: 'not-sent',
            })
            pushUndo(previous, target, record?.id ?? null)
            appliedRef.current = { text: target, recordId: record?.id ?? null }
            setNotice({ kind: 'info', text: '已应用到输入框，可继续编辑' })
          } finally {
            applyingRef.current = false
            setApplying(false)
          }
        }
        if (warnings.length > 0) {
          setConfirm({
            title: '应用优化结果',
            description: `请确认：${warnings.join('；')}。`,
            current: previous,
            target,
            onConfirm: finish,
          })
        } else {
          finish()
        }
      }

      const restore = async (target, mode, recordId) => {
        const current = latest.current
        if (!isObject(current)) return false
        const previous = typeof current.draft === 'string' ? current.draft : ''
        if (previous === target) {
          setNotice({ kind: 'info', text: '当前文字已经是该版本' })
          return true
        }
        if (mode === 'history') {
          const applied = await writeText(target, { kind: 'history' })
          if (!applied) return false
          pushUndo(previous, target, null)
          appliedRef.current = null
          if (recordId) markPreviousAdoption(recordId)
          setNotice({ kind: 'info', text: '已回填；当前附件保持不变，旧附件不会加载' })
          return true
        }
        const applied = await writeText(target, { kind: 'undo' })
        if (!applied) return false
        if (recordId) markPreviousAdoption(recordId)
        appliedRef.current = null
        setNotice({ kind: 'info', text: '已恢复' })
        return true
      }

      const undo = async () => {
        const last = undoStackRef.current[undoStackRef.current.length - 1]
        if (last === undefined) return
        const current = isObject(latest.current) && typeof latest.current.draft === 'string'
          ? latest.current.draft
          : ''
        const finish = async () => {
          const restored = await restore(last.before, 'undo', last.recordId)
          if (!restored) return
          undoStackRef.current = undoStackRef.current.slice(0, -1)
          setUndoDepth(undoStackRef.current.length)
        }
        if (current === last.after) {
          await finish()
          return
        }
        setConfirm({
          title: '恢复原稿',
          description: '当前文字与刚优化的版本不同。请确认是否用更早的版本替换当前文字。',
          current,
          target: last.before,
          onConfirm: finish,
        })
      }

      const backfillFromHistory = (record, version) => {
        setMenu('none')
        const target = version === 'original' ? record.original : record.optimized
        const current = isObject(latest.current) && typeof latest.current.draft === 'string'
          ? latest.current.draft
          : ''
        const finish = async () => {
          await restore(target, 'history', record.adoption === 'not-sent' ? record.id : undefined)
        }
        if (current === target) {
          setNotice({ kind: 'info', text: '当前文字已经是该版本' })
          return
        }
        setConfirm({
          title: '回填历史版本',
          description: '回填会替换当前输入框文字，当前附件会保留，旧附件不会加载。',
          current,
          target,
          onConfirm: finish,
        })
      }

      const copyHistory = async (record, version) => {
        const ok = await copyText(version === 'original' ? record.original : record.optimized)
        setNotice({ kind: ok ? 'info' : 'error', text: ok ? '已复制到剪贴板' : '复制失败，请手动选择文本' })
        setMenu('none')
      }

      const imageOnlyDraft = draft.trim() === '' && attachments.length > 0
      const optimizeLabel = running ? '取消优化' : imageOnlyDraft ? '根据图片生成指令' : '优化'
      const title = running
        ? '正在优化，点击取消'
        : blockedReason !== '' ? blockedReason : imageOnlyDraft
          ? '根据图片生成指令 · 只改草稿，不发送'
          : '优化指令 · 只改草稿，不发送'
      const noticeNode = notice === null || notice.kind === 'done' ? null : h('div', {
        className: 'po-notice',
        'data-kind': notice.kind,
        role: notice.kind === 'error' ? 'alert' : 'status',
        'aria-live': notice.kind === 'error' ? 'assertive' : 'polite',
      }, notice.text, h('button', { type: 'button', onClick: () => setNotice(null) }, '关闭'))

      React.useEffect(() => {
        if (!notice || notice.kind === 'error') return
        const timer = setTimeout(() => setNotice(null), notice.kind === 'done' ? 1600 : 4000)
        return () => clearTimeout(timer)
      }, [notice])

      const choose = (id) => {
        setManualProfession({ sessionKey: typeof sessionId === 'string' ? sessionId : '', value: id })
        setProfessionQuery('')
        setMenu('none')
        triggerRef.current?.focus()
      }
      const navigateMenu = (event) => {
        const items = [...event.currentTarget.querySelectorAll('[role=menuitemradio]')]
        const at = items.indexOf(event.target)
        const next = { ArrowUp: at - 1, ArrowDown: at + 1, Home: 0, End: items.length - 1 }[event.key]
        if (typeof next !== 'number') return
        event.preventDefault()
        items[(next + items.length) % items.length]?.focus()
      }
      const allProfessionOptions = professionOptions(defaults, settings.promptOverrides)
      const professionQueryText = professionQuery.trim().toLowerCase()
      const professionMatches = professionQueryText === ''
        ? allProfessionOptions
        : allProfessionOptions.filter((item) => `${item.name} ${item.hint} ${item.group}`.toLowerCase().includes(professionQueryText))
      const focusableProfession = professionMatches.find((item) => item.id === profession)?.id ?? professionMatches[0]?.id
      const professionGroups = groupProfessions(professionMatches)
      const professionMenu = menu === 'profession'
        ? h('div', { className: 'po-popover po-popover-profession', role: 'menu', onKeyDown: navigateMenu, 'aria-label': '选择身份' },
          h('div', { className: 'po-popover-title' }, '选择身份'),
          h('input', {
            className: 'po-search',
            type: 'search',
            placeholder: '搜索身份（名称、关键词或分组）',
            'aria-label': '搜索身份',
            value: professionQuery,
            onChange: (event) => setProfessionQuery(event.target.value),
            onKeyDown: (event) => {
              if (event.key === 'Enter' && professionMatches.length > 0) {
                event.preventDefault()
                choose(professionMatches[0].id)
              }
            },
          }),
          ...professionGroups.map((group) => h('div', {
            key: group.name || '__ungrouped__',
            className: 'po-menu-group',
            role: 'group',
            'aria-label': group.name || '其他身份',
          },
          group.name ? h('div', { className: 'po-group-title' }, group.name) : null,
          ...group.items.map((item) => h('button', {
            key: item.id,
            className: 'po-menu-item',
            type: 'button',
            role: 'menuitemradio',
            'aria-checked': profession === item.id ? 'true' : 'false',
            tabIndex: focusableProfession === item.id ? 0 : -1, onClick: () => choose(item.id),
          }, h('span', { className: 'po-menu-item-main' },
            h('span', { className: 'po-menu-item-name' }, item.name),
            item.hint ? h('span', { className: 'po-menu-item-hint' }, item.hint) : null),
          profession === item.id ? h('span', { className: 'po-check' }, '✓') : null)))),
          professionMatches.length === 0
            ? h('div', { className: 'po-empty-search', role: 'status' }, '没有匹配的身份')
            : null)
        : null

      const historyMenu = menu === 'history'
        ? h('div', { className: 'po-popover', role: 'dialog', 'aria-label': '优化历史' },
          h('div', { className: 'po-row-between' },
            h('div', { className: 'po-popover-title', style: { margin: 0 } }, '优化历史'),
            h('button', { className: 'po-btn', type: 'button', onClick: () => setMenu('none') }, '关闭')),
          h('p', { className: 'po-hint' }, '按时间倒序；回填前会确认将替换的当前文字。'),
          h(HistoryPanel, {
            history,
            onBackfill: backfillFromHistory,
            onDelete: (record) => deleteHistoryRecord(record.id),
            onClear: () => clearHistoryRecords(),
            emptyText: '暂无历史。成功回填后会记录在这里。',
          }))
        : null

      const selectedProfessionName = professionName(displayProfession, defaults, settings.promptOverrides)
      return h('div', { className: 'po-root', ref: rootRef, onBlur: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setMenu('none') } },
        h('span', { className: 'po-sr', role: 'status', 'aria-live': 'polite' },
          running ? '正在优化，可点击取消' : notice?.kind === 'done' ? notice.text : lastMeta === null ? '' : `优化完成，模式 ${MODE_LABELS[lastMeta.mode] ?? '未识别'}`),
        h('button', {
          className: 'po-btn po-profession',
          type: 'button',
          ref: triggerRef,
          'aria-haspopup': 'menu',
          'aria-expanded': menu === 'profession' ? 'true' : 'false',
          'aria-label': `身份（${selectedProfessionName}）`,
          title: `选择身份 · ${selectedProfessionName}`,
          onClick: (event) => openMenu('profession', event),
        }, h('span', { className: 'po-btn-label' },
          '身份（', h('span', { style: { fontWeight: 800, WebkitTextStroke: '0.2px currentColor' } }, selectedProfessionName), '）'),
        h(ChevronIcon, { size: 11 })),
        h('button', {
          className: 'po-btn po-primary po-icon-only',
          type: 'button',
          'aria-disabled': !running && blockedReason !== '' ? 'true' : undefined,
          'aria-busy': running ? 'true' : undefined,
          'aria-label': optimizeLabel,
          title,
          onClick: () => {
            if (running) { cancel(); return }
            if (blockedReason !== '') { setNotice({ kind: 'error', text: blockedReason }); return }
            run()
          },
        }, running ? h(Spinner) : notice?.kind === 'done' ? svg(18, h('path', { d: 'm4 12 5 5L20 6', stroke: 'currentColor', strokeWidth: 2.5, strokeLinecap: 'round', strokeLinejoin: 'round' })) : h(OptimizeDraftIcon)),
        professionMenu, noticeNode,
        preview === null ? null : h(PreviewModal, {
          preview,
          onClose: () => { setPreview(null); closeTransient() },
          onApply: applyPreview,
          applying,
        }),
        confirm === null ? null : h(ConfirmModal, {
          confirm,
          onClose: () => setConfirm(null),
        }),
      )
    }

    function SettingsIcon() {
      return h('span', { style: { display: 'inline-flex', alignItems: 'center' } },
        h(SparkleIcon, { size: 18, filled: false }))
    }

    function SettingsPage(props) {
      const saved = useSettings()
      const defaults = useDefaults()
      const history = useHistory()
      const useWorkspaces = props === undefined ? undefined : props.useWorkspaces
      const workspaceItems = typeof useWorkspaces === 'function'
        ? useWorkspaces((state) => (Array.isArray(state?.items) ? state.items : []))
        : []
      const [general, setGeneral] = React.useState(() => ({
        profession: saved.profession,
        tone: saved.tone,
        model: saved.model,
        conversationBudget: saved.conversationBudget,
        attachmentsBudget: saved.attachmentsBudget,
        perAttachmentBudget: saved.perAttachmentBudget,
        historyEnabled: saved.historyEnabled,
        workspaceProfessions: saved.workspaceProfessions,
      }))
      const [overrides, setOverrides] = React.useState(() => saved.promptOverrides)
      const [tab, setTab] = React.useState('general')
      const [workspaceId, setWorkspaceId] = React.useState('')
      const [resourceTab, setResourceTab] = React.useState('industries')
      const [toneId, setToneId] = React.useState('direct')
      const [industryId, setIndustryId] = React.useState('general')
      const [models, setModels] = React.useState([])
      const [modelsNote, setModelsNote] = React.useState('')
      const [notice, setNotice] = React.useState('')
      const [savedFlash, setSavedFlash] = React.useState('')
      const [defaultsError, setDefaultsError] = React.useState('')
      const [loadingDefaults, setLoadingDefaults] = React.useState(defaults === null)
      const [lastMaterials, setLastMaterials] = React.useState(() => readLastMaterials())
      const [contextPreview, setContextPreview] = React.useState(null)
      const [contextLoading, setContextLoading] = React.useState(false)
      const [contextError, setContextError] = React.useState('')
      const [contextReload, setContextReload] = React.useState(0)
      const contextRequestKey = JSON.stringify({
        profession: saved.profession,
        tone: saved.tone,
        promptOverrides: saved.promptOverrides,
      })

      React.useEffect(() => { ensureStyles() }, [])

      React.useEffect(() => {
        let live = true
        setLoadingDefaults(defaults === null)
        ensureDefaults()
          .then(() => { if (live) { setLoadingDefaults(false); setDefaultsError('') } })
          .catch((error) => {
            if (!live) return
            setLoadingDefaults(false)
            setDefaultsError(error?.message ?? '默认提示词资源加载失败')
          })
        return () => { live = false }
      }, [])

      React.useEffect(() => {
        let live = true
        fetchJson(`${BASE}/models`)
          .then((data) => {
            if (!live) return
            setModels(isObject(data) && Array.isArray(data.models) ? data.models : [])
            setModelsNote(isObject(data) && typeof data.note === 'string' ? data.note : '')
          })
          .catch(() => {
            if (!live) return
            setModels([])
            setModelsNote('模型目录当前不可读；仍可选择跟随当前会话。')
          })
        return () => { live = false }
      }, [])

      React.useEffect(() => {
        if (tab !== 'context') return undefined
        let live = true
        setContextPreview(null)
        setContextError('')
        setContextLoading(true)
        fetchJson(`${BASE}/context`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            profession: saved.profession,
            tone: saved.tone,
            settings: { promptOverrides: saved.promptOverrides },
          }),
        })
          .then((data) => {
            if (!live) return
            setContextPreview(isObject(data) ? data : null)
            setContextLoading(false)
          })
          .catch((error) => {
            if (!live) return
            setContextLoading(false)
            setContextError(error?.message ?? '上下文预览加载失败')
          })
        return () => { live = false }
      }, [tab, contextRequestKey, contextReload])

      const effective = React.useMemo(
        () => mergePromptResources(defaults, overrides),
        [defaults, overrides],
      )
      const professionList = React.useMemo(
        () => professionOptions(defaults, overrides),
        [defaults, overrides],
      )
      const professionOptionNodes = React.useMemo(
        () => groupProfessions(professionList).flatMap((group) => group.name === ''
          ? group.items.map((item) => h('option', { key: item.id, value: item.id }, item.name))
          : [h('optgroup', { key: `group-${group.name}`, label: group.name },
            ...group.items.map((item) => h('option', { key: item.id, value: item.id }, item.name)))]),
        [professionList],
      )

      const updateGeneral = (patch) => {
        setSavedFlash('')
        setGeneral((current) => ({ ...current, ...patch }))
      }

      const updateWorkspaceProfession = (workspaceId, value) => {
        setSavedFlash('')
        setGeneral((current) => {
          const next = { ...(isObject(current.workspaceProfessions) ? current.workspaceProfessions : {}) }
          if (value === '') delete next[workspaceId]
          else next[workspaceId] = value
          return { ...current, workspaceProfessions: next }
        })
      }

      const saveGeneral = () => {
        saveSettings({
          ...getSettings(),
          ...general,
          conversationBudget: clampInt(general.conversationBudget, 0, 12_000, 3000),
          attachmentsBudget: clampInt(general.attachmentsBudget, 0, 30_000, 6000),
          perAttachmentBudget: clampInt(general.perAttachmentBudget, 0, 30_000, 6000),
          historyEnabled: general.historyEnabled === true,
        })
        setSavedFlash('常规设置已保存')
      }

      const resetGeneral = () => {
        const next = {
          profession: DEFAULT_SETTINGS.profession,
          tone: DEFAULT_SETTINGS.tone,
          model: null,
          conversationBudget: DEFAULT_SETTINGS.conversationBudget,
          attachmentsBudget: DEFAULT_SETTINGS.attachmentsBudget,
          perAttachmentBudget: DEFAULT_SETTINGS.perAttachmentBudget,
          historyEnabled: true,
          workspaceProfessions: {},
        }
        setGeneral(next)
        saveSettings({ ...getSettings(), ...next })
        setSavedFlash('已恢复常规默认值')
      }

      const savePrompts = () => {
        saveSettings({ ...getSettings(), promptOverrides: sanitizeOverrides(overrides) })
        setSavedFlash('提示词已保存，下一次优化生效')
      }

      const setRuleOverride = (key, value) => {
        setOverrides((previous) => {
          const next = { ...previous }
          if (isObject(defaults) && value === defaults[key]) delete next[key]
          else next[key] = value
          return sanitizeOverrides(next)
        })
        setSavedFlash('')
      }
      const resetRule = (key) => {
        setOverrides((previous) => {
          const next = { ...previous }
          delete next[key]
          return sanitizeOverrides(next)
        })
        setSavedFlash('已恢复默认，尚未保存')
      }
      const setToneOverride = (id, value) => {
        setOverrides((previous) => {
          const next = { ...previous }
          const tones = { ...(isObject(previous.tones) ? previous.tones : {}) }
          if (isObject(defaults) && isObject(defaults.tones) && value === defaults.tones[id]) delete tones[id]
          else tones[id] = value
          if (Object.keys(tones).length > 0) next.tones = tones
          else delete next.tones
          return sanitizeOverrides(next)
        })
        setSavedFlash('')
      }
      const resetTone = (id) => {
        setOverrides((previous) => {
          const next = { ...previous }
          const tones = { ...(isObject(previous.tones) ? previous.tones : {}) }
          delete tones[id]
          if (Object.keys(tones).length > 0) next.tones = tones
          else delete next.tones
          return sanitizeOverrides(next)
        })
        setSavedFlash('已恢复默认，尚未保存')
      }
      const setIndustryOverride = (id, field, value) => {
        setOverrides((previous) => {
          const next = { ...previous }
          const industries = { ...(isObject(previous.industries) ? previous.industries : {}) }
          const current = { ...(isObject(industries[id]) ? industries[id] : {}) }
          const base = Array.isArray(defaults?.industries)
            ? defaults.industries.find((item) => item.id === id)?.[field]
            : undefined
          if (isObject(defaults) && value === base) delete current[field]
          else current[field] = value
          if (Object.keys(current).length > 0) industries[id] = current
          else delete industries[id]
          if (Object.keys(industries).length > 0) next.industries = industries
          else delete next.industries
          return sanitizeOverrides(next)
        })
        setSavedFlash('')
      }
      const resetIndustry = (id) => {
        setOverrides((previous) => {
          const next = { ...previous }
          const industries = { ...(isObject(previous.industries) ? previous.industries : {}) }
          delete industries[id]
          if (Object.keys(industries).length > 0) next.industries = industries
          else delete next.industries
          return sanitizeOverrides(next)
        })
        setSavedFlash('已恢复默认，尚未保存')
      }

      const copyHistory = async (record, version) => {
        const ok = await copyText(version === 'original' ? record.original : record.optimized)
        setNotice(ok ? '已复制到剪贴板' : '复制失败，请手动选择文本')
      }

      const modelValue = general.model === null ? 'session' : JSON.stringify(general.model)
      const modelOptions = [
        { value: 'session', label: '跟随当前会话（宿主默认路由）' },
        ...models.map((item) => ({
          value: JSON.stringify({ provider: item.provider, model: item.model }),
          label: `${item.name || item.model} · ${item.provider}/${item.model}`,
        })),
      ]
      if (
        general.model !== null
        && !modelOptions.some((item) => item.value === modelValue)
      ) {
        modelOptions.push({
          value: modelValue,
          label: `${general.model.model} · ${general.model.provider}/${general.model.model}（当前已保存，目录未返回）`,
        })
      }

      const selectedWorkspace = workspaceItems.find((workspace) => workspace.workspaceId === workspaceId)
        ?? workspaceItems[0]
      const activeWorkspaceId = selectedWorkspace?.workspaceId ?? ''
      const generalTab = h(React.Fragment, null,
        h('div', { className: 'po-card' },
          h('div', { className: 'po-row-between' },
            h('h3', null, '默认设置'),
            h('span', { className: 'po-help' }, savedFlash === '' ? '' : savedFlash)),
          h('p', { className: 'po-help' }, '输入栏手选的身份优先；工作区默认身份优先于这里的全局默认身份。'),
          h('div', { className: 'po-field' },
            h('label', { htmlFor: 'po-general-profession' }, '默认身份'),
            h('select', {
              id: 'po-general-profession',
              className: 'po-select',
              value: general.profession,
              onChange: (event) => updateGeneral({ profession: event.target.value }),
            },
            h('option', { value: 'auto' }, `${PROFESSIONS.auto.name}（${PROFESSIONS.auto.hint}）`),
            ...professionOptionNodes),
            h('span', { className: 'po-help' }, '自动只按原稿交付物判断；无法判定或多身份无主次时用通用。工作区可单独设置默认身份。'),
          ),
          h('div', { className: 'po-field' },
            h('label', { htmlFor: 'po-general-tone' }, '默认口吻'),
            h('select', {
              id: 'po-general-tone',
              className: 'po-select',
              value: general.tone,
              onChange: (event) => updateGeneral({ tone: event.target.value }),
            }, ...TONE_IDS.map((id) => h('option', { key: id, value: id }, TONES[id].name))),
            h('span', { className: 'po-help' }, TONES[general.tone].hint + ' 专家页为身份配的口吻优先于这里的默认口吻。'),
          ),
          h('div', { className: 'po-field' },
            h('h3', null, '工作区默认身份'),
            h('span', { className: 'po-help' }, '先选择工作区，再指定它的默认身份；未设置时跟随上面的全局默认身份。'),
            workspaceItems.length === 0
              ? h('span', { className: 'po-help' }, '未读取到工作区。')
              : h(React.Fragment, null,
                h('label', { htmlFor: 'po-workspace-select' }, '工作区'),
                h('select', {
                  id: 'po-workspace-select',
                  className: 'po-select',
                  value: activeWorkspaceId,
                  onChange: (event) => setWorkspaceId(event.target.value),
                }, ...workspaceItems.map((workspace) => h('option', {
                  key: workspace.workspaceId,
                  value: workspace.workspaceId,
                }, workspace.title || '未命名工作区'))),
                h('label', { htmlFor: 'po-workspace-profession' }, '默认身份'),
                h('select', {
                  id: 'po-workspace-profession',
                  className: 'po-select',
                  value: general.workspaceProfessions?.[activeWorkspaceId] ?? '',
                  onChange: (event) => updateWorkspaceProfession(activeWorkspaceId, event.target.value),
                },
                h('option', { value: '' }, `跟随全局默认（${professionName(general.profession, defaults, overrides)}）`),
                h('option', { value: 'auto' }, `${PROFESSIONS.auto.name}（${PROFESSIONS.auto.hint}）`),
                ...professionOptionNodes),
              ),
          ),
          h('div', { className: 'po-field' },
            h('label', { htmlFor: 'po-general-model' }, '默认模型'),
            h('select', {
              id: 'po-general-model',
              className: 'po-select',
              value: modelValue,
              onChange: (event) => {
                const value = event.target.value
                if (value === 'session') { updateGeneral({ model: null }); return }
                try {
                  const parsed = JSON.parse(value)
                  if (isObject(parsed) && typeof parsed.provider === 'string' && typeof parsed.model === 'string') {
                    updateGeneral({ model: { provider: parsed.provider, model: parsed.model } })
                  }
                } catch {
                  // Ignore malformed options.
                }
              },
            }, ...modelOptions.map((item) => h('option', { key: item.value, value: item.value }, item.label))),
            modelsNote === '' ? null : h('span', { className: 'po-help' }, modelsNote),
            h('span', { className: 'po-help' }, '只列出当前已配置且获准的路由；没有路由时仍可跟随会话。'),
          ),
          h('div', { className: 'po-row', style: { alignItems: 'flex-start' } },
            h('div', { className: 'po-field', style: { flex: '1 1 200px' } },
              h('label', { htmlFor: 'po-general-conversation' }, '对话总预算（tokens）'),
              h('input', {
                id: 'po-general-conversation', className: 'po-input', type: 'number',
                min: 0, max: 12000, step: 500, value: general.conversationBudget,
                onChange: (event) => updateGeneral({ conversationBudget: Number(event.target.value) }),
              }),
              h('span', { className: 'po-help' }, '默认 3000；先裁旧对话，保留较新消息。'),
            ),
            h('div', { className: 'po-field', style: { flex: '1 1 200px' } },
              h('label', { htmlFor: 'po-general-attachments' }, '附件总预算（tokens）'),
              h('input', {
                id: 'po-general-attachments', className: 'po-input', type: 'number',
                min: 0, max: 30000, step: 500, value: general.attachmentsBudget,
                onChange: (event) => updateGeneral({ attachmentsBudget: Number(event.target.value) }),
              }),
              h('span', { className: 'po-help' }, '默认 6000，是本次所有附件共用的 tokens 上限；6000 tokens 约等于 12000 字符文本。'),
            ),
          ),
          h('div', { className: 'po-row' },
            h('div', { className: 'po-field', style: { flex: '1 1 200px' } },
              h('label', { htmlFor: 'po-general-per-attachment' }, '每个附件最多读取（tokens）'),
              h('input', {
                id: 'po-general-per-attachment', className: 'po-input', type: 'number',
                min: 0, max: 30000, step: 500, value: general.perAttachmentBudget,
                onChange: (event) => updateGeneral({ perAttachmentBudget: Number(event.target.value) }),
              }),
              h('span', { className: 'po-help' }, '默认 6000；每份附件最多使用这么多 tokens，仍受总预算均分限制。文本按约 2 字符/token 估算（6000 tokens 约 12000 字符），图片按尺寸估算并自动缩小。'),
            ),
          ),
          h('details', {
            className: 'po-details',
            onToggle: (event) => { if (event.currentTarget.open) setLastMaterials(readLastMaterials()) },
          },
          h('summary', null, '上次附件读取情况'),
          lastMaterials === null
            ? h('p', { className: 'po-help' }, '还没有优化记录。点击优化后，这里会显示当时读取、截断或跳过的附件。')
            : h('div', { className: 'po-help' },
              h('p', null, `对话 ${lastMaterials.conversation?.turns ?? 0} 轮；附件 ${lastMaterials.attachments?.read ?? 0}/${lastMaterials.attachments?.total ?? 0} 个可读${(lastMaterials.attachments?.skipped ?? 0) > 0 ? `，跳过 ${lastMaterials.attachments.skipped} 个` : ''}。`),
              ...(lastMaterials.attachments?.items?.length
                ? lastMaterials.attachments.items.map((item) => h('div', { key: `last-att-${item.index}`, className: 'po-record-item' },
                  `${item.name}：${item.status === 'skipped' ? '未读取' : item.status === 'truncated' ? '已截断' : '已读取'}${item.reason ? `，${item.reason}` : ''}${item.status !== 'skipped' && item.chars ? `，约 ${item.chars} 字符` : ''}`))
                : [h('div', { key: 'last-att-empty' }, '本次优化没有附件。')])),
          ),
          h('label', { className: 'po-check-row', htmlFor: 'po-general-history' },
            h('input', {
              id: 'po-general-history', type: 'checkbox', checked: general.historyEnabled === true,
              onChange: (event) => updateGeneral({ historyEnabled: event.target.checked }),
            }),
            h('span', null,
              h('span', { className: 'po-field-label' }, '记录历史'),
              h('span', { className: 'po-help', style: { display: 'block' } }, '保留最近 30 条。正文可能含敏感信息，关闭后不再新增。')),
          ),
          h('div', { className: 'po-row' },
            h('button', { className: 'po-btn-primary', type: 'button', onClick: saveGeneral }, '保存设置'),
            h('button', { className: 'po-btn-secondary', type: 'button', onClick: resetGeneral }, '恢复常规默认值'),
          ),
        ),
      )

      const promptTab = defaults === null
        ? h('div', { className: 'po-card' },
          h('h3', null, '提示词资源'),
          defaultsError !== ''
            ? h('p', { role: 'alert' }, defaultsError)
            : h('p', null, loadingDefaults ? '正在读取默认提示词…' : '默认提示词尚未加载'),
          defaultsError !== '' ? h('button', {
            className: 'po-btn-secondary', type: 'button',
            onClick: () => {
              setDefaultsError('')
              setLoadingDefaults(true)
              ensureDefaults()
                .then(() => setLoadingDefaults(false))
                .catch((error) => { setLoadingDefaults(false); setDefaultsError(error?.message ?? '加载失败') })
            },
          }, '重试') : null)
        : h(React.Fragment, null,
          h('div', { className: 'po-card' },
            h('div', { className: 'po-row-between' },
              h('div', null,
                h('h3', null, '提示词资源'),
                h('p', { className: 'po-help' }, `默认版本 ${effective.version}。修改只保存在本机，下一次优化生效。`)),
              h('span', { className: 'po-help', role: 'status' }, savedFlash || (JSON.stringify(overrides) !== JSON.stringify(saved.promptOverrides) ? '有未保存的修改' : ''))),
            h('div', { className: 'po-tabs', role: 'tablist', 'aria-label': '提示词资源类型' },
              ...[['industries', '身份提示词'], ['tones', '口吻'], ['rules', '基础规则']].map(([id, label]) => h('button', {
                key: id, className: 'po-tab', type: 'button', role: 'tab',
                'aria-selected': resourceTab === id ? 'true' : 'false',
                onClick: () => setResourceTab(id),
              }, label))),
            resourceTab === 'rules' ? h('div', null,
              ...[
                ['template', '系统模板'],
                ['imageRules', '图片反推规则'],
                ['evidenceRules', '证据规则'],
                ['structureRules', '结构规则'],
              ].map(([key, label]) => h('div', { className: 'po-field', key }, 
                h('div', { className: 'po-inline-actions' },
                  h('label', { className: 'po-field-label', htmlFor: `po-prompt-${key}` }, label),
                  overrides[key] !== undefined ? h('button', {
                    className: 'po-btn', type: 'button', onClick: () => resetRule(key),
                  }, '恢复默认') : null),
                h('textarea', {
                  id: `po-prompt-${key}`, className: 'po-textarea', value: effective[key],
                  onChange: (event) => setRuleOverride(key, event.target.value),
                }),
                h('span', { className: 'po-help' }, '用户文字不会插值进系统模板；模板只放受信任规则。'),
              ))) : null,
            resourceTab === 'tones' ? h('div', { className: 'po-field' },
              h('label', { htmlFor: 'po-prompt-tone' }, '选择口吻'),
              h('select', {
                id: 'po-prompt-tone', className: 'po-select', value: toneId,
                onChange: (event) => setToneId(event.target.value),
              }, ...TONE_IDS.map((id) => h('option', { key: id, value: id }, TONES[id].name))),
              h('div', { className: 'po-inline-actions' },
                h('span', { className: 'po-help' }, TONES[toneId].hint),
                overrides.tones?.[toneId] !== undefined ? h('button', {
                  className: 'po-btn', type: 'button', onClick: () => resetTone(toneId),
                }, '恢复此口吻默认') : null),
              h('textarea', {
                className: 'po-textarea', 'aria-label': `${toneId} 口吻提示词`,
                value: effective.tones[toneId] ?? '',
                onChange: (event) => setToneOverride(toneId, event.target.value),
              })) : null,
            resourceTab === 'industries' ? h('div', null,
              h('div', { className: 'po-field' },
                h('label', { htmlFor: 'po-prompt-industry' }, '选择身份'),
                h('select', {
                  id: 'po-prompt-industry', className: 'po-select', value: industryId,
                  onChange: (event) => setIndustryId(event.target.value),
                }, ...professionOptionNodes),
                h('span', { className: 'po-help' },
                  overrides.industries?.[industryId] !== undefined
                    ? '身份只用于分析视角；当前身份使用本机自定义提示词，默认版本更新不会覆盖它。'
                    : '身份只用于分析视角；只有原稿明确指定的下游角色才写入正文。'),
              ),
              h('div', { className: 'po-field' },
                h('div', { className: 'po-inline-actions' },
                  h('label', { className: 'po-field-label', htmlFor: 'po-prompt-industry-name' }, '显示名称'),
                  overrides.industries?.[industryId] !== undefined ? h('button', {
                    className: 'po-btn', type: 'button', onClick: () => resetIndustry(industryId),
                  }, '恢复此身份默认') : null),
                h('input', {
                  id: 'po-prompt-industry-name', className: 'po-input',
                  value: professionName(industryId, defaults, overrides),
                  onChange: (event) => setIndustryOverride(industryId, 'name', event.target.value),
                }),
              ),
              h('div', { className: 'po-field' },
                h('label', { className: 'po-field-label', htmlFor: 'po-prompt-industry-tone' }, '口吻'),
                h('select', {
                  id: 'po-prompt-industry-tone', className: 'po-select',
                  value: effective.industries.find((item) => item.id === industryId)?.tone ?? '',
                  onChange: (event) => setIndustryOverride(industryId, 'tone', event.target.value),
                },
                h('option', { value: '' }, `跟随默认口吻（${TONES[saved.tone]?.name ?? saved.tone}）`),
                ...TONE_IDS.map((id) => h('option', { key: id, value: id }, TONES[id].name))),
                h('span', { className: 'po-help' }, '选中这个身份优化时使用配对的口吻；不设置时跟随常规默认口吻。'),
              ),
              h('div', { className: 'po-field' },
                h('label', { className: 'po-field-label', htmlFor: 'po-prompt-industry-prompt' }, '专家提示词'),
                h('textarea', {
                  id: 'po-prompt-industry-prompt', className: 'po-textarea',
                  value: effective.industries.find((item) => item.id === industryId)?.prompt ?? '',
                  onChange: (event) => setIndustryOverride(industryId, 'prompt', event.target.value),
                }),
              )) : null,
            h('div', { className: 'po-row' },
              h('button', { className: 'po-btn-primary', type: 'button', onClick: savePrompts }, '保存提示词'),
              h('button', {
                className: 'po-btn-secondary', type: 'button',
                onClick: () => {
                  setOverrides(sanitizeOverrides(getSettings().promptOverrides))
                  setSavedFlash('已撤销未保存的提示词修改')
                },
              }, '放弃修改'),
              h('button', {
                className: 'po-btn-secondary', type: 'button',
                onClick: () => {
                  setOverrides({})
                  setSavedFlash('已恢复全部提示词默认值，尚未保存')
                },
              }, '全部恢复默认'),
              h('span', { className: 'po-help' }, '恢复默认后仍需保存。'),
            ),
          ),
        )

      const historyTab = h('div', { className: 'po-card' },
        h('div', { className: 'po-row-between' },
          h('div', null,
            h('h3', null, '本机历史'),
            h('p', { className: 'po-help', style: { maxWidth: 620 } },
              '最近 30 条，按时间倒序。可复制原稿或优化稿，不保存附件。')),
          general.historyEnabled ? null : h('span', { className: 'po-badge' }, '记录已关闭，不再新增')),
        notice === '' ? null : h('p', { className: 'po-help', role: 'status' }, notice),
        h(HistoryPanel, {
          history,
          onCopy: copyHistory,
          onDelete: (record) => {
            deleteHistoryRecord(record.id)
            setNotice('已删除一条记录')
          },
          onClear: () => {
            clearHistoryRecords()
            setNotice('已清空历史')
          },
          emptyText: '暂无历史。成功回填后会记录在这里。',
        }),
      )

      const contextTab = h('div', { className: 'po-card' },
        h('div', { className: 'po-row-between' },
          h('div', null,
            h('h3', null, '完整上下文'),
            h('p', { className: 'po-help' },
              '展示按当前已保存设置组装的消息。运行时数据用占位符原样显示，不替换、不截断、不省略；仅做展示，不调用模型，也不改变优化与发送。')),
          contextPreview === null ? null : h('span', { className: 'po-badge' }, `版本 ${contextPreview.promptVersion ?? ''}`)),
        contextError !== ''
          ? h('div', { className: 'po-field' },
            h('p', { role: 'alert' }, contextError),
            h('button', {
              className: 'po-btn-secondary', type: 'button',
              onClick: () => setContextReload((value) => value + 1),
            }, '重试'))
          : contextLoading || contextPreview === null
            ? h('p', { className: 'po-help', role: 'status' }, contextLoading ? '正在读取上下文…' : '暂无上下文预览')
            : h(React.Fragment, null,
              contextPreview.toneAuto
                ? h('p', { className: 'po-help' },
                  `当前默认身份：自动（运行时按原稿判定）；口吻：按自动选中的身份配对口吻，未配对时使用默认口吻 ${TONES[contextPreview.tone]?.name ?? contextPreview.tone ?? ''}。`)
                : h('p', { className: 'po-help' },
                  `当前默认身份：${contextPreview.professionName ?? contextPreview.profession ?? ''}${contextPreview.auto ? '（自动，运行时按原稿判定）' : ''}；口吻：${TONES[contextPreview.tone]?.name ?? contextPreview.tone ?? ''}（${contextPreview.tone ?? ''}）。`),
              contextPreview.auto
                ? h('p', { className: 'po-help' }, '自动身份的身份提示词在系统消息中以 {{identity_prompt}} 占位符原样显示。')
                : null,
              contextPreview.toneAuto
                ? h('p', { className: 'po-help' }, '自动身份配对的口吻在系统消息中以 {{tone_prompt}} 占位符原样显示；未配对时使用默认口吻。')
                : null,
              h('div', { className: 'po-context-section' },
                h('span', { className: 'po-field-label' }, '系统消息'),
                h('pre', { className: 'po-context-pre' }, contextPreview.system ?? '')),
              h('div', { className: 'po-context-section' },
                h('span', { className: 'po-field-label' }, '图片反推规则（存在可读图片时追加到系统消息）'),
                h('pre', { className: 'po-context-pre' }, contextPreview.imageRule ?? '')),
              h('div', { className: 'po-context-section' },
                h('span', { className: 'po-field-label' }, '受保护结构附加规则（原稿包含行内引用、引文或命令时追加到系统消息末尾）'),
                h('pre', { className: 'po-context-pre' }, contextPreview.protectedClause ?? '')),
              h('div', { className: 'po-context-section' },
                h('span', { className: 'po-field-label' }, '用户消息'),
                h('pre', { className: 'po-context-pre' }, contextPreview.userTemplate ?? '')),
              h('div', { className: 'po-context-section' },
                h('span', { className: 'po-field-label' }, '图片附件（模型支持图片输入时作为独立图片块随用户消息发送）'),
                h('pre', { className: 'po-context-pre' }, contextPreview.imageBlocksPlaceholder ?? '')),
              h('p', { className: 'po-help' }, '以上占位符保持原样；实际优化时才填入会话、附件、行内引用、原稿与图片块。')),
      )

      const activeTab = tab === 'general'
        ? generalTab
        : tab === 'prompt'
          ? promptTab
          : tab === 'history'
            ? historyTab
            : contextTab
      return h('div', { className: 'po-settings' },
        h('div', null,
          h('h2', null, h(SparkleIcon, { size: 20 }), '指令优化'),
          h('p', { style: { marginTop: 4 } }, '只优化草稿，不会自动发送。'),
        ),
        h('div', { className: 'po-tabs', role: 'tablist', 'aria-label': '指令优化设置' },
          ...[['general', '常规'], ['prompt', '提示词与身份'], ['history', '历史'], ['context', '上下文预览']].map(([id, label]) => h('button', {
            key: id, className: 'po-tab', type: 'button', role: 'tab',
            'aria-selected': tab === id ? 'true' : 'false',
            onClick: () => { setTab(id); setNotice(''); setSavedFlash('') },
          }, label))),
        activeTab,
      )
    }

    return {
      inject: ['slots', 'conversation'],

      apply(ctx) {
        activeClientContext = ctx
        ensureStyles()
        ctx.slots.inject(SLOT, () => ctx.slots.register(
          { name: SLOT, id: 'prompt-optimizer', order: ORDER },
          OptimizeControl,
        ))
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'prompt-optimizer',
          order: 17,
          label: () => '指令优化',
        }, SettingsPage))
        ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
          name: 'settings.section.icon',
          id: 'prompt-optimizer',
        }, SettingsIcon))
      },
    }
  },
})
