import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setLocale } from '@dqfinance/i18n/runtime'
import { today } from '#/shared/dates'
import { m } from '#/shared/i18n'
import { formatMoney, formatSignedAmount } from '#/shared/money'
import { calls, resetApi, respond } from '#/test/fake-api'
import { OverviewPage } from './overview-page'

vi.mock('#/shared/api', () => import('#/test/fake-api'))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('#/shared/ui/dialog-panel', () => ({
  DialogPanel: ({ trigger }: { trigger: ReactNode }) => <>{trigger}</>,
}))
// The movement row has its own suite; here it only names the row so the page's cap is countable.
vi.mock('#/features/transactions/transaction-row', () => ({
  TransactionRow: ({ transaction }: { transaction: { id: string; title: string } }) => <li>{transaction.title}</li>,
}))
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children?: ReactNode; to: string }) => <a href={to}>{children}</a>,
}))

const BALANCES = {
  accounts: [
    {
      ref: { type: 'product', id: 'product-1' },
      name: 'Checking',
      bankName: 'Openbank',
      currency: 'EUR',
      balance: 1000,
    },
  ],
  creditCards: [
    {
      ref: { type: 'card', id: 'card-1' },
      name: 'Visa',
      currency: 'EUR',
      total: 200,
      available: 800,
      debts: [{ currency: 'EUR', amount: 200 }],
    },
  ],
  inTransit: [],
}

/** Five categories: three with a budget and two without, on one 500 EUR month. */
const SPENDING = {
  month: '2026-12',
  previousMonth: '2026-11',
  currencies: [
    {
      currency: 'EUR',
      total: 500,
      previousTotal: 0,
      categories: [
        { categoryId: 'cat-food', name: 'Food', icon: null, color: 'moss', amount: 200, previousAmount: 0 },
        { categoryId: 'cat-home', name: 'Home', icon: null, color: 'ocean', amount: 100, previousAmount: 0 },
        { categoryId: 'cat-transport', name: 'Transport', icon: null, color: 'clay', amount: 50, previousAmount: 0 },
      ],
    },
  ],
}

/** The budgets carry their own (different) spent figure: the overview takes only the limit from them. */
const BUDGETS = [
  { id: 'b-1', categoryId: 'cat-food', currency: 'EUR', limit: 150, spent: 999, left: 42, ratio: 1.3, close: false },
  { id: 'b-2', categoryId: 'cat-transport', currency: 'EUR', limit: 200, spent: 999, left: 7, ratio: 0.2, close: false },
]

const TRANSACTIONS = Array.from({ length: 7 }, (_, index) => ({
  id: `tx-${index + 1}`,
  title: `Movement ${index + 1}`,
}))

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <OverviewPage />
    </QueryClientProvider>,
  )
}

function answer(overrides?: { spending?: unknown; transactions?: unknown[] }) {
  respond('settings.$get', { settings: { primaryCurrency: 'EUR' } })
  respond('balances.$get', BALANCES)
  respond('bank-sync.inbox.count.$get', { pending: 0 })
  respond('recurring-expenses.$get', [])
  respond('recurring-transfers.$get', [])
  respond('transactions.summary.$get', [])
  respond('transactions.$get', overrides?.transactions ?? TRANSACTIONS)
  respond('spending.by-category.$get', overrides?.spending ?? SPENDING)
  respond('budgets.$get', BUDGETS)
}

/** The visible section headings, in render order, with the number the page gave each one. */
const headings = () => screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)

/** The filled part of a row's bar, and its limit mark when the row has one. */
function barOf(row: HTMLElement) {
  const styled = [...row.querySelectorAll<HTMLElement>('[style]')]
  return {
    fill: styled.find((node) => node.style.width !== ''),
    mark: styled.find((node) => node.style.left !== '' || node.style.right !== ''),
  }
}

function previousMonth(month: string) {
  const [year, monthNumber] = month.split('-').map(Number) as [number, number]
  const date = new Date(Date.UTC(year, monthNumber - 2, 1))
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

const enMonth = (month: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en', options).format(new Date(`${month}-01T12:00`))

const currentMonth = () => today().slice(0, 7)

describe('overview page', () => {
  beforeEach(() => {
    resetApi()
    setLocale('en', { reload: false })
  })
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('draws every spending bar on one shared scale, with the budget as a mark on that same scale (S15)', async () => {
    answer()
    renderPage()

    const food = (await screen.findByText('Food')).closest('li')!
    // Largest spend (200) is the denominator every bar shares, not `budget.spent` or the row's limit.
    expect(barOf(food).fill?.style.width).toBe('100%')
    // The limit 150 sits on the same scale: 150 / 200.
    expect(barOf(food).mark?.style.left).toBe('75%')
    // The amount and the overage come from the by-category amount, never from the budget's spent.
    expect(food.textContent).toContain(formatSignedAmount('expense', 200, 'EUR'))
    expect(food.textContent).not.toContain(formatMoney(999, 'EUR'))
    expect(food.textContent).toContain(m.budgets_over_limit())
    expect(food.textContent).toContain(formatMoney(50, 'EUR'))
    expect(food.textContent).toContain(m.budgets_limit())
    expect(food.textContent).toContain(formatMoney(150, 'EUR'))

    const home = screen.getByText('Home').closest('li')!
    expect(barOf(home).fill?.style.width).toBe('50%')

    const transport = screen.getByText('Transport').closest('li')!
    expect(barOf(transport).fill?.style.width).toBe('25%')
    // A limit as large as the biggest spend marks the end of the shared scale, anchored to its
    // right edge so the 1px mark stays inside the track instead of jutting past it.
    expect(barOf(transport).mark?.style.right).toBe('0px')
    expect(barOf(transport).mark?.style.left).toBe('')
    expect(transport.textContent).toContain(m.budgets_left())
    expect(transport.textContent).toContain(formatMoney(150, 'EUR'))
  })

  it('lists a category with no budget and draws no limit mark on it (S4)', async () => {
    answer()
    renderPage()

    const home = (await screen.findByText('Home')).closest('li')!
    expect(home.textContent).toContain(formatSignedAmount('expense', 100, 'EUR'))
    expect(barOf(home).mark).toBeUndefined()
    expect(home.textContent).toContain(m.overview_spending_no_limit())
    expect(home.textContent).toContain(m.spending_share({ percent: 20 }))
  })

  it('renders no Gastos block when the month has no spending, and the numbering never skips (S12)', async () => {
    answer({ spending: { month: '2026-12', previousMonth: '2026-11', currencies: [] } })
    renderPage()

    expect(await screen.findByText('Checking')).toBeTruthy()
    // The section only shows while the query loads; once it settles with no spending it is gone.
    await waitFor(() => expect(screen.queryByText(m.overview_spending())).toBeNull())
    expect(headings()).toEqual([
      `01${m.overview_total_balance()}`,
      `02${m.overview_accounts()}`,
      `03${m.overview_latest()}`,
    ])
  })

  // happy-dom computes no layout, so these pin the cause: the 12-column grid exists only while both
  // halves render. A lone half inside it, with no column span, would take one column of twelve.
  const accountsGrid = (half: HTMLElement) => half.closest<HTMLElement>('.gap-10')!

  it('splits the accounts section into a 12-column grid only when both halves render', async () => {
    answer()
    renderPage()

    const checking = await screen.findByText('Checking')
    expect(screen.getByText(m.overview_cards())).toBeTruthy()
    expect(accountsGrid(checking).className).toContain('lg:grid-cols-12')
  })

  it('renders no credit-card half when the user has no credit cards, and the accounts take the full width (S12)', async () => {
    answer()
    respond('balances.$get', { ...BALANCES, creditCards: [] })
    renderPage()

    const checking = await screen.findByText('Checking')
    expect(screen.queryByText(m.overview_cards())).toBeNull()
    expect(accountsGrid(checking).className).not.toContain('lg:grid-cols-12')
  })

  it('renders no accounts half when the user has only credit cards, and the cards take the full width (S12)', async () => {
    answer()
    respond('balances.$get', { ...BALANCES, accounts: [] })
    renderPage()

    const cards = await screen.findByText(m.overview_cards())
    expect(screen.queryByText('Checking')).toBeNull()
    expect(accountsGrid(cards).className).not.toContain('lg:grid-cols-12')
  })

  it('reads the sections in order with the short titles (S10, S11)', async () => {
    answer()
    renderPage()

    expect(await screen.findByText('Food')).toBeTruthy()
    expect(headings()).toEqual([
      `01${m.overview_total_balance()}`,
      `02${m.overview_spending()}`,
      `03${m.overview_accounts()}`,
      `04${m.overview_latest()}`,
    ])

    setLocale('es', { reload: false })
    expect([m.overview_spending(), m.overview_accounts(), m.overview_latest()]).toEqual([
      'Gastos',
      'Cuentas',
      'Últimos movimientos',
    ])
  })

  it('asks for and shows at most five recent movements (S8)', async () => {
    answer()
    renderPage()

    expect(await screen.findByText('Movement 1')).toBeTruthy()
    const limit = (calls.find((call) => call.path.endsWith('transactions.$get'))?.args[0] as {
      query?: { limit?: number }
    })?.query?.limit
    expect(limit).toBe(5)
    expect(screen.getAllByText(/^Movement \d+$/)).toHaveLength(5)
  })

  it('offers only the month, and the chosen month drives the Gastos block (S5)', async () => {
    answer()
    renderPage()

    expect(await screen.findByText('Food')).toBeTruthy()
    expect(screen.queryByText(m.period_week())).toBeNull()
    expect(screen.queryByText(m.period_year())).toBeNull()
    expect(screen.getByText(enMonth(currentMonth(), { month: 'long', year: 'numeric' }))).toBeTruthy()
    expect(screen.getByRole('button', { name: m.spending_next_month() }).hasAttribute('disabled')).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: m.spending_previous_month() }))

    const previous = previousMonth(currentMonth())
    expect(await screen.findByText(enMonth(previous, { month: 'long', year: 'numeric' }))).toBeTruthy()
    const months = calls
      .filter((call) => call.path.endsWith('spending.by-category.$get'))
      .map((call) => (call.args[0] as { query?: { month?: string } } | undefined)?.query?.month)
    expect(months).toContain(previous)
  })
})
