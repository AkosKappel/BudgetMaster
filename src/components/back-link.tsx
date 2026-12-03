import { Link } from '@tanstack/react-router'
import { ChevronLeft } from 'lucide-react'
import type { ReactNode } from 'react'

// The link back to More or Reports at the top of the pages opened from there.
export function BackLink({
  to,
  children,
}: {
  to: '/more' | '/reports'
  children: ReactNode
}) {
  return (
    <Link
      to={to}
      className="-ml-2 flex w-fit items-center gap-1 rounded-md px-2 py-1 text-sm text-muted-foreground hover:text-foreground"
    >
      <ChevronLeft className="size-4" />
      {children}
    </Link>
  )
}
