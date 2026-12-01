import { KIND_TEXT, SPACE_TEXT, STATUS_TEXT, advancePaid, amountDue, isCancelledBooking, isUpcoming, nightsBetween, occupies, roomSummary, sortGuests } from './register'
import { formatDate } from './format'
import { ymd } from './pg'

// Guest register export: the guests staying now plus one month's history (new monthly guests, short stays,
// check-outs) and the stays booked ahead with their advance, each its own sheet in Excel and its own section in the
// PDF. month: 'YYYY-MM'. Booked-ahead guests (check-in after today) and cancelled bookings never count as staying.

const day = (v) => (v ? formatDate(v) : '')
const lastDay = (month) => {
  const [y, m] = month.split('-').map(Number)
  return `${month}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`
}
export const monthLabel = (month) => new Date(`${month}-01T00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })

// a short stay: booked by the day, or (planned or actual) under 30 nights
export function isShortStay(g) {
  if (['pg_daily', 'flat_daily'].includes(g.stay_type)) return true
  const end = g.checked_out_on ?? g.expected_checkout
  const n = nightsBetween(g.check_in, end)
  return n !== null && n < 30
}
const collected = (amount, paid, status) => (paid !== null && paid !== undefined ? paid : status === 'paid' ? amount ?? 0 : 0)
const sum = (list, f) => list.reduce((s, g) => s + (Number(f(g)) || 0), 0)

export const CURRENT_COLS = (kindOf) => [
  { key: 'sr', label: 'Sr' }, { key: 'room_no', label: 'Room' },
  { key: 'kind', label: 'Type', value: (g) => KIND_TEXT[kindOf[g.room_no]] },
  { key: 'space', label: 'Space', value: (g) => SPACE_TEXT[g.space] ?? '' },
  { key: 'name', label: 'Guest' }, { key: 'contact', label: 'Contact' },
  { key: 'rent', label: 'Rent (₹)' }, { key: 'rent_paid', label: 'Rent paid (₹)' },
  { key: 'rent_status', label: 'Rent status', value: (g) => STATUS_TEXT[g.rent_status] },
  { key: 'deposit', label: 'Deposit (₹)' }, { key: 'deposit_paid', label: 'Deposit paid (₹)' },
  { key: 'deposit_status', label: 'Deposit status', value: (g) => STATUS_TEXT[g.deposit_status] },
  { key: 'check_in', label: 'Check-in', value: (g) => day(g.check_in) },
  { key: 'expected_checkout', label: 'Expected check-out', value: (g) => day(g.expected_checkout) },
  { key: 'notes', label: 'Notes' },
]
const NEW_COLS = [
  { key: 'room_no', label: 'Room' }, { key: 'space', label: 'Space', value: (g) => SPACE_TEXT[g.space] ?? '' },
  { key: 'name', label: 'Guest' }, { key: 'contact', label: 'Contact' },
  { key: 'check_in', label: 'Check-in', value: (g) => day(g.check_in) },
  { key: 'rent', label: 'Rent (₹)' }, { key: 'rent_paid', label: 'Rent paid (₹)' },
  { key: 'deposit', label: 'Deposit (₹)' }, { key: 'deposit_paid', label: 'Deposit paid (₹)' },
  { key: 'now', label: 'Now', value: (g) => (g.checked_out_on ? `Left ${day(g.checked_out_on)}` : 'Staying') },
  { key: 'notes', label: 'Notes' },
]
const SHORT_COLS = [
  { key: 'room_no', label: 'Room' }, { key: 'name', label: 'Guest' }, { key: 'contact', label: 'Contact' },
  { key: 'check_in', label: 'Check-in', value: (g) => day(g.check_in) },
  { key: 'out', label: 'Check-out', value: (g) => day(g.checked_out_on ?? g.expected_checkout) },
  { key: 'nights', label: 'Nights', value: (g) => nightsBetween(g.check_in, g.checked_out_on ?? g.expected_checkout) ?? '' },
  { key: 'rent', label: 'Charged (₹)' }, { key: 'rent_paid', label: 'Paid (₹)', value: (g) => collected(g.rent, g.rent_paid, g.rent_status) },
  { key: 'rent_status', label: 'Payment', value: (g) => STATUS_TEXT[g.rent_status] },
  { key: 'now', label: 'Now', value: (g) => (g.checked_out_on ? 'Left' : 'Staying') },
  { key: 'notes', label: 'Notes', value: (g) => [g.notes, g.checkout_note].filter(Boolean).join(' · ') },
]
const OUT_COLS = [
  { key: 'room_no', label: 'Room' }, { key: 'space', label: 'Space', value: (g) => SPACE_TEXT[g.space] ?? '' },
  { key: 'name', label: 'Guest' }, { key: 'contact', label: 'Contact' },
  { key: 'check_in', label: 'Check-in', value: (g) => day(g.check_in) },
  { key: 'checked_out_on', label: 'Checked out', value: (g) => day(g.checked_out_on) },
  { key: 'nights', label: 'Nights stayed', value: (g) => nightsBetween(g.check_in, g.checked_out_on) ?? '' },
  { key: 'rent', label: 'Rent (₹)' }, { key: 'rent_status', label: 'Rent status', value: (g) => STATUS_TEXT[g.rent_status] },
  { key: 'deposit', label: 'Deposit (₹)' }, { key: 'deposit_paid', label: 'Deposit paid (₹)' },
  { key: 'deposit_status', label: 'Deposit status', value: (g) => STATUS_TEXT[g.deposit_status] },
  { key: 'checkout_note', label: 'Check-out note' },
]
export const ADVANCE_TONE = { Full: 'good', Part: 'warn', None: 'bad' }
export const advanceState = (g) => {
  const paid = advancePaid(g)
  const due = (Number(g.rent) || 0) + (Number(g.deposit) || 0)
  return paid <= 0 ? 'None' : due > 0 && paid < due ? 'Part' : 'Full'
}
const UPCOMING_COLS = [
  { key: 'check_in', label: 'Arrives', value: (g) => day(g.check_in) }, { key: 'room_no', label: 'Room' },
  { key: 'room_type', label: 'Room type', value: (g) => KIND_TEXT[g.room_type ?? 'rented'] },
  { key: 'space', label: 'Space', value: (g) => SPACE_TEXT[g.space] ?? '' },
  { key: 'name', label: 'Guest' }, { key: 'contact', label: 'Contact' },
  { key: 'expected_checkout', label: 'Stay until', value: (g) => day(g.expected_checkout) },
  { key: 'rent', label: 'Rent (₹)' }, { key: 'deposit', label: 'Deposit (₹)' },
  { key: 'advance', label: 'Advance paid (₹)', money: true, value: (g) => advancePaid(g) },
  { key: 'advance_state', label: 'Advance status', value: advanceState, tone: (v) => ADVANCE_TONE[v] },
  { key: 'notes', label: 'Notes' },
]
const SUMMARY_COLS = [{ key: 'item', label: 'Item' }, { key: 'value', label: 'Value' }]

// guests: staying now; past: checked-out guests; rooms: the wing's rooms ({ room_no, floor? })
export function registerReport({ guests = [], past = [], rooms = [], month, today = ymd() }) {
  const from = `${month}-01`
  const to = lastDay(month)
  const inMonth = (d) => Boolean(d) && d >= from && d <= to
  const named = sortGuests(guests).filter(occupies)
  const staying = named.filter((g) => !isUpcoming(g, today))
  const upcoming = named.filter((g) => isUpcoming(g, today)).sort((a, b) => a.check_in.localeCompare(b.check_in))
  const stays = past.filter((g) => occupies(g) && !isCancelledBooking(g))
  const all = sortGuests([...staying, ...stays])
  const sumRooms = roomSummary(staying, rooms)
  const kindOf = Object.fromEntries(sumRooms.rooms.map((x) => [x.room_no, x.kind]))

  const joined = all.filter((g) => inMonth(g.check_in) && !isShortStay(g))
  const short = all.filter((g) => isShortStay(g) && g.check_in && g.check_in <= to && (g.checked_out_on ?? g.expected_checkout ?? g.check_in) >= from)
  const left = sortGuests(stays.filter((g) => inMonth(g.checked_out_on)))
  const monthly = staying.filter((g) => !isShortStay(g))
  const rupee = (n) => `₹${Number(n).toLocaleString('en-IN')}`

  const summary = [
    ['Month', monthLabel(month)],
    ['Guests staying now', staying.length],
    ['Rooms occupied', `${sumRooms.occupiedRooms}/${sumRooms.totalRooms}`],
    ['PG rooms / rented rooms / empty rooms', `${sumRooms.pgRooms} / ${sumRooms.rentedRooms} / ${sumRooms.emptyRooms}`],
    ['New monthly guests this month', joined.length],
    ['Short stays this month', short.length],
    ['Checked out this month', left.length],
    ['Monthly rent expected (staying now)', rupee(sum(monthly, (g) => g.rent))],
    ['Rent collected (staying now)', rupee(sum(staying, (g) => collected(g.rent, g.rent_paid, g.rent_status)))],
    ['Rent still due (staying now)', rupee(sum(staying, (g) => amountDue(g.rent, g.rent_paid, g.rent_status)))],
    ['Guests with rent pending or part paid', staying.filter((g) => ['pending', 'partially_paid'].includes(g.rent_status)).length],
    ['Short-stay charges this month', rupee(sum(short, (g) => g.rent))],
    ['Deposits expected (staying now)', rupee(sum(staying, (g) => g.deposit))],
    ['Deposits held (staying now)', rupee(sum(staying, (g) => collected(g.deposit, g.deposit_paid, g.deposit_status)))],
    ['Deposits still due (staying now)', rupee(sum(staying, (g) => amountDue(g.deposit, g.deposit_paid, g.deposit_status)))],
    ['Guests with no rent or deposit amount noted', staying.filter((g) => g.rent == null || g.deposit == null).length],
    ['Upcoming stays (booked ahead, not counted above)', upcoming.length],
    ['Advance received for upcoming stays', rupee(sum(upcoming, advancePaid))],
  ].map(([item, value]) => ({ item, value }))

  return {
    subtitle: `${staying.length} guests staying · ${sumRooms.occupiedRooms}/${sumRooms.totalRooms} rooms occupied · ${monthLabel(month)}: ${joined.length} new, ${short.length} short stays, ${left.length} checked out${upcoming.length ? ` · ${upcoming.length} upcoming` : ''}`,
    sheets: [
      { name: 'Summary', title: `Summary, ${monthLabel(month)}`, rows: summary, columns: SUMMARY_COLS },
      { name: 'Current guests', title: 'Guests staying now', rows: staying.map((g, i) => ({ ...g, sr: i + 1 })), columns: CURRENT_COLS(kindOf) },
      { name: 'New this month', title: `New monthly guests, ${monthLabel(month)}`, rows: joined, columns: NEW_COLS },
      { name: 'Short stays this month', title: `Short stays, ${monthLabel(month)}`, rows: short, columns: SHORT_COLS },
      { name: 'Checked out this month', title: `Checked out, ${monthLabel(month)}`, rows: left, columns: OUT_COLS },
      { name: 'Upcoming stays', title: 'Upcoming stays (booked ahead)', rows: upcoming, columns: UPCOMING_COLS },
    ],
  }
}
