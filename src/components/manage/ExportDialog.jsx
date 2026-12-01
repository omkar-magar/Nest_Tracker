import { useCallback, useMemo, useRef, useState } from 'react'
import { ActionMsg, Modal, useAction } from './kit'
import { Button, inputCls } from '../ui'
import { XLSX_DEFAULTS, defaultFileName, exportTables } from '../../services/exporters'

// Asks what to export and how before downloading: which rows / sheets / columns, Excel, PDF or CSV, and the layout
// (title block, status colours, totals, banding, frozen header, page orientation). Layout choices are remembered.
// sheets: [{ name, title?, rows, columns }] (null while loading); scopes: [{ key, label, sheets }] to choose between
// row sets (e.g. rows shown vs all rows). children: extra "what" fields (e.g. a month picker). footer: extra actions.
const FORMATS = [
  ['xlsx', 'Excel', '.xlsx', 'Colours, filters and totals. Best for working with the numbers.'],
  ['pdf', 'PDF', '.pdf', 'Branded, print-ready pages. Best for sharing or printing.'],
  ['csv', 'CSV', '.csv', 'Plain data with no styling, for other apps or importing.'],
]
const PREFS_KEY = 'yolo.export.prefs'
const loadPrefs = () => { try { return JSON.parse(localStorage.getItem(PREFS_KEY)) ?? {} } catch { return {} } }
const savePrefs = (p) => { try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)) } catch { /* private mode */ } }

const box = 'flex cursor-pointer items-start gap-2 rounded-xl border border-navy/15 p-3 text-sm has-[:checked]:border-navy has-[:checked]:bg-navy/5 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-navy'
const chip = 'inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-navy/20 px-3 py-1 text-xs font-medium has-[:checked]:border-navy has-[:checked]:bg-navy has-[:checked]:text-white has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-navy'
const legend = 'mb-2 text-xs font-bold uppercase tracking-wide text-slate-600'

export default function ExportDialog({ title, subtitle = '', sheets, scopes, formats = ['xlsx', 'pdf', 'csv'], onClose, children, footer }) {
  const [prefs, setPrefs] = useState(() => ({ ...XLSX_DEFAULTS, format: 'xlsx', ...loadPrefs() }))
  const format = formats.includes(prefs.format) ? prefs.format : formats[0]
  const set = (k, v) => setPrefs((p) => { const next = { ...p, [k]: v }; savePrefs(next); return next })
  const [scope, setScope] = useState(scopes?.[0]?.key)
  const [offSheets, setOffSheets] = useState(() => new Set())
  const [offCols, setOffCols] = useState(() => new Set())
  const [typedName, setFileName] = useState(null)
  const fileName = typedName ?? defaultFileName(title)
  // Modal refocuses itself whenever onClose changes; keep ours stable so typing in a field keeps focus
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const close = useCallback(() => closeRef.current(), [])
  const a = useAction()

  const all = (scopes ? scopes.find((s) => s.key === scope)?.sheets : sheets) ?? null
  const chosen = useMemo(() => (all ?? []).filter((sh) => !offSheets.has(sh.name)), [all, offSheets])
  // columns by label across the chosen sheets, so one tick hides e.g. "Contact" on every sheet
  const labels = useMemo(() => [...new Set(chosen.flatMap((sh) => sh.columns.map((c) => c.label)))], [chosen])
  const out = chosen.map((sh) => ({ ...sh, columns: sh.columns.filter((c) => !offCols.has(c.label)) }))
  const rowCount = out.reduce((s, sh) => s + sh.rows.length, 0)
  const colCount = labels.filter((l) => !offCols.has(l)).length
  const toggle = (setter, key) => setter((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n })
  const ext = format === 'csv' && out.length > 1 ? '.zip' : FORMATS.find((f) => f[0] === format)[2]
  const styled = format !== 'csv'
  const ready = all && out.length > 0 && colCount > 0

  const go = () => a.run(async () => {
    await exportTables({ name: title, sheets: out, format, fileName, options: { ...prefs, subtitle } })
    close()
  })

  return (
    <Modal title={`Export ${title}`} onClose={close} wide>
      <div className="grid gap-5 md:grid-cols-2">
        <div className="space-y-4">
          <p className={legend}>1 · What to export</p>
          {scopes && scopes.length > 1 && (
            <fieldset className="space-y-2">
              <legend className="sr-only">Rows</legend>
              {scopes.map((s) => (
                <label key={s.key} className={box}>
                  <input type="radio" name="export-scope" className="mt-0.5 accent-navy" checked={scope === s.key} onChange={() => setScope(s.key)} />
                  <span>{s.label}</span>
                </label>
              ))}
            </fieldset>
          )}
          {children}
          {!all ? <p role="status" className="text-sm text-slate-600">Loading…</p> : (
            <>
              {all.length > 1 && (
                <fieldset>
                  <legend className="mb-1.5 text-sm font-medium">Sheets</legend>
                  <div className="space-y-1.5">
                    {all.map((sh) => (
                      <label key={sh.name} className="flex items-center gap-2 text-sm">
                        <input type="checkbox" className="h-4 w-4 accent-navy" checked={!offSheets.has(sh.name)} onChange={() => toggle(setOffSheets, sh.name)} />
                        <span className="flex-1">{sh.name}</span>
                        <span className="text-xs text-slate-500">{sh.rows.length} {sh.rows.length === 1 ? 'row' : 'rows'}</span>
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
              {labels.length > 0 && (
                <fieldset>
                  <legend className="mb-1.5 flex w-full items-center gap-3 text-sm font-medium">
                    Columns
                    <button type="button" className="text-xs font-semibold underline focus-visible:outline-2 focus-visible:outline-navy" onClick={() => setOffCols(new Set())}>All</button>
                    <button type="button" className="text-xs font-semibold underline focus-visible:outline-2 focus-visible:outline-navy" onClick={() => setOffCols(new Set(labels))}>None</button>
                  </legend>
                  <div className="flex flex-wrap gap-1.5">
                    {labels.map((l) => (
                      <label key={l} className={chip}>
                        <input type="checkbox" className="sr-only" checked={!offCols.has(l)} onChange={() => toggle(setOffCols, l)} />
                        {!offCols.has(l) && <span aria-hidden="true">✓</span>}{l}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
            </>
          )}
        </div>

        <div className="space-y-4">
          <fieldset>
            <legend className={legend}>2 · Format</legend>
            <div className="space-y-2">
              {FORMATS.filter(([k]) => formats.includes(k)).map(([k, name, e, hint]) => (
                <label key={k} className={box}>
                  <input type="radio" name="export-format" className="mt-0.5 accent-navy" checked={format === k} onChange={() => set('format', k)} />
                  <span><span className="font-semibold">{name}</span> <span className="text-slate-500">{e}</span><span className="block text-xs text-slate-600">{hint}</span></span>
                </label>
              ))}
            </div>
          </fieldset>

          {styled && (
            <fieldset>
              <legend className={legend}>3 · Layout</legend>
              <div className="space-y-1.5 text-sm">
                {[
                  ['header', 'Title, logo and date at the top'],
                  ['colors', 'Colour-code statuses (paid, pending, overdue…)'],
                  ['totals', 'Totals row under amount columns'],
                  ['banded', 'Shade every other row'],
                  ...(format === 'xlsx' ? [['freeze', 'Freeze the header row and add filters']] : []),
                ].map(([k, text]) => (
                  <label key={k} className="flex items-center gap-2">
                    <input type="checkbox" className="h-4 w-4 accent-navy" checked={Boolean(prefs[k])} onChange={(e) => set(k, e.target.checked)} />{text}
                  </label>
                ))}
                <label className="mt-2 flex items-center gap-2">Page
                  <select className={`${inputCls} !w-auto !py-1`} value={prefs.orientation} onChange={(e) => set('orientation', e.target.value)}>
                    <option value="auto">Automatic</option><option value="portrait">Portrait</option><option value="landscape">Landscape</option>
                  </select>
                </label>
              </div>
            </fieldset>
          )}

          <label className="block text-sm font-medium">File name
            <span className="mt-1 flex items-center gap-1">
              <input className={inputCls} value={fileName} onChange={(e) => setFileName(e.target.value)} />
              <span className="text-sm text-slate-500">{ext}</span>
            </span>
          </label>
        </div>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-navy/10 pt-4">
        <p className="mr-auto text-sm text-slate-600" aria-live="polite">
          {all ? `${rowCount} ${rowCount === 1 ? 'row' : 'rows'} · ${colCount} ${colCount === 1 ? 'column' : 'columns'}${out.length > 1 ? ` · ${out.length} sheets` : ''}` : ''}
        </p>
        {footer}
        <Button variant="outline" onClick={close}>Cancel</Button>
        <Button disabled={!ready || a.busy} onClick={go}>{a.busy ? 'Preparing…' : `Download ${FORMATS.find((f) => f[0] === format)[1]}`}</Button>
      </div>
      <div className="mt-2"><ActionMsg action={a} /></div>
    </Modal>
  )
}
