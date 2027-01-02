import type { OrderPayload } from '../../types/Order'
import { formatPrice } from '../../utils/formatPrice'

export function ChatOrder({order}: {order: OrderPayload}) {
    const {payment} = order

    return (
    <div className="chat-card" role="status">
      <span className="chat-card__name">Pedido confirmado</span>
      <small>Código {order.orderId}</small>
      <ul className="chat-card__list">
        {order.items.map((item) => (
          <li key={item.productId} className="chat-card__total">
            <span>{item.quantity}× {item.scent} {item.size}</span>
            <span>{formatPrice(item.subtotal)}</span>
          </li>
        ))}
      </ul>
      <p className="chat-card__total">
        <span>Total</span>
        <strong>{formatPrice(order.totalAmount)}</strong>
      </p>
      {payment && (
        <span>
          {payment.method === 'pix'
            ? 'Pago com Pix'
            : `${payment.brand ?? 'Cartão'} final ${payment.last4 ?? ''}, ${payment.installments ?? 1}x`}
        </span>
      )}
      <small>Pedido demonstrativo: nenhum pagamento real foi cobrado.</small>
    </div>
  )
}
