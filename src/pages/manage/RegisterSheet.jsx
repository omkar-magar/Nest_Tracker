import { useLocation } from 'react-router-dom'
import GuestSheet from '../../components/register/GuestSheet'
import { useScope } from '../../components/manage/kit'
import { useBase } from '../../components/manage/base'
import useAsync from '../../hooks/useAsync'
import { loadRegisterProperties } from '../../services/register'
import { ErrorBox, Notice, TableSkeleton } from '../../components/ui'

// /admin/register/sheet: the guest register as one editable sheet. Wing: the one picked in the header, else
// ?wing= from the register's "Edit as sheet" button, else the first the login may see.
export default function RegisterSheet() {
  const { property, properties } = useScope()
  const base = useBase()
  const { search } = useLocation()
  const props = useAsync(loadRegisterProperties, [])
  if (props.loading) return <TableSkeleton />
  if (props.error) return <ErrorBox error={props.error} onRetry={props.reload} />
  const mine = props.data ?? []
  const asked = property || new URLSearchParams(search).get('wing')
  const pid = mine.some((p) => p.id === asked) ? asked : mine[0]?.id
  if (!pid) return <Notice>No property is linked to your login yet. Ask the owner to assign you to one.</Notice>
  const name = properties.find((p) => p.id === pid)?.name ?? mine.find((p) => p.id === pid)?.name ?? ''
  return (
    <div>
      <a href={`${base}/register?wing=${pid}`}
        className="text-sm font-semibold text-navy underline focus-visible:outline-2 focus-visible:outline-navy">← Back to the guest register</a>
      <h1 className="mt-2 text-xl font-bold">Edit register as a sheet · {pid}{name ? ` ${name}` : ''}</h1>
      <div className="mt-3"><GuestSheet key={pid} pid={pid} /></div>
    </div>
  )
}
