import { Plus } from 'lucide-react'
import type { ReactNode } from 'react'

import { BackLink } from '@/components/back-link'
import { Button } from '@/components/ui/button'
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages.js'

// Top of the list pages under More (wallets, categories, tags, goals, recurring): back link,
// title, a "New" button for members who can edit, and an optional introduction.
export function SettingsHeader({
  title,
  newLabel,
  onNew,
  intro,
}: {
  title: string
  newLabel: string
  // Absent for viewers.
  onNew?: () => void
  intro?: string
}) {
  return (
    <>
      <BackLink to="/more">{m.setup_back_more()}</BackLink>
      <div className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {onNew && (
          <Button onClick={onNew}>
            <Plus />
            {newLabel}
          </Button>
        )}
      </div>
      {intro && <p className="max-w-prose text-muted-foreground">{intro}</p>}
    </>
  )
}

// The bottom sheet those pages create and edit their items in.
export function EditorDrawer({
  open,
  onClose,
  title,
  description,
  children,
}: {
  open: boolean
  onClose: () => void
  title: string
  description?: ReactNode
  children: ReactNode
}) {
  return (
    <Drawer open={open} onOpenChange={(next) => !next && onClose()}>
      <DrawerContent>
        <div className="mx-auto max-h-[85dvh] w-full max-w-md overflow-y-auto px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
          <DrawerHeader className="px-0 group-data-[vaul-drawer-direction=bottom]/drawer-content:text-left">
            <DrawerTitle>{title}</DrawerTitle>
            {description && (
              <DrawerDescription>{description}</DrawerDescription>
            )}
          </DrawerHeader>
          {children}
        </div>
      </DrawerContent>
    </Drawer>
  )
}

// A list row that opens its editor when the member can edit, and is plain text otherwise.
// `trailing` sits outside the button (an archive or restore action).
export function SelectableRow({
  onSelect,
  className,
  trailing,
  children,
}: {
  onSelect?: () => void
  className?: string
  trailing?: ReactNode
  children: ReactNode
}) {
  const rowClass = cn(
    'flex w-full min-w-0 items-center gap-3 px-4 py-3 text-left',
    className,
  )
  return (
    <li className="flex items-center">
      {onSelect ? (
        <button
          type="button"
          onClick={onSelect}
          className={cn(
            rowClass,
            'outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
          )}
        >
          {children}
        </button>
      ) : (
        <div className={rowClass}>{children}</div>
      )}
      {trailing && <div className="pr-4">{trailing}</div>}
    </li>
  )
}
