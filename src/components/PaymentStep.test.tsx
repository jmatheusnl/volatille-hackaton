// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { PaymentStep } from './PaymentStep'

vi.mock('../hooks/useSavedCards', () => ({
  useSavedCards: () => ({
    cards: [],
    cardsError: null,
    addCard: vi.fn(),
    removeCard: vi.fn(),
  }),
}))

const PIX_DEMO_CODE = 'PIX-DEMONSTRACAO-VOLATILLE-NAO-PAGAR'

describe('PaymentStep authentication', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    cleanup()
  })

  test('visitante não vê código Pix e confirmar exige login', () => {
    const onRequireLogin = vi.fn()
    const onConfirm = vi.fn()

    render(
      <PaymentStep
        total={89.9}
        error={null}
        onBack={vi.fn()}
        onConfirm={onConfirm}
        isAuthenticated={false}
        onRequireLogin={onRequireLogin}
      />,
    )

    expect(screen.queryByText(PIX_DEMO_CODE)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Entrar para pagar com Pix' }))
    expect(onRequireLogin).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  test('autenticado vê código Pix e pode confirmar', () => {
    const onConfirm = vi.fn()

    render(
      <PaymentStep
        total={89.9}
        error={null}
        onBack={vi.fn()}
        onConfirm={onConfirm}
        isAuthenticated
        onRequireLogin={vi.fn()}
      />,
    )

    expect(screen.getByText(PIX_DEMO_CODE)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Já fiz o Pix' }))
    expect(onConfirm).toHaveBeenCalledWith({ method: 'pix' })
  })
})
