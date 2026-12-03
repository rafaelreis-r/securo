import { useMemo, useState, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight } from 'lucide-react'
import { dashboard, budgets, transactions as transactionsApi } from '@/lib/api'
import { monthRange, shiftMonth } from '@/lib/month-utils'
import { formatCurrency } from '@/lib/format'
import { useDisplayLocale } from '@/hooks/use-display-locale'
import { usePrivacyMode } from '@/hooks/use-privacy-mode'
import { useAuth } from '@/contexts/auth-context'
import { Skeleton } from '@/components/ui/skeleton'
import { CategoryIcon } from '@/components/category-icon'
import { BudgetSpendingProgress } from '@/components/budget-spending-progress'
import { cn } from '@/lib/utils'
import { establishmentOf, paymentMethodOf, type DrillAccount, countedAmountOf } from '@/lib/spending-places'
import type { Category, CategoryGroup, Transaction } from '@/types'

export type { DrillAccount }

const NO_GROUP = 'no-group'

function changePct(actual: number, previous: number): number | null {
  if (previous > 0) return ((actual - previous) / previous) * 100
  return actual > 0 ? 100 : null
}

function ChangeBadge({ pct }: { pct: number | null }) {
  if (pct === null) return null
  return (
    <span className={cn(
      'inline-flex items-center px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums',
      pct > 0 ? 'bg-rose-100 text-rose-600 dark:bg-rose-500/20 dark:text-rose-400'
        : pct < 0 ? 'bg-emerald-100 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400'
          : 'bg-muted text-muted-foreground',
    )}>
      {pct > 0 ? '↑' : pct < 0 ? '↓' : '='}{Math.abs(pct).toFixed(0)}%
    </span>
  )
}

function activate(event: KeyboardEvent<HTMLElement>) {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    event.currentTarget.click()
  }
}

interface CategoryRow {
  id: string
  name: string
  icon: string
  color: string
  kind: Category['kind'] | null
  actual: number
  previous: number
  budget: number | null
}

interface GroupRow {
  id: string
  name: string
  icon: string
  color: string
  actual: number
  previous: number
  budget: number | null
  categories: CategoryRow[]
}

/**
 * Spending for one month, opened level by level: category group, then
 * category, then the places the money went, then the transactions. Every
 * level shows the month total and the change on the previous month, and a
 * transaction says which account paid it and how (Pix, card and its final
 * digits, boleto or debit). The open group and category are owned by the
 * caller, so the page can keep them in the URL.
 */
export function SpendingDrillDown({
  month,
  accountIds,
  categories,
  groups,
  accounts,
  openGroupId,
  openCategoryId,
  onOpenGroup,
  onOpenCategory,
  onOpenTransaction,
}: {
  /** YYYY-MM */
  month: string
  /** Accounts of the active collection; null means all accounts. */
  accountIds: string[] | null
  categories: Category[]
  groups: CategoryGroup[]
  accounts: DrillAccount[]
  openGroupId: string | null
  openCategoryId: string | null
  onOpenGroup: (groupId: string | null) => void
  onOpenCategory: (categoryId: string | null) => void
  onOpenTransaction: (tx: Transaction) => void
}) {
  const { t } = useTranslation()
  const { mask } = usePrivacyMode()
  const { user } = useAuth()
  const currency = user?.preferences?.currency_display ?? 'USD'
  const locale = useDisplayLocale()
  const money = (value: number) => mask(formatCurrency(value, currency, locale))
  const { from: monthStart, to: monthEnd } = monthRange(month)
  const previousStart = monthRange(shiftMonth(month, -1)).from
  const noAccounts = accountIds !== null && accountIds.length === 0

  const { data: spending, isLoading } = useQuery({
    queryKey: ['dashboard', 'spending', month, accountIds],
    queryFn: () => dashboard.spendingByCategory(monthStart, accountIds ?? undefined),
    enabled: !noAccounts,
  })
  const { data: previousSpending } = useQuery({
    queryKey: ['dashboard', 'spending', shiftMonth(month, -1), accountIds],
    queryFn: () => dashboard.spendingByCategory(previousStart, accountIds ?? undefined),
    enabled: !noAccounts,
  })
  const { data: budgetComparison } = useQuery({
    queryKey: ['budgets', 'comparison', month],
    queryFn: () => budgets.comparison(monthStart),
  })

  const groupRows = useMemo((): GroupRow[] => {
    if (!spending) return []
    const categoryById = new Map(categories.map((c) => [c.id, c]))
    const groupById = new Map(groups.map((g) => [g.id, g]))
    const previous = new Map((previousSpending ?? []).map((s) => [s.category_id, s.projected_total]))
    const budgetByCategory = new Map((budgetComparison ?? []).map((b) => [b.category_id, Number(b.budget_amount)]))
    const byGroup = new Map<string, GroupRow>()
    for (const s of spending) {
      if (s.category_id === null) continue
      const category = categoryById.get(s.category_id)
      const group = category?.group_id ? groupById.get(category.group_id) : undefined
      const groupId = group?.id ?? NO_GROUP
      let row = byGroup.get(groupId)
      if (!row) {
        row = {
          id: groupId,
          name: group?.name ?? t('spending.noGroup'),
          icon: group?.icon ?? 'folder',
          color: group?.color ?? '#6B7280',
          actual: 0,
          previous: 0,
          budget: null,
          categories: [],
        }
        byGroup.set(groupId, row)
      }
      const budget = budgetByCategory.get(s.category_id)
      const categoryRow: CategoryRow = {
        id: s.category_id,
        name: s.category_name,
        icon: s.category_icon,
        color: s.category_color,
        kind: category?.kind ?? null,
        actual: s.projected_total,
        previous: previous.get(s.category_id) ?? 0,
        budget: budget && budget > 0 ? budget : null,
      }
      row.categories.push(categoryRow)
      row.actual += categoryRow.actual
      row.previous += categoryRow.previous
      if (categoryRow.budget !== null) row.budget = (row.budget ?? 0) + categoryRow.budget
    }
    const rows = [...byGroup.values()]
    for (const row of rows) row.categories.sort((a, b) => b.actual - a.actual)
    return rows.sort((a, b) => b.actual - a.actual)
  }, [spending, previousSpending, budgetComparison, categories, groups, t])

  if (isLoading) {
    return (
      <div className="bg-card rounded-xl border border-border p-3 space-y-3">
        {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
      </div>
    )
  }
  if (groupRows.length === 0) {
    return (
      <div className="bg-card rounded-xl border border-border">
        <p className="text-muted-foreground text-sm text-center py-12">{t('dashboard.noData')}</p>
      </div>
    )
  }

  const total = groupRows.reduce((sum, g) => sum + g.actual, 0)

  return (
    <div className="bg-card rounded-xl border border-border shadow-sm">
      <div className="px-5 py-4 border-b border-border flex items-center justify-between">
        <p className="text-sm font-semibold text-foreground">{t('spending.total')}</p>
        <span className="text-sm font-bold tabular-nums text-foreground">{money(total)}</span>
      </div>
      <ul className="p-2 space-y-1">
        {groupRows.map((group) => {
          const open = group.id === openGroupId
          return (
            <li key={group.id}>
              <div
                role="button"
                tabIndex={0}
                aria-expanded={open}
                className="rounded-lg px-3 py-2.5 hover:bg-muted/50 transition-colors cursor-pointer"
                onClick={() => onOpenGroup(open ? null : group.id)}
                onKeyDown={activate}
              >
                <div className="flex items-center gap-3">
                  <ChevronRight size={16} className={cn('text-muted-foreground transition-transform shrink-0', open && 'rotate-90')} />
                  <CategoryIcon icon={group.icon} color={group.color} size="lg" />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <span className="text-sm font-semibold text-foreground truncate">{group.name}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs text-muted-foreground tabular-nums">{total > 0 ? `${((group.actual / total) * 100).toFixed(0)}%` : ''}</span>
                        <span className="text-sm font-bold tabular-nums text-foreground">{money(group.actual)}</span>
                        <ChangeBadge pct={changePct(group.actual, group.previous)} />
                      </div>
                    </div>
                    {group.budget !== null && (
                      <BudgetSpendingProgress categoryName={group.name} percentage={(group.actual / group.budget) * 100} budgetAmount={group.budget} currency={currency} />
                    )}
                  </div>
                </div>
              </div>
              {open && (
                <ul className="ml-7 border-l border-border pl-2 space-y-1 pb-1">
                  {group.categories.map((category) => (
                    <CategoryLevel
                      key={category.id}
                      category={category}
                      open={category.id === openCategoryId}
                      onToggle={() => onOpenCategory(category.id === openCategoryId ? null : category.id)}
                      monthStart={monthStart}
                      monthEnd={monthEnd}
                      accountIds={accountIds}
                      accounts={accounts}
                      money={money}
                      onOpenTransaction={onOpenTransaction}
                    />
                  ))}
                </ul>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function CategoryLevel({
  category,
  open,
  onToggle,
  monthStart,
  monthEnd,
  accountIds,
  accounts,
  money,
  onOpenTransaction,
}: {
  category: CategoryRow
  open: boolean
  onToggle: () => void
  monthStart: string
  monthEnd: string
  accountIds: string[] | null
  accounts: DrillAccount[]
  money: (value: number) => string
  onOpenTransaction: (tx: Transaction) => void
}) {
  const { t } = useTranslation()
  const currency = useAuth().user?.preferences?.currency_display ?? 'USD'
  return (
    <li>
      <div
        role="button"
        tabIndex={0}
        aria-expanded={open}
        className="rounded-lg px-3 py-2 hover:bg-muted/50 transition-colors cursor-pointer"
        onClick={onToggle}
        onKeyDown={activate}
      >
        <div className="flex items-center gap-3">
          <ChevronRight size={14} className={cn('text-muted-foreground transition-transform shrink-0', open && 'rotate-90')} />
          <CategoryIcon icon={category.icon} color={category.color} size="md" />
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2 mb-1">
              <span className="flex items-center gap-2 min-w-0">
                <span className="text-sm font-medium text-foreground truncate">{category.name}</span>
                {category.kind && ['fixed', 'variable', 'occasional'].includes(category.kind) && (
                  <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                    {t(`categories.kinds.${category.kind}`)}
                  </span>
                )}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-sm font-semibold tabular-nums text-foreground">{money(category.actual)}</span>
                <ChangeBadge pct={changePct(category.actual, category.previous)} />
              </div>
            </div>
            {category.budget !== null && (
              <BudgetSpendingProgress categoryName={category.name} percentage={(category.actual / category.budget) * 100} budgetAmount={category.budget} currency={currency} />
            )}
          </div>
        </div>
      </div>
      {open && (
        <EstablishmentLevel
          categoryId={category.id}
          categoryTotal={category.actual}
          monthStart={monthStart}
          monthEnd={monthEnd}
          accountIds={accountIds}
          accounts={accounts}
          money={money}
          onOpenTransaction={onOpenTransaction}
        />
      )}
    </li>
  )
}

function EstablishmentLevel({
  categoryId,
  categoryTotal,
  monthStart,
  monthEnd,
  accountIds,
  accounts,
  money,
  onOpenTransaction,
}: {
  categoryId: string
  categoryTotal: number
  monthStart: string
  monthEnd: string
  accountIds: string[] | null
  accounts: DrillAccount[]
  money: (value: number) => string
  onOpenTransaction: (tx: Transaction) => void
}) {
  const { t } = useTranslation()
  const locale = useDisplayLocale()
  const [openPlace, setOpenPlace] = useState<string | null>(null)
  const accountById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts])

  // Same transaction set as the side panel the card opens: the category's
  // debits in the month, settled and pending, across every page.
  const { data, isLoading, isError } = useQuery({
    queryKey: ['spending-drill', categoryId, monthStart, monthEnd, accountIds],
    queryFn: async () => {
      const params = {
        category_id: categoryId,
        account_ids: accountIds ?? undefined,
        type: 'debit' as const,
        from: monthStart,
        to: monthEnd,
        limit: 200,
        user_pnl_only: true,
      }
      const first = await transactionsApi.list({ ...params, page: 1 })
      const items = [...first.items]
      for (let page = 2; items.length < first.total; page++) {
        const next = await transactionsApi.list({ ...params, page })
        if (next.items.length === 0) throw new Error('Incomplete transaction response')
        items.push(...next.items)
      }
      return items
    },
  })

  const places = useMemo(() => {
    const byPlace = new Map<string, { name: string; total: number; items: Transaction[] }>()
    for (const tx of data ?? []) {
      const name = establishmentOf(tx)
      const row = byPlace.get(name) ?? { name, total: 0, items: [] }
      row.total += countedAmountOf(tx)
      row.items.push(tx)
      byPlace.set(name, row)
    }
    const rows = [...byPlace.values()]
    for (const row of rows) row.items.sort((a, b) => b.date.localeCompare(a.date))
    return rows.sort((a, b) => b.total - a.total)
  }, [data])

  if (isLoading) return <div className="ml-8 py-2"><Skeleton className="h-8 w-full" /></div>
  if (isError) return <p className="ml-8 py-2 text-xs text-destructive">{t('spending.loadError')}</p>

  const listed = places.reduce((sum, p) => sum + p.total, 0)
  // The category total also counts recurring transactions the month still
  // expects; they have no place yet, so they get a line of their own.
  const expected = categoryTotal - listed

  const methodLabel = (tx: Transaction) => {
    const account = tx.account_id ? accountById.get(tx.account_id) : undefined
    const method = paymentMethodOf(tx, account)
    const how = method.kind === 'card'
      ? (method.last4 ? t('spending.cardFinal', { last4: method.last4 }) : t('spending.card'))
      : t(`spending.method.${method.kind}`)
    return account ? `${account.name} · ${how}` : how
  }

  return (
    <ul className="ml-8 border-l border-border pl-2 space-y-0.5 pb-1">
      {places.map((place) => {
        const open = place.name === openPlace
        return (
          <li key={place.name}>
            <div
              role="button"
              tabIndex={0}
              aria-expanded={open}
              className="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted/50 cursor-pointer"
              onClick={() => setOpenPlace(open ? null : place.name)}
              onKeyDown={activate}
            >
              <ChevronRight size={12} className={cn('text-muted-foreground transition-transform shrink-0', open && 'rotate-90')} />
              <span className="flex-1 min-w-0 truncate text-sm text-foreground">{place.name}</span>
              <span className="text-xs text-muted-foreground tabular-nums">{t('spending.count', { count: place.items.length })}</span>
              <span className="text-sm tabular-nums text-foreground">{money(place.total)}</span>
            </div>
            {open && (
              <ul className="ml-5 space-y-0.5 pb-1">
                {place.items.map((tx) => (
                  <li key={tx.id}>
                    <button
                      type="button"
                      className="w-full flex items-center gap-3 rounded-md px-2 py-1.5 text-left hover:bg-muted/50"
                      onClick={() => onOpenTransaction(tx)}
                    >
                      <span className="w-12 shrink-0 text-xs tabular-nums text-muted-foreground">
                        {new Date(`${tx.date}T00:00:00`).toLocaleDateString(locale, { day: '2-digit', month: '2-digit' })}
                      </span>
                      <span className="flex-1 min-w-0">
                        <span className="block truncate text-xs text-foreground">
                          {tx.description}
                          {tx.status === 'pending' && <span className="ml-1 text-muted-foreground">({t('spending.pending')})</span>}
                        </span>
                        <span className="block truncate text-[11px] text-muted-foreground">{methodLabel(tx)}</span>
                      </span>
                      <span
                        className="text-xs tabular-nums text-foreground"
                        title={countedAmountOf(tx) !== Number(tx.amount_primary ?? tx.amount)
                          ? t('spending.reimbursedNote', { paid: money(Number(tx.amount_primary ?? tx.amount)) })
                          : undefined}
                      >
                        {money(countedAmountOf(tx))}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </li>
        )
      })}
      {expected > 0.5 && (
        <li className="flex items-center gap-2 px-2 py-1.5">
          <span className="w-3 shrink-0" />
          <span className="flex-1 min-w-0 truncate text-sm text-muted-foreground">{t('spending.expected')}</span>
          <span className="text-sm tabular-nums text-muted-foreground">{money(expected)}</span>
        </li>
      )}
      {places.length === 0 && expected <= 0.5 && (
        <li className="px-2 py-1.5 text-xs text-muted-foreground">{t('dashboard.noData')}</li>
      )}
    </ul>
  )
}
