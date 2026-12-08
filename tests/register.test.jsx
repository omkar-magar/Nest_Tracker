import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/context/AuthContext', () => import('./helpers/authMock.js'))
vi.mock('../src/lib/supabase', () => import('./helpers/supabaseMock.js'))

import { asRole, setAuth } from './helpers/authMock.js'
import { db, resetMock, supabase } from './helpers/supabaseMock.js'
import GuestRegister from '../src/components/register/GuestRegister'
import { roomUse } from '../src/components/dashboard/RoomsBoard'
import { aiChatLinks, aiPrompt, buildPlan, clean, leavingSoon, parseImport, readChangesParam, roomKey, roomSummary, toDate } from '../src/services/register'
import { ymd } from '../src/services/pg'
import * as r from '../src/services/register'

const guest = (id, room_no, name, extra = {}) => ({
  id, property_id: 'P1', room_no, sort_order: id, name, contact: '', rent: 5500, deposit: 5500,
  rent_status: 'not_updated', deposit_status: 'not_updated', check_in: null, expected_checkout: null, notes: '', ...extra,
})
const GUESTS = [
  guest(1, '101', 'Rahul Sinha', { contact: '9876543210', rent_status: 'paid' }),
  guest(2, '101', 'Amit Rao'),
  guest(3, '101', 'Third Bed'),
  guest(4, '102', 'Neha Joshi', { rent: 12000, rent_status: 'pending' }),
]
const ROOMS = ['101', '102', '103'].map((room_no) => ({ room_no, floor: 1 }))

describe('room counts follow the head count', () => {
  it('counts PG rooms with their people, rented rooms and empty rooms', () => {
    const s = roomSummary(GUESTS, ROOMS)
    expect(s).toMatchObject({ totalRooms: 3, people: 4, occupiedRooms: 2, pgRooms: 1, pgPeople: 3, rentedRooms: 1, emptyRooms: 1, rentPending: 1 })
    expect(s.rooms.map((r) => r.kind)).toEqual(['pg', 'rented', 'empty'])
  })
  it('turns a rented room into a PG room when a second guest is added', () => {
    expect(roomSummary([GUESTS[3]], ROOMS).rooms[1].kind).toBe('rented')
    expect(roomSummary([GUESTS[3], guest(9, '102', 'New')], ROOMS).rooms[1]).toMatchObject({ kind: 'pg', people: 2 })
  })
  it('counts a guest alone as PG when marked so, but 2+ guests are PG whatever they are marked', () => {
    expect(roomSummary([{ ...GUESTS[3], room_type: 'pg' }], ROOMS).rooms[1]).toMatchObject({ kind: 'pg', people: 1 })
    expect(roomSummary([{ ...GUESTS[3], room_type: 'pg' }], ROOMS)).toMatchObject({ pgRooms: 1, pgPeople: 1, rentedRooms: 0 })
    expect(roomSummary(GUESTS.map((g) => ({ ...g, room_type: 'rented' })), ROOMS).rooms[0].kind).toBe('pg')
    expect(clean({ room_type: 'pg' })).toEqual({ room_type: 'pg' })
    expect(clean({ room_type: 'x' })).toEqual({ room_type: 'rented' })
  })
  it('does not count an unnamed placeholder as a person, and adds rooms only found in the register', () => {
    const s = roomSummary([guest(5, '103', ''), guest(6, '201', 'Someone')], ROOMS)
    expect(s.rooms.find((r) => r.room_no === '103').kind).toBe('empty')
    expect(s.rooms.find((r) => r.room_no === '201')).toMatchObject({ floor: 2, kind: 'rented' })
  })
  it('splits the bed board into PG and rented rooms', () => {
    const beds = (n, taken) => Array.from({ length: n }, (_, i) => ({ id: `${n}${i}`, is_occupied: i < taken }))
    expect(roomUse([
      { rent_basis: 'bed', beds: beds(3, 2) }, { rent_basis: 'bed', beds: beds(2, 0) }, { rent_basis: 'room', beds: beds(2, 2) },
    ])).toEqual({ pgRooms: 1, pgPeople: 2, rentedRooms: 1, rentedPeople: 2 })
  })
})

describe('values', () => {
  it('reads Indian and ISO dates, money with symbols, and status labels', () => {
    expect(toDate('05/11/2026')).toBe('2026-11-05')
    expect(toDate('2026-11-05T10:00:00Z')).toBe('2026-11-05')
    expect(toDate('soon')).toBeNull()
    expect(clean({ rent: '₹5,500', deposit: '', rent_status: 'Partially Paid', check_in: '', name: ' A ' }))
      .toEqual({ rent: 5500, deposit: null, rent_status: 'partially_paid', check_in: null, name: 'A' })
  })
  it('flags guests leaving within 7 days', () => {
    expect(leavingSoon({ expected_checkout: '2026-11-25' }, 7, '2026-11-21')).toBe(true)
    expect(leavingSoon({ expected_checkout: '2026-12-25' }, 7, '2026-11-21')).toBe(false)
    expect(leavingSoon({ expected_checkout: null }, 7, '2026-11-21')).toBe(false)
  })
})

describe('change links', () => {
  const roomNos = ROOMS.map((r) => r.room_no)
  it('builds the ops from the old link format too (flat, "Paid", delete)', () => {
    const plan = buildPlan([
      { op: 'update', match: { flat: '101', name: 'rahul sinha' }, set: { rent_status: 'Pending' } },
      { op: 'add', flat: '103', name: 'New Guest', contact: '9876500000', rent: '6000', rent_status: 'Paid' },
      { op: 'delete', match: { room_no: '102', name: 'Neha Joshi' } },
    ], GUESTS, roomNos, '2026-11-21')
    expect(plan.items.every((i) => i.ok)).toBe(true)
    expect(plan.ops).toEqual([
      { op: 'update', id: 1, set: { rent_status: 'pending' } },
      { op: 'add', set: { room_no: '103', name: 'New Guest', contact: '9876500000', rent: 6000, rent_status: 'paid' } },
      { op: 'checkout', id: 4, date: '2026-11-21', note: '' },
    ])
    expect(plan.items[2].text).toBe('Check out Neha Joshi (room 102) on 2026-11-21')
  })
  it('skips items it cannot place, with the reason', () => {
    const plan = buildPlan([
      { op: 'update', match: { room_no: '101' }, set: { notes: 'x' } },
      { op: 'add', set: { room_no: '999', name: 'X' } },
      { op: 'update', match: { name: 'Rahul' }, set: { rent_status: 'paid' } },
      { op: 'update', match: { name: 'Neha' }, set: { payment: 'Paid' } },
    ], GUESTS, roomNos)
    expect(plan.ops).toEqual([])
    expect(plan.items.map((i) => i.err)).toEqual([
      expect.stringMatching(/3 guests match/), 'Unknown room "999"', 'Already set, no change', expect.stringMatching(/rent_status/)])
  })
  it('writes one prompt with the wing link, today, rooms and the guests without phone numbers', () => {
    const base = 'https://x.test/admin/register?wing=P1'
    const guests = [...GUESTS.slice(0, 3), { ...GUESTS[3], notes: 'Father +91 98220 12345, paid 3000 of 5500' }]
    const t = aiPrompt({ base, wing: 'P1', roomNos, rooms: ROOMS, guests, today: '2026-11-30' })
    expect(t).toContain('https://x.test/admin/register?wing=P1&changes=')
    expect(t).toContain('Today is 2026-11-30')
    expect(t).toMatch(/101: PG, 3\n102: Rented, 1\n103: empty/)
    expect(t).toContain('101 | Rahul Sinha | - | 5500 | - | Paid')
    expect(t).toContain('102 | Neha Joshi | - | 12000 | - | Pending | 5500 | - | Not updated | - | - | Father [number], paid 3000 of 5500')
    expect(t).toContain('Columns (field: meaning)')
    expect(t).toContain('FROM A SHEET')
    expect(t).not.toMatch(/9876543210|98220/)
    // the example link round-trips through the link reader
    const ex = t.match(/Example link: (\S+)/)[1]
    expect(buildPlan(readChangesParam(new URL(ex).search), GUESTS, roomNos).items[0].err).toBe('No guest found for {"room_no":"101","name":"Full Name"}')
  })
  it('opens the prompt in ChatGPT and Claude', () => {
    const l = aiChatLinks('hi there & more')
    expect(l.chatgpt).toBe('https://chatgpt.com/?q=hi%20there%20%26%20more')
    expect(l.claude).toBe('https://claude.ai/new?q=hi%20there%20%26%20more')
  })
})

describe('import from the old page', () => {
  it('maps the backup, skips duplicates and blanks, and offers deleted guests as past guests', () => {
    const backup = {
      guests: [
        { flat: '101', type: 'PG (Bed Wise)', name: 'Rahul Sinha', contact: '9876543210', rent: '5500', deposit: '5,500', rent_status: 'Paid', deposit_status: 'Pending', notes: '' },
        { flat: '102', type: 'Rented Flat', name: 'Old Format', contact: '12345', rent: 'monthly 8k', payment: 'Partially Paid' },
        { flat: '103', type: 'Empty', name: '', contact: '' },
        { flat: '', name: 'No Room' },
      ],
      history: [
        { op: 'DELETE', changed_at: '2026-09-14T08:00:00Z', old_row: { flat: '104', name: 'Gone Guest', rent: '5000' } },
        { op: 'UPDATE', changed_at: '2026-09-15T08:00:00Z', old_row: { flat: '101', name: 'x' }, new_row: {} },
      ],
    }
    const out = parseImport(backup, [{ room_no: '101', name: 'RAHUL SINHA' }])
    expect(out.skipped).toEqual(['Row 1: Rahul Sinha (room 101) is already in the register', 'Row 4: no room'])
    expect(out.ops).toEqual([{ op: 'add', set: expect.objectContaining({
      room_no: '102', name: 'Old Format', contact: '', rent: null, rent_status: 'partially_paid', deposit_status: 'partially_paid',
      notes: 'Rent: monthly 8k · Contact: 12345',
    }) }])
    expect(out.past).toEqual([{ op: 'add', set: expect.objectContaining({ room_no: '104', name: 'Gone Guest', rent: 5000, checked_out_on: '2026-09-14' }) }])
  })
  it('reads CSV rows with the export headers', () => {
    const out = parseImport([{ room: '201', guest: 'Csv Guest', rent_: '7000', check_in: '01/10/2026', expected_check_out: '31/12/2026' }])
    expect(out.ops[0].set).toMatchObject({ room_no: '201', name: 'Csv Guest', rent: 7000, check_in: '2026-10-01', expected_checkout: '2026-12-31' })
  })
})

const show = (ui, route = '/staff/manager') => render(<MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>)

beforeEach(() => {
  resetMock()
  setAuth()
  localStorage.clear()
  db.tables.properties = { data: [{ id: 'P1', name: 'Nest Tracker' }], error: null }
  db.rpcs.my_property_ids = { data: ['P1'], error: null }
  db.tables.rooms = { data: ROOMS, error: null }
  db.tables.register_guests = { data: GUESTS, error: null }
})

describe('guest register screen', () => {
  it('shows the PG / rented split and each room with its head count', async () => {
    asRole('manager')
    show(<GuestRegister />)
    await userEvent.click(await screen.findByRole('button', { name: 'By room' }))
    expect(await screen.findByText('PG · 3 people')).toBeInTheDocument()
    expect(screen.getByText('Rented · 1 person')).toBeInTheDocument()
    expect(screen.getByText('Empty')).toBeInTheDocument()
    expect(screen.getByText('Rooms occupied').nextSibling).toHaveTextContent('2/3')
    expect(screen.getByText('3 people sharing')).toBeInTheDocument()
  })

  it('opens the AI prompt in ChatGPT or Claude with this wing in the change link', async () => {
    asRole('manager')
    const user = userEvent.setup()
    show(<GuestRegister />)
    await user.click(await screen.findByRole('tab', { name: 'Import and AI link' }))
    const gpt = screen.getByRole('link', { name: 'Open in ChatGPT' })
    expect(gpt).toHaveAttribute('target', '_blank')
    const prompt = new URL(gpt.href).searchParams.get('q')
    expect(prompt).toContain('/admin/register?wing=P1&changes=')
    expect(prompt).toContain('Rahul Sinha')
    expect(prompt).not.toContain('9876543210')
    expect(new URL(screen.getByRole('link', { name: 'Open in Claude' }).href).searchParams.get('q')).toBe(prompt)
  })

  it('asks for a check-out date (today by default) instead of deleting', async () => {
    asRole('manager')
    const user = userEvent.setup()
    show(<GuestRegister />)
    const row = (await screen.findByText('Neha Joshi')).closest('tr')
    expect(within(row).queryByRole('button', { name: 'Check out' })).not.toBeInTheDocument()
    await user.click(within(row).getByRole('button', { name: 'Details, Neha Joshi' }))
    await user.click(within(screen.getByRole('dialog', { name: 'Guest details: Neha Joshi' })).getByRole('button', { name: 'Check out' }))
    const dialog = screen.getByRole('dialog', { name: 'Check out Neha Joshi' })
    expect(within(dialog).getByLabelText('Check-out date *')).toHaveValue(ymd())
    await user.type(within(dialog).getByLabelText('Note (optional)'), 'Deposit returned')
    await user.click(within(dialog).getByRole('button', { name: 'Check out' }))
    await waitFor(() => expect(supabase.rpc).toHaveBeenCalledWith('register_checkout', { p_id: 4, p_date: ymd(), p_note: 'Deposit returned' }))
    await waitFor(() => expect(screen.queryByText('Neha Joshi')).not.toBeInTheDocument())
    expect(screen.getByText('Rented rooms', { selector: 'p' }).nextSibling).toHaveTextContent('0')
  })

  it('lists every guest as a table row, with the room cards as the other view', async () => {
    asRole('manager')
    const user = userEvent.setup()
    show(<GuestRegister />)
    const table = await screen.findByRole('table', { name: 'Guest register' })
    expect(within(table).getByRole('columnheader', { name: 'Expected check-out' })).toBeInTheDocument()
    const rahul = within(table).getByText('Rahul Sinha').closest('tr')
    expect(rahul).toHaveTextContent('9876543210')
    expect(within(rahul).getByText('Paid')).toBeInTheDocument()
    expect(within(table).getByText('PG · 3')).toBeInTheDocument()
    expect(within(table).queryByText('No guest')).not.toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Room type'), 'empty')
    expect(within(screen.getByRole('table', { name: 'Guest register' })).getByText('No guest')).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Room type'), '')
    await user.click(screen.getByRole('button', { name: 'By room' }))
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Room 101' })).toBeInTheDocument()
    expect(localStorage.getItem('yolo.register.view')).toBe('rooms')
    await user.click(screen.getByRole('button', { name: 'List' }))
    expect(screen.getByRole('table', { name: 'Guest register' })).toBeInTheDocument()
  })

  it('keeps list rows short and edits the rest in a Details popup', async () => {
    asRole('manager')
    const user = userEvent.setup()
    show(<GuestRegister />)
    const table = await screen.findByRole('table', { name: 'Guest register' })
    const heads = within(table).getAllByRole('columnheader')
    expect(heads.map((h) => h.textContent)).toEqual(['Sr', 'Room', 'Type', 'Guest', 'Contact', 'Rent status', 'Check-in', 'Expected check-out', 'Details'])
    // phones keep room, name and rent status; the name opens Details there, so no sticky column covers the status
    expect(heads.filter((h) => !h.className.includes('hidden')).map((h) => h.textContent)).toEqual(['Room', 'Guest', 'Rent status'])
    expect(within(table).getByRole('button', { name: 'Amit Rao' })).toHaveAttribute('aria-haspopup', 'dialog')
    expect(within(table).queryByRole('button', { name: /Add guest to room|Check out/ })).not.toBeInTheDocument()
    await user.click(within(table).getByRole('button', { name: 'Details, Amit Rao' }))
    const dialog = screen.getByRole('dialog', { name: 'Guest details: Amit Rao' })
    const deposit = within(dialog).getByLabelText('Deposit (₹)')
    expect(deposit).toHaveValue(5500)
    await user.clear(deposit)
    await user.type(deposit, '6000')
    await user.tab()
    await waitFor(() => expect(supabase.from).toHaveBeenCalledWith('register_guests'))
    expect(await within(dialog).findByText('Saved')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Deposit paid (₹)')).toHaveFocus()
    await user.click(within(dialog).getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('lets a guest alone pick PG or rented; a shared room stays PG', async () => {
    asRole('manager')
    const user = userEvent.setup()
    show(<GuestRegister />)
    const table = await screen.findByRole('table', { name: 'Guest register' })
    await user.click(within(table).getByRole('button', { name: 'Details, Rahul Sinha' }))
    let dialog = screen.getByRole('dialog', { name: 'Guest details: Rahul Sinha' })
    expect(within(dialog).queryByLabelText('Room type')).not.toBeInTheDocument()
    expect(dialog).toHaveTextContent('Rooms with 2 or more guests are always PG')
    await user.click(within(dialog).getByRole('button', { name: 'Done' }))
    await user.click(within(table).getByRole('button', { name: 'Details, Neha Joshi' }))
    dialog = screen.getByRole('dialog', { name: 'Guest details: Neha Joshi' })
    const type = within(dialog).getByLabelText('Room type')
    expect(type).toHaveValue('rented')
    await user.selectOptions(type, 'pg')
    expect(await within(dialog).findByText('Saved')).toBeInTheDocument()
    expect(supabase.from).toHaveBeenCalledWith('register_guests')
    expect(within(table).getByText('PG · 1')).toBeInTheDocument()
    expect(screen.getByText('Rented rooms', { selector: 'p' }).nextSibling).toHaveTextContent('0')
  })

  it('shows the details read-only to a caretaker', async () => {
    asRole('employee')
    const user = userEvent.setup()
    show(<GuestRegister />)
    await user.click(await screen.findByRole('button', { name: 'Details, Rahul Sinha' }))
    const dialog = screen.getByRole('dialog', { name: 'Guest details: Rahul Sinha' })
    expect(dialog).toHaveTextContent('9876543210')
    expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Check out' })).not.toBeInTheDocument()
  })

  it('filters by rent status', async () => {
    asRole('manager')
    const user = userEvent.setup()
    show(<GuestRegister />)
    await screen.findByText('Rahul Sinha')
    await user.selectOptions(screen.getByLabelText('Rent status'), 'pending')
    expect(screen.getByText('Showing 1 of 4 entries')).toBeInTheDocument()
    expect(screen.queryByText('Rahul Sinha')).not.toBeInTheDocument()
  })

  it('is read-only for a caretaker', async () => {
    asRole('employee')
    show(<GuestRegister />)
    await screen.findByText('Rahul Sinha')
    expect(screen.queryByRole('button', { name: '+ Add guest' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Check out' })).not.toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Change history' })).not.toBeInTheDocument()
  })

  it('opens a change link on the register tab and applies it only after review', async () => {
    asRole('manager')
    const user = userEvent.setup()
    const changes = encodeURIComponent(JSON.stringify([{ op: 'update', match: { room_no: '101', name: 'Amit Rao' }, set: { rent_status: 'paid' } }]))
    show(<GuestRegister />, `/staff/manager/register?changes=${changes}`)
    const dialog = await screen.findByRole('dialog', { name: 'Review changes from link' })
    expect(within(dialog).getByText(/rent status not_updated → paid/)).toBeInTheDocument()
    expect(supabase.rpc).not.toHaveBeenCalledWith('register_apply', expect.anything())
    await user.click(within(dialog).getByRole('button', { name: 'Apply 1 change' }))
    await waitFor(() => expect(supabase.rpc).toHaveBeenCalledWith('register_apply',
      { p_property: 'P1', p_ops: [{ op: 'update', id: 2, set: { rent_status: 'paid' } }], p_import: false }))
    expect(await screen.findByText('1 change applied from link.')).toBeInTheDocument()
  })
})

describe('buildings with wings', () => {
  it('names rooms by wing and reads the floor from the number', () => {
    expect(roomKey({ wing: 'A', room_no: '101' })).toBe('A-101')
    expect(roomKey({ wing: null, room_no: '101' })).toBe('101')
    const s = roomSummary([guest(1, 'A-101', 'X'), guest(2, 'B-101', 'Y'), guest(3, 'B-101', 'Z')], [])
    expect(s.rooms.map((r) => [r.room_no, r.floor, r.kind])).toEqual([['A-101', 1, 'rented'], ['B-101', 1, 'pg']])
  })
  it('imports old room numbers into the chosen wing', () => {
    const out = parseImport({ guests: [{ flat: '305', name: 'Wing Guest' }], history: [{ op: 'DELETE', changed_at: '2026-11-18T00:00:00Z', old_row: { flat: '101', name: 'Gone' } }] },
      [{ room_no: 'A-305', name: 'Other' }], { wing: 'A' })
    expect(out.ops[0].set.room_no).toBe('A-305')
    expect(out.past[0].set.room_no).toBe('A-101')
  })
})

describe('amounts paid and space', () => {
  it('reads Excel-style flat types and amounts', () => {
    expect(['Hall', '2 Sharing Hall', '3 Sharing Bedroom', 'Full Flat (4 PG Setup)', '1 BHK', 'Unfurnished Flat', 'unfurnished_flat', '3 Sharing', '']
      .map(r.toSpace)).toEqual(['hall', 'hall', 'bedroom', 'flat', 'flat', 'unfurnished_flat', 'unfurnished_flat', null, null])
    expect(r.clean({ rent_paid: 'Rs 1,000', deposit_paid: '', space: 'Bedroom' })).toEqual({ rent_paid: 1000, deposit_paid: null, space: 'bedroom' })
  })

  it('adds up rupees still due from amounts, or the full amount when only marked pending', () => {
    const g = (o) => ({ name: 'X', room_no: '101', ...o })
    const sum = r.roomSummary([
      g({ rent: 6000, rent_paid: 1000, rent_status: 'partially_paid', deposit: 6000, deposit_paid: 0 }),
      g({ rent: 5000, rent_status: 'pending' }),
      g({ rent: 5000, rent_status: 'partially_paid' }),
      g({ rent: 5000, rent_paid: 7000, rent_status: 'paid' }),
    ])
    expect(sum.rentDue).toBe(10000)
    expect(sum.depositDue).toBe(6000)
  })

  it('imports paid amounts and space from a CSV and checks them in change links', () => {
    const { ops } = r.parseImport([{ room: '604', name: 'Anmol', rent_: '5700', rent_paid_: '1000', space: '2 Sharing Hall' }], [], { wing: 'B' })
    expect(ops[0].set).toMatchObject({ room_no: 'B-604', rent: 5700, rent_paid: 1000, space: 'hall' })
    const plan = r.buildPlan([{ op: 'add', set: { room_no: '101', name: 'Y', space: 'garage' } }], [], ['101'])
    expect(plan.items[0].err).toMatch(/Invalid space/)
  })
})

describe('notes tab', () => {
  const NOTES = [
    { id: 1, property_id: 'P1', section: 'no_room', title: 'Swapnil Khatik', contact: '9309173485', amount: 1000, due_on: '2026-12-10', body: '2 sharing hall', done: false, created_by_name: 'Owner', created_at: '2026-12-01T10:00:00Z' },
    { id: 2, property_id: 'P1', section: 'cancelled', title: 'Old Booking', contact: '', amount: 1000, due_on: null, body: '', done: true, created_by_name: '', created_at: '2026-11-20T10:00:00Z' },
  ]

  it('shows every section, hides done notes until asked, and is only for owner and managers', async () => {
    db.tables.register_notes = { data: NOTES, error: null }
    asRole('manager')
    const user = userEvent.setup()
    show(<GuestRegister />)
    await user.click(await screen.findByRole('tab', { name: 'Notes' }))
    for (const s of r.NOTE_SECTIONS) expect(await screen.findByRole('heading', { name: new RegExp(s.title) })).toBeInTheDocument()
    expect(screen.getByText('Swapnil Khatik')).toBeInTheDocument()
    expect(screen.getByText('₹1,000')).toBeInTheDocument()
    expect(screen.queryByText('Old Booking')).not.toBeInTheDocument()
    await user.click(screen.getByLabelText('Show done (1)'))
    expect(screen.getByText('Old Booking')).toBeInTheDocument()
  })

  it('moves a room-not-decided note into the register with its details filled in', async () => {
    db.tables.register_notes = { data: NOTES, error: null }
    asRole('manager')
    const user = userEvent.setup()
    show(<GuestRegister />)
    await user.click(await screen.findByRole('tab', { name: 'Notes' }))
    await user.click(await screen.findByRole('button', { name: 'Add to register' }))
    const dialog = screen.getByRole('dialog', { name: 'Add guest' })
    expect(within(dialog).getByLabelText(/Guest name/)).toHaveValue('Swapnil Khatik')
    expect(within(dialog).getByLabelText(/Contact/)).toHaveValue('9309173485')
    expect(within(dialog).getByLabelText(/Rent paid/)).toHaveValue(1000)
    expect(within(dialog).getByLabelText(/Check-in/)).toHaveValue('2026-12-10')
  })

  it('has no Notes tab for a caretaker', async () => {
    asRole('employee')
    show(<GuestRegister />)
    await screen.findByRole('tab', { name: 'Current guests' })
    expect(screen.queryByRole('tab', { name: 'Notes' })).not.toBeInTheDocument()
  })

  it('cleans a note before saving', () => {
    expect(r.cleanNote({ section: 'nope', title: ' Swapnil ', contact: '93091 73485', amount: '₹1,000', due_on: '10/12/2026' }))
      .toEqual({ section: 'other', title: 'Swapnil', contact: '9309173485', amount: 1000, due_on: '2026-12-10', body: '' })
    expect(() => r.cleanNote({ title: '' })).toThrow(/name or subject/)
    expect(() => r.cleanNote({ title: 'X', contact: '123' })).toThrow(/10 digits/)
  })
})

describe('upcoming stays (booked ahead)', () => {
  const inDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d) }
  const future = (extra = {}) => guest(7, '103', 'Future Guest', { check_in: inDays(10), rent: 6000, deposit: 6000, rent_paid: 2000, deposit_paid: 0, ...extra })

  it('knows a booked-ahead guest and their advance', () => {
    expect(r.isUpcoming(future())).toBe(true)
    expect(r.isUpcoming(guest(8, '103', 'Today', { check_in: ymd() }))).toBe(false)
    expect(r.isUpcoming(guest(9, '103', '', { check_in: inDays(3) }))).toBe(false)
    expect(r.advancePaid(future())).toBe(2000)
    expect(r.advancePaid(future({ rent_paid: null, rent_status: 'paid', deposit_paid: 1500 }))).toBe(7500)
  })

  it('keeps them off the current list and room counts and lists them with the advance', async () => {
    asRole('manager')
    db.tables.register_guests = { data: [...GUESTS, future(), guest(8, '102', 'Second Later', { check_in: inDays(3) })], error: null }
    const user = userEvent.setup()
    show(<GuestRegister />)
    // room 102 stays rented (Neha alone) and 103 empty: the future guests don't count yet
    expect(await screen.findByText('Rooms occupied')).toBeInTheDocument()
    expect(screen.getByText('Rooms occupied').nextSibling).toHaveTextContent('2/3')
    expect(screen.queryByText('Future Guest')).not.toBeInTheDocument()
    expect(screen.getByText(/2 booked-ahead guests are not counted here/)).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'See upcoming stays' }))
    expect(screen.getByRole('tab', { name: 'Upcoming stays (2)', selected: true })).toBeInTheDocument()
    expect(screen.getByText('Advance received').nextSibling).toHaveTextContent('₹2,000')
    expect(screen.getByText('Arriving in 7 days').nextSibling).toHaveTextContent('1')
    const row = screen.getByText('Future Guest').closest('tr')
    expect(within(row).getByText('Part')).toBeInTheDocument()
    expect(within(row).getByText('Empty now')).toBeInTheDocument()
    expect(within(screen.getByText('Second Later').closest('tr')).getByText('None')).toBeInTheDocument()
  })

  it('cancels a booking with a note about the advance instead of checking out', async () => {
    asRole('manager')
    db.tables.register_guests = { data: [...GUESTS, future()], error: null }
    db.rpcs.register_checkout = { data: null, error: null }
    const user = userEvent.setup()
    show(<GuestRegister />)
    await user.click(await screen.findByRole('tab', { name: 'Upcoming stays (1)' }))
    await user.click(screen.getByRole('button', { name: /Future Guest/ }))
    await user.click(within(screen.getByRole('dialog', { name: 'Guest details: Future Guest' })).getByRole('button', { name: 'Cancel booking' }))
    const dialog = screen.getByRole('dialog', { name: 'Cancel booking: Future Guest' })
    await user.type(within(dialog).getByLabelText('What happened to the advance? *'), 'refunded')
    await user.click(within(dialog).getByRole('button', { name: 'Cancel booking' }))
    await waitFor(() => expect(supabase.rpc).toHaveBeenCalledWith('register_checkout', { p_id: 7, p_date: inDays(10), p_note: 'Booking cancelled: refunded' }))
  })

  it('lets the manager pick the room type for a booked-ahead guest', async () => {
    asRole('manager')
    db.tables.register_guests = { data: [...GUESTS, future({ room_type: 'pg' })], error: null }
    const user = userEvent.setup()
    show(<GuestRegister />)
    await user.click(await screen.findByRole('tab', { name: 'Upcoming stays (1)' }))
    expect(within(screen.getByText('Future Guest').closest('tr')).getByText('PG')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /Future Guest/ }))
    // alone in an empty room today, yet the type can be set
    expect(within(screen.getByRole('dialog', { name: 'Guest details: Future Guest' })).getByLabelText('Room type')).toHaveValue('pg')
  })

  it('asks for room type when adding a guest who checks in later', async () => {
    asRole('manager')
    const user = userEvent.setup()
    show(<GuestRegister />)
    await user.click(await screen.findByRole('button', { name: '+ Add guest' }))
    const dialog = screen.getByRole('dialog', { name: 'Add guest' })
    await user.type(within(dialog).getByLabelText(/Guest name/), 'Later Guest')
    expect(within(dialog).queryByLabelText(/Room type/)).not.toBeInTheDocument()
    const date = within(dialog).getByLabelText(/Check-in date/)
    await user.clear(date)
    await user.type(date, inDays(5))
    expect(within(dialog).getByLabelText(/Room type/)).toBeInTheDocument()
  })
})
