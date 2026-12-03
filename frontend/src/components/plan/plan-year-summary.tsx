import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import { ChevronRight, Clock } from 'lucide-react'
import { cn } from '@/lib/utils'
import { summarizeYear, type PlanFigure, type PlanSummaryRow } from '@/lib/plan-utils'
import type { PlanBlock, YearGrid } from '@/types'

const COLUMNS = ['income', 'investment', 'fixed', 'variable', 'committed'] as const
/** Columns whose actual can hold installments still to come. */
const SPENDING_BLOCK: Partial<Record<(typeof COLUMNS)[number], PlanBlock>> = { fixed: 'fixed_spending', variable: 'variable_spending' }

/** Where a month's targets are edited. */
const budgetsMonthHref = (month: string) => `/budgets?month=${month.slice(0, 7)}`

/**
 * The advisor's year view: one line per month with income, investment, fixed
 * and variable spending and the result, the year total on top.
 * A month's line opens that month in Budgets, where its targets are adjusted.
 */
export function PlanYearSummary({ grid, figure, money, locale, currentMonth }: {
  grid: YearGrid
  figure: PlanFigure
  money: (value: number) => string
  locale: string
  /** `YYYY-MM`; later months have nothing realized yet. */
  currentMonth: string
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { months, total } = summarizeYear(grid, figure)
  const monthName = (month: string) => {
    const name = new Date(`${month}T12:00:00`).toLocaleDateString(locale, { month: 'long' })
    return name.replace(/^\p{L}/u, (letter) => letter.toLocaleUpperCase(locale))
  }
  const amount = (value: number | null) => (value === null ? '—' : money(value))
  const resultClass = (value: number | null) =>
    value === null ? 'text-muted-foreground' : value < 0 ? 'text-rose-700 dark:text-rose-300' : 'text-emerald-700 dark:text-emerald-400'

  // In the actual figure, fixed and variable already count the installments
  // still to come; each such cell says how much of it has not happened yet.
  const blockRow = (block: PlanBlock) => grid.rows.find((row) => row.level === 'block' && row.block === block)
  const committedIn = (block: PlanBlock, index: number) => figure === 'actual' ? blockRow(block)?.cells[index]?.committed ?? 0 : 0
  const committedInTotal = (block: PlanBlock) => figure === 'actual' ? blockRow(block)?.total.committed ?? 0 : 0
  const committedMark = (committed: number) => committed !== 0 && (
    <Clock size={11} aria-hidden className="inline me-1 align-[-1px] text-amber-600 dark:text-amber-400" />
  )

  // A month that has not happened shows only what installments already owe.
  const cells = (row: PlanSummaryRow, index: number, future: boolean) => {
    const owedOnly = future && row.committed !== null
    return (
      <>
        {COLUMNS.map((column) => {
          const block = SPENDING_BLOCK[column]
          const committed = block ? committedIn(block, index) : 0
          const hidden = future && column !== 'committed' && !(owedOnly && block)
          return (
            <td
              key={column}
              title={committed !== 0 ? t('plan.summary.includesCommitted', { amount: money(committed) }) : undefined}
              className={cn('px-3 py-2.5 text-end text-sm tabular-nums whitespace-nowrap', column === 'committed' ? 'text-muted-foreground' : 'text-foreground')}
            >
              {committedMark(committed)}
              {hidden ? '—' : amount(row[column])}
            </td>
          )
        })}
        <td
          title={owedOnly ? t('plan.summary.resultOwedOnly') : undefined}
          className={cn('px-4 sm:px-5 py-2.5 text-end text-sm font-semibold tabular-nums whitespace-nowrap', future && !owedOnly ? 'text-muted-foreground' : resultClass(row.result))}
        >
          {future && !owedOnly ? '—' : amount(row.result)}
        </td>
      </>
    )
  }

  return (
    <div className="bg-card rounded-xl border border-border shadow-sm overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse">
        <thead>
          <tr className="text-[11px] text-muted-foreground border-b border-border">
            <th scope="col" className="px-4 sm:px-5 py-2 text-start font-medium">{t('plan.summary.month')}</th>
            <th scope="col" className="px-3 py-2 text-end font-medium">{t('plan.summary.income')}</th>
            <th scope="col" className="px-3 py-2 text-end font-medium">{t('plan.summary.investment')}</th>
            <th scope="col" className="px-3 py-2 text-end font-medium">{t('plan.summary.fixed')}</th>
            <th scope="col" className="px-3 py-2 text-end font-medium">{t('plan.summary.variable')}</th>
            <th scope="col" className="px-3 py-2 text-end font-medium" title={t('plan.summary.committedHint')}>{t('plan.summary.committed')}</th>
            <th scope="col" className="px-4 sm:px-5 py-2 text-end font-medium">{t('plan.summary.result')}</th>
          </tr>
        </thead>
        <tbody>
          <tr className="bg-muted/50 border-b-2 border-border font-semibold">
            <th scope="row" className="px-4 sm:px-5 py-3 text-start text-sm text-foreground">{t('plan.summary.yearTotal', { year: grid.year })}</th>
            {COLUMNS.map((column) => {
              const block = SPENDING_BLOCK[column]
              const committed = block ? committedInTotal(block) : 0
              return (
                <td
                  key={column}
                  title={committed !== 0 ? t('plan.summary.includesCommitted', { amount: money(committed) }) : undefined}
                  className="px-3 py-3 text-end text-sm tabular-nums text-foreground whitespace-nowrap"
                >
                  {committedMark(committed)}
                  {amount(total[column])}
                </td>
              )
            })}
            <td className={cn('px-4 sm:px-5 py-3 text-end text-sm tabular-nums whitespace-nowrap', resultClass(total.result))}>{amount(total.result)}</td>
          </tr>
        </tbody>
        <tbody>
          {months.map((row, index) => {
            const future = figure === 'actual' && row.month.slice(0, 7) > currentMonth
            const name = monthName(row.month)
            return (
              <tr
                key={row.month}
                onClick={() => navigate(budgetsMonthHref(row.month))}
                className={cn(
                  'group border-b border-border cursor-pointer hover:bg-muted/40 transition-colors',
                  row.month.slice(0, 7) === currentMonth && 'bg-primary/5',
                )}
              >
                <th scope="row" className="px-4 sm:px-5 py-2.5 text-start text-sm font-medium text-foreground">
                  <Link
                    to={budgetsMonthHref(row.month)}
                    aria-label={t('plan.summary.adjustMonth', { month: name })}
                    onClick={(event) => event.stopPropagation()}
                    className="inline-flex items-center gap-1 hover:text-primary"
                  >
                    {name}
                    <ChevronRight size={13} aria-hidden className="text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity rtl:-scale-x-100" />
                  </Link>
                </th>
                {cells(row, index, future)}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
