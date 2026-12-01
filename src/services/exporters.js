// Export any table as CSV, Excel (.xlsx) or PDF, and read CSV for imports.
// columns: [{ key, label, value?(row), money?, tone?(value, row) }]. value() gives the exported cell; otherwise row[key].
// Excel and PDF get a title block, a navy header row, banded rows, ₹ amounts, a totals row under amount columns and
// coloured status cells (paid green, pending amber, overdue red, not applicable grey). CSV stays plain data.

import { brand } from '../data/site'

const cell = (row, c) => {
  const v = c.value ? c.value(row) : row[c.key]
  return v === null || v === undefined ? '' : v
}

export function toCSV(rows, columns) {
  const esc = (v) => {
    const s = String(v)
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  return [columns.map((c) => esc(c.label)).join(','), ...rows.map((r) => columns.map((c) => esc(cell(r, c))).join(','))].join('\r\n')
}

export function download(filename, blob) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const stamp = () => new Date().toISOString().slice(0, 10)
export const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
export const defaultFileName = (name) => `${slug(name)}-${stamp()}`
const generated = () => `Generated ${new Date().toLocaleString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })}`
const BRAND = `${brand.name} Co-Living`

// ---------------------------------------------------------------- what a cell means (shared by Excel and PDF)
// an amount column: says so (money: true), or has an amount-like label and only numbers in it
const MONEY_LABEL = /₹|amount|rent|deposit|salar|paid|\bdue\b|price|commission|charge|cost|expense|income|revenue|profit|balance|\bfee|fine|refund|payout/i
export const isMoney = (c, rows) => c.money ?? (MONEY_LABEL.test(c.label)
  && rows.some((r) => typeof cell(r, c) === 'number') && rows.every((r) => { const v = cell(r, c); return v === '' || typeof v === 'number' }))

const TONE_WORDS = {
  good: ['paid', 'active', 'approved', 'resolved', 'closed', 'won', 'converted', 'present', 'done', 'completed', 'staying', 'yes',
    'success', 'succeeded', 'verified', 'confirmed', 'booked', 'occupied', 'processed', 'joined'],
  warn: ['partially paid', 'part paid', 'partial', 'pending', 'in progress', 'open', 'new', 'contacted', 'follow up', 'follow-up',
    'half day', 'on leave', 'leave', 'scheduled', 'not updated', 'waiting', 'reserved', 'notice', 'draft', 'assigned', 'on hold',
    'medium', 'requested'],
  bad: ['overdue', 'unpaid', 'failed', 'lost', 'rejected', 'absent', 'cancelled', 'canceled', 'escalated', 'defaulted', 'expired',
    'urgent', 'high', 'no'],
  muted: ['not applicable', 'n/a', 'na', 'left', 'inactive', 'empty', 'vacant', 'archived', 'skipped', 'low', 'none'],
}
const TONE_OF = new Map(Object.entries(TONE_WORDS).flatMap(([t, ws]) => ws.map((w) => [w, t])))
const STATUSY = /status|payment|state|stage|^now$|result|priority|outcome|attendance/i
// 'good' | 'warn' | 'bad' | 'muted' | null. Only status-like columns are coloured, so a guest called "New" stays plain.
export function toneOf(c, row, v) {
  if (c.tone) return c.tone(v, row) || null
  if (v === '' || typeof v !== 'string' || !(STATUSY.test(c.label) || STATUSY.test(c.key))) return null
  const s = v.trim().toLowerCase()
  return TONE_OF.get(s) ?? TONE_OF.get(s.split(/[\s·,(]/)[0]) ?? null
}

const COLOURS = { navy: '1C1F4A', gold: 'E3A72F', band: 'F4F5FA', line: 'D5D7E3', text: '1F2937', muted: '5B6075', total: 'FFF6E0' }
const TONES = { good: ['E3F4EA', '17663A'], warn: ['FFF1D2', '7A4F00'], bad: ['FCE4E4', 'A21C1C'], muted: ['EEEFF3', '4B5063'] }

// ---------------------------------------------------------------- minimal .xlsx (zip, stored, no compression)
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(bytes) {
  let c = 0xffffffff
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

export function zip(files) {
  const enc = new TextEncoder()
  const parts = []
  const central = []
  let offset = 0
  for (const [name, text] of files) {
    const nameBytes = enc.encode(name)
    const data = enc.encode(text)
    const crc = crc32(data)
    const local = new DataView(new ArrayBuffer(30))
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(8, 0, true)
    local.setUint32(14, crc, true); local.setUint32(18, data.length, true); local.setUint32(22, data.length, true)
    local.setUint16(26, nameBytes.length, true)
    parts.push(new Uint8Array(local.buffer), nameBytes, data)
    const cen = new DataView(new ArrayBuffer(46))
    cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true)
    cen.setUint32(16, crc, true); cen.setUint32(20, data.length, true); cen.setUint32(24, data.length, true)
    cen.setUint16(28, nameBytes.length, true); cen.setUint32(42, offset, true)
    central.push(new Uint8Array(cen.buffer), nameBytes)
    offset += 30 + nameBytes.length + data.length
  }
  const size = central.reduce((s, p) => s + p.length, 0)
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true)
  end.setUint32(12, size, true); end.setUint32(16, offset, true)
  return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: 'application/zip' })
}

const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const colName = (i) => { let s = ''; for (i += 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s }
const sheetName = (s) => s.slice(0, 31).replace(/[\\/?*[\]:]/g, ' ')

// styles.xml: fonts, fills, borders, then the cell formats (S.*) the sheets use
const FONTS = [
  `<sz val="10"/><color rgb="FF${COLOURS.text}"/><name val="Calibri"/>`,
  `<b/><sz val="16"/><color rgb="FF${COLOURS.navy}"/><name val="Calibri"/>`,
  `<i/><sz val="9"/><color rgb="FF${COLOURS.muted}"/><name val="Calibri"/>`,
  '<b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/>',
  ...Object.values(TONES).map(([, fg]) => `<b/><sz val="10"/><color rgb="FF${fg}"/><name val="Calibri"/>`),
  `<b/><sz val="10"/><color rgb="FF${COLOURS.navy}"/><name val="Calibri"/>`,
  `<b/><sz val="9"/><color rgb="FF${COLOURS.gold}"/><name val="Calibri"/>`,
]
const fill = (rgb) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${rgb}"/><bgColor indexed="64"/></patternFill></fill>`
const FILLS = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>',
  fill(COLOURS.navy), fill(COLOURS.band), ...Object.values(TONES).map(([bg]) => fill(bg)), fill(COLOURS.total)]
const side = (name, style, rgb) => `<${name} style="${style}"><color rgb="FF${rgb}"/></${name}>`
const BORDERS = ['<border><left/><right/><top/><bottom/><diagonal/></border>',
  `<border>${side('left', 'thin', COLOURS.line)}${side('right', 'thin', COLOURS.line)}${side('top', 'thin', COLOURS.line)}${side('bottom', 'thin', COLOURS.line)}<diagonal/></border>`,
  `<border>${side('left', 'thin', COLOURS.line)}${side('right', 'thin', COLOURS.line)}${side('top', 'medium', COLOURS.navy)}${side('bottom', 'double', COLOURS.navy)}<diagonal/></border>`]
const TONE_KEYS = Object.keys(TONES)
const XF = {}
const xfList = []
const addXf = (name, font, fillId, border, numFmt, align = '') => {
  XF[name] = xfList.length
  xfList.push(`<xf numFmtId="${numFmt}" fontId="${font}" fillId="${fillId}" borderId="${border}" applyFont="1" applyFill="1" applyBorder="1"${numFmt ? ' applyNumberFormat="1"' : ''}${align ? ` applyAlignment="1"><alignment ${align}/></xf>` : '/>'}`)
}
const MONEY_FMT = 164
addXf('plain', 0, 0, 0, 0)
addXf('title', 1, 0, 0, 0, 'vertical="center"')
addXf('sub', 2, 0, 0, 0)
addXf('brand', 9, 0, 0, 0)
addXf('head', 3, 2, 1, 0, 'vertical="center" wrapText="1"')
for (const [band, fillId] of [['', 0], ['B', 3]]) {
  addXf(`text${band}`, 0, fillId, 1, 0, 'vertical="top" wrapText="1"')
  addXf(`num${band}`, 0, fillId, 1, 0, 'horizontal="right" vertical="top"')
  addXf(`money${band}`, 0, fillId, 1, MONEY_FMT, 'horizontal="right" vertical="top"')
}
TONE_KEYS.forEach((t, i) => addXf(`tone_${t}`, 4 + i, 4 + i, 1, 0, 'horizontal="center" vertical="top"'))
addXf('totalText', 8, 8, 2, 0, 'vertical="center"')
addXf('totalMoney', 8, 8, 2, MONEY_FMT, 'horizontal="right" vertical="center"')
addXf('none', 2, 0, 1, 0, 'horizontal="center"')
const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
  + `<numFmts count="1"><numFmt numFmtId="${MONEY_FMT}" formatCode="${xml('"₹"#,##0;[Red]-"₹"#,##0')}"/></numFmts>`
  + `<fonts count="${FONTS.length}">${FONTS.map((f) => `<font>${f}</font>`).join('')}</fonts>`
  + `<fills count="${FILLS.length}">${FILLS.join('')}</fills><borders count="${BORDERS.length}">${BORDERS.join('')}</borders>`
  + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
  + `<cellXfs count="${xfList.length}">${xfList.join('')}</cellXfs>`
  + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'

const xc = (ref, s, v) => {
  if (v && typeof v === 'object') return `<c r="${ref}" s="${s}"><f>${v.f}</f><v>${v.v}</v></c>`
  if (typeof v === 'number' && Number.isFinite(v)) return `<c r="${ref}" s="${s}"><v>${v}</v></c>`
  if (v === '' || v === null || v === undefined) return `<c r="${ref}" s="${s}"/>`
  return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`
}

// one worksheet; returns the xml and the header row (for the filter and print titles)
function sheetXml(sh, opt) {
  const { rows, columns: cols } = sh
  const n = Math.max(cols.length, 1)
  const last = colName(n - 1)
  const money = cols.map((c) => isMoney(c, rows))
  const lines = []
  const merges = []
  let r = 0
  const line = (cells, attrs = '') => { r++; lines.push(`<row r="${r}"${attrs}>${cells.map(([i, s, v]) => xc(`${colName(i)}${r}`, s, v)).join('')}</row>`) }
  if (opt.header) {
    line([[0, XF.brand, BRAND.toUpperCase()]])
    line([[0, XF.title, sh.title ?? sh.name]], ' ht="24" customHeight="1"')
    line([[0, XF.sub, [opt.subtitle, `${rows.length} ${rows.length === 1 ? 'row' : 'rows'}`, generated()].filter(Boolean).join('  ·  ')]])
    if (n > 1) merges.push(`A2:${last}2`, `A3:${last}3`)
    r++
  }
  const headR = r + 1
  line(cols.map((c, i) => [i, XF.head, c.label]), ' ht="22" customHeight="1"')
  rows.forEach((row, k) => {
    const band = opt.banded && k % 2 ? 'B' : ''
    line(cols.map((c, i) => {
      const v = cell(row, c)
      const tone = opt.colors && toneOf(c, row, v)
      const s = tone ? XF[`tone_${tone}`] : money[i] ? XF[`money${band}`] : typeof v === 'number' ? XF[`num${band}`] : XF[`text${band}`]
      return [i, s, v]
    }))
  })
  if (!rows.length) {
    line([[0, XF.none, 'Nothing to show'], ...cols.slice(1).map((_, i) => [i + 1, XF.none, ''])])
    if (n > 1) merges.push(`A${r}:${last}${r}`)
  } else if (opt.totals && money.some(Boolean)) {
    const from = headR + 1
    const to = r
    line(cols.map((c, i) => {
      if (money[i]) {
        const total = rows.reduce((s, row) => s + (Number(cell(row, c)) || 0), 0)
        return [i, XF.totalMoney, { f: `SUBTOTAL(109,${colName(i)}${from}:${colName(i)}${to})`, v: total }]
      }
      return [i, XF.totalText, i === money.findIndex((m) => !m) ? 'Total' : '']
    }), ' ht="20" customHeight="1"')
  }
  // column widths from the longest value (first 500 rows), kept between 8 and 50 characters
  const widths = cols.map((c, i) => {
    let w = String(c.label).length + 3
    for (const row of rows.slice(0, 500)) {
      const v = cell(row, c)
      w = Math.max(w, (money[i] && typeof v === 'number' ? v.toLocaleString('en-IN').length + 3 : String(v).length) + 2)
    }
    return Math.min(50, Math.max(8, w))
  })
  const dataEnd = rows.length ? headR + rows.length : headR
  const wide = opt.orientation === 'landscape' || (opt.orientation !== 'portrait' && cols.length > 6)
  const footer = xml(`&L&8${BRAND.replace(/&/g, '&&')}&C&8${String(sh.title ?? sh.name).replace(/&/g, '&&')}&R&8Page &P of &N`)
  const body = '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>'
    + `<dimension ref="A1:${last}${r}"/>`
    + `<sheetViews><sheetView workbookViewId="0" showGridLines="0">${opt.freeze ? `<pane ySplit="${headR}" topLeftCell="A${headR + 1}" activePane="bottomLeft" state="frozen"/>` : ''}</sheetView></sheetViews>`
    + '<sheetFormatPr defaultRowHeight="16"/>'
    + `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
    + `<sheetData>${lines.join('')}</sheetData>`
    + (opt.freeze && rows.length ? `<autoFilter ref="A${headR}:${last}${dataEnd}"/>` : '')
    + (merges.length ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '')
    + '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.6" header="0.3" footer="0.3"/>'
    + `<pageSetup paperSize="9" orientation="${wide ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/>`
    + `<headerFooter><oddFooter>${footer}</oddFooter></headerFooter>`
  return {
    xml: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${body}</worksheet>`,
    headR, dataEnd, last, filtered: opt.freeze && rows.length > 0,
  }
}

export const XLSX_DEFAULTS = { header: true, totals: true, colors: true, banded: true, freeze: true, orientation: 'auto', subtitle: '' }

// sheets: [{ name, title?, rows, columns }] -> one workbook with a tab per sheet (names cut to Excel's 31 characters)
export function xlsxBookBlob(sheets, options = {}) {
  const opt = { ...XLSX_DEFAULTS, ...options }
  const names = sheets.map((sh) => sheetName(sh.name))
  const built = sheets.map((sh) => sheetXml(sh, opt))
  const n = sheets.map((_, i) => i + 1)
  const quoted = (i) => `'${names[i].replace(/'/g, "''")}'`
  const defined = built.flatMap((b, i) => [
    ...(b.filtered ? [`<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">${xml(`${quoted(i)}!$A$${b.headR}:$${b.last}$${b.dataEnd}`)}</definedName>`] : []),
    `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">${xml(`${quoted(i)}!$${b.headR}:$${b.headR}`)}</definedName>`,
  ])
  return zip([
    ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${n.map((i) => `<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${n.map((i) => `<sheet name="${xml(names[i - 1])}" sheetId="${i}" r:id="rId${i}"/>`).join('')}</sheets><definedNames>${defined.join('')}</definedNames></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${n.map((i) => `<Relationship Id="rId${i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', STYLES],
    ...built.map((b, i) => [`xl/worksheets/sheet${i + 1}.xml`, b.xml]),
  ])
}
export const xlsxBlob = (sheetName, rows, columns, options) => xlsxBookBlob([{ name: sheetName, rows, columns }], options)

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

// ---------------------------------------------------------------- PDF (jsPDF is loaded only when asked for)
const rgb = (hex) => [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16))
// jsPDF's built-in font has no ₹ glyph
const pdfText = (v) => String(v).replace(/₹\s*/g, 'Rs ').replace(/Rs \)/g, 'Rs)').replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"')
  .replace(/…/g, '...').replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '')
const pdfMoney = (v) => (typeof v === 'number' ? `Rs ${v.toLocaleString('en-IN')}` : pdfText(v))

async function loadLogo() {
  try {
    const res = await fetch('/images/logo.png')
    if (!res.ok) return null
    const blob = await res.blob()
    return await new Promise((ok) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = () => ok(null); fr.readAsDataURL(blob) })
  } catch { return null }
}

// sections: [{ title, rows, columns }] one after another; with one section its title is the document's own
export async function pdfReportBlob(name, sections, options = {}) {
  const opt = { ...XLSX_DEFAULTS, ...options }
  const [{ jsPDF }, { autoTable }, logo] = await Promise.all([import('jspdf'), import('jspdf-autotable'), opt.header ? loadLogo() : null])
  const wide = opt.orientation === 'landscape' || (opt.orientation !== 'portrait' && sections.some((s) => s.columns.length > 6))
  const doc = new jsPDF({ orientation: wide ? 'landscape' : 'portrait', unit: 'pt', format: 'a4' })
  const W = doc.internal.pageSize.getWidth()
  const H = doc.internal.pageSize.getHeight()
  const M = 36
  const top = opt.header ? 66 : 36
  let y = top

  if (opt.header) {
    doc.setTextColor(...rgb(COLOURS.navy))
    doc.setFont('helvetica', 'bold'); doc.setFontSize(17)
    doc.text(pdfText(name), M, y + 12)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9); doc.setTextColor(...rgb(COLOURS.muted))
    const sub = doc.splitTextToSize(pdfText([opt.subtitle, generated()].filter(Boolean).join('  ·  ')), W - 2 * M)
    doc.text(sub, M, y + 28)
    y += 40 + sub.length * 11
  }

  const single = sections.length === 1
  for (const sec of sections) {
    if (y > H - 110) { doc.addPage(); y = top }
    if (!single) {
      doc.setFillColor(...rgb(COLOURS.gold)); doc.rect(M, y - 9, 3, 12, 'F')
      doc.setFont('helvetica', 'bold'); doc.setFontSize(11); doc.setTextColor(...rgb(COLOURS.navy))
      const head = pdfText(sec.title ?? sec.name)
      doc.text(head, M + 9, y)
      const after = M + 17 + doc.getTextWidth(head)
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5); doc.setTextColor(...rgb(COLOURS.muted))
      doc.text(`${sec.rows.length} ${sec.rows.length === 1 ? 'row' : 'rows'}`, after, y)
    }
    if (!sec.rows.length) {
      doc.setFont('helvetica', 'italic'); doc.setFontSize(9); doc.setTextColor(...rgb(COLOURS.muted))
      doc.text('Nothing to show', M + 9, y + (single ? 4 : 18))
      y += single ? 30 : 44
      continue
    }
    const money = sec.columns.map((c) => isMoney(c, sec.rows))
    const raw = sec.rows.map((r) => sec.columns.map((c) => cell(r, c)))
    const tones = opt.colors ? sec.rows.map((r, k) => sec.columns.map((c, i) => toneOf(c, r, raw[k][i]))) : null
    const totals = opt.totals && money.some(Boolean)
      ? [sec.columns.map((c, i) => (money[i] ? pdfMoney(sec.rows.reduce((s, r) => s + (Number(cell(r, c)) || 0), 0)) : i === money.findIndex((m) => !m) ? 'Total' : ''))]
      : undefined
    autoTable(doc, {
      startY: single ? y : y + 8,
      margin: { top, bottom: 40, left: M, right: M },
      head: [sec.columns.map((c) => pdfText(c.label))],
      body: raw.map((vals) => vals.map((v, i) => (money[i] ? pdfMoney(v) : pdfText(v)))),
      foot: totals,
      showFoot: 'lastPage',
      theme: 'grid',
      styles: { font: 'helvetica', fontSize: sec.columns.length > 10 ? 7 : 8, cellPadding: 4, textColor: rgb(COLOURS.text), lineColor: rgb(COLOURS.line), lineWidth: 0.5, valign: 'top', overflow: 'linebreak' },
      headStyles: { fillColor: rgb(COLOURS.navy), textColor: [255, 255, 255], fontStyle: 'bold', valign: 'middle' },
      footStyles: { fillColor: rgb(COLOURS.total), textColor: rgb(COLOURS.navy), fontStyle: 'bold' },
      alternateRowStyles: opt.banded ? { fillColor: rgb(COLOURS.band) } : {},
      bodyStyles: opt.banded ? {} : { fillColor: [255, 255, 255] },
      columnStyles: Object.fromEntries(money.flatMap((m, i) => (m ? [[i, { halign: 'right' }]] : []))),
      didParseCell: (d) => {
        if (d.section === 'foot' && money[d.column.index]) d.cell.styles.halign = 'right'
        if (d.section !== 'body' || !tones) return
        const t = tones[d.row.index]?.[d.column.index]
        if (!t) return
        d.cell.styles.fillColor = rgb(TONES[t][0])
        d.cell.styles.textColor = rgb(TONES[t][1])
        d.cell.styles.fontStyle = 'bold'
      },
    })
    y = doc.lastAutoTable.finalY + 30
  }

  // brand band on top and page numbers at the foot of every page
  const pages = doc.getNumberOfPages()
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p)
    if (opt.header) {
      doc.setFillColor(...rgb(COLOURS.navy)); doc.rect(0, 0, W, 40, 'F')
      doc.setFillColor(...rgb(COLOURS.gold)); doc.rect(0, 40, W, 3, 'F')
      let x = M
      if (logo) {
        doc.setFillColor(255, 255, 255); doc.roundedRect(M, 6, 32, 28, 4, 4, 'F')
        try { doc.addImage(logo, 'JPEG', M + 3, 8, 26, 23) } catch { /* not an image: skip the logo */ }
        x = M + 42
      }
      doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(12)
      doc.text(BRAND, x, 25)
      doc.setFont('helvetica', 'normal'); doc.setFontSize(8.5)
      doc.text(pdfText(`${brand.address} · ${brand.phone}`), W - M, 25, { align: 'right', maxWidth: W / 2 })
    }
    doc.setDrawColor(...rgb(COLOURS.line)); doc.setLineWidth(0.5); doc.line(M, H - 28, W - M, H - 28)
    doc.setFont('helvetica', 'normal'); doc.setFontSize(7.5); doc.setTextColor(...rgb(COLOURS.muted))
    doc.text(pdfText(`${name}  ·  ${generated()}`), M, H - 16)
    doc.text(`Page ${p} of ${pages}`, W - M, H - 16, { align: 'right' })
  }
  return doc.output('blob')
}

// ---------------------------------------------------------------- one entry point for every export
// sheets: [{ name, title?, rows, columns }]; format: 'xlsx' | 'pdf' | 'csv'; fileName without extension.
// CSV of several sheets downloads a .zip with one CSV per sheet.
export async function exportTables({ name, sheets, format = 'xlsx', fileName, options = {} }) {
  const base = slug(fileName || '') || defaultFileName(name)
  if (format === 'csv') {
    const csv = (sh) => '﻿' + toCSV(sh.rows, sh.columns)
    if (sheets.length === 1) return download(`${base}.csv`, new Blob([csv(sheets[0])], { type: 'text/csv;charset=utf-8' }))
    return download(`${base}.zip`, zip(sheets.map((sh) => [`${slug(sh.name)}.csv`, csv(sh)])))
  }
  if (format === 'pdf') return download(`${base}.pdf`, await pdfReportBlob(name, sheets, options))
  return download(`${base}.xlsx`, new Blob([xlsxBookBlob(sheets.map((sh) => ({ ...sh, title: sh.title ?? (sheets.length === 1 ? name : sh.name) })), options)], { type: XLSX_TYPE }))
}

// BOM so Excel opens UTF-8 (₹, names) correctly
export const exportCSV = (name, rows, columns) => exportTables({ name, format: 'csv', sheets: [{ name, rows, columns }] })
export const exportExcel = (name, rows, columns) => exportTables({ name, format: 'xlsx', sheets: [{ name, rows, columns }] })
export const exportExcelBook = (name, sheets) => exportTables({ name, format: 'xlsx', sheets })
export const exportPDF = (name, rows, columns, subtitle = '') => exportTables({ name, format: 'pdf', sheets: [{ name, rows, columns }], options: { subtitle } })
export const exportPDFReport = (name, sections, subtitle = '') => exportTables({ name, format: 'pdf', sheets: sections, options: { subtitle } })

// ---------------------------------------------------------------- CSV import
export function parseCSV(text) {
  const out = []
  let row = []; let field = ''; let quoted = false
  const src = text.replace(/^﻿/, '')
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { field += '"'; i++ } else if (ch === '"') quoted = false
      else field += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') { row.push(field); field = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++
      row.push(field); out.push(row); row = []; field = ''
    } else field += ch
  }
  if (field !== '' || row.length) { row.push(field); out.push(row) }
  const [head, ...body] = out.filter((r) => r.some((v) => v.trim() !== ''))
  if (!head) return []
  const keys = head.map((h) => h.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_'))
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])))
}
