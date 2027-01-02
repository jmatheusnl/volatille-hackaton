import type { UseCartResult } from '../../hooks/useCart'
import type { CartItem } from '../../types/Cart'
import { formatPrice } from '../../utils/formatPrice'

type ChatCartProps = {
    snapshot: { items: CartItem[]; totalAmount: number }
    isLatest: boolean
    cart: UseCartResult
}

//O CARTÃO MAIS RECENTE MOSTRA A SACOLA AO VIVO, OS ANTIGOS FICAM COMO HISTÓRICO
export function ChatCart({ snapshot, isLatest, cart }: ChatCartProps) {
    const items = isLatest ? cart.items : snapshot.items
    const total = isLatest ? cart.totalPrice : snapshot.totalAmount
    
    if(items.length === 0) {
        return (
          <>
            {isLatest && (cart.conflictError || cart.saveError) && (
              <p className="chat-card__error" role="alert">
                {cart.conflictError ?? cart.saveError}
              </p>
            )}
            <p className="chat-card">Sua sacola está vazia.</p>
          </>
        )
    }

    return (
        <div className="chat-card">
      {isLatest && (cart.conflictError || cart.saveError) && (
        <p className="chat-card__error" role="alert">
          {cart.conflictError ?? cart.saveError}
        </p>
      )}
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
    </div>
  )
}