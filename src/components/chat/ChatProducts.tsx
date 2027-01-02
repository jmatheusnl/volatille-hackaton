import { Link } from 'react-router-dom'
import type { UseCartResult } from '../../hooks/useCart'
import type { Product } from '../../types/Product'
import { formatPrice } from '../../utils/formatPrice'
import { resolveImage } from '../../utils/resolveImage'

type ChatProductsProps = {
  items: Product[]
  cart: UseCartResult
}

export function ChatProducts({ items, cart }: ChatProductsProps) {
  const cartError = cart.conflictError ?? cart.saveError

  return (
    <ul className="chat-card chat-card__list">
      {cartError && (
        <li className="chat-card__error" role="alert">{cartError}</li>
      )}
      {items.map((product) => {
        const name = `${product.scent} ${product.size}`
        const quantity =
          cart.items.find((item) => item.product.id === product.id)?.quantity ?? 0

        return (
          <li key={product.id} className="chat-product">
            <div className="chat-card__row">
              <img className="chat-card__photo" src={resolveImage(product.image)} alt="" />
              <div className="chat-card__info">
                <Link className="chat-card__name" to={`/produto/${product.id}`}>
                  {name}
                </Link>
                <span>{formatPrice(product.price)}</span>
              </div>
            </div>
            <div className="chat-product__actions">
              {quantity > 0 && (
                <div className="chat-stepper">
                  <button
                    type="button"
                    aria-label={`Diminuir ${name}`}
                    onClick={() => cart.updateQuantity(product.id, -1)}
                  >
                    −
                  </button>
                  <span aria-label={`${quantity} na sacola`}>{quantity}</span>
                  <button
                    type="button"
                    aria-label={`Aumentar ${name}`}
                    onClick={() => cart.updateQuantity(product.id, 1)}
                  >
                    +
                  </button>
                </div>
              )}
              <button
                type="button"
                className="chat-card__button chat-product__add"
                aria-label={
                  quantity > 0 ? `${name} adicionado` : `Adicionar ${name} à sacola`
                }
                disabled={quantity > 0}
                onClick={() => cart.addToCart(product)}
              >
                {quantity > 0 ? '✓ Adicionado' : 'Adicionar'}
              </button>
            </div>
          </li>
        )
      })}
    </ul>
  )
}