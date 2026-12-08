import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AdjustBalanceDialog } from '#/features/accounts/adjust-balance-dialog'
import { m } from '#/shared/i18n'
import { calls, fail, resetApi } from '#/test/fake-api'

vi.mock('#/shared/api', () => import('#/test/fake-api'))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
// Radix dialogs need a browser; the flow under test is the form, so render it inline.
vi.mock('#/shared/ui/dialog-panel', () => ({
  DialogPanel: ({ children, trigger }: { children: (close: () => void) => ReactNode; trigger: ReactNode }) => (
    <>
      {trigger}
      {children(() => {})}
    </>
  ),
}))

function renderDialog() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  const ui = (
    <QueryClientProvider client={client}>
      <AdjustBalanceDialog
        ref={{ type: 'product', id: 'p1' }}
        name="Savings"
        currency="COP"
        currentBalance={100_000}
      />
    </QueryClientProvider>
  )
  return render(ui)
}

async function enterAndSubmit(amount: string) {
  const input = screen.getByLabelText(m.label_observed_balance())
  await userEvent.type(input, amount)
  // happy-dom does not always synthesize submit from a click, so submit the form directly.
  fireEvent.submit(input.closest('form')!)
}

describe('adjusting a balance', () => {
  beforeEach(resetApi)
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('records the observed balance as a balance adjustment (design D2)', async () => {
    renderDialog()
    await enterAndSubmit('150000')

    await waitFor(() => expect(calls.some((call) => call.path.endsWith('balance-adjustments.$post'))).toBe(true))
    const call = calls.find((entry) => entry.path.endsWith('balance-adjustments.$post'))
    expect(call?.args[0]).toEqual({
      json: {
        source: { type: 'product', id: 'p1' },
        observedBalance: 150_000,
        expectedBalance: 100_000,
        currency: undefined,
        note: undefined,
      },
    })
  })

  it('shows the API failure inline, next to the form', async () => {
    fail('balance-adjustments.$post', 422, 'balance_changed', 'The balance changed meanwhile')
    renderDialog()
    await enterAndSubmit('150000')

    expect(await screen.findByText('The balance changed meanwhile')).toBeTruthy()
  })
})
