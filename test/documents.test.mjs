import assert from 'node:assert/strict'
import test from 'node:test'
import { strToU8, zipSync } from 'fflate'
import ExcelJS from 'exceljs'
import { extractDocument } from '../documents.js'

function minimalPdf(text) {
  const objects = []
  const add = (body) => {
    objects.push(body)
    return objects.length
  }
  add('<< /Type /Catalog /Pages 2 0 R >>')
  add('<< /Type /Pages /Kids [3 0 R] /Count 1 >>')
  add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>')
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  const stream = `BT /F1 12 Tf 20 100 Td (${text}) Tj ET`
  add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`)
  let pdf = '%PDF-1.4\n'
  const offsets = [0]
  objects.forEach((body, index) => {
    offsets.push(pdf.length)
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`
  })
  const xref = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (let i = 1; i < offsets.length; i += 1) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return Buffer.from(pdf, 'latin1')
}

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

function minimalPptx(text) {
  return Buffer.from(zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"></Types>'),
    'ppt/slides/slide1.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><p:sld xmlns:p="x" xmlns:a="y"><p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>${text}</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>`),
    'ppt/notesSlides/notesSlide1.xml': strToU8(`<?xml version="1.0" encoding="UTF-8"?><p:notes xmlns:p="x" xmlns:a="y"><a:t>note body</a:t></p:notes>`),
  }))
}

async function minimalXlsx() {
  const workbook = new ExcelJS.Workbook()
  const sheet = workbook.addWorksheet('数据')
  sheet.addRow(['名称', '数量'])
  sheet.addRow(['测试项', 42])
  return Buffer.from(await workbook.xlsx.writeBuffer())
}

test('extracts PDF text locally', async () => {
  const result = await extractDocument('pdf', minimalPdf('Hello PDF'), 1000)
  assert.match(result.content, /Hello PDF/)
  assert.equal(result.truncated, false)
})

test('extracts DOCX text locally', async () => {
  const result = await extractDocument('docx', minimalDocx('Hello DOCX'), 1000)
  assert.match(result.content, /Hello DOCX/)
})

test('extracts PPTX slide text and speaker notes', async () => {
  const result = await extractDocument('pptx', minimalPptx('Hello PPTX'), 1000)
  assert.match(result.content, /Hello PPTX/)
  assert.match(result.content, /note body/)
  assert.match(result.content, /幻灯片 1/)
})

test('extracts XLSX cell text', async () => {
  const result = await extractDocument('xlsx', await minimalXlsx(), 1000)
  assert.match(result.content, /数据/)
  assert.match(result.content, /测试项/)
  assert.match(result.content, /42/)
})

test('truncates extracted text at the requested limit', async () => {
  const result = await extractDocument('docx', minimalDocx('abcdefghij'), 5)
  assert.equal(result.content, 'abcde')
  assert.equal(result.truncated, true)
})

test('rejects unsupported and empty inputs', async () => {
  await assert.rejects(() => extractDocument('doc', minimalDocx('x'), 100), /不支持/)
  await assert.rejects(() => extractDocument('pdf', Buffer.alloc(0), 100), /为空/)
  await assert.rejects(() => extractDocument('docx', Buffer.from('not a zip'), 100), /格式无效/)
})
