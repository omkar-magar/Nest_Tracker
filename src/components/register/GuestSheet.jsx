import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import useAsync from '../../hooks/useAsync'
import { useAction, ActionMsg } from '../manage/kit'
import { Badge, Button, Empty, ErrorBox, TableSkeleton, inputCls } from '../ui'
import * as r from '../../services/register'
import { rupees } from '../../services/format'
import { TYPE_OPTS, spaceOpts } from './RegisterPanels'

// The whole guest register of one wing as an editable sheet: one row per staying or booked-ahead guest, every
// field an input. Edits stay on this page (changed cells are marked) until Save, which sends them in one go through
// register_apply, so they land in Change history and can be undone. Enter / up / down move between rows.
const STATUS_OPTS = [['', '—'], ...r.STATUSES.map((s) => [s, r.STATUS_TEXT[s]])]
const COLS = [
  { k: 'room_no', label: 'Room', w: 'w-28 min-w-28 max-w-28', sticky: 'left-10', options: 'rooms' }, // the wing's rooms, filled in per sheet
  { k: 'name', label: 'Guest name', w: 'w-48 min-w-48 max-w-48', sticky: 'left-38' },
  { k: 'contact', label: 'Contact', w: 'w-32 min-w-32', type: 'tel' },
  { k: 'space', label: 'Space', w: 'w-36 min-w-36', options: spaceOpts },
  { k: 'room_type', label: 'Room type', w: 'w-48 min-w-48', options: TYPE_OPTS },
  { k: 'rent', label: 'Rent (₹)', w: 'w-28 min-w-28', type: 'num' },
  { k: 'rent_paid', label: 'Rent paid (₹)', w: 'w-28 min-w-28', type: 'num' },
  { k: 'rent_status', label: 'Rent status', w: 'w-40 min-w-40', options: STATUS_OPTS },
  { k: 'deposit', label: 'Deposit (₹)', w: 'w-28 min-w-28', type: 'num' },
  { k: 'deposit_paid', label: 'Deposit paid (₹)', w: 'w-32 min-w-32', type: 'num' },
  { k: 'deposit_status', label: 'Deposit status', w: 'w-40 min-w-40', options: STATUS_OPTS },
  { k: 'check_in', label: 'Check-in', w: 'w-40 min-w-40', type: 'date' },
  { k: 'expected_checkout', label: 'Expected check-out', w: 'w-40 min-w-40', type: 'date' },
  { k: 'due_date', label: 'Rent due date', w: 'w-40 min-w-40', type: 'date', oldOnly: true },
  { k: 'notes', label: 'Notes', w: 'w-80 min-w-80' },
]
const TOTALS = ['rent', 'rent_paid', 'deposit', 'deposit_paid']
const NONE = {}
let nextKey = 1

export default function GuestSheet({ pid }) {
  const guests = useAsync(() => r.loadRegister(pid), [pid])
  const rooms = useAsync(() => r.loadRegisterRooms(pid), [pid])
  const [drafts, setDrafts] = useState({})
  const [added, setAdded] = useState([])
  const [q, setQ] = useState('')
  const [showErrors, setShowErrors] = useState(false)
  const a = useAction()

  const roomOpts = useMemo(() => {
    const nos = new Set((rooms.data ?? []).map((x) => x.room_no))
    for (const g of guests.data ?? []) nos.add(g.room_no)
    return [['', '—'], ...[...nos].sort((x, y) => x.localeCompare(y, 'en', { numeric: true })).map((n) => [n, n])]
  }, [rooms.data, guests.data])
  const list = useMemo(() => r.sortGuests(guests.data ?? []), [guests.data])
  const plan = useMemo(() => r.sheetChanges(list, drafts, added), [list, drafts, added])
  // Room type follows the register: 2+ guests in a room make it PG (no choice); a guest alone, or booked ahead,
  // picks PG or rented. Counted with the edits typed so far, so moving a guest updates both rooms at once.
  const roomType = useMemo(() => {
    const now = (x) => ({ ...x, ...(drafts[x.id] ?? {}) })
    const rows = [...list.map((g) => [g.id, now(g)]), ...added.map((x) => [x.key, x])]
    const heads = {}
    for (const [, x] of rows) if (r.occupies(x) && !r.isUpcoming(x)) heads[x.room_no] = (heads[x.room_no] ?? 0) + 1
    return Object.fromEntries(rows.map(([id, x]) => {
      const n = heads[x.room_no] ?? 0
      return [id, r.isUpcoming(x) || (r.occupies(x) && n === 1) ? 'choose' : n > 1 ? `pg:${n}` : 'none']
    }))
  }, [list, drafts, added])
  const dirty = plan.count > 0 || Object.keys(plan.errors).length > 0

  // leaving or reloading the tab with unsaved edits asks first
  useEffect(() => {
    if (!dirty) return undefined
    const warn = (e) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const edit = useCallback((id, k, v) => setDrafts((d) => ({ ...d, [id]: { ...d[id], [k]: v } })), [])
  const editNew = useCallback((key, k, v) => setAdded((l) => l.map((x) => (x.key === key ? { ...x, [k]: v } : x))), [])
  const dropNew = useCallback((key) => setAdded((l) => l.filter((x) => x.key !== key)), [])
  const addRow = () => {
    const key = `n${nextKey++}`
    setAdded((l) => [...l, { key, room_no: '' }])
    setTimeout(() => document.querySelector(`[data-row="${key}"] select, [data-row="${key}"] input`)?.focus(), 0)
  }
  const discard = () => { if (window.confirm('Throw away all unsaved changes?')) { setDrafts({}); setAdded([]); setShowErrors(false); a.clear() } }
  const save = () => {
    if (Object.keys(plan.errors).length) { setShowErrors(true); return }
    a.run(async () => {
      if (plan.ops.length) await r.applyChanges(pid, plan.ops)
      if (plan.dueDates.length) await r.saveDueDates(plan.dueDates)
      setDrafts({}); setAdded([]); setShowErrors(false)
      await guests.reload()
    }, `Saved ${plan.count} change${plan.count === 1 ? '' : 's'}. They are in Change history if you need to undo one.`)
  }

  if (guests.error || rooms.error) return <ErrorBox error={guests.error || rooms.error} onRetry={() => { guests.reload(); rooms.reload() }} />
  if (guests.loading || rooms.loading) return <TableSkeleton />

  const needle = q.trim().toLowerCase()
  const shown = needle ? list.filter((g) => [g.room_no, g.name, g.contact, g.notes].join(' ').toLowerCase().includes(needle)) : list
  const value = (g, k) => (drafts[g.id] && k in drafts[g.id] ? drafts[g.id][k] : r.sheetText(g[k]))
  const total = (k) => shown.reduce((s, g) => s + (r.money(value(g, k)) ?? 0), 0) + added.reduce((s, x) => s + (r.money(x[k]) ?? 0), 0)
  const errCount = Object.keys(plan.errors).length

  // Enter / up / down: same column, next or previous row (selects and dates keep their own arrow keys)
  const move = (e) => {
    const el = e.target
    if (!el.dataset?.col) return
    const down = e.key === 'Enter' || (e.key === 'ArrowDown' && el.tagName === 'INPUT' && el.type !== 'date')
    const up = e.key === 'ArrowUp' && el.tagName === 'INPUT' && el.type !== 'date'
    if (!down && !up) return
    const cells = [...document.querySelectorAll(`[data-col="${el.dataset.col}"]`)]
    const next = cells[cells.indexOf(el) + (down ? 1 : -1)]
    if (next) { e.preventDefault(); next.focus(); next.select?.() }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="sun" disabled={a.busy || !dirty} onClick={save}>
          {a.busy ? 'Saving…' : plan.count ? `Save ${plan.count} change${plan.count === 1 ? '' : 's'}` : 'Save'}
        </Button>
        <Button variant="outline" disabled={a.busy || !dirty} onClick={discard}>Discard</Button>
        <Button variant="outline" disabled={a.busy} onClick={addRow}>+ Add row</Button>
        <label className="ml-auto w-full sm:w-64"><span className="sr-only">Search the sheet</span>
          <input type="search" className={inputCls} placeholder="Search room, name, contact, notes" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>
      <div className="mt-1 min-h-5 text-sm">
        {errCount > 0 && showErrors
          ? <p role="alert" className="text-red-700">{errCount} cell{errCount === 1 ? ' needs' : 's need'} fixing first (marked red). Nothing was saved.</p>
          : <ActionMsg action={a} />}
      </div>
      <p className="mt-1 text-xs text-slate-600">
        Edit any cell; changed cells turn yellow and nothing is saved until you press Save. Enter or ↑ ↓ moves to the row below or above.
        When you type an amount paid, the status follows it after saving. To check a guest out, use the register.
      </p>

      {!shown.length && !added.length ? (
        <div className="mt-4"><Empty title={needle ? 'No guests match' : 'No guests yet'}>Use + Add row to add one.</Empty></div>
      ) : (
        <div className="mt-3 max-h-[75vh] overflow-auto rounded-2xl border border-navy/10 bg-white" onKeyDown={move}>
          <table className="w-max table-fixed border-separate border-spacing-0 text-left text-sm">
            <caption className="sr-only">Guest register sheet, every field editable</caption>
            <thead className="text-xs text-slate-600">
              <tr>
                <th scope="col" className="sticky left-0 top-0 z-30 w-10 min-w-10 border-b border-r border-navy/10 bg-cream px-2 py-2 font-semibold">#</th>
                {COLS.map((c) => (
                  <th key={c.k} scope="col" className={`${c.w} sticky top-0 ${c.sticky ? `${c.sticky} z-30` : 'z-20'} border-b border-r border-navy/10 bg-cream px-2 py-2 font-semibold whitespace-nowrap`}>{c.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((g, i) => (
                <SheetRow key={g.id} id={g.id} n={i + 1} upcoming={r.isUpcoming(g)} saved={g} draft={drafts[g.id]} type={roomType[g.id]}
                  errors={showErrors ? plan.errors : null} roomOpts={roomOpts} onEdit={edit} />
              ))}
              {added.map((x, i) => (
                <SheetRow key={x.key} id={x.key} n={shown.length + i + 1} isNew draft={x} type={roomType[x.key]}
                  errors={showErrors ? plan.errors : null} roomOpts={roomOpts} onEdit={editNew} onDrop={dropNew} />
              ))}
            </tbody>
            <tfoot className="text-xs font-semibold">
              <tr>
                <td className="sticky bottom-0 left-0 z-20 border-t border-navy/10 bg-cream px-2 py-2" />
                {COLS.map((c, i) => (
                  <td key={c.k} className={`${c.w} sticky bottom-0 ${c.sticky ? `${c.sticky} z-20` : 'z-10'} whitespace-nowrap border-t border-navy/10 bg-cream px-2 py-2`}>
                    {i === 0 ? 'Total' : i === 1 ? `${shown.filter(r.occupies).length} guests` : TOTALS.includes(c.k) ? rupees(total(c.k)) : ''}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  )
}

// One guest. Memoised: typing in one row re-renders only that row.
// saved: the row as loaded (none for a new row); draft: what was typed, by field
const SheetRow = memo(function SheetRow({ id, n, upcoming, isNew, saved = NONE, draft = NONE, type, errors, roomOpts, onEdit, onDrop }) {
  const val = (k) => (k in draft ? String(draft[k] ?? '') : r.sheetText(saved[k]))
  const name = val('name') || (isNew ? 'new row' : 'unnamed entry')
  return (
    <tr data-row={id} className="group">
      <th scope="row" className="sticky left-0 z-10 w-10 min-w-10 border-b border-r border-navy/10 bg-white px-2 text-xs font-normal text-slate-600 group-hover:bg-cream">
        {isNew ? (
          <button type="button" aria-label={`Remove ${name}`} onClick={() => onDrop(id)}
            className="rounded px-1 text-red-700 hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-navy">×</button>
        ) : n}
      </th>
      {COLS.map((c) => {
        const v = val(c.k)
        const err = errors?.[`${id}:${c.k}`]
        const changed = isNew ? v !== '' : v.trim() !== r.sheetText(saved[c.k]).trim()
        const tone = err ? 'bg-red-50 ring-2 ring-inset ring-red-500' : changed ? 'bg-sun/30' : 'bg-white'
        const label = `${c.label}, ${name}`
        const cls = `block w-full min-w-0 bg-transparent px-2 py-1.5 text-sm text-navy focus:outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-navy`
        let input
        if (c.k === 'room_type' && type !== 'choose') {
          const n = Number(String(type).split(':')[1]) || 0
          input = <span className="block px-2 py-1.5" title="Rooms with 2 or more guests are always PG">{n ? <Badge tone="navy">PG · {n} people</Badge> : '—'}</span>
        } else if (isNew && c.oldOnly) input = <span className="block px-2 py-1.5 text-xs text-slate-500">After saving</span>
        else if (c.options) {
          const opts = c.k === 'room_no' ? roomOpts : c.options
          // a stored value missing from the list (an old room number) still shows
          const all = opts.some(([o]) => o === v) ? opts : [...opts, [v, v]]
          input = (
            <select aria-label={label} data-col={c.k} className={cls} value={v} onChange={(e) => onEdit(id, c.k, e.target.value)}>
              {all.map(([o, t]) => <option key={o} value={o}>{t}</option>)}
            </select>
          )
        } else {
          input = (
            <input aria-label={label} data-col={c.k} className={`${cls} ${c.type === 'num' ? 'text-right' : ''}`}
              type={c.type === 'date' ? 'date' : 'text'} inputMode={c.type === 'num' || c.type === 'tel' ? 'numeric' : undefined}
              maxLength={c.type === 'tel' ? 10 : undefined} value={v} aria-invalid={err ? true : undefined}
              title={err || undefined} onChange={(e) => onEdit(id, c.k, e.target.value)} />
          )
        }
        return (
          // the tone sits on an inner box so frozen columns stay opaque over what scrolls under them
          <td key={c.k} className={`${c.w} ${c.sticky ? `sticky ${c.sticky} z-10` : ''} border-b border-r border-navy/10 bg-white p-0`}>
            <div className={tone}>
              {input}
              {c.k === 'name' && upcoming && <span className="block px-2 pb-1"><Badge tone="amber">Booked ahead</Badge></span>}
              {err && <span className="block px-2 pb-1 text-xs text-red-700">{err}</span>}
            </div>
          </td>
        )
      })}
    </tr>
  )
})
