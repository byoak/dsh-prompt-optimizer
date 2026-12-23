/**
 * Bounded, local-only text extraction for the document formats the optimizer
 * accepts from a composer draft. No network access, macros, or formula
 * evaluation is used. Callers supply the byte ceiling and the character limit.
 */
const MAX_UNZIPPED_BYTES = 64 * 1024 * 1024
const MAX_ZIP_ENTRY_BYTES = 32 * 1024 * 1024
const MAX_PDF_PAGES = 300
const MAX_PPTX_SLIDES = 200
const MAX_XLSX_SHEETS = 100
const MAX_XLSX_ROWS = 20_000
const MAX_XLSX_CELLS = 200_000

const SUPPORTED_FORMATS = new Set(['pdf', 'docx', 'pptx', 'xlsx'])

function normalizeText(value) {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function sliceResult(text, maxChars, alreadyTruncated = false) {
  const clean = normalizeText(text)
  if (clean.length > maxChars) {
    return { content: clean.slice(0, maxChars), truncated: true }
  }
  return { content: clean, truncated: alreadyTruncated }
}

function decodeXmlEntities(value) {
  return String(value).replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (match, entity) => {
    const key = entity.toLowerCase()
    if (key === 'amp') return '&'
    if (key === 'lt') return '<'
    if (key === 'gt') return '>'
    if (key === 'quot') return '"'
    if (key === 'apos') return "'"
    if (key.startsWith('#x')) {
      const code = Number.parseInt(key.slice(2), 16)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match
    }
    if (key.startsWith('#')) {
      const code = Number.parseInt(key.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match
    }
    return match
  })
}

function guardZip(bytes, fflate) {
  let total = 0
  try {
    fflate.unzipSync(bytes, {
      filter(file) {
        if (file.originalSize > MAX_ZIP_ENTRY_BYTES || total + file.originalSize > MAX_UNZIPPED_BYTES) {
          throw new Error('文档解压后内容过大，未读取')
        }
        total += file.originalSize
        return false
      },
    })
  } catch (error) {
    if (error instanceof Error && error.message.includes('过大')) throw error
    throw new Error('文档格式无效或已损坏')
  }
}

async function extractPdf(bytes, maxChars) {
  let pdfjs
  try {
    pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  } catch {
    throw new Error('PDF 解析组件不可用')
  }
  let document
  try {
    document = await pdfjs.getDocument({
      data: new Uint8Array(bytes),
      isEvalSupported: false,
      disableFontFace: true,
      useSystemFonts: false,
      useWorkerFetch: false,
      verbosity: 0,
      maxImageSize: 1,
    }).promise
  } catch (error) {
    if (error?.name === 'PasswordException') throw new Error('PDF 已加密，未读取')
    throw new Error('PDF 格式无效或已损坏')
  }
  try {
    const pageCount = Math.min(document.numPages, MAX_PDF_PAGES)
    const pages = []
    let length = 0
    let truncated = document.numPages > MAX_PDF_PAGES
    for (let number = 1; number <= pageCount; number += 1) {
      const page = await document.getPage(number)
      const content = await page.getTextContent()
      let text = ''
      for (const item of content.items) {
        if (typeof item?.str !== 'string') continue
        text += item.str
        if (item.hasEOL === true) text += '\n'
      }
      const clean = normalizeText(text)
      if (clean !== '') {
        pages.push(`第 ${number} 页\n${clean}`)
        length += clean.length
        if (length >= maxChars) {
          truncated = true
          break
        }
      }
    }
    const joined = pages.join('\n\n')
    if (joined.trim() === '') throw new Error('PDF 中没有可提取的文字（可能是扫描件）')
    return sliceResult(joined, maxChars, truncated)
  } finally {
    try {
      await document.destroy()
    } catch {
      // Ignore cleanup failures.
    }
  }
}

async function extractDocx(bytes, maxChars, fflate) {
  guardZip(new Uint8Array(bytes), fflate)
  let mammoth
  try {
    mammoth = await import('mammoth')
  } catch {
    throw new Error('Word 解析组件不可用')
  }
  const library = mammoth.default ?? mammoth
  let result
  try {
    result = await library.extractRawText({ buffer: Buffer.from(bytes) })
  } catch {
    throw new Error('Word 文档格式无效或已损坏')
  }
  const value = typeof result?.value === 'string' ? result.value : ''
  if (value.trim() === '') throw new Error('Word 文档中没有可提取的文字')
  return sliceResult(value, maxChars)
}

async function extractPptx(bytes, maxChars, fflate) {
  guardZip(new Uint8Array(bytes), fflate)
  let entries
  try {
    entries = fflate.unzipSync(new Uint8Array(bytes))
  } catch {
    throw new Error('PowerPoint 文档格式无效或已损坏')
  }
  const decode = new TextDecoder('utf-8')
  const collect = (name) => {
    const entry = entries[name]
    if (!(entry instanceof Uint8Array)) return ''
    const xml = decode.decode(entry)
    const texts = []
    const pattern = /<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/gi
    let match
    while ((match = pattern.exec(xml)) !== null) {
      const text = decodeXmlEntities(match[1]).trim()
      if (text !== '') texts.push(text)
    }
    return texts.join('\n')
  }
  const slideNames = Object.keys(entries)
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
    .sort((a, b) => Number(a.match(/(\d+)\.xml$/)?.[1] ?? 0) - Number(b.match(/(\d+)\.xml$/)?.[1] ?? 0))
  if (slideNames.length === 0) throw new Error('PowerPoint 文档中没有可提取的幻灯片文字')
  const parts = []
  let length = 0
  let truncated = slideNames.length > MAX_PPTX_SLIDES
  for (const name of slideNames.slice(0, MAX_PPTX_SLIDES)) {
    const number = name.match(/(\d+)\.xml$/)?.[1] ?? ''
    const text = collect(name)
    if (text !== '') {
      parts.push(`幻灯片 ${number}\n${text}`)
      length += text.length
    }
    const noteName = `ppt/notesSlides/notesSlide${number}.xml`
    const note = collect(noteName)
    if (note !== '') {
      parts.push(`第 ${number} 页备注\n${note}`)
      length += note.length
    }
    if (length >= maxChars) {
      truncated = true
      break
    }
  }
  const joined = parts.join('\n\n')
  if (joined.trim() === '') throw new Error('PowerPoint 文档中没有可提取的文字')
  return sliceResult(joined, maxChars, truncated)
}

async function extractXlsx(bytes, maxChars, fflate) {
  guardZip(new Uint8Array(bytes), fflate)
  let ExcelJS
  try {
    ExcelJS = await import('exceljs')
  } catch {
    throw new Error('Excel 解析组件不可用')
  }
  const library = ExcelJS.default ?? ExcelJS
  const workbook = new library.Workbook()
  try {
    await workbook.xlsx.load(Buffer.from(bytes), { ignoreNodes: ['extLst'] })
  } catch {
    throw new Error('Excel 文档格式无效或已损坏')
  }
  const parts = []
  let length = 0
  let rowsSeen = 0
  let cellsSeen = 0
  let truncated = false
  const sheets = workbook.worksheets.slice(0, MAX_XLSX_SHEETS)
  if (workbook.worksheets.length > MAX_XLSX_SHEETS) truncated = true
  if (sheets.length === 0) throw new Error('Excel 文档中没有可提取的工作表')
  outer: for (const sheet of sheets) {
    const lines = []
    let stop = false
    let rowsInSheet = 0
    sheet.eachRow({ includeEmpty: false }, (row) => {
      if (stop) return
      if (rowsSeen >= MAX_XLSX_ROWS) {
        truncated = true
        stop = true
        return
      }
      rowsSeen += 1
      rowsInSheet += 1
      const values = []
      row.eachCell({ includeEmpty: false }, (cell) => {
        if (stop) return
        if (cellsSeen >= MAX_XLSX_CELLS) {
          truncated = true
          stop = true
          return
        }
        cellsSeen += 1
        const value = typeof cell.text === 'string' ? cell.text : ''
        if (value.trim() !== '') values.push(value.trim())
      })
      if (stop) return
      if (values.length > 0) lines.push(values.join('\t'))
      if (lines.join('\n').length + length >= maxChars) {
        truncated = true
        stop = true
      }
    })
    if (lines.length > 0) {
      const text = lines.join('\n')
      parts.push(`工作表：${sheet.name}\n${text}`)
      length += text.length
    }
    if (stop || length >= maxChars) {
      truncated = true
      break outer
    }
    if (rowsInSheet === 0) continue
  }
  const joined = parts.join('\n\n')
  if (joined.trim() === '') throw new Error('Excel 文档中没有可提取的文字')
  return sliceResult(joined, maxChars, truncated)
}

/**
 * Extract bounded readable text from a supported document.
 * @param {'pdf'|'docx'|'pptx'|'xlsx'} format - Source format.
 * @param {Uint8Array} buffer - Raw document bytes.
 * @param {number} maxChars - Maximum characters to return.
 * @returns {Promise<{content: string, truncated: boolean}>} Extracted text and whether it was cut.
 */
export async function extractDocument(format, buffer, maxChars) {
  const kind = typeof format === 'string' ? format.toLowerCase() : ''
  if (!SUPPORTED_FORMATS.has(kind)) throw new Error('不支持的文档格式')
  if (!(buffer instanceof Uint8Array)) throw new Error('文档内容无效')
  if (!Number.isFinite(maxChars) || maxChars <= 0) throw new Error('文档读取预算为 0')
  const limit = Math.max(1, Math.floor(maxChars))
  const bytes = buffer instanceof Buffer ? buffer : Buffer.from(buffer)
  if (bytes.length === 0) throw new Error('文档为空')
  if (kind === 'pdf') return extractPdf(bytes, limit)
  const fflate = await import('fflate')
  if (kind === 'docx') return extractDocx(bytes, limit, fflate)
  if (kind === 'pptx') return extractPptx(bytes, limit, fflate)
  return extractXlsx(bytes, limit, fflate)
}
