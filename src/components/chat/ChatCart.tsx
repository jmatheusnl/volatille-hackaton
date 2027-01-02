import type { UseCartResult } from '../../hooks/useCart'
import type { CartItem } from '../../types/Cart'
import { formatPrice } from '../../utils/formatPrice'

type ChatCartProps = {
  snapshot: { items: CartItem[]; totalAmount: number }
  isLatest: boolean
  cart: UseCartResult
  onSend: (message: string) => void
}

// O cartão mais recente mostra a sacola ao vivo; os antigos ficam como histórico
export function ChatCart({ snapshot, isLatest, cart, onSend }: ChatCartProps) {
  const items = isLatest ? cart.items : snapshot.items
  const total = isLatest ? cart.totalPrice : snapshot.totalAmount

  if (items.length === 0) {
    return <p className="chat-card">Sua sacola está vazia.</p>
  }

  return (
    <div className="chat-card">
      <ul className="chat-card__list">
        {items.map(({ product, quantity }) => (
          <li key={product.id} className="chat-card__row">
            <span className="chat-card__info">
              <span className="chat-card__name">{product.scent} {product.size}</span>
              <span>{formatPrice(product.price * quantity)}</span>
            </span>
            {isLatest ? (
              <span className="chat-card__quantity">
                <button
                  type="button"
                  aria-label={`Diminuir ${product.scent} ${product.size}`}
                  onClick={() => cart.updateQuantity(product.id, -1)}
                >
                  −
                </button>
                {quantity}
                <button
                  type="button"
                  aria-label={`Aumentar ${product.scent} ${product.size}`}
                  onClick={() => cart.updateQuantity(product.id, 1)}
                >
                  +
                </button>
              </span>
            ) : (
              <span>{quantity}×</span>
            )}
          </li>
        ))}
      </ul>
      <p className="chat-card__total">
        <span>Total</span>
        <strong>{formatPrice(total)}</strong>
      </p>
      {isLatest && (
        <button
          type="button"
          className="chat-card__button"
          onClick={() => onSend('Quero finalizar a compra')}
        >
          Finalizar compra
        </button>
      )}
    </div>
  )
}