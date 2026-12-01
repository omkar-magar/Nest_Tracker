import { deleteRow, insertRow, loadProperties, rows, rpc, updateRow } from './manage'
import { ymd } from './pg'

// Guest register: a room-by-room list of who is staying, without logins. Rules (who may edit, check-out,
// history, restore) live in supabase/migrations/20261121152007_guest_register.sql. This file holds the data
// calls plus the pure helpers: room counts, change links, imports.

export const STATUSES = ['paid', 'pending', 'partially_paid', 'not_updated', 'not_applicable']
export const STATUS_TEXT = { paid: 'Paid', pending: 'Pending', partially_paid: 'Partially paid', not_updated: 'Not updated', not_applicable: 'Not applicable' }
export const FIELDS = ['room_no', 'name', 'contact', 'rent', 'deposit', 'rent_status', 'deposit_status', 'check_in', 'expected_checkout', 'notes', 'rent_paid', 'deposit_paid', 'space']
// which part of the flat a guest has; hall / bedroom make them a PG bed, a whole flat makes it rented (set in the database)
export const SPACES = ['hall', 'bedroom', 'flat', 'unfurnished_flat']
export const SPACE_TEXT = { hall: 'Hall', bedroom: 'Bedroom', flat: 'Whole flat', unfurnished_flat: 'Unfurnished flat' }
// "Hall", "2 Sharing Hall", "Full Flat (4 PG)", "1 BHK", "Unfurnished Flat" -> space key, else null
export function toSpace(v) {
  const s = String(v ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_')
  if (!s) return null
  if (SPACES.includes(s)) return s
  if (s.includes('unfurnished')) return 'unfurnished_flat'
  if (s.includes('hall')) return 'hall'
  if (s.includes('bed')) return 'bedroom'
  if (s.includes('flat') || s.includes('bhk')) return 'flat'
  return null
}
const LIVE_COLS = 'id, property_id, room_no, sort_order, name, contact, rent, deposit, rent_status, deposit_status, check_in, expected_checkout, notes, room_type, rent_paid, deposit_paid, space, updated_at, due_date, customer_id, stay_type, first_bill, first_bill_days, carry_forward'

// ---------------------------------------------------------------- data
export async function loadRegisterProperties() {
  const [all, mine] = await Promise.all([loadProperties(), rpc('my_property_ids')])
  const ids = new Set((mine ?? []).map((r) => (typeof r === 'string' ? r : r.my_property_ids)))
  return all.filter((p) => ids.has(p.id))
}
// In a building with wings the same number exists in each wing, so the register names rooms "A-101"
export const roomKey = (room) => (room.wing ? `${room.wing}-${room.room_no}` : room.room_no)
export const loadRegisterRooms = (pid) => rows('rooms', 'room_no, floor, wing', (q) => q.eq('property_id', pid).eq('is_active', true))
  .then((list) => list.map((x) => ({ ...x, room_no: roomKey(x) })))
export const loadRegister = async (pid) => { await rpc('register_auto_checkout').catch(() => 0); return loadRegisterRows(pid) }
const loadRegisterRows = (pid) => rows('register_guests', LIVE_COLS, (q) => q.eq('property_id', pid).is('checked_out_on', null).order('sort_order').limit(2000))
export const loadPastGuests = (pid) => rows('register_guests', `${LIVE_COLS}, checked_out_on, checkout_note`,
  (q) => q.eq('property_id', pid).not('checked_out_on', 'is', null).order('checked_out_on', { ascending: false }).limit(1000))
export function loadRegisterHistory(pid, day) {
  return rows('register_history', '*', (q) => {
    let x = q.eq('property_id', pid)
    if (day) {
      const from = new Date(`${day}T00:00:00`)
      x = x.gte('changed_at', from.toISOString()).lt('changed_at', new Date(from.getTime() + 864e5).toISOString())
    }
    return x.order('changed_at', { ascending: false }).order('id', { ascending: false }).limit(500)
  })
}
export const applyChanges = (pid, ops, isImport = false) => rpc('register_apply', { p_property: pid, p_ops: ops, p_import: isImport })
export const addGuest = (pid, set, after) => applyChanges(pid, [{ op: 'add', set: clean(set), ...(after ? { after } : {}) }])
// returns the saved row: the database works out statuses from amounts (and the reverse) and room type from space
export const saveGuestField = async (id, key, value) => {
  await updateRow('register_guests', id, clean({ [key]: value }))
  return (await rows('register_guests', LIVE_COLS, (q) => q.eq('id', id)))?.[0]
}
export const checkoutGuest = (id, date, note) => rpc('register_checkout', { p_id: id, p_date: date, p_note: note || '' })
export const returnGuest = (id) => rpc('register_return', { p_id: id })
// a booked-ahead guest who won't come: closed on their check-in date (check-out can't be earlier) with this note
export const CANCELLED_NOTE = 'Booking cancelled'
export const cancelBooking = (g, note) => checkoutGuest(g.id, g.check_in, `${CANCELLED_NOTE}: ${String(note ?? '').trim()}`)
export const isCancelledBooking = (g) => String(g.checkout_note ?? '').startsWith(CANCELLED_NOTE)
export const removeEntry = (id) => deleteRow('register_guests', id)
export const restoreHistory = (id) => rpc('register_restore', { p_history: id })

// Staying guests of one wing or, with no pid, every wing the login may see; for the bed board and reports
// guests in the building today: booked-ahead stays (check-in after today) are left out
export const loadStayingGuests = (pid) => rows('register_guests', 'id, property_id, room_no, name, rent, rent_status, expected_checkout',
  (q) => (pid ? q.eq('property_id', pid) : q).is('checked_out_on', null).or(`check_in.is.null,check_in.lte.${ymd()}`).order('sort_order').limit(2000))
// staying guests whose name, contact or room contains `text` (header search); characters PostgREST's or() treats
// as syntax are dropped
export function searchGuests(text, pid) {
  const s = String(text ?? '').replace(/[,()*%\\"]/g, ' ').replace(/\s+/g, ' ').trim()
  if (!s) return Promise.resolve([])
  return rows('register_guests', 'id, property_id, room_no, name, contact, rent_status, check_in', (q) =>
    (pid ? q.eq('property_id', pid) : q).is('checked_out_on', null).neq('name', '')
      .or(`name.ilike.*${s}*,contact.ilike.*${s}*,room_no.ilike.*${s}*`).order('room_no').limit(20))
}
// "P1|A-101" -> named guests in that room, so app rooms ({ property_id, wing, room_no }) can find theirs
export const guestKey = (room) => `${room.property_id}|${roomKey(room)}`
export function guestsByRoom(guests = []) {
  const by = {}
  for (const g of guests.filter(occupies)) (by[`${g.property_id}|${g.room_no}`] ??= []).push(g)
  return by
}

// Figures for the dashboards (owner and managers only): per wing and grand total, who is leaving, whose rent is
// pending, latest arrivals / departures. '' or null = every wing the login may see.
export const EMPTY_SUMMARY = { totals: {}, properties: [], leaving: [], rent_pending: [], recent: [] }
export const registerSummary = (pid) => rpc('register_summary', { p_property: pid || null })
// the wing table: the bed / money row from owner_dashboard with that wing's register figures as `reg`
export const withRegister = (properties = [], reg = EMPTY_SUMMARY) => {
  const by = Object.fromEntries((reg.properties ?? []).map((p) => [p.id, p]))
  const ids = new Set([...properties.map((p) => p.id), ...Object.keys(by)])
  return [...ids].sort().map((id) => {
    const p = properties.find((x) => x.id === id) ?? { id, name: by[id]?.name ?? id }
    return { ...p, reg: by[id] ?? {} }
  })
}
// app bookings leaving soon and register guests with an expected check-out, one list by date
export const departures = (bookings = [], leaving = []) => [
  ...bookings.map((b) => ({ ...b, id: `b${b.booking_id}`, source: 'app' })),
  ...leaving.map((g) => ({ id: `g${g.id}`, name: g.name, room: g.room, date: g.date, source: 'register' })),
].sort((a, b) => String(a.date).localeCompare(String(b.date)))

// ---------------------------------------------------------------- notes tab
// Quick notes per wing for what is not a guest in a room yet. Sections are fixed (see migration 20261201000002).
export const NOTE_SECTIONS = [
  { key: 'no_room', title: 'Booked, room not decided', hint: 'Advance taken; the flat is still to be given', amount: 'Advance (₹)', date: 'Expected joining' },
  { key: 'cancelled', title: 'Cancelled bookings', hint: 'Who cancelled and what happened to the advance', amount: 'Advance kept (₹)', date: 'Cancelled on' },
  { key: 'to_collect', title: 'Money to collect', hint: 'Dues, part payments and promises to pay', amount: 'To collect (₹)', date: 'Due on' },
  { key: 'to_confirm', title: 'To check or confirm', hint: 'Dates, numbers or names still unclear', amount: 'Amount (₹)', date: 'Follow up on' },
  { key: 'repairs', title: 'Rooms and repairs', hint: 'Things to fix, buy or set up in a flat', amount: 'Cost (₹)', date: 'By' },
  { key: 'other', title: 'Other', hint: 'Anything else to remember', amount: 'Amount (₹)', date: 'Date' },
]
export const noteSection = (key) => NOTE_SECTIONS.find((x) => x.key === key) ?? NOTE_SECTIONS.at(-1)
export function cleanNote(set) {
  const contact = String(set.contact ?? '').replace(/\D/g, '')
  if (contact && contact.length !== 10) throw new Error('Contact must be exactly 10 digits')
  const title = String(set.title ?? '').trim()
  if (!title) throw new Error('Write a name or subject')
  return {
    section: noteSection(set.section).key, title, contact,
    amount: money(set.amount), due_on: set.due_on ? toDate(set.due_on) : null, body: String(set.body ?? '').trim(),
  }
}
export const loadNotes = (pid) => rows('register_notes', '*', (q) => q.eq('property_id', pid).order('done').order('created_at', { ascending: false }).limit(500))
export const addNote = (pid, set) => insertRow('register_notes', { property_id: pid, ...cleanNote(set) })
export const saveNote = (id, set) => updateRow('register_notes', id, cleanNote(set))
export const setNoteDone = (id, done) => updateRow('register_notes', id, { done })
export const deleteNote = (id) => deleteRow('register_notes', id)
// a "room not decided" note becomes a guest once the room is known
export const noteToGuest = (n) => ({ name: n.title, contact: n.contact, rent_paid: n.amount ?? '', check_in: n.due_on ?? '', notes: n.body })

// ---------------------------------------------------------------- values
const NUMS = ['rent', 'deposit', 'rent_paid', 'deposit_paid']
const DATES = ['check_in', 'expected_checkout', 'checked_out_on', 'due_date']
export const money = (v) => {
  const s = String(v ?? '').replace(/[₹,\s]|rs\.?/gi, '')
  return s !== '' && /^\d+(\.\d+)?$/.test(s) ? Math.round(Number(s)) : null
}
// YYYY-MM-DD, DD/MM/YYYY or DD-MM-YYYY (Indian order) -> YYYY-MM-DD, else null
export function toDate(v) {
  const s = String(v ?? '').trim()
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10)
  const m = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/)
  if (!m) return null
  const y = m[3].length === 2 ? `20${m[3]}` : m[3]
  return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`
}
// "Paid", "partially paid", "Partially_Paid" -> status key
export function toStatus(v) {
  const k = String(v ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_')
  return STATUSES.includes(k) ? k : null
}
// form / link values -> what the columns take ('' becomes null for numbers and dates)
export function clean(set) {
  const out = {}
  for (const [k, raw] of Object.entries(set)) {
    if (k === 'room_type') { out[k] = raw === 'pg' ? 'pg' : 'rented'; continue }
    if (!FIELDS.includes(k) && k !== 'checked_out_on' && k !== 'checkout_note' && k !== 'due_date') continue
    if (NUMS.includes(k)) out[k] = money(raw)
    else if (DATES.includes(k)) out[k] = raw ? toDate(raw) : null
    else if (k.endsWith('_status')) out[k] = toStatus(raw) ?? 'not_updated'
    else if (k === 'space') out[k] = toSpace(raw)
    else out[k] = String(raw ?? '').trim()
  }
  return out
}

// ---------------------------------------------------------------- rooms: 2+ guests make a PG room; a guest alone is PG or rented by their room_type
export const occupies = (g) => Boolean(String(g.name ?? '').trim())
// booked ahead: a named guest whose check-in is after today. Kept off the current list and the room counts until that day.
export const isUpcoming = (g, today = ymd()) => occupies(g) && Boolean(g.check_in) && g.check_in > today
export const roomKind = (people, alone) => (people === 0 ? 'empty' : people === 1 && alone?.room_type !== 'pg' ? 'rented' : 'pg')
export const KIND_TEXT = { empty: 'Empty', rented: 'Rented', pg: 'PG' }
const byRoomNo = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true })
export const floorOf = (roomNo) => { const n = parseInt(String(roomNo).split('-').pop(), 10); return Number.isFinite(n) && n >= 100 ? Math.floor(n / 100) : 0 }

// rooms: [{ room_no, floor? }] from the property; rooms only found in the register are added
export function roomSummary(guests, rooms = []) {
  const floor = Object.fromEntries(rooms.map((r) => [r.room_no, r.floor ?? floorOf(r.room_no)]))
  for (const g of guests) if (!(g.room_no in floor)) floor[g.room_no] = floorOf(g.room_no)
  const list = Object.keys(floor).sort(byRoomNo).map((room_no) => {
    const inRoom = guests.filter((g) => g.room_no === room_no)
    const people = inRoom.filter(occupies).length
    return { room_no, floor: floor[room_no], guests: inRoom, people, kind: roomKind(people, inRoom.find(occupies)) }
  })
  const of = (k) => list.filter((r) => r.kind === k)
  return {
    rooms: list,
    totalRooms: list.length,
    people: list.reduce((s, r) => s + r.people, 0),
    occupiedRooms: list.length - of('empty').length,
    pgRooms: of('pg').length,
    pgPeople: of('pg').reduce((s, r) => s + r.people, 0),
    rentedRooms: of('rented').length,
    emptyRooms: of('empty').length,
    rent: guests.reduce((s, g) => s + (Number(g.rent) || 0), 0),
    deposit: guests.reduce((s, g) => s + (Number(g.deposit) || 0), 0),
    rentPending: guests.filter((g) => occupies(g) && ['pending', 'partially_paid'].includes(g.rent_status)).length,
    rentDue: guests.filter(occupies).reduce((s, g) => s + amountDue(g.rent, g.rent_paid, g.rent_status), 0),
    depositDue: guests.filter(occupies).reduce((s, g) => s + amountDue(g.deposit, g.deposit_paid, g.deposit_status), 0),
  }
}

// rupees received: the amount paid, else the whole amount when marked paid
export const amountPaid = (amount, paid, status) => (paid !== null && paid !== undefined ? Number(paid) || 0 : status === 'paid' ? Number(amount) || 0 : 0)
// advance from a booked-ahead guest: rent and deposit received so far
export const advancePaid = (g) => amountPaid(g.rent, g.rent_paid, g.rent_status) + amountPaid(g.deposit, g.deposit_paid, g.deposit_status)

// rupees still owed: amount minus paid; without an amount paid only a "pending" status counts (part payments are unknown)
export const amountDue = (amount, paid, status) => {
  if (amount === null || amount === undefined) return 0
  if (paid !== null && paid !== undefined) return Math.max(amount - paid, 0)
  return status === 'pending' ? amount : 0
}

export const sortGuests = (list) => [...list].sort((a, b) => byRoomNo(a.room_no, b.room_no) || a.sort_order - b.sort_order || a.id - b.id)
export const leavingSoon = (g, days = 7, today = ymd()) => {
  if (!g.expected_checkout) return false
  const d = new Date(`${today}T00:00`); d.setDate(d.getDate() + days)
  return g.expected_checkout <= ymd(d)
}
export const nightsBetween = (a, b) => (a && b ? Math.round((new Date(`${b}T00:00`) - new Date(`${a}T00:00`)) / 864e5) : null)

// ---------------------------------------------------------------- sheet editor (every guest, every field, one Save)
// due_date is not taken by register_apply, so it is saved on its own (saveDueDates) and only for existing guests.
export const sheetText = (v) => (v === null || v === undefined ? '' : String(v))
// what is wrong with one typed value, or ''
export function sheetError(k, v) {
  const s = String(v ?? '').trim()
  if (k === 'room_no') return s ? '' : 'Room is required'
  if (!s) return ''
  if (k === 'contact' && !/^\d{10}$/.test(s)) return 'Exactly 10 digits'
  if (NUMS.includes(k) && money(s) === null) return 'Numbers only'
  if (DATES.includes(k) && !toDate(s)) return 'Not a date'
  return ''
}
// guests: rows as loaded; drafts: { id: { field: typed } }; added: [{ key, ...typed }] new rows.
// -> { ops (for applyChanges), dueDates: [{ id, due_date }], errors: { 'id:field': msg }, count }
export function sheetChanges(guests, drafts = {}, added = []) {
  const ops = []; const dueDates = []; const errors = {}
  let count = 0
  for (const g of guests) {
    const d = drafts[g.id]
    if (!d) continue
    const set = {}
    for (const [k, v] of Object.entries(d)) {
      if (String(v).trim() === sheetText(g[k]).trim()) continue
      const err = sheetError(k, v)
      if (err) { errors[`${g.id}:${k}`] = err; continue }
      count += 1
      if (k === 'due_date') dueDates.push({ id: g.id, due_date: v ? toDate(v) : null })
      else set[k] = v
    }
    if (Object.keys(set).length) ops.push({ op: 'update', id: g.id, set: clean(set) })
  }
  for (const row of added) {
    const typed = Object.fromEntries(Object.entries(row).filter(([k, v]) => k !== 'key' && String(v ?? '').trim() !== ''))
    if (!Object.keys(typed).length) continue // an empty new row is ignored
    let bad = false
    for (const k of ['room_no', ...Object.keys(typed)]) {
      const err = sheetError(k, row[k])
      if (err) { errors[`${row.key}:${k}`] = err; bad = true }
    }
    if (bad) continue
    count += 1
    const { due_date: _, ...set } = typed
    ops.push({ op: 'add', set: clean(set) })
  }
  return { ops, dueDates, errors, count }
}
export const saveDueDates = (list) => Promise.all(list.map((x) => updateRow('register_guests', x.id, { due_date: x.due_date })))

// ---------------------------------------------------------------- change links (?changes=[...])
// The same link format the old stand-alone page used, so instructions already pasted into an AI keep working.
// "flat" is accepted for room_no and status labels like "Paid" for keys. "delete" checks the guest out today.
const norm = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
const linkFields = (s = {}, roomNos) => {
  if (s.payment !== undefined) throw new Error('Use rent_status / deposit_status instead of payment')
  const src = { ...s, room_no: s.room_no ?? s.room ?? s.flat }
  const f = {}
  for (const k of FIELDS) {
    if (src[k] === undefined || src[k] === null) continue
    const v = String(src[k]).trim()
    if (k === 'room_no' && roomNos.length && !roomNos.includes(v)) throw new Error(`Unknown room "${v}"`)
    if (k.endsWith('_status') && !toStatus(v)) throw new Error(`Invalid ${k.replace('_', ' ')} "${v}"`)
    if (k === 'space' && v && !toSpace(v)) throw new Error(`Invalid space "${v}"`)
    if (k === 'contact' && v && !/^\d{10}$/.test(v)) throw new Error('Contact must be 10 digits')
    if (NUMS.includes(k) && v && money(v) === null) throw new Error(`${k} must be a number`)
    if (DATES.includes(k) && v && !toDate(v)) throw new Error(`${k.replace('_', ' ')} must be a date`)
    f[k] = v
  }
  return clean(f)
}
export function findGuest(list, m) {
  if (!m || typeof m !== 'object' || !Object.keys(m).length) return { err: 'No match details given' }
  const room = m.room_no ?? m.room ?? m.flat
  let r = list.filter((g) => (m.id === undefined || g.id === Number(m.id)) && (room === undefined || String(g.room_no) === String(room))
    && (m.contact === undefined || String(g.contact) === String(m.contact)))
  if (m.name !== undefined) {
    const n = norm(m.name)
    const exact = r.filter((g) => norm(g.name) === n)
    r = exact.length ? exact : r.filter((g) => n && norm(g.name).includes(n))
  }
  if (!r.length) return { err: `No guest found for ${JSON.stringify(m)}` }
  if (r.length > 1) return { err: `${r.length} guests match ${JSON.stringify(m)}; add the room or contact` }
  return { g: r[0] }
}

const describe = (f) => Object.entries(f).filter(([k, v]) => k !== 'room_no' && v !== null && v !== '')
  .map(([k, v]) => `${k.replace(/_/g, ' ')} ${k.endsWith('_status') ? STATUS_TEXT[v] : k === 'space' ? SPACE_TEXT[v] : v}`).join(' · ')

// -> { items: [{ ok, tag, text, err }], ops } ; ops go to applyChanges
export function buildPlan(changes, guests, roomNos = [], today = ymd()) {
  const list = Array.isArray(changes) ? changes : [changes]
  const work = guests.map((g) => ({ ...g }))
  const items = []; const ops = []
  for (const c of list.slice(0, 50)) {
    const it = { ok: false, tag: String(c?.op ?? '?').toUpperCase(), text: '', err: '' }
    items.push(it)
    try {
      if (!c || typeof c !== 'object') throw new Error('Bad item')
      if (c.op === 'add') {
        const f = linkFields(c.set ?? c, roomNos)
        if (!f.room_no) throw new Error('Room is required')
        let after
        if (c.after) {
          const r = findGuest(work, c.after)
          if (r.err) throw new Error(`after: ${r.err}`)
          after = r.g.id
        }
        it.text = `Add ${f.name || 'blank entry'} to room ${f.room_no}${describe(f) ? ` · ${describe(f)}` : ''}`
        ops.push({ op: 'add', set: f, ...(after ? { after } : {}) })
      } else if (c.op === 'update') {
        const r = findGuest(work, c.match)
        if (r.err) throw new Error(r.err)
        it.text = `Room ${r.g.room_no} · ${r.g.name || 'unnamed'}`
        const f = linkFields(c.set, roomNos)
        if (!Object.keys(f).length) throw new Error('Nothing to change')
        const changed = Object.keys(f).filter((k) => String(r.g[k] ?? '') !== String(f[k] ?? ''))
        if (!changed.length) throw new Error('Already set, no change')
        it.text += `: ${changed.map((k) => `${k.replace(/_/g, ' ')} ${r.g[k] || '-'} → ${f[k] || '-'}`).join(', ')}`
        Object.assign(r.g, f)
        ops.push({ op: 'update', id: r.g.id, set: Object.fromEntries(changed.map((k) => [k, f[k]])) })
      } else if (c.op === 'delete' || c.op === 'checkout') {
        const r = findGuest(work, c.match)
        if (r.err) throw new Error(r.err)
        const date = toDate(c.date) ?? today
        it.tag = 'CHECK OUT'
        it.text = `Check out ${r.g.name || 'unnamed'} (room ${r.g.room_no}) on ${date}`
        work.splice(work.indexOf(r.g), 1)
        ops.push({ op: 'checkout', id: r.g.id, date, note: String(c.note ?? '') })
      } else throw new Error(`Unknown op "${c.op}"`)
      it.ok = true
    } catch (e) {
      it.err = e.message
      if (!it.text) it.text = JSON.stringify(c).slice(0, 110)
    }
  }
  return { items, ops }
}

export function readChangesParam(search) {
  const raw = new URLSearchParams(search).get('changes')
  if (raw === null) return null
  try { const v = JSON.parse(raw); return Array.isArray(v) ? v : [v] } catch { return [{ op: 'invalid' }] }
}

// One prompt for ChatGPT / Claude: what the register holds, how to build ?changes= links (also from an uploaded
// Excel sheet), and the wing's rooms and guests. Phone numbers are left out, also inside notes.
// base is the register page address for this wing, e.g. https://site/admin/register?wing=P1
export function aiPrompt({ base, wing = '', roomNos = [], rooms = [], guests = [], today = ymd() }) {
  const sorted = sortGuests(guests).filter(occupies)
  const summary = roomSummary(sorted, rooms.length ? rooms : roomNos.map((room_no) => ({ room_no })))
  const room = sorted[0]?.room_no ?? roomNos[0] ?? '101'
  const ex = [{ op: 'update', match: { room_no: room, name: 'Full Name' }, set: { rent_status: 'paid' } }]
  const join = base.includes('?') ? '&' : '?'
  const noPhones = (s) => String(s ?? '').replace(/\+?\d[\d -]{8,}\d/g, '[number]').replace(/\s+/g, ' ').trim()
  const row = (g) => [g.room_no, g.name, SPACE_TEXT[g.space] ?? '-', g.rent ?? '-', g.rent_paid ?? '-', STATUS_TEXT[g.rent_status] ?? '-',
    g.deposit ?? '-', g.deposit_paid ?? '-', STATUS_TEXT[g.deposit_status] ?? '-', g.check_in || '-', g.expected_checkout || '-', noPhones(g.notes) || '-'].join(' | ')
  const roomLine = (x) => `${x.room_no}: ${x.kind === 'empty' ? 'empty' : `${KIND_TEXT[x.kind]}, ${x.people}`}`
  return `You help me keep the guest register of my PG (paying-guest hostel)${wing ? `, ${wing}` : ''}. Today is ${today}.
I tell you changes in plain words or give you an Excel / CSV / photo of a register, and you reply with links that make those changes in my web app.
Nothing is saved when a link opens: the app lists every change, marks wrong ones (unknown room, no or several matching guests, bad value) and skips them, and saves only when I press Apply. Every change is also kept in a history I can undo. So act on clear requests without asking for confirmation; ask only when you would have to guess a name, room or amount.

THE REGISTER
One row per guest who is staying now. Rooms belong to wings and are named wing-number ("A-101"); the first digit of the number is the floor. A room with 2+ guests is a PG (shared) room; one guest alone is usually renting the whole room or flat. Guests who left are in "Past guests" and are not in the list below.
Columns (field: meaning):
- room_no: room, exactly as in ROOMS below
- name: guest's full name
- contact: mobile, exactly 10 digits (drop +91 / 0 / spaces)
- rent: monthly rent in rupees for this guest (for a short stay, the total charged); plain number
- deposit: security deposit in rupees; plain number
- rent_paid, deposit_paid: rupees received so far this month / of the deposit; an advance or token counts as rent paid
- rent_status, deposit_status: paid | pending (not paid) | partially_paid | not_updated (unknown) | not_applicable (none due). When rent_paid / deposit_paid is given the app works the status out itself, so send the amount and leave the status out.
- space: which part of the flat: hall | bedroom | flat (whole flat) | unfurnished_flat. Hall or bedroom = a PG bed; flat = the whole flat rented.
- check_in: date the guest moved in
- expected_checkout: planned leaving date; empty = monthly stay with no end date. It does not check the guest out; a checkout does.
- notes: free text for anything else (part payments like "paid 3000 of 5500", company, other phone, ID given, etc.)
All dates are YYYY-MM-DD.

LINK FORMAT
${base}${join}changes=<JSON array, URL-encoded with encodeURIComponent: spaces become %20, never "+">
Array items:
 {"op":"update","match":{"room_no":"..","name":".."},"set":{ only the fields that change }}
 {"op":"add","set":{"room_no":"..","name":"..", any other fields }}   (optional "after":{"room_no":"..","name":".."} = place after that guest)
 {"op":"checkout","match":{"room_no":"..","name":".."},"date":"YYYY-MM-DD","note":"reason"}   (guest leaves; date defaults to today)
- "match" uses room_no + name as written in GUESTS below (or "contact"); it must fit exactly one guest. A part of the name is fine if it is unique in that room.
- Moving rooms = update room_no. Leaving = checkout (never delete). Words like "tomorrow" or "Friday" are worked out from today.
- At most 25 changes and about 6000 characters per link; for more, give numbered links (Link 1 of 3, ...), each one complete on its own.

FROM A SHEET
- Map its columns to the fields above by meaning, whatever they are called. If the sheet is my own export the columns are: Sr, Room, Type, Space, Guest, Contact, Rent (₹), Rent paid (₹), Rent status, Deposit (₹), Deposit paid (₹), Deposit status, Check-in, Expected check-out, Notes (Sr and Type are not stored).
- A "Flat type" like "2 Sharing Hall", "3 Sharing Bedroom", "Full Flat", "1 BHK", "Unfurnished Flat": the part of the flat goes to space (hall / bedroom / flat / unfurnished_flat); the sharing count is not stored (it is the number of guests in the room). Plain "2 Sharing" with no hall/bedroom: leave space out.
- One row per person. A full flat taken by a group (one row with several names, or "with X, Y, Z" in remarks) becomes one add per person, each with an equal share of the rent and deposit and of what was paid (say so in the summary); the first person keeps the contact, others get theirs if given.
- "Rent paid" / "Adv" / "Token" -> rent_paid; "Deposit paid" -> deposit_paid. A computed "pending" column and a "Payment status" column are not needed when the paid amounts are there.
- Rows marked cancelled: skip them and list them in the summary.
- Clean values: "5.5k" / "Rs 5,500" -> 5500; dates in Indian order (DD/MM/YYYY) unless clearly not; words like Done / Received / Yes -> paid, No / Due -> pending, Half / Part -> partially_paid; blank -> leave the field out.
- Room numbers without a wing: add the wing letter if this wing has only one letter in ROOMS; otherwise ask once.
- A guest already in GUESTS (same room and name, or same contact) is an update of only the fields that differ, never a second add. Skip rows with no name.
- Do not check out guests just because they are missing from the sheet; list them and ask.
- Anything that fits no field goes into notes. A value you cannot read: leave it out and mention it.
- Before the links, give a short summary: how many adds, updates and skipped rows (with the reason), and any question. If the mapping of a column is unclear, ask once for the whole column, not per row.

REPLY FORMAT
The link(s) as clickable markdown links, each followed by one short line per change so I can check them.
Example link: ${base}${join}changes=${encodeURIComponent(JSON.stringify(ex))}

ROOMS (room: type, people)
${summary.rooms.map(roomLine).join('\n') || '(none)'}

GUESTS (room | name | space | rent | rent paid | rent status | deposit | deposit paid | deposit status | check-in | expected check-out | notes)
${sorted.map(row).join('\n') || '(none)'}

For now just reply "Ready" and wait for my first request.`
}

// Open the prompt in an AI chat. On Android these https links open the installed app; otherwise the website.
export const aiChatLinks = (prompt) => ({
  chatgpt: `https://chatgpt.com/?q=${encodeURIComponent(prompt)}`,
  claude: `https://claude.ai/new?q=${encodeURIComponent(prompt)}`,
})

// ---------------------------------------------------------------- imports
// Old stand-alone page backup ({ guests, history }) or a CSV (headers like the Excel export, or the old ones).
// Returns { ops, skipped: [reason], past } ; past = guests deleted in the old page, offered as Past guests.
const pick = (r, ...keys) => { for (const k of keys) if (r[k] !== undefined && r[k] !== '') return r[k]; return '' }
function fromOld(r) {
  const contact = String(pick(r, 'contact', 'phone', 'mobile', 'contact_number')).replace(/\D/g, '')
  const rent = pick(r, 'rent', 'rent_', 'rent_rs'); const deposit = pick(r, 'deposit', 'deposit_', 'deposit_rs')
  const extra = [money(rent) === null && rent ? `Rent: ${rent}` : '', money(deposit) === null && deposit ? `Deposit: ${deposit}` : '']
  if (contact && contact.length !== 10) extra.push(`Contact: ${contact}`)
  return {
    room_no: String(pick(r, 'room_no', 'room', 'flat', 'flat_no')).trim(),
    name: String(pick(r, 'name', 'tenant', 'guest_name', 'guest')).trim(),
    contact: contact.length === 10 ? contact : '',
    rent: money(rent), deposit: money(deposit),
    rent_paid: money(pick(r, 'rent_paid', 'rent_paid_')), deposit_paid: money(pick(r, 'deposit_paid', 'deposit_paid_')),
    space: toSpace(pick(r, 'space')),
    rent_status: toStatus(pick(r, 'rent_status', 'payment')) ?? 'not_updated',
    deposit_status: toStatus(pick(r, 'deposit_status', 'payment')) ?? 'not_updated',
    check_in: toDate(pick(r, 'check_in', 'checkin', 'check_in_date')),
    expected_checkout: toDate(pick(r, 'expected_checkout', 'expected_check_out', 'check_out', 'checkout')),
    notes: [String(pick(r, 'notes')).trim(), ...extra].filter(Boolean).join(' · '),
  }
}
// wing: put rooms without a wing ("101") into that wing ("A-101")
export function parseImport(data, existing = [], { wing = '' } = {}) {
  const inWing = (f) => (wing && f.room_no && !f.room_no.includes('-') ? { ...f, room_no: `${wing}-${f.room_no}` } : f)
  const seen = new Set(existing.map((g) => `${g.room_no}|${norm(g.name)}`))
  const skipped = []; const ops = []
  const guests = Array.isArray(data) ? data : data?.guests
  if (!Array.isArray(guests)) throw new Error('This file has no guest list. Use the JSON backup from the old page, or a CSV.')
  for (const [i, r] of guests.entries()) {
    const f = inWing(fromOld(r))
    if (!f.room_no) { skipped.push(`Row ${i + 1}: no room`); continue }
    if (!f.name) continue // empty placeholder rows; the room overview shows empty rooms anyway
    const key = `${f.room_no}|${norm(f.name)}`
    if (seen.has(key)) { skipped.push(`Row ${i + 1}: ${f.name} (room ${f.room_no}) is already in the register`); continue }
    seen.add(key)
    ops.push({ op: 'add', set: f })
  }
  const past = []
  for (const h of Array.isArray(data?.history) ? data.history : []) {
    if (h.op !== 'DELETE' || !h.old_row?.name) continue
    const f = inWing(fromOld(h.old_row))
    if (!f.room_no) continue
    const day = String(h.changed_at ?? '').slice(0, 10) || ymd()
    past.push({ op: 'add', set: { ...f, checked_out_on: day, checkout_note: `Removed in the old register on ${day}` } })
  }
  return { ops, skipped, past }
}
