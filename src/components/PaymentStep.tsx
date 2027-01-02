import { useState } from "react"
import { useSavedCards } from "../hooks/useSavedCards"
import { formatPrice } from "../utils/formatPrice"
import { CardForm } from "./CardForm"
import { useId } from "react"

//PIX FICTÍCIO, APENAS DEMONSTRAÇÃO
const PIX_DEMO_CODE = "PIX-DEMONSTRACAO-VOLATILLE-NAO-PAGAR"

type PaymentStepProps = {
    total: number
    error: string | null
    onBack?: () => void
    onConfirm: (payment: { method: 'pix' | 'card'; cardId?: string; installments?: number }) => void
    isAuthenticated: boolean
    onRequireLogin: () => void
}

export function PaymentStep({ total, error, onBack, onConfirm, isAuthenticated, onRequireLogin }: PaymentStepProps) {
    const { cards, cardsError, addCard, removeCard } = useSavedCards(isAuthenticated)
    const [method, setMethod] = useState<'pix' | 'card'>('pix')
    const [selectedId, setSelectedId] = useState<string | null>(null)
    const [isAdding, setIsAdding] = useState(false)
    const [copied, setCopied] = useState(false)
    const [installments, setInstallments] = useState(1)

    //PARCELA MÍNIMA DE R$ 10, NO MÁXIMO 12X
    const maxInstallments = Math.max(1, Math.min(12, Math.floor(Math.round(total * 100) / 1000)))

    const selected = cards.find((card) => card.id === selectedId) ?? cards[0]
    const showForm = method === 'card' && (isAdding || cards.length === 0)

    const handleMethodChange = (option: 'pix' | 'card') => {
        if (!isAuthenticated) {
            onRequireLogin()
            return
        }
        setMethod(option)
    }

    const handleConfirm = () => {
        if (!isAuthenticated) {
            onRequireLogin()
            return
        }
        onConfirm(method === 'card'
            ? { method, cardId: selected?.id, installments }
            : { method })
    }

    const copyPix = async () => {
        try {
        await navigator.clipboard.writeText(PIX_DEMO_CODE)
        setCopied(true)
        } catch {
        setCopied(false)
        }
    }

    const groupId = useId()

    return (
        <div className="cart-modal__content">
            <div className="cart-modal__toolbar">
                <span className="cart-modal__toolbar-count">Forma de pagamento</span>
                {onBack && (
                    <button type="button" className="cart-modal__clear-btn" onClick={onBack}>
                    Voltar à sacola
                    </button>
                )}
            </div>

        <div className="payment__body">
            {cardsError && <p className="cart-modal__error" role="alert">{cardsError}</p>}
            {(['pix', 'card'] as const).map((option) => (
            <label key={option} className="payment__option">
                <input
                type="radio"
                name={`payment-method-${groupId}`}
                checked={method === option}
                onChange={() => handleMethodChange(option)}
                />
                {option === 'pix' ? 'Pix' : 'Cartão de crédito'}
            </label>
            ))}

            {method === 'pix' && isAuthenticated && (
            <>
                <p className="cart-modal__empty-lead">
                Copie o código, pague no app do seu banco e confirme abaixo.
                </p>
                <code className="payment__pix">{PIX_DEMO_CODE}</code>
                <button type="button" className="cart-modal__clear-btn" onClick={copyPix}>
                {copied ? 'Código copiado' : 'Copiar código'}
                </button>
            </>
            )}

            {method === 'card' && !showForm && (
            <>
                {cards.map((card) => (
                <div key={card.id} className="payment__option">
                    <label className="payment__card">
                    <input
                        type="radio"
                        name={`saved-card-${groupId}`}
                        checked={selected?.id === card.id}
                        onChange={() => setSelectedId(card.id)}
                    />
                    <span>
                        {card.brand} final {card.last4}
                        <small>{card.holder}, validade {card.expiry}</small>
                    </span>
                    </label>
                    <button
                    type="button"
                    className="cart-modal__clear-btn"
                    onClick={() => window.confirm('Excluir este cartão?') && removeCard(card.id)}
                    >
                    Excluir
                    </button>
                </div>
                ))}
                <button type="button" className="cart-modal__clear-btn" onClick={() => setIsAdding(true)}>
                + Cadastrar novo cartão
                </button>
            </>
            )}

            {method === 'card' && !showForm && (
            <label className="payment__field">
                Parcelamento
                <select value={installments} onChange={(e) => setInstallments(Number(e.target.value))}>
                {Array.from({ length: maxInstallments }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                    {n}x de {formatPrice(total / n)} sem juros
                    </option>
                ))}
                </select>
            </label>
            )}

            {showForm && (
            <CardForm
                onSave={ async (card) => {
                const saved = await addCard(card)
                if(!saved){
                    return
                }
                setSelectedId(card.id)
                setIsAdding(false)
                }}
                onCancel={cards.length > 0 ? () => setIsAdding(false) : undefined}
            />
            )}
        </div>

        <footer className="cart-modal__footer">
            <div className="cart-modal__total-row">
                <span className="cart-modal__total-label">Valor total</span>
                <span className="cart-modal__total-value">{formatPrice(total)}</span>
            </div>

            {error && <p className="cart-modal__error" role="alert">{error}</p>}
            {!showForm && (
                <button type="button" className="cart-modal__primary-btn" onClick={handleConfirm}>
                    {!isAuthenticated
                        ? 'Entrar para pagar com Pix'
                        : method === 'pix'
                            ? 'Já fiz o Pix'
                            : 'Pagar com cartão'}
                </button>
            )}
        </footer>
        </div>
    )
}

