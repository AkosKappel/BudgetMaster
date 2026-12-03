import type { LucideIcon } from 'lucide-react'

import { cn } from '@/lib/utils'

// An icon in a tinted circle of its own colour: categories, wallets, rules and transactions.
export function IconBadge({
  icon: Icon,
  color,
  large = false,
  className,
}: {
  icon: LucideIcon
  color: string
  large?: boolean
  className?: string
}) {
  return (
    <span
      className={cn(
        'flex shrink-0 items-center justify-center rounded-full',
        large ? 'size-10' : 'size-9',
        className,
      )}
      style={{
        color,
        backgroundColor: `color-mix(in oklab, ${color} 14%, transparent)`,
      }}
    >
      <Icon className={large ? 'size-5' : 'size-4'} strokeWidth={1.75} />
    </span>
  )
}
