import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { isMoney, toneOf, xlsxBookBlob } from '../src/services/exporters'
import ExportDialog from '../src/components/manage/ExportDialog'

const text = async (blob) => new TextDecoder().decode(new Uint8Array(await blob.arrayBuffer()))
const cols = [
  { key: 'name', label: 'Guest' },
  { key: 'rent', label: 'Rent (₹)' },
  { key: 'rent_status', label: 'Rent status' },
]
const rows = [{ name: 'Asha', rent: 6000, rent_status: 'Paid' }, { name: 'Ravi', rent: 5500, rent_status: 'Pending' }]

describe('styled exports', () => {
  it('knows amount columns and status colours', () => {
    expect(isMoney(cols[1], rows)).toBe(true)
    expect(isMoney(cols[0], rows)).toBe(false)
    expect(isMoney({ key: 'n', label: 'Nights' }, [{ n: 3 }])).toBe(false)
    expect(toneOf(cols[2], rows[0], 'Paid')).toBe('good')
    expect(toneOf(cols[2], rows[1], 'Partially paid')).toBe('warn')
    expect(toneOf({ key: 'status', label: 'Status' }, {}, 'Overdue')).toBe('bad')
    expect(toneOf({ key: 'now', label: 'Now' }, {}, 'Left 3 Dec 2026')).toBe('muted')
    // a name column is never coloured, whatever it says
    expect(toneOf(cols[0], {}, 'New')).toBe(null)
  })

  it('writes a title block, styled header, ₹ format, status colours and a totals row', async () => {
    const t = await text(xlsxBookBlob([{ name: 'Guests', title: 'Guest register', rows, columns: cols }]))
    expect(t).toContain('xl/styles.xml')
    expect(t).toContain('&quot;₹&quot;#,##0')
    expect(t).toContain('Guest register')
    expect(t).toContain('SUBTOTAL(109,B6:B7)</f><v>11500</v>')
    expect(t).toContain('<autoFilter ref="A5:C7"/>')
    expect(t).toContain('state="frozen"')
    expect(t).toContain('FFE3F4EA') // the paid (green) fill
    expect(t).toContain('_xlnm.Print_Titles')
  })

  it('leaves the extras out when switched off', async () => {
    const t = await text(xlsxBookBlob([{ name: 'Guests', rows, columns: cols }], { header: false, totals: false, freeze: false }))
    expect(t).not.toContain('SUBTOTAL')
    expect(t).not.toContain('autoFilter')
    expect(t).toContain('<row r="1" ht="22" customHeight="1"><c r="A1"')
  })
})

describe('export dialog', () => {
  let saved
  let blobs
  beforeEach(() => {
    saved = []
    blobs = []
    localStorage.clear()
    URL.createObjectURL = vi.fn((b) => { blobs.push(b); return 'blob:x' })
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () { saved.push(this.download) })
  })
  afterEach(() => vi.restoreAllMocks())

  it('exports only the chosen sheets and columns, in the chosen format', async () => {
    const onClose = vi.fn()
    render(<ExportDialog title="Guest register" onClose={onClose} sheets={[
      { name: 'Current guests', rows, columns: cols },
      { name: 'Checked out', rows: [], columns: cols },
    ]} />)
    expect(screen.getByText('2 rows · 3 columns · 2 sheets')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('checkbox', { name: /^Checked out/ }))
    await userEvent.click(screen.getByRole('checkbox', { name: /Rent status/ }))
    expect(screen.getByText('2 rows · 2 columns')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('radio', { name: /CSV/ }))
    // CSV is plain: no layout choices
    expect(screen.queryByText('Totals row under amount columns')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Download CSV' }))
    expect(saved[0]).toMatch(/^guest-register-\d{4}-\d{2}-\d{2}\.csv$/)
    const body = await text(blobs[0])
    expect(body).toContain('Guest,Rent (₹)\r\nAsha,6000')
    expect(body).not.toContain('status')
    expect(onClose).toHaveBeenCalled()
    // the format is remembered for next time
    expect(JSON.parse(localStorage.getItem('yolo.export.prefs')).format).toBe('csv')
  })

  it('offers rows shown or all rows and a file name', async () => {
    render(<ExportDialog title="Invoices" onClose={() => {}} scopes={[
      { key: 'shown', label: 'Rows shown now (1)', sheets: [{ name: 'Invoices', rows: rows.slice(0, 1), columns: cols }] },
      { key: 'all', label: 'All rows (2)', sheets: [{ name: 'Invoices', rows, columns: cols }] },
    ]} />)
    expect(screen.getByText('1 row · 3 columns')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('radio', { name: 'All rows (2)' }))
    expect(screen.getByText('2 rows · 3 columns')).toBeInTheDocument()
    const name = screen.getByRole('textbox', { name: /File name/ })
    await userEvent.clear(name)
    await userEvent.type(name, 'December invoices')
    expect(name).toHaveFocus()
    await userEvent.click(screen.getByRole('button', { name: 'Download Excel' }))
    expect(saved[0]).toBe('december-invoices.xlsx')
  })
})
