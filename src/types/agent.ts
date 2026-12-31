import type { CartItem } from './Cart'
import type { OrderPayload } from './Order'
import type { Product } from './Product'

export type AgentRequest = {
  message: string
  sessionId: string
  basketId: string
}

export type AgentBlock =
  | { type: 'products'; data: { items: Product[] } }
  | {
      type: 'cart'
      data: { items: CartItem[]; totalItems: number; totalAmount: number }
    }
  | {
      type: 'shipping'
      data: {
        postalCode: string
        address: string
        shippingAmount: number
        estimatedDeliveryDays: number
      }
    }
  | {
      type: 'checkout'
      data: {
        items: CartItem[]
        totalItems: number
        subtotal: number
        shippingAmount: number
        totalAmount: number
        paymentOptions: Array<'pix' | 'card'>
      }
    }
  | { type: 'order'; data: OrderPayload }
  | { type: 'login'; data: { reason: string } }

export type AgentResponse = {
  reply: string
  blocks: AgentBlock[]
}
