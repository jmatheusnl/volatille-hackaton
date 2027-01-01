import { useState } from 'react'
import { Link } from 'react-router-dom'
import type { Product } from '../../types/Product'
import { formatPrice } from '../../utils/formatPrice'
import { resolveImage } from '../../utils/resolveImage'

type ChatProductsProps = {
    items: Product[]
    onAddToCart: (product: Product) => void
}

export function ChatProducts({ items, onAddToCart }: ChatProductsProps) {
    const [addedId, setAddedId] = useState<string | null>(null)

    return (
    <ul className="chat-card chat-card__list">
      {items.map((product) => (
        <li key={product.id} className="chat-card__row">
          <img className="chat-card__photo" src={resolveImage(product.image)} alt="" />
          <div className="chat-card__info">
            <Link className="chat-card__name" to={`/produto/${product.id}`}>
              {product.scent} {product.size}
            </Link>
            <span>{formatPrice(product.price)}</span>
          </div>
          <button
            type="button"
            className="chat-card__button chat-card__button--secondary"
            aria-label={`Adicionar ${product.scent} ${product.size} à sacola`}
            onClick={() => {
              onAddToCart(product)
              setAddedId(product.id)
            }}
          >
            {addedId === product.id ? 'Adicionado' : 'Adicionar'}
          </button>
        </li>
      ))}
    </ul>
  )
}