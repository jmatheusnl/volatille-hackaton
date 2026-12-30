// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import { Header } from './Header'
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

function submitLogin() {
  return screen.getByText('Entrar', {
    selector: 'button.login-modal__submit',
  })
}

vi.mock('../auth/AuthContextState', () => ({
  useAuth: () => authMock,
}))

afterEach(() => {
  cleanup()
})

beforeEach(() => {
  vi.clearAllMocks()
  authMock.user = null
  authMock.authError = null
  authMock.isConfigured = true
  authMock.login.mockResolvedValue(undefined)
  authMock.logout.mockResolvedValue(undefined)
})

describe('LoginModal', () => {
  test('abre e fecha por X e tecla Esc', async () => {
    const onClose = vi.fn()
    const user = userEvent.setup()
    const { rerender } = render(<LoginModal isOpen={true} onClose={onClose} />)

    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Fechar login' }))
    expect(onClose).toHaveBeenCalledTimes(1)

    rerender(<LoginModal isOpen={true} onClose={onClose} />)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  test('valida e-mail e senha obrigatória inline', async () => {
    const user = userEvent.setup()
    render(<LoginModal isOpen={true} onClose={vi.fn()} />)

    await user.click(submitLogin())

    expect(screen.getByText('Informe um e-mail válido.')).toBeInTheDocument()
    expect(screen.getByText('Informe a senha.')).toBeInTheDocument()
  })

  test('login com sucesso fecha o painel', async () => {
    const onClose = vi.fn()
    const user = userEvent.setup()
    render(<LoginModal isOpen={true} onClose={onClose} />)

    await user.type(screen.getByLabelText('E-mail'), 'cliente@example.com')
    await user.type(screen.getByLabelText('Senha'), 'Senha123!')
    await user.click(submitLogin())

    await waitFor(() => {
      expect(authMock.login).toHaveBeenCalledWith(
        'cliente@example.com',
        'Senha123!',
      )
      expect(onClose).toHaveBeenCalledTimes(1)
    })
  })

  test('credencial inválida mostra erro em português', async () => {
    const user = userEvent.setup()
    authMock.login.mockRejectedValueOnce(
      Object.assign(new Error('bad credentials'), {
        name: 'NotAuthorizedException',
      }),
    )
    render(<LoginModal isOpen={true} onClose={vi.fn()} />)

    await user.type(screen.getByLabelText('E-mail'), 'cliente@example.com')
    await user.type(screen.getByLabelText('Senha'), 'Senha123!')
    await user.click(submitLogin())

    expect(await screen.findByText('E-mail ou senha incorretos.')).toBeInTheDocument()
  })
})

describe('Header auth', () => {
  test('abre login e mostra usuário com opção sair', async () => {
    const onOpenLogin = vi.fn()
    const user = userEvent.setup()
    const { rerender } = render(
      <MemoryRouter>
        <Header onOpenLogin={onOpenLogin} />
      </MemoryRouter>,
    )

    await user.click(screen.getByRole('button', { name: 'Entrar' }))
    expect(onOpenLogin).toHaveBeenCalledTimes(1)

    authMock.user = {
      username: 'cliente@example.com',
      email: 'cliente@example.com',
    }
    rerender(
      <MemoryRouter>
        <Header onOpenLogin={onOpenLogin} />
      </MemoryRouter>,
    )

    expect(screen.getByText('cliente@example.com')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Sair' }))
    expect(authMock.logout).toHaveBeenCalledTimes(1)
  })
})
