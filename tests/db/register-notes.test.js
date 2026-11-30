// @vitest-environment node
// Guest register notes (supabase/migrations/20261201000002_register_notes.sql) against real Postgres (PGlite).
import { beforeAll, describe, expect, it } from 'vitest'
import { as, freshDb, makeUser } from './pg'

let db, owner, manager, otherManager, caretaker
const add = (who, row) => as(db, who, ({ one }) => one('insert into public.register_notes (property_id, section, title, contact, amount, body) values ($1, $2, $3, $4, $5, $6) returning *',
  [row.property_id ?? 'P1', row.section ?? 'other', row.title, row.contact ?? '', row.amount ?? null, row.body ?? '']))

beforeAll(async () => {
  db = await freshDb()
  owner = await makeUser(db, 'admin', 'Owner')
  manager = await makeUser(db, 'manager', 'Manager')
  otherManager = await makeUser(db, 'manager', 'Other')
  caretaker = await makeUser(db, 'employee', 'Caretaker')
  await db.query("insert into public.properties (id, name) values ('P2', 'Second PG') on conflict do nothing")
  await as(db, owner, async ({ q }) => {
    await q("select public.admin_assign_member('P1', $1, true)", [manager])
    await q("select public.admin_assign_member('P1', $1, true)", [caretaker])
    await q("select public.admin_assign_member('P2', $1, true)", [otherManager])
  })
  await db.query('insert into public.employee_permissions (employee_id, can_view_customers) values ($1, true)', [caretaker])
}, 120000)

describe('register notes', () => {
  it('lets a manager note things down with who wrote them, and keeps that on edits', async () => {
    const n = await add(manager, { section: 'no_room', title: 'Swapnil Khatik', contact: '9309173485', amount: 1000, body: 'Flat to be decided' })
    expect(n).toMatchObject({ section: 'no_room', created_by: manager, created_by_name: 'Manager', done: false })
    const e = await as(db, owner, ({ one }) => one("update public.register_notes set done = true, created_by_name = 'x', property_id = 'P2' where id = $1 returning *", [n.id]))
    expect(e).toMatchObject({ done: true, created_by_name: 'Manager', property_id: 'P1' })
  })

  it('checks the section, title and phone', async () => {
    await expect(add(manager, { section: 'shopping', title: 'X' })).rejects.toThrow(/section/)
    await expect(add(manager, { title: '  ' })).rejects.toThrow(/title/)
    await expect(add(manager, { title: 'X', contact: '123' })).rejects.toThrow(/contact/)
  })

  it('keeps other wings and caretakers out', async () => {
    expect(await as(db, otherManager, ({ q }) => q('select id from public.register_notes'))).toEqual([])
    await expect(add(otherManager, { title: 'X' })).rejects.toThrow(/row-level security/)
    expect(await as(db, caretaker, ({ q }) => q('select id from public.register_notes'))).toEqual([])
    await expect(add(caretaker, { title: 'X' })).rejects.toThrow(/row-level security/)
  })
})
