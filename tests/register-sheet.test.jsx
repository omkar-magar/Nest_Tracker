import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/context/AuthContext', () => import('./helpers/authMock.js'))
vi.mock('../src/lib/supabase', () => import('./helpers/supabaseMock.js'))

import { asRole, setAuth } from './helpers/authMock.js'
import { db, opArgs, queryFor, resetMock, supabase } from './helpers/supabaseMock.js'
import GuestSheet from '../src/components/register/GuestSheet'
import GuestRegister from '../src/components/register/GuestRegister'
import AppFrame from '../src/components/dashboard/AppFrame'
import { sheetChanges, sheetError } from '../src/services/register'

const guest = (id, room_no, name, extra = {}) => ({
  id, property_id: 'P1', room_no, sort_order: id, name, contact: '', rent: 5500, deposit: 5500, rent_paid: null, deposit_paid: null,
  rent_status: 'not_updated', deposit_status: 'not_updated', check_in: null, expected_checkout: null, notes: '', space: null,
  room_type: 'rented', due_date: null, ...extra,
})
const GUESTS = [guest(1, '101', 'Rahul Sinha', { contact: '9876543210' }), guest(2, '102', 'Neha Joshi', { rent: 12000 })]

describe('sheet changes', () => {
  it('sends only the cells that really changed, cleaned, and due dates on their own', () => {
    const p = sheetChanges(GUESTS, {
      1: { name: 'Rahul Sinha', rent: '₹6,000', due_date: '2026-12-05' },
      2: { notes: ' ' },
    })
    expect(p.ops).toEqual([{ op: 'update', id: 1, set: { rent: 6000 } }])
    expect(p.dueDates).toEqual([{ id: 1, due_date: '2026-12-05' }])
    expect(p.count).toBe(2)
    expect(p.errors).toEqual({})
  })
  it('flags bad cells and does not send them', () => {
    const p = sheetChanges(GUESTS, { 1: { contact: '12345', rent: 'abc', room_no: '' } })
    expect(p.errors).toEqual({ '1:contact': 'Exactly 10 digits', '1:rent': 'Numbers only', '1:room_no': 'Room is required' })
    expect(p.ops).toEqual([])
  })
  it('adds new rows that have something typed, and needs a room for them', () => {
    const p = sheetChanges(GUESTS, {}, [
      { key: 'n1', room_no: '103', name: 'New Guest', rent: '7000' },
      { key: 'n2', room_no: '' },
      { key: 'n3', room_no: '', name: 'No Room' },
    ])
    expect(p.ops).toEqual([{ op: 'add', set: { room_no: '103', name: 'New Guest', rent: 7000 } }])
    expect(p.errors).toEqual({ 'n3:room_no': 'Room is required' })
    expect(sheetError('check_in', '31/12/2026')).toBe('')
  })
})

const show = (ui) => render(<MemoryRouter initialEntries={['/admin/register/sheet']}>{ui}</MemoryRouter>)

beforeEach(() => {
  resetMock()
  setAuth()
  db.tables.properties = { data: [{ id: 'P1', name: 'Nest Tracker' }], error: null }
  db.rpcs.my_property_ids = { data: ['P1'], error: null }
  db.tables.rooms = { data: ['101', '102', '103'].map((room_no) => ({ room_no, floor: 1 })), error: null }
  db.tables.register_guests = { data: GUESTS, error: null }
})

describe('sheet editor', () => {
  it('edits several cells and saves them together through register_apply', async () => {
    const user = userEvent.setup()
    show(<GuestSheet pid="P1" />)
    const rent = await screen.findByRole('textbox', { name: 'Rent (₹), Neha Joshi' })
    await user.clear(rent)
    await user.type(rent, '13000')
    await user.selectOptions(screen.getByRole('combobox', { name: 'Rent status, Rahul Sinha' }), 'paid')
    expect(supabase.rpc).not.toHaveBeenCalledWith('register_apply', expect.anything())
    await user.click(screen.getByRole('button', { name: 'Save 2 changes' }))
    await waitFor(() => expect(supabase.rpc).toHaveBeenCalledWith('register_apply', {
      p_property: 'P1', p_import: false,
      p_ops: [{ op: 'update', id: 1, set: { rent_status: 'paid' } }, { op: 'update', id: 2, set: { rent: 13000 } }],
    }))
    expect(await screen.findByText(/Saved 2 changes/)).toBeInTheDocument()
  })

  it('blocks saving while a cell is wrong and marks it', async () => {
    const user = userEvent.setup()
    show(<GuestSheet pid="P1" />)
    const contact = await screen.findByRole('textbox', { name: 'Contact, Neha Joshi' })
    await user.type(contact, '123')
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('1 cell needs fixing first')
    expect(contact).toHaveAttribute('aria-invalid', 'true')
    expect(supabase.rpc).not.toHaveBeenCalledWith('register_apply', expect.anything())
  })

  it('adds a new row and saves the rent due date separately', async () => {
    const user = userEvent.setup()
    show(<GuestSheet pid="P1" />)
    await screen.findByRole('textbox', { name: 'Guest name, Rahul Sinha' })
    await user.click(screen.getByRole('button', { name: '+ Add row' }))
    await user.selectOptions(screen.getByRole('combobox', { name: 'Room, new row' }), '103')
    await user.type(screen.getByRole('textbox', { name: 'Guest name, new row' }), 'Asha')
    const due = screen.getByLabelText('Rent due date, Rahul Sinha')
    await user.type(due, '2026-12-05')
    await user.click(screen.getByRole('button', { name: 'Save 2 changes' }))
    await waitFor(() => expect(supabase.rpc).toHaveBeenCalledWith('register_apply', {
      p_property: 'P1', p_import: false, p_ops: [{ op: 'add', set: { room_no: '103', name: 'Asha' } }],
    }))
    await waitFor(() => expect(queryFor('register_guests').some((q) => opArgs(q, 'update')?.[0]?.due_date === '2026-12-05')).toBe(true))
  })

  it('is linked from the register for owner and managers', async () => {
    asRole('manager')
    render(<MemoryRouter initialEntries={['/staff/manager/register']}><GuestRegister /></MemoryRouter>)
    expect(await screen.findByRole('link', { name: 'Edit as sheet' })).toHaveAttribute('href', '/admin/register/sheet?wing=P1')
  })
})

describe('room type in the sheet follows the register', () => {
  it('shows PG for rooms with 2+ guests and a choice for a guest alone, updating as rooms are edited', async () => {
    const user = userEvent.setup()
    db.tables.register_guests = { data: [...GUESTS, guest(3, '101', 'Amit Rao')], error: null }
    show(<GuestSheet pid="P1" />)
    await screen.findByRole('textbox', { name: 'Guest name, Amit Rao' })
    expect(screen.getAllByText('PG · 2 people')).toHaveLength(2)
    expect(screen.queryByRole('combobox', { name: 'Room type, Rahul Sinha' })).not.toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Room type, Neha Joshi' })).toHaveValue('rented')
    // moving Amit to 102 makes Neha's room PG and leaves Rahul alone
    await user.selectOptions(screen.getByRole('combobox', { name: 'Room, Amit Rao' }), '102')
    expect(screen.getByRole('combobox', { name: 'Room type, Rahul Sinha' })).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Room type, Neha Joshi' })).not.toBeInTheDocument()
  })
})

describe('sidebar on PC', () => {
  it('folds away and comes back, remembered on the device', async () => {
    const user = userEvent.setup()
    localStorage.clear()
    asRole('manager')
    render(<MemoryRouter><AppFrame title="T" nav={() => <p>Menu items</p>}>Body</AppFrame></MemoryRouter>)
    const menu = screen.getByRole('complementary', { name: 'Menu' })
    expect(menu.className).not.toContain('lg:hidden')
    await user.click(screen.getByRole('button', { name: 'Hide menu' }))
    expect(menu.className).toContain('lg:hidden')
    expect(localStorage.getItem('yolo.menu.folded')).toBe('1')
    await user.click(screen.getByRole('button', { name: 'Show menu' }))
    expect(menu.className).not.toContain('lg:hidden')
  })
})
