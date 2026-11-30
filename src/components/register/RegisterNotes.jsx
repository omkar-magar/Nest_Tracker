import { useState } from 'react'
import useAsync from '../../hooks/useAsync'
import { ActionMsg, FormFields, Modal, useAction } from '../manage/kit'
import { Badge, Button, Card, ErrorBox, TableSkeleton } from '../ui'
import * as r from '../../services/register'
import { formatDate, rupees } from '../../services/format'
import { AddGuestModal } from './RegisterPanels'

// Notes tab: jot down what is not a guest in a room yet (advance taken before the flat is decided, cancelled
// bookings, money to collect, things to confirm), grouped in fixed sections. A "room not decided" note moves into
// the register with one button once the room is known, and is then marked done.
const noteFields = (section) => {
  const s = r.noteSection(section)
  return [
    { key: 'section', label: 'Section', type: 'select', required: true, options: r.NOTE_SECTIONS.map((x) => [x.key, x.title]) },
    { key: 'title', label: 'Name or subject', required: true },
    { key: 'contact', label: 'Contact (10 digits)', type: 'tel' },
    { key: 'amount', label: s.amount, type: 'number', min: 0 },
    { key: 'due_on', label: s.date, type: 'date' },
    { key: 'body', label: 'Details', type: 'textarea', rows: 3 },
  ]
}

export default function RegisterNotes({ pid, roomNos, onGuestAdded }) {
  const notes = useAsync(() => r.loadNotes(pid), [pid])
  const [editing, setEditing] = useState(null)
  const [moving, setMoving] = useState(null)
  const [showDone, setShowDone] = useState(false)
  const a = useAction()
  if (notes.error) return <ErrorBox error={notes.error} onRetry={notes.reload} />
  if (notes.loading && !notes.data) return <TableSkeleton />
  const list = notes.data ?? []
  const done = list.filter((n) => n.done).length
  const shown = list.filter((n) => showDone || !n.done)
  const toggle = (n) => a.run(async () => { await r.setNoteDone(n.id, !n.done); notes.reload() })
  const remove = (n) => window.confirm(`Delete the note "${n.title}"?`) && a.run(async () => { await r.deleteNote(n.id); notes.reload() }, 'Note deleted')

  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        <Button variant="sun" onClick={() => setEditing({ section: 'no_room' })}>+ Add note</Button>
        {done > 0 && (
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4 accent-navy" checked={showDone} onChange={(e) => setShowDone(e.target.checked)} />
            Show done ({done})
          </label>
        )}
      </div>
      <div className="mt-2"><ActionMsg action={a} /></div>
      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {r.NOTE_SECTIONS.map((s) => {
          const items = shown.filter((n) => n.section === s.key)
          return (
            <Card key={s.key} className="!p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold">{s.title} <span className="font-normal text-slate-500">({items.filter((n) => !n.done).length})</span></h3>
                  <p className="text-xs text-slate-600">{s.hint}</p>
                </div>
                <button aria-label={`Add note to ${s.title}`} onClick={() => setEditing({ section: s.key })}
                  className="rounded-full border border-navy/30 px-2.5 text-sm font-semibold hover:bg-navy/5 focus-visible:outline-2 focus-visible:outline-navy">+</button>
              </div>
              {items.length === 0 ? <p className="mt-3 text-sm italic text-slate-500">Nothing here</p> : (
                <ul className="mt-3 space-y-3">
                  {items.map((n) => (
                    <li key={n.id} className={`rounded-xl border border-navy/10 p-3 text-sm ${n.done ? 'opacity-60' : ''}`}>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <p className="font-semibold">{n.title}</p>
                        {n.done && <Badge tone="gray">Done</Badge>}
                      </div>
                      <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1">
                        {n.contact && <div><dt className="text-xs text-slate-500">Contact</dt><dd><a href={`tel:${n.contact}`} className="underline focus-visible:outline-2 focus-visible:outline-navy">{n.contact}</a></dd></div>}
                        {n.amount != null && <div><dt className="text-xs text-slate-500">{s.amount.replace(' (₹)', '')}</dt><dd>{rupees(n.amount)}</dd></div>}
                        {n.due_on && <div><dt className="text-xs text-slate-500">{s.date}</dt><dd>{formatDate(n.due_on)}</dd></div>}
                      </dl>
                      {n.body && <p className="mt-2 whitespace-pre-line break-words text-slate-700">{n.body}</p>}
                      <p className="mt-2 text-xs text-slate-500">{n.created_by_name ? `${n.created_by_name} · ` : ''}{formatDate(n.created_at)}</p>
                      <div className="mt-2 flex flex-wrap justify-end gap-2">
                        {s.key === 'no_room' && !n.done && <Button className="!px-3 !py-1 text-xs" onClick={() => setMoving(n)}>Add to register</Button>}
                        <Button variant="outline" className="!px-3 !py-1 text-xs" onClick={() => setEditing(n)}>Edit</Button>
                        <Button variant="outline" className="!px-3 !py-1 text-xs" disabled={a.busy} onClick={() => toggle(n)}>{n.done ? 'Not done' : 'Mark done'}</Button>
                        <Button variant="danger" className="!px-3 !py-1 text-xs" disabled={a.busy} onClick={() => remove(n)}>Delete</Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )
        })}
      </div>
      {editing && <NoteModal pid={pid} note={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); notes.reload() }} />}
      {moving && (
        <AddGuestModal pid={pid} roomNos={roomNos} prefill={r.noteToGuest(moving)} onClose={() => setMoving(null)}
          onDone={async () => {
            await r.setNoteDone(moving.id, true).catch(() => {})
            setMoving(null); notes.reload(); onGuestAdded?.()
          }} />
      )}
    </div>
  )
}

function NoteModal({ pid, note, onClose, onDone }) {
  const [v, setV] = useState({ section: note.section, title: note.title ?? '', contact: note.contact ?? '', amount: note.amount ?? '', due_on: note.due_on ?? '', body: note.body ?? '' })
  const a = useAction()
  const submit = async (e) => {
    e.preventDefault()
    if (await a.run(() => (note.id ? r.saveNote(note.id, v) : r.addNote(pid, v)))) onDone()
  }
  return (
    <Modal title={note.id ? 'Edit note' : 'Add note'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <FormFields fields={noteFields(v.section)} value={v} onChange={setV} />
        <ActionMsg action={a} />
        <Button type="submit" disabled={a.busy} className="w-full">{a.busy ? 'Saving…' : 'Save note'}</Button>
      </form>
    </Modal>
  )
}
