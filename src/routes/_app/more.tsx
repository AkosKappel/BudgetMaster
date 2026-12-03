import { createFileRoute, Link } from '@tanstack/react-router'
import {
  ChartColumn,
  ChevronRight,
  FileUp,
  Goal,
  LogOut,
  Repeat,
  Settings,
  Shapes,
  Sparkles,
  Tag,
  Users,
  WalletCards,
  Wand,
} from 'lucide-react'

import { useSignOut } from '@/components/auth-page'
import { accountLabel } from '@/components/demo-banner'
import { Button } from '@/components/ui/button'
import { m } from '@/paraglide/messages.js'

export const Route = createFileRoute('/_app/more')({
  head: () => ({ meta: [{ title: `${m.shell_nav_more()} | BudgetMaster` }] }),
  component: More,
})

const LINKS = [
  {
    to: '/settings',
    icon: Settings,
    title: m.shell_nav_settings,
    hint: m.shell_more_settings_hint,
  },
  {
    to: '/spaces',
    icon: Users,
    title: m.shell_palette_spaces,
    hint: m.shell_more_spaces_hint,
  },
  {
    to: '/wallets',
    icon: WalletCards,
    title: m.shell_more_wallets,
    hint: m.shell_more_wallets_hint,
  },
  {
    to: '/goals',
    icon: Goal,
    title: m.shell_more_goals,
    hint: m.shell_more_goals_hint,
  },
  {
    to: '/import',
    icon: FileUp,
    title: m.shell_more_import,
    hint: m.shell_more_import_hint,
  },
  { to: '/ask', icon: Sparkles, title: m.ask_title, hint: m.ask_hint },
  {
    to: '/reports',
    icon: ChartColumn,
    title: m.shell_palette_reports,
    hint: m.shell_more_reports_hint,
  },
  {
    to: '/recurring',
    icon: Repeat,
    title: m.shell_more_recurring,
    hint: m.shell_more_recurring_hint,
  },
  {
    to: '/categories',
    icon: Shapes,
    title: m.shell_more_categories,
    hint: m.shell_more_categories_hint,
  },
  {
    to: '/rules',
    icon: Wand,
    title: m.shell_more_rules,
    hint: m.shell_more_rules_hint,
  },
  {
    to: '/tags',
    icon: Tag,
    title: m.shell_more_tags,
    hint: m.shell_more_tags_hint,
  },
] as const

function More() {
  const { user } = Route.useRouteContext()
  const signOut = useSignOut()

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">
        {m.shell_nav_more()}
      </h1>
      <section
        aria-label={m.shell_palette_account()}
        className="flex items-center gap-3 rounded-lg border bg-card px-4 py-3"
      >
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{user.name}</p>
          <p className="truncate text-sm text-muted-foreground">
            {accountLabel(user)}
          </p>
        </div>
        <Button variant="outline" onClick={() => signOut()}>
          <LogOut />
          {m.shell_nav_sign_out()}
        </Button>
      </section>
      <ul className="divide-y rounded-lg border bg-card">
        {LINKS.map(({ to, icon: Icon, title, hint }) => (
          <li key={to}>
            <Link
              to={to}
              className="flex items-center gap-3 px-4 py-3 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <Icon className="size-5 text-muted-foreground" />
              <span className="flex flex-1 flex-col">
                <span className="font-medium">{title()}</span>
                <span className="text-sm text-muted-foreground">{hint()}</span>
              </span>
              <ChevronRight className="size-4 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
