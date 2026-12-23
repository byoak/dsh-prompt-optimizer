import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import test from 'node:test'
import { strToU8, zipSync } from 'fflate'
import { apply, __test } from '../index.js'

function makeResponse() {
  const res = new EventEmitter()
  res.statusCode = 0
  res.headers = {}
  res.body = ''
  res.writableEnded = false
  res.setHeader = (key, value) => { res.headers[key.toLowerCase()] = String(value) }
  res.end = (chunk) => {
    if (chunk !== undefined) res.body += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk)
    res.writableEnded = true
    res.emit('close')
  }
  return res
}

function makeRequest(body, method = 'POST') {
  const req = method === 'POST'
    ? Readable.from([Buffer.from(JSON.stringify(body), 'utf8')])
    : new Readable({ read() {} })
  req.method = method
  req.headers = method === 'POST' ? { 'content-type': 'application/json' } : {}
  return req
}

function makeContext(options = {}) {
  const routes = new Map()
  const calls = { prepare: [], stream: [], saveImage: [] }
  const savedImages = []
  const session = options.session ?? {
    seq: 6,
    snapshotEvents() {
      return [
        { type: 'turn/start' },
        {
          type: 'user/message',
          data: { source: { kind: 'user' }, content: [{ type: 'text', text: '之前的问题' }] },
        },
        {
          type: 'assistant/message',
          data: { message: { content: [{ type: 'text', text: '之前的回答' }] } },
        },
      ]
    },
  }
  const ctx = {
    effect(fn) { fn() },
    webServer: {
      register({ path, handler }) {
        routes.set(path, handler)
        return () => routes.delete(path)
      },
    },
    connection: { requestRejection: () => undefined },
    sessions: { get: (id) => (id === 'session-1' ? session : undefined) },
    llm: {
      listModels: async () => options.models ?? [],
      prepareCall: async (config, signal) => {
        calls.prepare.push({ config, signal })
        return {
          config,
          contextWindow: options.contextWindow ?? 16_000,
          ...(options.inputModalities === undefined ? {} : { inputModalities: options.inputModalities }),
          stream: (streamOptions) => {
            calls.stream.push(streamOptions)
            return options.stream(streamOptions)
          },
        }
      },
    },
    agentDefaultModel: {
      currentSelection: () => options.selection === undefined
        ? { provider: 'mock', model: 'mock-1' }
        : options.selection,
    },
    attachments: {
      saveImage: async (input) => {
        calls.saveImage.push(input)
        const ref = {
          attachmentId: `sha256:${String(savedImages.length + 1).padStart(64, '0')}`,
          mediaType: input.mediaType,
          bytes: input.data.length,
          width: options.imageWidth ?? 640,
          height: options.imageHeight ?? 360,
          name: input.name,
        }
        savedImages.push(ref)
        return ref
      },
    },
  }
  apply(ctx)
  return { ctx, routes, calls }
}

async function callOptimize(routes, body) {
  const handler = routes.get('/prompt-optimizer/optimize')
  return callRoute(handler, body)
}

async function callContext(routes, body) {
  const handler = routes.get('/prompt-optimizer/context')
  return callRoute(handler, body)
}

async function callRoute(handler, body) {
  const req = makeRequest(body)
  const res = makeResponse()
  await handler(req, res)
  return { status: res.statusCode, body: JSON.parse(res.body) }
}

async function* streamOf(text, finish = { kind: 'stop' }) {
  yield { type: 'text-delta', text }
  yield { type: 'finish', reason: finish }
}

const baseBody = (overrides = {}) => ({
  requestId: 'req-1',
  sessionId: 'session-1',
  draft: '把悬浮框改成正圆，别改面板',
  attachmentCount: 2,
  profession: 'auto',
  tone: 'direct',
  protectedStructure: false,
  settings: {
    model: null,
    conversationBudget: 3000,
    attachmentsBudget: 6000,
    perAttachmentBudget: 6000,
    historyEnabled: true,
    promptOverrides: {},
  },
  ...overrides,
})

function minimalDocx(text) {
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p></w:body></w:document>`
  return Buffer.from(zipSync({
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`),
    'word/document.xml': strToU8(xml),
  }))
}

test('bundled resources validate', async () => {
  const { readFile } = await import('node:fs/promises')
  const raw = JSON.parse(await readFile(new URL('../assets/prompts.json', import.meta.url), 'utf8'))
  const resources = __test.validateResources(raw)
  assert.equal(resources.version, '2026.12.23-11')
  assert.equal(resources.industries.length, 11)
  assert.deepEqual(Object.keys(resources.tones), ['direct', 'emphasis', 'emotion', 'pua'])
  assert.match(resources.tones.emphasis, /重点强调/)
  assert.match(resources.tones.emotion, /xQc 情绪施压/)
  assert.match(resources.tones.pua, /xQc PUA/)
  assert.match(resources.template, /所选口吻必须实际体现在最终指令正文/)
  const backend = resources.industries.find((item) => item.id === 'backend')
  assert.equal(backend?.name, '后端开发')
  assert.equal(backend?.group, '开发组')
  assert.match(backend?.hint ?? '', /接口/)
  const qa = resources.industries.find((item) => item.id === 'qa')
  assert.equal(qa?.group, '质量与运维组')
  const ui = resources.industries.find((item) => item.id === 'ui')
  assert.equal(ui?.group, '设计组')
  assert.deepEqual(
    resources.industries.map((item) => item.id),
    ['general', 'backend', 'frontend', 'architect', 'qa', 'ops', 'product', 'ui', 'data', 'media', 'writer'],
  )
  assert.match(resources.template, /「图片①」/)
  assert.match(resources.template, /所选身份/)
  assert.match(resources.imageRules, /图片反推规则/)
  assert.match(resources.imageRules, /图片①/)
  assert.match(resources.template, /意图确认规则/)
  assert.match(resources.template, /【待用户确认】：/)
  assert.match(resources.imageRules, /【待用户确认】：/)
})

test('routes register defaults, models and optimize', async () => {
  const { routes } = makeContext()
  assert.deepEqual([...routes.keys()].sort(), [
    '/prompt-optimizer/context',
    '/prompt-optimizer/defaults',
    '/prompt-optimizer/models',
    '/prompt-optimizer/optimize',
  ])
})

test('optimize uses one expert, one call, reads history and marks attachments skipped', async () => {
  const { routes, calls } = makeContext({ stream: () => streamOf('What：把悬浮框改成正圆。') })
  const { status, body } = await callOptimize(routes, baseBody())
  assert.equal(status, 200)
  assert.equal(body.profession, 'frontend')
  assert.equal(body.optimizedPrompt, 'What：把悬浮框改成正圆。')
  assert.equal(body.mode, 'structured')
  assert.equal(body.same, false)
  assert.equal(body.materials.conversation.turns, 1)
  assert.equal(body.materials.conversation.messages, 2)
  assert.equal(body.materials.attachments.total, 2)
  assert.equal(body.materials.attachments.skipped, 2)
  assert.equal(calls.prepare.length, 1)
  assert.equal(calls.stream.length, 1)
  assert.equal(calls.stream[0].purpose, 'prompt-optimizer')
  assert.equal(calls.stream[0].sessionId, 'session-1')
  const system = calls.stream[0].system
  assert.match(system, /前端/)
  assert.match(system, /证据/)
  const user = JSON.parse(calls.stream[0].messages[0].content[0].text)
  assert.equal(user.original_input, '把悬浮框改成正圆，别改面板')
  assert.equal(user.conversation[0].content, '之前的问题')
  assert.equal(user.conversation[1].content, '之前的回答')
  assert.equal(user.attachments.length, 2)
  assert.equal(user.attachments[0].status, 'skipped')
})

test('same output is returned as same without a second call', async () => {
  const draft = '只改标题'
  const { routes, calls } = makeContext({ stream: () => streamOf(draft) })
  const { status, body } = await callOptimize(routes, baseBody({ draft }))
  assert.equal(status, 200)
  assert.equal(body.same, true)
  assert.equal(calls.stream.length, 1)
})

test('prompt overrides change the system message and version', async () => {
  const { routes, calls } = makeContext({ stream: () => streamOf('一句话结果。') })
  const { status, body } = await callOptimize(routes, baseBody({
    settings: {
      model: null,
      conversationBudget: 3000,
      attachmentsBudget: 6000,
      perAttachmentBudget: 6000,
      historyEnabled: true,
      promptOverrides: {
        template: '自定义系统模板',
        industries: { frontend: { prompt: '自定义前端专家' } },
      },
    },
  }))
  assert.equal(status, 200)
  assert.match(calls.stream[0].system, /^自定义系统模板/)
  assert.match(calls.stream[0].system, /自定义前端专家/)
  assert.match(body.promptVersion, /^[a-f0-9]{16}$/)
})

test('code fence output is rejected', async () => {
  const { routes } = makeContext({ stream: () => streamOf('```\nhello\n```') })
  const { status, body } = await callOptimize(routes, baseBody())
  assert.equal(status, 502)
  assert.equal(body.code, 'INVALID_OUTPUT')
})

test('a protected placeholder must survive exactly once and in order', async () => {
  const ok = makeContext({ stream: () => streamOf('请保留 ⟦REF1⟧ 后继续。') })
  const first = await callOptimize(ok.routes, baseBody({
    protectedStructure: true,
    inlineRefs: [{ order: 1, type: 'reference', placeholder: '⟦REF1⟧' }],
  }))
  assert.equal(first.status, 200)

  const bad = makeContext({ stream: () => streamOf('请保留后继续。') })
  const second = await callOptimize(bad.routes, baseBody({
    protectedStructure: true,
    inlineRefs: [{ order: 1, type: 'reference', placeholder: '⟦REF1⟧' }],
  }))
  assert.equal(second.status, 502)
  assert.equal(second.body.code, 'INVALID_OUTPUT')
})

test('a user-confirmation note is allowed in rewritten output', () => {
  assert.doesNotThrow(() => {
    __test.validateOutput('把按钮改成蓝色。\n\n【待用户确认】：你希望在浅色和深色主题下都保持同样的蓝色吗？', '把按钮改成蓝色', [])
  })
})

test('no route and unavailable override are explicit failures', async () => {
  const noRoute = makeContext({ selection: null, stream: () => streamOf('x') })
  const first = await callOptimize(noRoute.routes, baseBody())
  assert.equal(first.status, 409)
  assert.equal(first.body.code, 'NO_MODEL')

  const badModel = makeContext({ models: [], stream: () => streamOf('x') })
  const second = await callOptimize(badModel.routes, baseBody({
    settings: {
      model: { provider: 'missing', model: 'nope' },
      conversationBudget: 3000,
      attachmentsBudget: 6000,
      perAttachmentBudget: 6000,
      historyEnabled: true,
      promptOverrides: {},
    },
  }))
  assert.equal(second.status, 409)
  assert.equal(second.body.code, 'MODEL_NOT_AVAILABLE')
})

test('defaults route returns prompt resources', async () => {
  const { routes } = makeContext()
  const handler = routes.get('/prompt-optimizer/defaults')
  const req = makeRequest(undefined, 'GET')
  const res = makeResponse()
  await handler(req, res)
  assert.equal(res.statusCode, 200)
  const body = JSON.parse(res.body)
  assert.equal(body.version, '2026.12.23-11')
  assert.equal(body.industries.length, 11)
  assert.equal(body.industries.find((item) => item.id === 'ui')?.group, '设计组')
  assert.equal(body.industries.find((item) => item.id === 'product')?.group, '产品组')
})

test('context preview keeps runtime placeholders complete and never calls a model', async () => {
  const { routes, calls } = makeContext()
  const { status, body } = await callContext(routes, {
    profession: 'auto',
    tone: 'direct',
    settings: {
      promptOverrides: {
        template: '自定义系统模板，保留 {{原样占位符}}',
      },
    },
  })
  assert.equal(status, 200)
  assert.equal(body.auto, true)
  assert.equal(body.profession, 'auto')
  assert.match(body.system, /^自定义系统模板，保留 \{\{原样占位符\}\}/)
  assert.match(body.system, /证据与事实规则/)
  assert.match(body.system, /口吻：默认/)
  assert.ok(body.system.includes('{{identity_prompt}}'))
  assert.match(body.imageRule, /图片反推规则/)
  assert.match(body.protectedClause, /占位标识/)
  assert.ok(body.userTemplate.includes('"conversation": "{{conversation}}"'))
  assert.ok(body.userTemplate.includes('"inlineRefs": "{{inlineRefs}}"'))
  assert.ok(body.userTemplate.includes('"original_input": "{{original_input}}"'))
  assert.equal(body.imageBlocksPlaceholder, '{{image_blocks}}')
  assert.equal(calls.prepare.length, 0)
  assert.equal(calls.stream.length, 0)

  const concrete = await callContext(routes, {
    profession: 'frontend',
    tone: 'emphasis',
    settings: { promptOverrides: {} },
  })
  assert.equal(concrete.status, 200)
  assert.equal(concrete.body.auto, false)
  assert.equal(concrete.body.professionName, '前端开发')
  assert.equal(concrete.body.tone, 'emphasis')
  assert.match(concrete.body.system, /前端开发：改写时补齐组件拆分/)
  assert.match(concrete.body.system, /重点强调/)
  assert.equal(concrete.body.system.includes('{{identity_prompt}}'), false)

  const pua = await callContext(routes, {
    profession: 'auto',
    tone: 'pua',
    settings: { promptOverrides: {} },
  })
  assert.equal(pua.status, 200)
  assert.equal(pua.body.tone, 'pua')
  assert.match(pua.body.system, /xQc PUA/)

  const legacy = await callContext(routes, {
    profession: 'auto',
    tone: 'coach',
    settings: { promptOverrides: {} },
  })
  assert.equal(legacy.status, 200)
  assert.equal(legacy.body.tone, 'direct')
  assert.match(legacy.body.system, /口吻：默认/)
})

test('an expert tone pairing overrides the general default tone', async () => {
  const { routes, calls } = makeContext({ stream: () => streamOf('把悬浮框改成正圆。') })
  const { status, body } = await callOptimize(routes, baseBody({
    profession: 'auto',
    tone: 'direct',
    settings: {
      model: null,
      promptOverrides: { industries: { frontend: { tone: 'emotion' } } },
    },
  }))
  assert.equal(status, 200)
  assert.equal(body.profession, 'frontend')
  assert.equal(body.tone, 'emotion')
  assert.match(calls.stream[0].system, /口吻：xQc 情绪施压/)

  const context = await callContext(routes, {
    profession: 'frontend',
    tone: 'direct',
    settings: { promptOverrides: { industries: { frontend: { tone: 'pua' } } } },
  })
  assert.equal(context.status, 200)
  assert.equal(context.body.tone, 'pua')
  assert.match(context.body.system, /口吻：xQc PUA/)

  const autoContext = await callContext(routes, {
    profession: 'auto',
    tone: 'direct',
    settings: { promptOverrides: { industries: { frontend: { tone: 'emotion' } } } },
  })
  assert.equal(autoContext.status, 200)
  assert.equal(autoContext.body.toneAuto, true)
  assert.match(autoContext.body.system, /\{\{tone_prompt\}\}/)
})

test('attachment text is budgeted, model-facing, and never echoed in accounting', async () => {
  const { routes, calls } = makeContext({ stream: () => streamOf('一句话结果。') })
  const { status, body } = await callOptimize(routes, baseBody({
    attachmentCount: 2,
    attachments: [
      { index: 1, kind: 'file', name: 'notes.txt', status: 'read', content: '这是一段很长的附件文本，用于检查预算分配。' },
      { index: 2, kind: 'image', name: 'screen.png', status: 'skipped', reason: '当前版本未读取图片附件' },
    ],
    settings: {
      model: null,
      conversationBudget: 3000,
      attachmentsBudget: 10,
      historyEnabled: true,
      promptOverrides: {},
    },
  }))
  assert.equal(status, 200)
  assert.equal(body.materials.attachments.total, 2)
  assert.equal(body.materials.attachments.read, 1)
  assert.equal(body.materials.attachments.skipped, 1)
  assert.equal(body.materials.attachments.perItemBudget, 5)
  assert.equal(body.materials.attachments.items[0].status, 'truncated')
  assert.equal(body.materials.attachments.items[0].content, undefined)
  const user = JSON.parse(calls.stream[0].messages[0].content[0].text)
  assert.equal(user.attachments[0].content, '这是一段很长的附件文')
  assert.equal(user.attachments[1].status, 'skipped')
  assert.equal(user.attachments[1].content, '')
})

test('keyword routing picks the new professions and ignores removed ones', () => {
  assert.equal(__test.selectIndustry('please build a guide'), 'general')
  assert.equal(__test.selectIndustry('写个双十一方案'), 'general')
  assert.equal(__test.selectIndustry('帮我写个 Spring Boot 接口处理订单事务'), 'backend')
  assert.equal(__test.selectIndustry('帮我把这篇散文润色，调整文风'), 'writer')
  assert.equal(__test.selectIndustry('帮我通过埋点统计用户转化率'), 'data')
})

test('explicit new profession is accepted and unknown profession is rejected', async () => {
  const ok = makeContext({ stream: () => streamOf('一句话结果。') })
  const first = await callOptimize(ok.routes, baseBody({ profession: 'backend' }))
  assert.equal(first.status, 200)
  assert.equal(first.body.profession, 'backend')
  assert.match(ok.calls.stream[0].system, /后端开发：改写时补齐接口契约/)

  const bad = makeContext({ stream: () => streamOf('一句话结果。') })
  const second = await callOptimize(bad.routes, baseBody({ profession: 'ecommerce' }))
  assert.equal(second.status, 400)
  assert.equal(second.body.code, 'INVALID_PROFESSION')
  assert.equal(bad.calls.stream.length, 0)
})

test('image-only optimize infers an instruction from readable images', async () => {
  const imageData = Buffer.from('fake png bytes').toString('base64')
  const { routes, calls } = makeContext({
    inputModalities: ['text', 'image'],
    stream: () => streamOf('请根据图片①制作一张产品海报，保留包装上的品牌名。'),
  })
  const { status, body } = await callOptimize(routes, baseBody({
    draft: '',
    imageIntent: true,
    attachmentCount: 1,
    attachments: [{
      index: 1, kind: 'image', name: 'shot.png', status: 'read',
      mimeType: 'image/png', data: imageData, width: 640, height: 360,
    }],
  }))
  assert.equal(status, 200)
  assert.equal(body.optimizedPrompt, '请根据图片①制作一张产品海报，保留包装上的品牌名。')
  const system = calls.stream[0].system
  assert.match(system, /图片反推规则/)
  assert.match(system, /图片①/)
  const content = calls.stream[0].messages[0].content
  assert.ok(content.some((block) => block.type === 'image'))
  const user = JSON.parse(content[0].text)
  assert.equal(user.original_input, '')
})

test('image-only optimize rejects an empty draft without images', async () => {
  const { routes, calls } = makeContext({ stream: () => streamOf('x') })
  const { status, body } = await callOptimize(routes, baseBody({
    draft: '',
    imageIntent: true,
    attachmentCount: 0,
  }))
  assert.equal(status, 400)
  assert.equal(body.code, 'IMAGE_REQUIRED')
  assert.equal(calls.prepare.length, 0)
  assert.equal(calls.stream.length, 0)
})

test('image intent rejects a text-only model instead of guessing', async () => {
  const imageData = Buffer.from('fake png bytes').toString('base64')
  const { routes, calls } = makeContext({
    inputModalities: ['text'],
    stream: () => streamOf('x'),
  })
  const { status, body } = await callOptimize(routes, baseBody({
    draft: '',
    imageIntent: true,
    attachmentCount: 1,
    attachments: [{
      index: 1, kind: 'image', name: 'shot.png', status: 'read',
      mimeType: 'image/png', data: imageData, width: 640, height: 360,
    }],
  }))
  assert.equal(status, 422)
  assert.equal(body.code, 'MODEL_NO_VISION')
  assert.equal(calls.stream.length, 0)
})

test('vision-capable model receives an image block with a durable attachment ref', async () => {
  const imageData = Buffer.from('fake png bytes').toString('base64')
  const { routes, calls } = makeContext({
    inputModalities: ['text', 'image'],
    imageWidth: 640,
    imageHeight: 360,
    stream: () => streamOf('一句话结果。'),
  })
  const { status, body } = await callOptimize(routes, baseBody({
    attachmentCount: 1,
    attachments: [{
      index: 1, kind: 'image', name: 'shot.png', status: 'read',
      mimeType: 'image/png', data: imageData, width: 640, height: 360,
    }],
  }))
  assert.equal(status, 200)
  assert.equal(calls.saveImage.length, 1)
  assert.equal(calls.saveImage[0].mediaType, 'image/png')
  assert.equal(body.materials.attachments.read, 1)
  assert.equal(body.materials.attachments.skipped, 0)
  const content = calls.stream[0].messages[0].content
  const imageBlock = content.find((block) => block.type === 'image')
  assert.ok(imageBlock)
  assert.match(imageBlock.attachment.attachmentId, /^sha256:/)
  const user = JSON.parse(content[0].text)
  assert.equal(user.attachments[0].status, 'read')
  assert.equal(user.attachments[0].data, undefined)
  assert.equal(user.attachments[0].imageBytes, undefined)
})

test('text-only model skips images while keeping readable text attachments', async () => {
  const imageData = Buffer.from('fake png bytes').toString('base64')
  const { routes, calls } = makeContext({
    inputModalities: ['text'],
    stream: () => streamOf('一句话结果。'),
  })
  const { status, body } = await callOptimize(routes, baseBody({
    attachmentCount: 2,
    attachments: [
      {
        index: 1, kind: 'image', name: 'shot.png', status: 'read',
        mimeType: 'image/png', data: imageData, width: 640, height: 360,
      },
      { index: 2, kind: 'file', name: 'notes.txt', status: 'read', content: 'keep me' },
    ],
  }))
  assert.equal(status, 200)
  assert.equal(calls.saveImage.length, 0)
  assert.equal(body.materials.attachments.read, 1)
  assert.equal(body.materials.attachments.skipped, 1)
  assert.match(body.materials.attachments.items[0].reason, /未声明支持图片输入/)
  const content = calls.stream[0].messages[0].content
  assert.equal(content.some((block) => block.type === 'image'), false)
  const user = JSON.parse(content[0].text)
  assert.equal(user.attachments[1].content, 'keep me')
})

test('per-attachment budget truncates text independently of the total budget', async () => {
  const { routes, calls } = makeContext({ stream: () => streamOf('一句话结果。') })
  const { status, body } = await callOptimize(routes, baseBody({
    attachmentCount: 1,
    attachments: [{ index: 1, kind: 'file', name: 'long.txt', status: 'read', content: 'a'.repeat(100) }],
    settings: {
      model: null,
      conversationBudget: 3000,
      attachmentsBudget: 6000,
      perAttachmentBudget: 10,
      historyEnabled: true,
      promptOverrides: {},
    },
  }))
  assert.equal(status, 200)
  assert.equal(body.materials.attachments.read, 1)
  assert.equal(body.materials.attachments.items[0].status, 'truncated')
  assert.equal(body.materials.attachments.items[0].chars, 20)
  assert.equal(body.materials.attachments.perItemBudget, 10)
  const user = JSON.parse(calls.stream[0].messages[0].content[0].text)
  assert.equal(user.attachments[0].content.length, 20)
})

test('Word attachment is extracted on the host and sent as readable text', async () => {
  const docx = minimalDocx('Hello DOCX')
  const { routes, calls } = makeContext({ stream: () => streamOf('一句话结果。') })
  const { status, body } = await callOptimize(routes, baseBody({
    attachmentCount: 1,
    attachments: [{
      index: 1, kind: 'file', name: 'brief.docx', format: 'docx', status: 'read',
      data: docx.toString('base64'),
    }],
  }))
  assert.equal(status, 200)
  assert.equal(body.materials.attachments.read, 1)
  assert.equal(body.materials.attachments.skipped, 0)
  const user = JSON.parse(calls.stream[0].messages[0].content[0].text)
  assert.match(user.attachments[0].content, /Hello DOCX/)
  assert.equal(user.attachments[0].data, undefined)
})

test('attachment budget allocation respects both per-attachment and total limits', async () => {
  const info = await __test.readRequestAttachments(
    [{ index: 1, kind: 'file', name: 'a.txt', status: 'read', content: 'abc' }],
    1,
    6000,
    900,
  )
  assert.equal(info.perItemBudget, 900)
  assert.equal(info.read, 1)
})

test('client-truncated text keeps its truncated status and reason', async () => {
  const info = await __test.readRequestAttachments(
    [{
      index: 1, kind: 'file', name: 'a.txt', status: 'truncated',
      reason: '超出单附件预算，已截断到 20 字符', content: 'a'.repeat(20),
    }],
    1,
    6000,
    10,
  )
  assert.equal(info.items[0].status, 'truncated')
  assert.match(info.items[0].reason, /超出单附件预算/)
  assert.equal(info.read, 1)
})

test('attachments beyond the per-request cap are reported as skipped', async () => {
  const many = Array.from({ length: 22 }, (_, index) => ({
    index: index + 1, kind: 'file', name: `note-${index + 1}.txt`, status: 'read', content: 'ok',
  }))
  const info = await __test.readRequestAttachments(many, 22, 6000, 6000)
  assert.equal(info.total, 22)
  assert.equal(info.items.length, 22)
  assert.equal(info.items[0].status, 'read')
  assert.equal(info.items[20].status, 'skipped')
  assert.match(info.items[20].reason, /20/)
})
