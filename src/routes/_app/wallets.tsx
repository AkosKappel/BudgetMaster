import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query'
import { createFileRoute } from '@tanstack/react-router'
import { useState } from 'react'
import { toast } from 'sonner'
import { MoveButtons, swapped } from '@/components/move-buttons'
import { EditorDrawer, SettingsHeader } from '@/components/settings-page'
import { Button } from '@/components/ui/button'
import {
  WALLET_TYPES,
  WalletForm,
  type WalletValues,
} from '@/components/wallet-form'
import { toCurrency } from '@/lib/currencies'
import { COLORS, iconFor } from '@/lib/icons'
import { formatMoney } from '@/lib/money'
import { useActiveSpace, walletsQuery } from '@/lib/queries'
import { cn } from '@/lib/utils'
import { m } from '@/paraglide/messages.js'
import {
  type ManagedWallet,
  reorderWallets,
  saveWallet,
  setWalletArchived,
} from '@/server/wallets'

export const Route = createFileRoute('/_app/wallets')({
  loader: ({ context }) =>
    context.queryClient.ensureQueryData(walletsQuery(context.activeSpaceId)),
  head: () => ({ meta: [{ title: m.setup_wallets_meta_title() }] }),
  component: Wallets,
})

type Editor = { mode: 'create' } | { mode: 'edit'; wallet: ManagedWallet }

function Wallets() {
  const space = useActiveSpace()
  const { data } = useSuspenseQuery(walletsQuery(space.id))
  const queryClient = useQueryClient()
  const [editor, setEditor] = useState<Editor | null>(null)

  const active = data.wallets.filter((w) => !w.archived)
  const archived = data.wallets.filter((w) => w.archived)
  const editing = editor?.mode === 'edit' ? editor.wallet : null

  // Wallets show up in balances, totals, pickers and every transaction row.
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ['space', space.id] })

  const save = useMutation({
    mutationFn: (values: WalletValues) =>
      saveWallet({ data: { ...values, spaceId: space.id, id: editing?.id } }),
    onSuccess: async () => {
      await refresh()
      toast.success(
        editing ? m.setup_wallets_updated() : m.setup_wallets_created(),
      )
      setEditor(null)
    },
  })

  const archive = useMutation({
    mutationFn: (variables: { id: string; archived: boolean }) =>
      setWalletArchived({ data: { ...variables, spaceId: space.id } }),
    onSuccess: async (_result, { archived }) => {
      await refresh()
      toast.success(
        archived ? m.setup_wallets_archived() : m.setup_wallets_restored(),
      )
      setEditor(null)
    },
    onError: (error) => toast.error(error.message),
  })

  const reorder = useMutation({
    mutationFn: (ids: string[]) =>
      reorderWallets({ data: { spaceId: space.id, ids } }),
    onSuccess: refresh,
    onError: (error) => toast.error(error.message),
  })

  const openEditor = (next: Editor | null) => {
    save.reset()
    setEditor(next)
  }

  return (
    <div className="flex flex-col gap-6">
      <SettingsHeader
        title={m.setup_wallets_title()}
        newLabel={m.setup_wallets_new()}
        onNew={data.canWrite ? () => openEditor({ mode: 'create' }) : undefined}
        intro={m.setup_wallets_intro()}
      />

      {active.length > 0 && (
        <ul className="divide-y rounded-lg border bg-card">
          {active.map((w, index) => (
            <WalletRow
              key={w.id}
              wallet={w}
              onSelect={
                data.canWrite
                  ? () => openEditor({ mode: 'edit', wallet: w })
                  : undefined
              }
            >
              {data.canWrite && active.length > 1 && (
                <MoveButtons
                  name={w.name}
                  index={index}
                  count={active.length}
                  disabled={reorder.isPending}
                  onMove={(by) =>
                    reorder.mutate(
                      swapped(
                        active.map((a) => a.id),
                        index,
                        by,
                      ),
                    )
                  }
                />
              )}
            </WalletRow>
          ))}
        </ul>
      )}

      {archived.length > 0 && (
        <details>
          <summary className="cursor-pointer text-lg font-semibold">
            {m.setup_archived_count({ count: archived.length })}
          </summary>
          <p className="my-3 max-w-prose text-sm text-muted-foreground">
            {m.setup_wallets_archived_hint()}
          </p>
          <ul className="divide-y rounded-lg border bg-card">
            {archived.map((w) => (
              <WalletRow key={w.id} wallet={w}>
                {data.canWrite && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={archive.isPending}
                    onClick={() =>
                      archive.mutate({ id: w.id, archived: false })
                    }
                  >
                    {m.setup_restore()}
                  </Button>
                )}
              </WalletRow>
            ))}
          </ul>
        </details>
      )}

      <EditorDrawer
        open={editor !== null}
        onClose={() => openEditor(null)}
        title={editing ? m.setup_wallets_edit() : m.setup_wallets_new()}
        description={
          editing
            ? WALLET_TYPES[editing.type].label()
            : m.setup_wallets_new_description()
        }
      >
        {editor && (
          <WalletForm
            key={editing?.id ?? 'new'}
            defaults={
              editing
                ? { ...editing, currency: toCurrency(editing.currency) }
                : {
                    name: '',
                    type: 'checking',
                    currency: toCurrency(data.baseCurrency),
                    initialBalance: 0,
                    icon: WALLET_TYPES.checking.icon,
                    color: COLORS[15],
                  }
            }
            editing={editing !== null}
            currencyLocked={editing?.used ?? false}
            pending={save.isPending}
            error={save.error?.message}
            onSubmit={(values) => save.mutate(values)}
          />
        )}
        {editing && (
          <Button
            variant="ghost"
            className="mt-2 w-full text-destructive hover:text-destructive"
            disabled={archive.isPending}
            onClick={() => archive.mutate({ id: editing.id, archived: true })}
          >
            {m.setup_archive()}
          </Button>
        )}
      </EditorDrawer>
    </div>
  )
}

function WalletRow({
  wallet,
  onSelect,
  children,
}: {
  wallet: ManagedWallet
  onSelect?: () => void
  children?: React.ReactNode
}) {
  const Icon = iconFor(wallet.icon)
  const content = (
    <>
      <span
        className="flex size-9 shrink-0 items-center justify-center rounded-full"
        style={{
          color: wallet.color,
          backgroundColor: `color-mix(in oklab, ${wallet.color} 14%, transparent)`,
        }}
      >
        <Icon className="size-4" strokeWidth={1.75} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate">{wallet.name}</span>
        <span className="text-sm text-muted-foreground">
          {WALLET_TYPES[wallet.type].label()}
        </span>
      </span>
      <span className="font-medium tabular-nums">
        {formatMoney(wallet.balance, wallet.currency)}
      </span>
    </>
  )
  const rowClass = 'flex w-full min-w-0 items-center gap-3 px-4 py-3 text-left'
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
          {content}
        </button>
      ) : (
        <div className={rowClass}>{content}</div>
      )}
      {children && <div className="pr-4">{children}</div>}
    </li>
  )
}
