// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { UseCartResult } from '../hooks/useCart'
import type { Product } from '../types/Product'
import { CartModal } from './CartModal'
import { LoginModal } from './LoginModal'

const authMock = vi.hoisted(() => ({
  user: null as { username: string; email?: string } | null,
  isLoading: false,
  authError: null as string | null,
  isConfigured: true,
  login: vi.fn(),
  logout: vi.fn(),
  signup: vi.fn(),
  confirmSignup: vi.fn(),
  resendSignupCode: vi.fn(),
  resetPassword: vi.fn(),
  confirmResetPassword: vi.fn(),
  getAccessToken: vi.fn(),
}))

vi.mock('../auth/AuthContextState', () => ({
  useAuth: () => authMock,
}))

const product: Product = {
  id: 'lavanda-100',
  scent: 'Lavanda',
  description: 'Aroma',
  size: '100ml',
  price: 89.9,
  categories: ['Suaves'],
  image: '/lavanda.jpg',
  longDescription: 'Aroma',
  olfactoryNotes: [],
  recommendedSpaces: [],
  occasions: [],
  faqs: [],
  keywords: [],
}

const cart = {
  basketId: '11111111-2222-3333-4444-555555555555',
  items: [{ product, quantity: 1 }],
  totalItems: 1,
  totalPrice: 89.9,
  isEmpty: false,
  error: null,
  conflictError: null,
  saveError: null,
  addToCart: vi.fn(),
  updateQuantity: vi.fn(),
  removeFromCart: vi.fn(),
  clearCart: vi.fn(),
  resetLocalCart: vi.fn(),
  reload: vi.fn().mockResolvedValue(undefined),
  waitForSave: vi.fn().mockResolvedValue(undefined),
  retryMerge: vi.fn().mockResolvedValue(undefined),
} as unknown as UseCartResult

function Harness() {
  const [cartOpen, setCartOpen] = useState(true)
  const [loginOpen, setLoginOpen] = useState(false)
  return (
    <>
      <CartModal
        isOpen={cartOpen}
        onClose={() => setCartOpen(false)}
        onRequireLogin={() => setLoginOpen(true)}
        cart={cart}
      />
      <LoginModal isOpen={loginOpen} onClose={() => setLoginOpen(false)} />
    </>
  )
}

afterEach(() => {
  cleanup()
  document.body.style.overflow = ''
})

beforeEach(() => {
  vi.clearAllMocks()
  authMock.user = null
  authMock.login.mockResolvedValue(undefined)
  authMock.getAccessToken.mockResolvedValue('token')
  document.body.style.overflow = ''
})

describe('modal scroll regression', () => {
  test('sacola -> pagamento -> login X -> pagamento X restaura rolagem', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    expect(document.body.style.overflow).toBe('hidden')

    await user.click(screen.getByRole('button', { name: 'Finalizar compra' }))
    await user.click(screen.getByRole('button', { name: 'Entrar para pagar com Pix' }))
    expect(screen.getByRole('dialog', { name: 'Bem-vindo à Volatille' })).toBeInTheDocument()
    expect(document.body.style.overflow).toBe('hidden')

    await user.click(screen.getByRole('button', { name: 'Fechar login' }))
    await user.click(screen.getByRole('button', { name: 'Fechar sacola' }))
    await waitFor(() => expect(document.body.style.overflow).toBe(''))
  })

  test('login por clique fora e Esc libera a trava', async () => {
    const user = userEvent.setup()
    const { rerender } = render(
      <LoginModal isOpen={true} onClose={vi.fn()} />,
    )
    expect(document.body.style.overflow).toBe('hidden')
    await user.click(document.querySelector('.login-modal__overlay')!)
    rerender(<LoginModal isOpen={false} onClose={vi.fn()} />)
    await waitFor(() => expect(document.body.style.overflow).toBe(''))

    rerender(<LoginModal isOpen={true} onClose={vi.fn()} />)
    fireEvent.keyDown(document, { key: 'Escape' })
    rerender(<LoginModal isOpen={false} onClose={vi.fn()} />)
    await waitFor(() => expect(document.body.style.overflow).toBe(''))
  })

  test('login com sucesso a partir do pagamento fecha login e restaura rolagem', async () => {
    const user = userEvent.setup()
    render(<Harness />)

    await user.click(screen.getByRole('button', { name: 'Finalizar compra' }))
    await user.click(screen.getByRole('button', { name: 'Entrar para pagar com Pix' }))
    await user.type(screen.getByLabelText('E-mail'), 'cliente@example.com')
    await user.type(screen.getByLabelText('Senha'), 'Senha123!')
    await user.click(screen.getByRole('button', { name: 'Entrar' }))
    await waitFor(() =>
      expect(authMock.login).toHaveBeenCalledWith(
        'cliente@example.com',
        'Senha123!',
      ),
    )
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Bem-vindo à Volatille' })).not.toBeInTheDocument(),
    )
    await user.click(screen.getByRole('button', { name: 'Fechar sacola' }))
    await waitFor(() => expect(document.body.style.overflow).toBe(''))
  })

  test('modal aberto trava fundo e modal sozinho restaura', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    const { rerender } = render(
      <CartModal
        isOpen={true}
        onClose={onClose}
        onRequireLogin={vi.fn()}
        cart={cart}
      />,
    )
    expect(document.body.style.overflow).toBe('hidden')
    await user.click(screen.getByRole('button', { name: 'Fechar sacola' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    rerender(
      <CartModal
        isOpen={false}
        onClose={onClose}
        onRequireLogin={vi.fn()}
        cart={cart}
      />,
    )
    await waitFor(() => expect(document.body.style.overflow).toBe(''))
  })
})
