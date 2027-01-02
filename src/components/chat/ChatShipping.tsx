import { useState, type FormEvent } from 'react'
import type { AgentBlock } from '../../types/agent'
import { formatPrice } from '../../utils/formatPrice'

type ChatShippingProps = {
    data: Extract<AgentBlock, { type: "shipping" }>["data"]
    isLatest: boolean
    onSend: (message: string) => void
}

export function ChatShipping({data, isLatest, onSend}: ChatShippingProps) {
    const [number, setNumber] = useState("")
    const [complement, setComplement] = useState("")

    const handleSubmit = (event: FormEvent) => {
        event.preventDefault()
        const extra = complement.trim() ? `, complemento ${complement.trim()}` : ""
        onSend(`Entregar no CEP ${data.postalCode}, número ${number.trim()}${extra}`)
    }

    return (
    <div className="chat-card">
      <span className="chat-card__name">{data.address}</span>
      <span>CEP {data.postalCode}</span>
      <p className="chat-card__total">
        <span>Frete (até {data.estimatedDeliveryDays} dias)</span>
        <strong>{formatPrice(data.shippingAmount)}</strong>
      </p>
      <small>Entrega simulada: nenhum produto será enviado.</small>
      {isLatest && (
        <form className="chat-card__form" onSubmit={handleSubmit}>
          <label>
            Número
            <input required maxLength={10} value={number} onChange={(e) => setNumber(e.target.value)} />
          </label>
          <label>
            Complemento (opcional)
            <input maxLength={60} value={complement} onChange={(e) => setComplement(e.target.value)} />
          </label>
          <button type="submit" className="chat-card__button">Usar este endereço</button>
        </form>
      )}
    </div>
  )
}