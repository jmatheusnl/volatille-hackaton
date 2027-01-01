import type { UseCartResult } from '../../hooks/useCart'
import type { AgentBlock } from '../../types/agent'
import { ChatCart } from './ChatCart'
import { ChatProducts } from './ChatProducts'
import './ChatCards.css'

type ChatBlockProps = {
  block: AgentBlock
  isLatest: boolean
  cart: UseCartResult
}

export function ChatBlock({ block, isLatest, cart }: ChatBlockProps) {
  switch (block.type) {
    case 'products':
      return <ChatProducts items={block.data.items} onAddToCart={cart.addToCart} />
    case 'cart':
      return <ChatCart snapshot={block.data} isLatest={isLatest} cart={cart} />
    default:
      return null 
  }
}