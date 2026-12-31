import { useState, type FormEvent } from "react"
import type { SavedCard } from "../hooks/useSavedCards"

type CardFormProps = {
    onSave: (card: SavedCard) => void
    onCancel?: () => void
}

function isValidNumber(digits: string): boolean{
    if(digits.length < 13){
        return false;
    }

    const sum = [...digits].reverse().reduce((total, char, index) => {
        const n = Number(char) * (index % 2 ? 2 : 1)
        return total + (n > 9 ? n - 9 : n)
    }, 0)
    return sum % 10 === 0
}

function isValidExpiry(value: string): boolean{
    const match = /^(0[1-9]|1[0-2])\/(\d{2})$/.exec(value)
    if (!match) return false
    return new Date(2000 + Number(match[2]), Number(match[1])) > new Date()
}

function getBrand(digits: string): string {
  if (digits.startsWith('4')) return 'Visa'
  if (/^(5[1-5]|2[2-7])/.test(digits)) return 'Mastercard'
  if (/^3[47]/.test(digits)) return 'Amex'
  return "Cartão"
}

export function CardForm({onSave, onCancel}: CardFormProps){
    const [number, setNumber] = useState("")
    const [holder, setHolder] = useState("")
    const [expiry, setExpiry] = useState("")
    const [cvv, setCvv] = useState("")
    const [error, setError] = useState<string | null>(null)

    const handleSubmit = (event: FormEvent) => {
        event.preventDefault();
        const digits = number.replace(/\D/g, "")

        if(!isValidNumber(digits)){
            return setError("Número do cartão inválido.")
        }

        if (!holder.trim()) {
            return setError("Informe o nome impresso no cartão.")
        }

        if (!isValidExpiry(expiry)) {
            return setError("Validade inválida ou vencida.")
        }

        if (cvv.length < 3) {
            return setError("CVV inválido.")
        }

        onSave({
            id: crypto.randomUUID(),
            brand: getBrand(digits),
            last4: digits.slice(-4),
            holder: holder.trim(),
            expiry,
        });
    }

    return(
        <form className="payment__form" onSubmit={handleSubmit} noValidate>
            <label className="payment__field">
                Número do cartão
                <input
                inputMode="numeric"
                autoComplete="cc-number"
                value={number}
                onChange={(e) =>
                    setNumber(e.target.value.replace(/\D/g, '').slice(0, 19).replace(/(\d{4})(?=\d)/g, '$1 '))
                }
                />
            </label>
            <label className="payment__field">
                Nome impresso no cartão
                <input autoComplete="cc-name" value={holder} onChange={(e) => setHolder(e.target.value)} />
            </label>
            <div className="payment__row">
                <label className="payment__field">
                Validade (MM/AA)
                <input
                    inputMode="numeric"
                    autoComplete="cc-exp"
                    value={expiry}
                    onChange={(e) =>
                    setExpiry(e.target.value.replace(/\D/g, '').slice(0, 4).replace(/(\d{2})(?=\d)/, '$1/'))
                    }
                />
                </label>
                <label className="payment__field">
                CVV
                <input
                    type="password"
                    inputMode="numeric"
                    autoComplete="cc-csc"
                    value={cvv}
                    onChange={(e) => setCvv(e.target.value.replace(/\D/g, '').slice(0, 4))}
                />
                </label>
            </div>
            {error && <p className="cart-modal__error" role="alert">{error}</p>}
            <button type="submit" className="cart-modal__primary-btn">Salvar cartão</button>
            {onCancel && (
                <button type="button" className="cart-modal__clear-btn" onClick={onCancel}>Cancelar</button>
            )}
        </form>
    )
}
