import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../src/context/AuthContext', () => import('./helpers/authMock.js'))
vi.mock('../src/lib/supabase', () => import('./helpers/supabaseMock.js'))

import { asRole, setAuth } from './helpers/authMock.js'
import { db, resetMock, supabase } from './helpers/supabaseMock.js'
import App from '../src/App'
import ManagerDashboard from '../src/pages/staff/ManagerDashboard'
import { homeFor } from '../src/components/Navbar'
import { ownLink } from '../src/components/manage/base'
import { Where } from './helpers/render.jsx'

const day = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10) }
const go = (route) => render(<MemoryRouter initialEntries={[route]}><App /><Where /></MemoryRouter>)

beforeEach(() => {
  resetMock()
  setAuth()
  document.head.innerHTML = ''
  db.tables.rooms = { data: [], error: null }
  db.tables.attendance = { data: null, error: null }
  db.rpcs.owner_dashboard = { data: {
    beds: { total: 10, occupied: 7, vacant: 3, reserved: 0, occupancy_pct: 70 },
    money: { collected: 50000, pending: 12000, overdue: 4000 },
    complaints: { open: 2, overdue: 1 },
    upcoming_checkins: [{ date: day(2), name: 'Ravi Kumar', bed: '101-A' }, { date: day(20), name: 'Later Guest', bed: '102-B' }],
    upcoming_checkouts: [{ date: day(3), name: 'Meera Shah', room: '103', customer_id: 'c1' }],
  }, error: null }
  db.rpcs.register_summary = { data: {
    totals: { guests: 68, rooms_total: 80, rooms_occupied: 36, occupancy_pct: 45, pg_rooms: 20, pg_people: 52, rented_rooms: 16,
      empty_rooms: 44, rent_roll: 600000, rent_paid: 500000, rent_pending: 30000, rent_pending_guests: 9, rent_partial_guests: 3 },
    properties: [{ id: 'P1', name: 'A wing' }, { id: 'P2', name: 'B wing' }],
    leaving: [{ id: 5, name: 'Kiran Rao', room: 'A-305', date: day(1) }, { id: 6, name: 'Far Off', room: 'A-306', date: day(30) }],
    rent_pending: [{ id: 9, property_id: 'P2', name: 'Sara Ali', room: 'B-101', rent: 7000, rent_status: 'partially_paid' }],
    recent: [],
  }, error: null }
})

describe('/staff picks a page by role and designation', () => {
  it('a manager opening /staff is sent to the guest register in their own app', async () => {
    asRole('manager')
    go('/staff')
    const nav = await screen.findByRole('navigation', { name: 'Modules' })
    expect(screen.getByTestId('where')).toHaveTextContent('/staff/manager/register')
    expect(within(nav).getByRole('link', { name: 'Guest register' })).toHaveAttribute('href', '/staff/manager/register')
  })
  it('the manager app menu has only manager modules and no way into /admin', async () => {
    asRole('manager')
    go('/staff/manager/day')
    expect(await screen.findByRole('heading', { level: 1, name: 'My day' })).toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: 'Modules' })
    expect(within(nav).getByRole('link', { name: 'My day' })).toHaveAttribute('href', '/staff/manager/day')
    for (const name of ['Settings & users', 'Recent activity', 'Registrations', 'Website & bookings']) {
      expect(within(nav).queryByRole('link', { name })).not.toBeInTheDocument()
    }
    const hrefs = screen.getAllByRole('link').map((l) => l.getAttribute('href'))
    expect(hrefs.filter((h) => h?.startsWith('/admin'))).toEqual([])
    expect(screen.getByRole('tab', { name: 'Today' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'Team' })).toBeInTheDocument()
  })
  it('a caretaker lands on the caretaker page', async () => {
    asRole('employee')
    db.tables.staff_members = { data: { id: 's1', full_name: 'Test User', designation: 'caretaker', property_id: 'P1' }, error: null }
    db.tables.employee_permissions = { data: {}, error: null }
    go('/staff')
    expect(await screen.findByRole('heading', { level: 1, name: 'Caretaker' })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Today' })).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tab', { name: 'My complaints' })).toBeInTheDocument()
    expect(screen.queryByRole('tab', { name: 'Customers and dues' })).not.toBeInTheDocument()
  })
  it('other employees keep the general staff dashboard', async () => {
    asRole('employee')
    db.tables.staff_members = { data: { id: 's2', designation: 'cook' }, error: null }
    db.tables.employee_permissions = { data: {}, error: null }
    go('/staff')
    expect(await screen.findByRole('heading', { level: 1, name: 'Staff dashboard' })).toBeInTheDocument()
  })
  it('an employee cannot open the manager page', async () => {
    asRole('employee')
    go('/staff/manager')
    expect(await screen.findByText('Your account (employee) cannot open this area.')).toBeInTheDocument()
  })
  it('a manager cannot open the caretaker page', async () => {
    asRole('manager')
    go('/staff/caretaker')
    expect(await screen.findByText('Your account (manager) cannot open this area.')).toBeInTheDocument()
  })
  it('the Dashboard link sends a manager to their page', () => {
    expect(homeFor('manager')).toBe('/staff/manager/register')
  })
})

describe('Manager page', () => {
  const open = () => {
    asRole('manager')
    return render(<MemoryRouter><ManagerDashboard /></MemoryRouter>)
  }

  it('shows register guests, rent pending and only this week’s arrivals and departures', async () => {
    open()
    await userEvent.click(screen.getByRole('tab', { name: 'Today' }))
    expect(await screen.findByText('Ravi Kumar')).toBeInTheDocument()
    expect(screen.getByText('Meera Shah')).toBeInTheDocument()
    expect(screen.queryByText('Later Guest')).not.toBeInTheDocument()
    expect(screen.getByText('Kiran Rao')).toBeInTheDocument()
    expect(screen.queryByText('Far Off')).not.toBeInTheDocument()
    expect(screen.getByText('36/80')).toBeInTheDocument()
    expect(screen.getByText('₹42,000')).toBeInTheDocument()
    expect(screen.getByText('12 guests')).toBeInTheDocument()
    expect(screen.getByText('Sara Ali')).toBeInTheDocument()
    expect(screen.getByText('B wing')).toBeInTheDocument()
    expect(screen.getByText('Partially paid')).toBeInTheDocument()
    expect(screen.getByText(/7 of 10 beds booked in the app/)).toBeInTheDocument()
  })
  it('Team shows who has checked in and lets the manager approve leave', async () => {
    db.tables.staff_members = { data: [
      { id: 's1', full_name: 'Anil Caretaker', designation: 'caretaker', phone: '9000000001' },
      { id: 's2', full_name: 'Sunita Caretaker', designation: 'caretaker', phone: '' },
    ], error: null }
    db.tables.attendance = { data: [{ staff_id: 's2', status: 'leave' }], error: null }
    db.tables.leave_requests = { data: [{ id: 'l1', staff_id: 's1', leave_type: 'casual', from_date: day(1), to_date: day(1), days: 1, reason: 'Family' }], error: null }
    open()
    await userEvent.click(await screen.findByRole('tab', { name: 'Team' }))
    expect(await screen.findByText('Sunita Caretaker')).toBeInTheDocument()
    expect(screen.getByText('Leave')).toBeInTheDocument()
    expect(screen.getByText('Not marked yet')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Call 9000000001' })).toHaveAttribute('href', 'tel:9000000001')
    await userEvent.click(screen.getByRole('button', { name: 'Approve' }))
    expect(supabase.rpc).toHaveBeenCalledWith('decide_leave', { p_id: 'l1', p_approve: true })
  })
})

describe('one app per role', () => {
  it('a manager following an old /admin link lands on the same page in the manager app', async () => {
    asRole('manager')
    go('/admin/tenants?q=101')
    await screen.findByRole('navigation', { name: 'Modules' })
    expect(screen.getByTestId('where')).toHaveTextContent('/staff/manager/tenants?q=101')
  })
  it('the owner following a manager-app link lands in /admin', async () => {
    asRole('admin')
    go('/staff/manager/complaints')
    await screen.findByRole('navigation', { name: 'Modules' })
    expect(screen.getByTestId('where')).toHaveTextContent('/admin/complaints')
  })
  it.each([
    ['admin', '/staff'],
    ['admin', '/staff/caretaker'],
    ['employee', '/admin'],
    ['employee', '/staff/manager'],
    ['customer', '/admin'],
    ['customer', '/staff'],
  ])('%s cannot open %s', async (role, path) => {
    asRole(role)
    go(path)
    expect(await screen.findByText(`Your account (${role}) cannot open this area.`)).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Modules' })).not.toBeInTheDocument()
  })
  it('stored /admin links in notifications point at the reader’s own app', () => {
    expect(ownLink('/admin/complaints?open=5', 'manager')).toBe('/staff/manager/complaints?open=5')
    expect(ownLink('/admin', 'manager')).toBe('/staff/manager')
    expect(ownLink('/admin/enquiries/7', 'sales')).toBe('/staff/sales/enquiries/7')
    expect(ownLink('/admin/reports', 'admin')).toBe('/admin/reports')
    expect(ownLink('/administer', 'manager')).toBe('/administer')
    expect(ownLink('/staff#tasks', 'employee')).toBe('/staff#tasks')
  })
})
