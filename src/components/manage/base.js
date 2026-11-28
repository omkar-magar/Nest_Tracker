import { createContext, useContext } from 'react'

// Each role works in its own app: the same console pages are mounted under a different base path.
export const BASES = { admin: '/admin', manager: '/staff/manager', sales: '/staff/sales' }

export const ConsoleBase = createContext('/admin')
export const useBase = () => useContext(ConsoleBase)

// Links stored in the database (notifications, emails, push) say /admin/...: point them at the reader's own app.
export function ownLink(link, role) {
  const base = BASES[role]
  if (!base || base === '/admin' || typeof link !== 'string') return link
  return /^\/admin(\/|\?|#|$)/.test(link) ? base + link.slice('/admin'.length) : link
}
