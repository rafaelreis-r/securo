import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { useLocation } from 'react-router-dom'

import SpendingPage from '@/pages/spending'
import { countedAmountOf, establishmentOf, paymentMethodOf } from '@/lib/spending-places'
import { renderWithProviders, t } from '@/test/utils'

const api = vi.hoisted(() => ({
  dashboard: { spendingByCategory: vi.fn() },
  budgets: { comparison: vi.fn() },
  transactions: { list: vi.fn(), update: vi.fn(), delete: vi.fn(), unlinkTransfer: vi.fn() },
  categories: { list: vi.fn() },
  categoryGroups: { list: vi.fn() },
  accounts: { list: vi.fn() },
}))
const dialog = vi.hoisted(() => ({ props: [] as Array<{ open: boolean; transaction: unknown }> }))

vi.mock('@/lib/api', () => api)
vi.mock('@/hooks/use-display-locale', () => ({ useDisplayLocale: () => 'en-US', useDateLocale: () => 'en-US' }))
vi.mock('@/hooks/use-timezone', () => ({ useEffectiveTimezone: () => 'UTC' }))
vi.mock('@/contexts/auth-context', () => ({ useAuth: () => ({ user: { preferences: { currency_display: 'USD' } } }) }))
vi.mock('@/contexts/collection-filter-context', () => ({
  useCollectionFilter: () => ({ activeAccountIds: null, activeWalletIds: null }),
}))
vi.mock('@/hooks/use-privacy-mode', () => ({
  usePrivacyMode: () => ({ mask: (value: string) => value, privacyMode: false, MASK: '••••' }),
}))
// The editor has its own tests; here we only check what the page hands it.
vi.mock('@/components/transaction-dialog', () => ({
  TransactionDialog: (props: { open: boolean; transaction: unknown }) => {
    dialog.props.push(props)
    return props.open ? <div role="dialog">editor</div> : null
  },
}))

function LocationProbe() {
  const location = useLocation()
  return <output data-testid="location">{location.search}</output>
}

const row = (id: string | null, name: string, total: number) => ({
  category_id: id, category_name: name, category_icon: 'circle-help', category_color: '#000',
  total, projected_total: total, percentage: 0,
})
const category = (id: string, name: string, group_id: string, kind: string) => ({
  id, name, group_id, kind, icon: 'circle-help', color: '#000', user_id: 'u', is_system: false, is_hidden: false,
})
const group = (id: string, name: string) => ({ id, name, icon: 'folder', color: '#000', user_id: 'u', position: 0, is_system: false, is_hidden: false })
const tx = (id: string, description: string, amount: number, extra: Record<string, unknown> = {}) => ({
  id, description, amount, amount_primary: null, date: '2026-10-10', type: 'debit', status: 'posted',
  payee_name: null, account_id: 'checking', card_masked_number: null, source: 'sync', ...extra,
})

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(Date.UTC(2026, 10, 24, 12)))
  vi.clearAllMocks()
  dialog.props = []
  api.dashboard.spendingByCategory.mockImplementation(async (month: string) => month === '2026-10-01'
    ? [row('fuel', 'Fuel', 500), row('parking', 'Parking', 120), row('market', 'Market', 400), row(null, 'Uncategorized', 10)]
    : [row('fuel', 'Fuel', 400), row('market', 'Market', 400)])
  api.budgets.comparison.mockResolvedValue([])
  api.categories.list.mockResolvedValue([
    category('fuel', 'Fuel', 'transport', 'variable'),
    category('parking', 'Parking', 'transport', 'variable'),
    category('market', 'Market', 'food', 'variable'),
  ])
  api.categoryGroups.list.mockResolvedValue([group('transport', 'Transport'), group('food', 'Food')])
  api.accounts.list.mockResolvedValue([
    { id: 'checking', name: 'Checking', type: 'checking' },
    { id: 'card', name: 'Black card', type: 'credit_card' },
  ])
  api.transactions.list.mockResolvedValue({
    total: 3,
    items: [
      tx('t1', 'POSTO DA GRUTA', 300, { account_id: 'card', card_masked_number: '****4496' }),
      tx('t2', 'POSTO DA GRUTA', 150, { account_id: 'card', card_masked_number: '****9005', date: '2026-10-20' }),
      tx('t3', 'Pagamento de Pix QR Code AUTO POSTO TAK 12.345.678/0001-90', 20),
    ],
  })
})

const render = (route = '/spending') => renderWithProviders(<><SpendingPage /><LocationProbe /></>, { route })

describe('SpendingPage', () => {
  it('lists the month spending per category group, highest first, from the URL month', async () => {
    render('/spending?month=2026-10')

    expect(screen.getByRole('heading', { name: t('nav.spending') })).toBeInTheDocument()
    const transport = await screen.findByText('Transport')
    const food = screen.getByText('Food')
    expect(transport.compareDocumentPosition(food) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(screen.getByText('$620.00')).toBeInTheDocument()
    expect(screen.getByText('$1,020.00')).toBeInTheDocument()
    expect(screen.queryByText('Uncategorized')).not.toBeInTheDocument()
    // Transport went from 400 to 620.
    expect(screen.getByText('↑55%')).toBeInTheDocument()
    expect(api.dashboard.spendingByCategory).toHaveBeenCalledWith('2026-10-01', undefined)
    expect(api.dashboard.spendingByCategory).toHaveBeenCalledWith('2026-09-01', undefined)
  })

  it('defaults to the current month and keeps the chosen month in the URL', async () => {
    render()
    await waitFor(() => expect(api.dashboard.spendingByCategory).toHaveBeenCalledWith('2026-11-01', undefined))

    fireEvent.click(screen.getByRole('button', { name: t('plan.previousMonth') }))
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('?month=2026-10'))
    await waitFor(() => expect(api.dashboard.spendingByCategory).toHaveBeenCalledWith('2026-10-01', undefined))
  })

  it('opens group, category, place and transaction, keeping the open group and category in the URL', async () => {
    render('/spending?month=2026-10')
    fireEvent.click(await screen.findByText('Transport'))
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('group=transport'))
    expect(screen.getAllByText(t('categories.kinds.variable')).length).toBe(2)

    fireEvent.click(screen.getByText('Fuel'))
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('category=fuel'))
    expect(api.transactions.list).toHaveBeenCalledWith(expect.objectContaining({
      category_id: 'fuel', type: 'debit', from: '2026-10-01', to: '2026-10-31', page: 1,
    }))

    // Both card purchases at the same station are one place; the Pix loses
    // the bank prefix and the CNPJ.
    const station = await screen.findByText('POSTO DA GRUTA')
    expect(screen.getByText('AUTO POSTO TAK')).toBeInTheDocument()
    const stationRow = station.closest('[role="button"]') as HTMLElement
    expect(within(stationRow).getByText('$450.00')).toBeInTheDocument()
    expect(within(stationRow).getByText('2×')).toBeInTheDocument()
    // Fuel is 500 and the places add up to 470: the rest is still expected.
    expect(screen.getByText(t('spending.expected'))).toBeInTheDocument()
    expect(screen.getByText('$30.00')).toBeInTheDocument()

    fireEvent.click(station)
    expect(screen.getByText(`Black card · ${t('spending.cardFinal', { last4: '4496' })}`)).toBeInTheDocument()
    expect(screen.getByText(`Black card · ${t('spending.cardFinal', { last4: '9005' })}`)).toBeInTheDocument()

    fireEvent.click(screen.getByText(`Black card · ${t('spending.cardFinal', { last4: '4496' })}`))
    expect(await screen.findByRole('dialog')).toHaveTextContent('editor')
    expect(dialog.props[dialog.props.length - 1]).toMatchObject({ open: true, transaction: { id: 't1' } })
  })

  it('opens straight at the group and category a link names', async () => {
    render('/spending?month=2026-10&group=transport&category=fuel')
    expect(await screen.findByText('POSTO DA GRUTA')).toBeInTheDocument()
  })

  it('closing a group also closes its category', async () => {
    render('/spending?month=2026-10&group=transport&category=fuel')
    await screen.findByText('POSTO DA GRUTA')
    fireEvent.click(screen.getByText('Transport'))
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('?month=2026-10'))
    expect(screen.getByTestId('location')).not.toHaveTextContent('category=')
    expect(screen.queryByText('Fuel')).not.toBeInTheDocument()
  })
})

describe('establishmentOf', () => {
  it('prefers a real payee name and folds installments, bank prefixes and documents', () => {
    expect(establishmentOf({ payee_name: 'Posto do Parente', description: 'x' })).toBe('POSTO DO PARENTE')
    expect(establishmentOf({ payee_name: '12.345.678/0001-90', description: 'HIGH TORQUE SAO JO03/06' })).toBe('HIGH TORQUE SAO JO')
    expect(establishmentOf({ payee_name: null, description: 'Pix enviado JOSE DIRCEU DA CUNHA 789.284.438-49' })).toBe('JOSE DIRCEU DA CUNHA')
    expect(establishmentOf({ payee_name: null, description: 'PAYPAL      *UBER BR' })).toBe('PAYPAL *UBER BR')
  })
})

describe('paymentMethodOf', () => {
  const card = { id: 'c', name: 'Card', type: 'credit_card' }
  const checking = { id: 'k', name: 'Checking', type: 'checking' }
  it('tells card (with its final digits), Pix, boleto and debit apart', () => {
    expect(paymentMethodOf({ description: 'POSTO', card_masked_number: '****4496' }, card)).toEqual({ kind: 'card', last4: '4496' })
    expect(paymentMethodOf({ description: 'POSTO', card_masked_number: null }, card)).toEqual({ kind: 'card', last4: null })
    expect(paymentMethodOf({ description: 'Pix enviado FULANO', card_masked_number: null }, checking)).toEqual({ kind: 'pix' })
    expect(paymentMethodOf({ description: 'Pagamento de boleto ESCOLA', card_masked_number: null }, checking)).toEqual({ kind: 'boleto' })
    expect(paymentMethodOf({ description: 'TAR PACOTE', card_masked_number: null }, checking)).toEqual({ kind: 'debit' })
  })
})

describe('countedAmountOf', () => {
  it('counts an expense less what linked reimbursements paid back, as the category total does', () => {
    expect(countedAmountOf({ amount: 300, amount_primary: null, reimbursement_role: 'anchor', reimbursement_net: 100 })).toBe(100)
    expect(countedAmountOf({ amount: 300, amount_primary: 300, reimbursement_role: null, reimbursement_net: null })).toBe(300)
    // The reimbursement itself is not an expense of the category.
    expect(countedAmountOf({ amount: 200, amount_primary: null, reimbursement_role: 'counterpart', reimbursement_net: 0 })).toBe(200)
  })
})
