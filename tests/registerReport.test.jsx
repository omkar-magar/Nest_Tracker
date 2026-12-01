import { describe, expect, it } from 'vitest'
import { xlsxBookBlob } from '../src/services/exporters'
import { isShortStay, registerReport } from '../src/services/registerReport'

const g = (o) => ({ room_no: 'B-101', sort_order: 1, rent_status: 'not_updated', deposit_status: 'not_updated', ...o })

describe('guest register month report', () => {
  const guests = [
    g({ id: 1, name: 'Monthly Old', check_in: '2026-10-05', rent: 6000, rent_paid: 1000, rent_status: 'partially_paid', deposit: 6000, deposit_paid: 6000 }),
    g({ id: 2, name: 'Monthly New', room_no: 'B-102', check_in: '2026-12-01', rent: 5000, rent_status: 'pending', deposit: 5000 }),
    g({ id: 3, name: 'Daily Guest', room_no: 'B-103', check_in: '2026-12-02', expected_checkout: '2026-12-05', rent: 3000, rent_status: 'paid' }),
  ]
  const past = [
    g({ id: 4, name: 'Left In Dec', room_no: 'B-104', check_in: '2026-09-01', checked_out_on: '2026-12-03', rent: 6000, checkout_note: 'Deposit returned' }),
    g({ id: 5, name: 'Short In Nov', room_no: 'B-105', check_in: '2026-11-17', checked_out_on: '2026-11-19', rent: 1400, rent_status: 'paid' }),
    g({ id: 6, name: 'Short Over New Year', room_no: 'B-106', check_in: '2026-11-28', checked_out_on: '2026-12-02', rent: 2000 }),
  ]
  const rooms = ['B-101', 'B-102', 'B-103', 'B-104', 'B-105', 'B-106'].map((room_no) => ({ room_no }))
  const names = (sheet) => sheet.rows.map((x) => x.name)

  it('splits the month into new monthly guests, short stays and check-outs', () => {
    const { sheets, subtitle } = registerReport({ guests, past, rooms, month: '2026-12', today: '2026-12-10' })
    expect(sheets.map((s) => s.name)).toEqual(['Summary', 'Current guests', 'New this month', 'Short stays this month', 'Checked out this month', 'Upcoming stays'])
    expect(names(sheets[1])).toEqual(['Monthly Old', 'Monthly New', 'Daily Guest'])
    expect(names(sheets[2])).toEqual(['Monthly New'])
    // a short stay that started last month but ended this month counts too
    expect(names(sheets[3])).toEqual(['Daily Guest', 'Short Over New Year'])
    expect(names(sheets[4])).toEqual(['Left In Dec', 'Short Over New Year'])
    expect(subtitle).toContain('1 new, 2 short stays, 2 checked out')
  })

  it('works out the money in the summary from amounts and statuses', () => {
    const [summary] = registerReport({ guests, past, rooms, month: '2026-12', today: '2026-12-10' }).sheets
    const v = Object.fromEntries(summary.rows.map((x) => [x.item, x.value]))
    expect(v['Guests staying now']).toBe(3)
    expect(v['Monthly rent expected (staying now)']).toBe('₹11,000')
    expect(v['Rent collected (staying now)']).toBe('₹4,000')
    expect(v['Rent still due (staying now)']).toBe('₹10,000')
    expect(v['Deposits held (staying now)']).toBe('₹6,000')
  })

  it('looks back at another month', () => {
    const { sheets } = registerReport({ guests, past, rooms, month: '2026-11', today: '2026-12-10' })
    expect(names(sheets[3])).toEqual(['Short In Nov', 'Short Over New Year'])
    expect(names(sheets[4])).toEqual(['Short In Nov'])
    expect(isShortStay(g({ check_in: '2026-11-01', expected_checkout: '2027-05-01' }))).toBe(false)
    expect(isShortStay(g({ stay_type: 'pg_daily' }))).toBe(true)
  })

  it('writes one Excel tab per sheet', async () => {
    const blob = xlsxBookBlob([
      { name: 'Summary', rows: [{ a: 1 }], columns: [{ key: 'a', label: 'A' }] },
      { name: 'Checked out this month', rows: [], columns: [{ key: 'b', label: 'B' }] },
    ])
    const text = new TextDecoder().decode(new Uint8Array(await blob.arrayBuffer()))
    expect(text).toContain('<sheet name="Summary" sheetId="1" r:id="rId1"/><sheet name="Checked out this month" sheetId="2" r:id="rId2"/>')
    expect(text).toContain('xl/worksheets/sheet2.xml')
  })

  it('puts booked-ahead guests on their own sheet with the advance and leaves cancelled bookings out', () => {
    const later = g({ id: 7, name: 'Booked Ahead', room_no: 'B-106', check_in: '2026-12-20', rent: 6000, deposit: 6000, rent_paid: 3000 })
    const cancelled = g({ id: 8, name: 'Never Came', room_no: 'B-105', check_in: '2026-12-04', checked_out_on: '2026-12-04', checkout_note: 'Booking cancelled: refunded' })
    const { sheets } = registerReport({ guests: [...guests, later], past: [...past, cancelled], rooms, month: '2026-12', today: '2026-12-10' })
    expect(names(sheets[1])).not.toContain('Booked Ahead')
    expect(names(sheets[5])).toEqual(['Booked Ahead'])
    expect(sheets[5].columns.find((c) => c.key === 'advance').value(later)).toBe(3000)
    expect(sheets[5].columns.find((c) => c.key === 'advance_state').value(later)).toBe('Part')
    expect(names(sheets[4])).not.toContain('Never Came')
    const v = Object.fromEntries(sheets[0].rows.map((x) => [x.item, x.value]))
    expect(v['Guests staying now']).toBe(3)
    expect(v['Advance received for upcoming stays']).toBe('₹3,000')
  })
})
