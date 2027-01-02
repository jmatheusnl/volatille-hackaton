import { useAuth } from '../../auth/AuthContextState'

type ChatLoginProps = {
    reason: string
    isLatest: boolean
    onSend: (message: string) => void
    onRequireLogin: () => void
}

export function ChatLogin({
    reason,
    isLatest,
    onSend,
    onRequireLogin,
}: ChatLoginProps) {
    const {user} = useAuth()

    return (
    <div className="chat-card">
      <span>{user ? 'Você está conectado.' : reason}</span>
      {isLatest && (
        <button
          type="button"
          className="chat-card__button"
          onClick={user ? () => onSend('Já entrei, quero continuar') : onRequireLogin}
        >
          {user ? 'Continuar' : 'Entrar'}
        </button>
      )}
    </div>
  )
}