import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useAuth } from '../auth/AuthContextState'
import './LoginModal.css'

type LoginModalProps = {
  isOpen: boolean
  onClose: () => void
}

type Mode = 'login' | 'signup' | 'confirm' | 'reset' | 'reset-confirm'

type FieldErrors = {
  email?: string
  password?: string
  code?: string
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function errorMessage(error: unknown): string {
  if (!(error instanceof Error)) {
    return 'Não foi possível concluir agora. Tente novamente.'
  }

  switch (error.name) {
    case 'NotAuthorizedException':
      return 'E-mail ou senha incorretos.'
    case 'UserNotConfirmedException':
      return 'Confirme seu cadastro antes de entrar.'
    case 'CONFIRM_SIGN_UP':
      return 'Seu cadastro aguarda confirmação por código.'
    case 'UsernameExistsException':
      return 'Este e-mail já está cadastrado.'
    case 'InvalidPasswordException':
      return 'A senha deve ter 8 caracteres, letra maiúscula, minúscula, número e símbolo.'
    case 'CodeMismatchException':
      return 'Código incorreto. Confira o e-mail e tente novamente.'
    case 'ExpiredCodeException':
      return 'O código expirou. Solicite um novo código.'
    case 'LimitExceededException':
    case 'TooManyRequestsException':
      return 'Muitas tentativas. Aguarde alguns minutos e tente novamente.'
    case 'NetworkError':
      return 'Não foi possível conectar. Confira sua internet e tente novamente.'
    case 'AuthUnavailable':
      return 'A autenticação ainda não está configurada neste ambiente.'
    default:
      return error.message || 'Não foi possível concluir agora. Tente novamente.'
  }
}

export function LoginModal({ isOpen, onClose }: LoginModalProps) {
  const auth = useAuth()
  const [mode, setMode] = useState<Mode>('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [code, setCode] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})
  const panelRef = useRef<HTMLElement | null>(null)
  const emailRef = useRef<HTMLInputElement | null>(null)
  const previousFocusRef = useRef<HTMLElement | null>(null)

  const resetState = useCallback(() => {
    setMode('login')
    setEmail('')
    setPassword('')
    setCode('')
    setShowPassword(false)
    setError(null)
    setFieldErrors({})
  }, [])

  const handleClose = useCallback(() => {
    resetState()
    onClose()
  }, [onClose, resetState])

  useEffect(() => {
    if (!isOpen) return

    previousFocusRef.current = document.activeElement as HTMLElement | null
    const originalOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.requestAnimationFrame(() => emailRef.current?.focus())

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        handleClose()
        return
      }
      if (event.key !== 'Tab' || !panelRef.current) return
      const focusable = Array.from(
        panelRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      )
      if (focusable.length === 0) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = originalOverflow
      previousFocusRef.current?.focus()
    }
  }, [isOpen, handleClose])

  if (!isOpen) return null

  const validate = (): boolean => {
    const next: FieldErrors = {}
    if (!EMAIL_RE.test(email.trim())) {
      next.email = 'Informe um e-mail válido.'
    }
    if (mode === 'login' || mode === 'signup' || mode === 'reset-confirm') {
      if (!password) {
        next.password = 'Informe a senha.'
      } else if (mode === 'signup' || mode === 'reset-confirm') {
        const strong =
          password.length >= 8 &&
          /[a-z]/.test(password) &&
          /[A-Z]/.test(password) &&
          /\d/.test(password) &&
          /[^A-Za-z0-9]/.test(password)
        if (!strong) {
          next.password =
            'Use 8 caracteres com maiúscula, minúscula, número e símbolo.'
        }
      }
    }
    if ((mode === 'confirm' || mode === 'reset-confirm') && !code.trim()) {
      next.code = 'Informe o código recebido por e-mail.'
    }
    setFieldErrors(next)
    return Object.keys(next).length === 0
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    if (!validate()) return
    if (!auth.isConfigured) {
      setError('A autenticação ainda não está configurada neste ambiente.')
      return
    }

    setIsSubmitting(true)
    try {
      if (mode === 'login') {
        await auth.login(email.trim(), password)
        handleClose()
      } else if (mode === 'signup') {
        const complete = await auth.signup(email.trim(), password)
        if (complete) {
          await auth.login(email.trim(), password)
          handleClose()
        } else {
          setMode('confirm')
          setError(null)
        }
      } else if (mode === 'confirm') {
        await auth.confirmSignup(email.trim(), code.trim())
        await auth.login(email.trim(), password)
        handleClose()
      } else if (mode === 'reset') {
        await auth.resetPassword(email.trim())
        setMode('reset-confirm')
      } else {
        await auth.confirmResetPassword(email.trim(), code.trim(), password)
        await auth.login(email.trim(), password)
        handleClose()
      }
    } catch (caught) {
      const message = errorMessage(caught)
      setError(message)
      if (
        caught instanceof Error &&
        (caught.name === 'UserNotConfirmedException' ||
          caught.name === 'CONFIRM_SIGN_UP')
      ) {
        setMode('confirm')
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  const resend = async () => {
    setError(null)
    setIsSubmitting(true)
    try {
      await auth.resendSignupCode(email.trim())
      setError('Novo código enviado. Confira seu e-mail.')
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setIsSubmitting(false)
    }
  }

  const switchMode = (next: Mode) => {
    setMode(next)
    setError(null)
    setFieldErrors({})
    setCode('')
  }

  const title =
    mode === 'login'
      ? 'Bem-vindo à Volatille'
      : mode === 'signup'
        ? 'Criar sua conta'
        : mode === 'confirm'
          ? 'Confirmar cadastro'
          : mode === 'reset'
            ? 'Recuperar senha'
            : 'Criar nova senha'

  return (
    <div className="login-modal" role="dialog" aria-modal="true" aria-labelledby="login-modal-title">
      <div className="login-modal__overlay" onClick={handleClose} aria-hidden="true" />
      <aside ref={panelRef} className="login-modal__panel">
        <header className="login-modal__header">
          <div>
            <p className="login-modal__eyebrow">Aromas que acolhem</p>
            <h2 id="login-modal-title" className="login-modal__title">{title}</h2>
          </div>
          <button type="button" className="login-modal__close" onClick={handleClose} aria-label="Fechar login">
            ×
          </button>
        </header>

        <div className="login-modal__body">
          {(mode === 'login' || mode === 'signup') && (
            <div className="login-modal__tabs" role="tablist" aria-label="Entrar ou cadastrar">
              <button type="button" role="tab" aria-selected={mode === 'login'} className={mode === 'login' ? 'is-active' : ''} onClick={() => switchMode('login')}>
                Entrar
              </button>
              <button type="button" role="tab" aria-selected={mode === 'signup'} className={mode === 'signup' ? 'is-active' : ''} onClick={() => switchMode('signup')}>
                Criar conta
              </button>
            </div>
          )}

          <p className="login-modal__copy">
            {mode === 'login'
              ? 'Entre para guardar sua experiência e finalizar sua compra com cuidado.'
              : mode === 'signup'
                ? 'Crie sua conta para acompanhar seus pedidos e voltar aos aromas que acolhem.'
                : mode === 'confirm'
                  ? 'Digite o código enviado ao seu e-mail para confirmar o cadastro.'
                  : mode === 'reset'
                    ? 'Informe seu e-mail e enviaremos um código para criar uma nova senha.'
                    : 'Digite o código recebido e escolha uma nova senha.'}
          </p>

          <form onSubmit={submit} noValidate>
            {(mode === 'login' || mode === 'signup' || mode === 'reset') && (
              <label className="login-modal__field">
                <span>E-mail</span>
                <input ref={emailRef} type="email" value={email} autoComplete="email" onChange={(event) => setEmail(event.target.value)} aria-invalid={Boolean(fieldErrors.email)} />
                {fieldErrors.email && <small role="alert">{fieldErrors.email}</small>}
              </label>
            )}

            {(mode === 'login' || mode === 'signup' || mode === 'reset-confirm') && (
              <label className="login-modal__field">
                <span>{mode === 'reset-confirm' ? 'Nova senha' : 'Senha'}</span>
                <div className="login-modal__password-row">
                  <input type={showPassword ? 'text' : 'password'} value={password} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} onChange={(event) => setPassword(event.target.value)} aria-invalid={Boolean(fieldErrors.password)} />
                  <button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}>
                    {showPassword ? 'Ocultar' : 'Mostrar'}
                  </button>
                </div>
                {fieldErrors.password && <small role="alert">{fieldErrors.password}</small>}
              </label>
            )}

            {(mode === 'confirm' || mode === 'reset-confirm') && (
              <label className="login-modal__field">
                <span>Código recebido por e-mail</span>
                <input ref={emailRef} type="text" inputMode="numeric" value={code} onChange={(event) => setCode(event.target.value)} aria-invalid={Boolean(fieldErrors.code)} />
                {fieldErrors.code && <small role="alert">{fieldErrors.code}</small>}
              </label>
            )}

            {(error || auth.authError) && (
              <p className="login-modal__error" role="alert">
                {error ?? auth.authError}
              </p>
            )}

            <button type="submit" className="login-modal__submit" disabled={isSubmitting}>
              {isSubmitting ? <span className="login-modal__spinner" aria-hidden="true" /> : null}
              {isSubmitting
                ? 'Aguardando...'
                : mode === 'login'
                  ? 'Entrar'
                  : mode === 'signup'
                    ? 'Criar conta'
                    : mode === 'confirm'
                      ? 'Confirmar cadastro'
                      : mode === 'reset'
                        ? 'Enviar código'
                        : 'Salvar nova senha'}
            </button>
          </form>

          {mode === 'login' && (
            <button type="button" className="login-modal__link" onClick={() => switchMode('reset')}>
              Esqueci minha senha
            </button>
          )}
          {mode === 'confirm' && (
            <button type="button" className="login-modal__link" onClick={() => void resend()} disabled={isSubmitting}>
              Reenviar código
            </button>
          )}
          {(mode === 'reset' || mode === 'reset-confirm') && (
            <button type="button" className="login-modal__link" onClick={() => switchMode('login')}>
              Voltar para entrar
            </button>
          )}
        </div>
      </aside>
    </div>
  )
}
