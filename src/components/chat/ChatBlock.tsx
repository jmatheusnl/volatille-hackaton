import type { UseCartResult } from '../../hooks/useCart'
import type { AgentBlock } from '../../types/agent'
import type { OrderPayload } from '../../types/Order'
import { ChatCart } from './ChatCart'
import { ChatCheckout } from './ChatCheckout'
import { ChatLogin } from './ChatLogin'
import { ChatOrder } from './ChatOrder'
import { ChatProducts } from './ChatProducts'
import { ChatShipping } from './ChatShipping'
import './ChatCards.css'

type ChatBlockProps = {
  block: AgentBlock
  isLatest: boolean
  cart: UseCartResult
  onSend: (message: string) => void
  onRequireLogin: () => void
  onOrder: (order: OrderPayload) => void
}

export function ChatBlock({
  block,
  isLatest,
  cart,
  onSend,
  onRequireLogin,
  onOrder,
}: ChatBlockProps) {
  switch (block.type) {
    case 'products':
      return <ChatProducts items={block.data.items} onAddToCart={cart.addToCart} />
    case 'cart':
      return <ChatCart snapshot={block.data} isLatest={isLatest} cart={cart} onSend={onSend} />
    case 'shipping':
      return <ChatShipping data={block.data} isLatest={isLatest} onSend={onSend} />
    case 'checkout':
      return (
        <ChatCheckout
          data={block.data}
          isLatest={isLatest}
          cart={cart}
          onSend={onSend}
          onRequireLogin={onRequireLogin}
          onOrder={onOrder}
        />
      )
    case 'order':
      return <ChatOrder order={block.data} />
    case 'login':
      return (
        <ChatLogin
          reason={block.data.reason}
          isLatest={isLatest}
          onSend={onSend}
          onRequireLogin={onRequireLogin}
        />
      )
  }
}